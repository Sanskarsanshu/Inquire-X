interface Env {
  ASSETS: Fetcher;
  /**
   * Optional Render backend origin (e.g. "https://inquire-x-api.onrender.com").
   * Configured strictly via Cloudflare Worker environment variables — never from request input.
   * When set, `/api/*`, `/socket.io/*`, and `/health/*` are proxied same-origin through this Worker
   * so browsers receive first-party `SameSite=Lax; Secure; HttpOnly` cookies.
   */
  API_ORIGIN?: string;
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

async function proxyToBackend(request: Request, url: URL, apiOrigin: string): Promise<Response> {
  let upstreamUrl: URL;
  try {
    upstreamUrl = new URL(url.pathname + url.search, apiOrigin);
  } catch {
    return new Response(
      JSON.stringify({ success: false, error: { code: 'INVALID_REQUEST_PATH', message: 'Invalid request path.' } }),
      { status: 400, headers: { 'Content-Type': 'application/json' } },
    );
  }

  // Strict SSRF defense-in-depth: upstream origin must ALWAYS exactly match configured API_ORIGIN
  if (upstreamUrl.origin !== apiOrigin) {
    return new Response(
      JSON.stringify({ success: false, error: { code: 'FORBIDDEN_PROXY_TARGET', message: 'Invalid proxy destination.' } }),
      { status: 400, headers: { 'Content-Type': 'application/json' } },
    );
  }

  const isWebSocket = (request.headers.get('upgrade') || '').toLowerCase() === 'websocket';

  const headers = new Headers();
  request.headers.forEach((value, key) => {
    const lower = key.toLowerCase();
    if (HOP_BY_HOP_HEADERS.has(lower)) {
      // Preserve Connection/Upgrade headers specifically for WebSocket handshakes
      if (!(isWebSocket && lower === 'connection')) return;
    }
    headers.set(key, value);
  });

  headers.set('x-forwarded-host', url.host);
  headers.set('x-forwarded-proto', url.protocol.replace(':', ''));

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
    return new Response(
      JSON.stringify({
        success: false,
        error: {
          code: 'UPSTREAM_UNAVAILABLE',
          message: 'Backend service is starting up or temporarily unreachable. Please retry in a few seconds.',
        },
      }),
      {
        status: 502,
        headers: {
          'Content-Type': 'application/json',
          'Retry-After': '5',
        },
      },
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

  return new Response(upstreamResp.body, {
    status: upstreamResp.status,
    statusText: upstreamResp.statusText,
    headers: outHeaders,
  });
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);

    // 1. Same-origin API & Socket.IO proxy to Render backend when API_ORIGIN is configured
    if (isProxyPath(url.pathname)) {
      const apiOrigin = normalizeOrigin(env.API_ORIGIN);
      if (apiOrigin) {
        return proxyToBackend(request, url, apiOrigin);
      }
    }

    // 2. Direct static asset match (all 23 prerendered routes + JS/CSS/media)
    const assetResponse = await env.ASSETS.fetch(request);
    if (assetResponse.status !== 404) {
      return assetResponse;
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
        return new Response(shellResp.body, {
          status: 200,
          headers: shellResp.headers,
        });
      }
    }

    // 4. Return Next.js exported 404 page with proper HTTP 404 status
    const notFoundUrl = new URL('/404.html', url.origin);
    const notFoundResp = await env.ASSETS.fetch(new Request(notFoundUrl.toString(), request));
    if (notFoundResp.ok) {
      return new Response(notFoundResp.body, {
        status: 404,
        headers: notFoundResp.headers,
      });
    }

    return assetResponse;
  },
};
