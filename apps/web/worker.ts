interface Env {
  ASSETS: Fetcher;
  /**
   * Optional Render backend origin (e.g. "https://inquire-x-api.onrender.com").
   * Configured strictly via Cloudflare Worker environment variables — never from request input.
   * When set, `/api/*`, `/socket.io/*`, and `/health/*` are proxied same-origin through this Worker
   * so browsers receive first-party `SameSite=Lax; Secure; HttpOnly` cookies.
   */
  API_ORIGIN?: string;
  /**
   * Optional shared secret (set via `wrangler secret put INTERNAL_PROXY_SECRET`) sent to Render
   * so the backend can reject direct requests that bypass the Cloudflare Worker proxy.
   */
  INTERNAL_PROXY_SECRET?: string;
}

const ADVOCATE_DETAIL_RE = /^\/user\/advocates\/[^/]+\/?$/;

const HOP_BY_HOP_HEADERS = new Set([
  'connection',
  'keep-alive',
  'proxy-authenticate',
  'proxy-authorization',
  'te',
  'trailer',
  'transfer-encoding',
  'host',
]);

// Client-controlled forwarding headers that MUST be stripped before proxying to prevent IP spoofing
const STRIPPED_FORWARDING_HEADERS = new Set([
  'x-forwarded-for',
  'x-real-ip',
  'true-client-ip',
  'forwarded',
  'x-forwarded-host',
  'x-forwarded-proto',
  'x-inquirex-proxy-secret',
]);

function applySecurityHeaders(headers: Headers, isHttps: boolean): void {
  if (isHttps) {
    headers.set('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  }
  headers.set('X-Frame-Options', 'DENY');
  headers.set('X-Content-Type-Options', 'nosniff');
  headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
  headers.set('Permissions-Policy', 'microphone=(self), camera=(self), geolocation=()');
}

function withSecurityHeaders(resp: Response, isHttps: boolean, statusOverride?: number): Response {
  const headers = new Headers(resp.headers);
  applySecurityHeaders(headers, isHttps);
  return new Response(resp.body, {
    status: statusOverride ?? resp.status,
    statusText: resp.statusText,
    headers,
  });
}

function isProxyPath(pathname: string): boolean {
  // Reject protocol-relative paths (`//...`) or backslash tricks before matching
  if (pathname.startsWith('//') || pathname.includes('\\')) return false;
  return (
    pathname === '/api' ||
    pathname.startsWith('/api/') ||
    pathname === '/socket.io' ||
    pathname.startsWith('/socket.io/') ||
    pathname === '/health/live' ||
    pathname === '/health/ready'
  );
}

function normalizeOrigin(raw: string | undefined): string | null {
  if (!raw) return null;
  const trimmed = raw.trim().replace(/\/+$/, '');
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
    if (parsed.username || parsed.password) return null;
    return parsed.origin;
  } catch {
    return null;
  }
}

async function proxyToBackend(
  request: Request,
  url: URL,
  apiOrigin: string,
  internalProxySecret: string | undefined,
): Promise<Response> {
  const isHttps = url.protocol === 'https:';

  let upstreamUrl: URL;
  try {
    upstreamUrl = new URL(url.pathname + url.search, apiOrigin);
  } catch {
    const headers = new Headers({ 'Content-Type': 'application/json' });
    applySecurityHeaders(headers, isHttps);
    return new Response(
      JSON.stringify({
        success: false,
        error: { code: 'INVALID_REQUEST_PATH', message: 'Invalid request path.' },
      }),
      { status: 400, headers },
    );
  }

  // Strict SSRF defense-in-depth: upstream origin must ALWAYS exactly match configured API_ORIGIN
  if (upstreamUrl.origin !== apiOrigin) {
    const headers = new Headers({ 'Content-Type': 'application/json' });
    applySecurityHeaders(headers, isHttps);
    return new Response(
      JSON.stringify({
        success: false,
        error: { code: 'FORBIDDEN_PROXY_TARGET', message: 'Invalid proxy destination.' },
      }),
      { status: 400, headers },
    );
  }

  const isWebSocket = (request.headers.get('upgrade') || '').toLowerCase() === 'websocket';

  const headers = new Headers();
  request.headers.forEach((value, key) => {
    const lower = key.toLowerCase();
    if (STRIPPED_FORWARDING_HEADERS.has(lower)) return;
    if (HOP_BY_HOP_HEADERS.has(lower)) {
      // Preserve Connection/Upgrade headers specifically for WebSocket handshakes
      if (!(isWebSocket && lower === 'connection')) return;
    }
    headers.set(key, value);
  });

  // Forward ONLY Cloudflare edge-authenticated client IP (cannot be spoofed by end users)
  const cfClientIp = (request.headers.get('cf-connecting-ip') || '').trim();
  if (cfClientIp) {
    headers.set('x-forwarded-for', cfClientIp);
  }
  headers.set('x-forwarded-host', url.host);
  headers.set('x-forwarded-proto', url.protocol.replace(':', ''));

  const proxySecret = (internalProxySecret || '').trim();
  if (proxySecret) {
    headers.set('x-inquirex-proxy-secret', proxySecret);
  }

  const init: RequestInit = {
    method: request.method,
    headers,
    redirect: 'manual',
  };

  if (request.method !== 'GET' && request.method !== 'HEAD') {
    init.body = request.body;
  }

  let upstreamResp: Response;
  try {
    upstreamResp = await fetch(new Request(upstreamUrl.toString(), init));
  } catch {
    const errHeaders = new Headers({
      'Content-Type': 'application/json',
      'Retry-After': '5',
    });
    applySecurityHeaders(errHeaders, isHttps);
    return new Response(
      JSON.stringify({
        success: false,
        error: {
          code: 'UPSTREAM_UNAVAILABLE',
          message:
            'Backend service is starting up or temporarily unreachable. Please retry in a few seconds.',
        },
      }),
      { status: 502, headers: errHeaders },
    );
  }

  // WebSocket upgrade responses must be returned directly without cloning
  if (upstreamResp.status === 101) {
    return upstreamResp;
  }

  // Clone headers while preserving multiple Set-Cookie headers independently
  const outHeaders = new Headers();
  upstreamResp.headers.forEach((value, key) => {
    const lower = key.toLowerCase();
    if (lower === 'set-cookie') return;
    if (HOP_BY_HOP_HEADERS.has(lower)) return;
    if (lower === 'location' && value.startsWith(apiOrigin)) {
      // Keep upstream redirects on the same-origin Worker host if backend emitted its own origin
      outHeaders.set('Location', url.origin + value.slice(apiOrigin.length));
      return;
    }
    outHeaders.append(key, value);
  });

  const rawCookies =
    typeof (upstreamResp.headers as unknown as { getSetCookie?: () => string[] }).getSetCookie ===
    'function'
      ? (upstreamResp.headers as unknown as { getSetCookie: () => string[] }).getSetCookie()
      : [];

  for (const cookie of rawCookies) {
    // Strip any mismatched upstream Domain attribute so cookies remain strictly host-only on this Worker origin
    const cleaned = cookie.replace(/;\s*Domain=[^;]+/gi, '');
    outHeaders.append('Set-Cookie', cleaned);
  }

  applySecurityHeaders(outHeaders, isHttps);

  return new Response(upstreamResp.body, {
    status: upstreamResp.status,
    statusText: upstreamResp.statusText,
    headers: outHeaders,
  });
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const isHttps = url.protocol === 'https:';

    // 1. Same-origin API & Socket.IO proxy to Render backend when API_ORIGIN is configured
    if (isProxyPath(url.pathname)) {
      const apiOrigin = normalizeOrigin(env.API_ORIGIN);
      if (apiOrigin) {
        return proxyToBackend(request, url, apiOrigin, env.INTERNAL_PROXY_SECRET);
      }
    }

    // 2. Direct static asset match (all 23 prerendered routes + JS/CSS/media)
    const assetResponse = await env.ASSETS.fetch(request);
    if (assetResponse.status !== 404) {
      return withSecurityHeaders(assetResponse, isHttps);
    }

    // 3. Rewrite dynamic client-side advocate profile route `/user/advocates/:id`
    //    to the prerendered shell while keeping the browser URL intact.
    if (
      (request.method === 'GET' || request.method === 'HEAD') &&
      ADVOCATE_DETAIL_RE.test(url.pathname)
    ) {
      const shellUrl = new URL('/user/advocates/_', url.origin);
      const shellResp = await env.ASSETS.fetch(new Request(shellUrl.toString(), request));
      if (shellResp.ok) {
        return withSecurityHeaders(shellResp, isHttps, 200);
      }
    }

    // 4. Return Next.js exported 404 page with proper HTTP 404 status
    const notFoundUrl = new URL('/404.html', url.origin);
    const notFoundResp = await env.ASSETS.fetch(new Request(notFoundUrl.toString(), request));
    if (notFoundResp.ok) {
      return withSecurityHeaders(notFoundResp, isHttps, 404);
    }

    return withSecurityHeaders(assetResponse, isHttps);
  },
};
