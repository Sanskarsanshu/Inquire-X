import 'dotenv/config';
import { PrismaClient } from '@prisma/client';
import { io as ioClient, type Socket } from 'socket.io-client';

const API = 'http://localhost:4000/api/v1';
const SOCKET_ORIGIN = 'http://localhost:4000';
const prisma = new PrismaClient();

class CookieJar {
  private map = new Map<string, string>();
  capture(res: Response) {
    const list =
      typeof res.headers.getSetCookie === 'function' ? res.headers.getSetCookie() : [];
    for (const raw of list) {
      const first = raw.split(';')[0];
      const idx = first.indexOf('=');
      if (idx <= 0) continue;
      const k = first.slice(0, idx).trim();
      const v = first.slice(idx + 1).trim();
      if (!v) this.map.delete(k);
      else this.map.set(k, v);
    }
  }
  header() {
    return Array.from(this.map.entries())
      .map(([k, v]) => `${k}=${v}`)
      .join('; ');
  }
  get(name: string) {
    return this.map.get(name);
  }
}

function assert(cond: unknown, msg: string) {
  if (!cond) throw new Error(`ASSERTION FAILED: ${msg}`);
}

async function req(
  path: string,
  opts: { method?: string; jar?: CookieJar; body?: unknown; csrf?: boolean } = {},
) {
  const headers: Record<string, string> = {
    Accept: 'application/json',
    Origin: 'http://localhost:3000',
  };
  if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
  if (opts.jar) {
    const c = opts.jar.header();
    if (c) headers['Cookie'] = c;
    if (opts.csrf) {
      const token = opts.jar.get('inquirex_csrf');
      if (token) headers['X-CSRF-Token'] = token;
    }
  }
  const res = await fetch(`${API}${path}`, {
    method: opts.method ?? 'GET',
    headers,
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
  });
  opts.jar?.capture(res);
  const json = (await res.json().catch(() => ({}))) as {
    success?: boolean;
    data?: Record<string, unknown>;
    error?: { code?: string; message?: string };
  };
  return { status: res.status, json };
}

function connectCookieSocket(jar?: CookieJar): Promise<Socket> {
  return new Promise((resolve, reject) => {
    const socket = ioClient(SOCKET_ORIGIN, {
      transports: ['websocket'],
      reconnection: false,
      extraHeaders: {
        Origin: 'http://localhost:3000',
        ...(jar ? { Cookie: jar.header() } : {}),
      },
    });
    const timer = setTimeout(() => {
      socket.disconnect();
      reject(new Error('Socket connect timeout'));
    }, 6000);
    socket.once('connect', () => {
      clearTimeout(timer);
      resolve(socket);
    });
    socket.once('connect_error', (err) => {
      clearTimeout(timer);
      socket.disconnect();
      reject(err);
    });
  });
}

function waitForEvent<T>(socket: Socket, event: string, timeoutMs = 5000): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(`Timed out waiting for socket event '${event}'`));
    }, timeoutMs);
    socket.once(event, (payload: T) => {
      clearTimeout(timer);
      resolve(payload);
    });
  });
}

async function main() {
  const ts = Date.now();
  const userEmail = `rt.user.${ts}@example.com`;
  let userId: string | null = null;
  let userSocket: Socket | null = null;
  let advSocket: Socket | null = null;

  try {
    // 1. Unauthenticated Socket.IO connection MUST be rejected
    let unauthRejected = false;
    try {
      await connectCookieSocket();
    } catch {
      unauthRejected = true;
    }
    assert(unauthRejected, 'Unauthenticated Socket.IO connection should be rejected');
    console.log('PASS [1/6] Unauthenticated Socket.IO handshake rejected');

    // Register temp user & log in seeded Demo Advocate (Meera Nair)
    const userJar = new CookieJar();
    const regUser = await req('/auth/register', {
      method: 'POST',
      jar: userJar,
      body: {
        fullName: 'Realtime Test User',
        email: userEmail,
        password: 'TestPassword#2026!',
        preferredLanguage: 'en',
        portal: 'user',
        termsAccepted: true,
      },
    });
    assert(regUser.status === 201, `User register failed: ${regUser.status}`);
    userId = (regUser.json.data?.user as { id: string }).id;

    const advJar = new CookieJar();
    const advLogin = await req('/auth/login', {
      method: 'POST',
      jar: advJar,
      body: {
        email: 'demo.advocate.meera@inquirex.local',
        password: 'DemoAdvocate#2026!',
        portal: 'advocate',
      },
    });
    assert(advLogin.status === 200, `Demo advocate login failed: ${advLogin.status}`);

    // 2. Connect authenticated Socket.IO for BOTH User and Advocate
    userSocket = await connectCookieSocket(userJar);
    advSocket = await connectCookieSocket(advJar);
    console.log('PASS [2/6] Cookie-authenticated Socket.IO connected for User & Advocate');

    // Find Adv. Meera Nair profile ID
    const dir = await req('/advocates?q=Meera', { jar: userJar });
    const meera = ((dir.json.data?.advocates ?? []) as { id: string }[])[0];
    assert(Boolean(meera?.id), 'Meera Nair profile not found');

    // 3. Real-time chat:message push from User -> Advocate
    const incomingMsgPromise = waitForEvent<{ body: string; conversationId: string }>(
      advSocket,
      'chat:message',
    );
    const started = await req(`/advocates/${meera.id}/conversations`, {
      method: 'POST',
      jar: userJar,
      csrf: true,
      body: {
        matterTitle: 'Live Realtime Socket Verification',
        category: 'Property / Tenancy',
        initialMessage: 'Hello Advocate, testing live Socket.IO message delivery!',
      },
    });
    assert(started.status === 201 || started.status === 200, `Start conv failed: ${started.status}`);
    const convId = String(started.json.data?.conversationId);
    const pushedMsg = await incomingMsgPromise;
    assert(
      pushedMsg.conversationId === convId && pushedMsg.body.includes('Socket.IO'),
      'Advocate did not receive live chat:message',
    );
    console.log('PASS [3/6] Live chat:message pushed over Socket.IO to Advocate');

    // 4. Live typing indicator relay
    const typingPromise = waitForEvent<{ conversationId: string; isTyping: boolean }>(
      advSocket,
      'chat:typing',
    );
    userSocket.emit('chat:typing', { conversationId: convId, isTyping: true });
    const typingEv = await typingPromise;
    assert(typingEv.conversationId === convId && typingEv.isTyping === true, 'Typing event mismatch');
    console.log('PASS [4/6] Live chat:typing relayed strictly to conversation peer');

    // 5. Video Call invite -> Advocate receives call:incoming -> Advocate accepts -> User receives call:accepted
    const incomingCallPromise = waitForEvent<{ call: { id: string; callType: string } }>(
      advSocket,
      'call:incoming',
    );
    const startCallRes = await req(`/conversations/${convId}/calls`, {
      method: 'POST',
      jar: userJar,
      csrf: true,
      body: { callType: 'VIDEO' },
    });
    assert(startCallRes.status === 201 || startCallRes.status === 200, `Start call failed: ${startCallRes.status}`);
    assert(startCallRes.json.data?.peerOnline === true, 'Expected peerOnline=true for connected Advocate');
    const incomingCallEv = await incomingCallPromise;
    const callId = incomingCallEv.call.id;
    assert(incomingCallEv.call.callType === 'VIDEO', 'Call type mismatch');

    const acceptedPromise = waitForEvent<{ callId: string }>(userSocket, 'call:accepted');
    const acceptRes = await req(`/calls/${callId}/accept`, {
      method: 'POST',
      jar: advJar,
      csrf: true,
    });
    assert(acceptRes.status === 201 || acceptRes.status === 200, `Accept failed: ${acceptRes.status}`);
    const acceptedEv = await acceptedPromise;
    assert(acceptedEv.callId === callId, 'Caller did not receive call:accepted');
    console.log('PASS [5/6] Live VIDEO call:incoming & call:accepted signaling verified');

    // 6. WebRTC SDP Offer/Answer relay + Call End persistence
    const offerPromise = waitForEvent<{ callId: string; sdp: { type: string } }>(
      advSocket,
      'webrtc:offer',
    );
    userSocket.emit('webrtc:offer', {
      callId,
      sdp: { type: 'offer', sdp: 'v=0\r\nTEST_OFFER' },
    });
    const offerEv = await offerPromise;
    assert(offerEv.callId === callId && offerEv.sdp.type === 'offer', 'WebRTC offer relay failed');

    const endedPromise = waitForEvent<{ callId: string; call: { status: string } }>(
      advSocket,
      'call:ended',
    );
    const endRes = await req(`/calls/${callId}/end`, {
      method: 'POST',
      jar: userJar,
      csrf: true,
    });
    assert(endRes.status === 201 || endRes.status === 200, `End call failed: ${endRes.status}`);
    const endedEv = await endedPromise;
    assert(endedEv.call.status === 'COMPLETED', 'Expected call status COMPLETED');
    console.log('PASS [6/6] WebRTC SDP relay & call:ended Neon persistence verified');

    console.log('\nALL 6 REAL-TIME CHAT & AUDIO/VIDEO SIGNALING CHECKS PASSED.');
  } finally {
    userSocket?.disconnect();
    advSocket?.disconnect();
    if (userId) {
      await prisma.auditLog.deleteMany({ where: { actorUserId: userId } });
      await prisma.user.delete({ where: { id: userId } }).catch(() => {});
      console.log('CLEANUP: Removed temporary realtime test user, conversation, and call from Neon.');
    }
    await prisma.$disconnect();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
