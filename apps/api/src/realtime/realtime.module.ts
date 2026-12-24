import type { Server as HttpServer } from 'node:http';
import { Global, Injectable, Logger, Module } from '@nestjs/common';
import { Server, type Socket } from 'socket.io';
import jwt from 'jsonwebtoken';
import { AccountStatus } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.module';
import { ACCESS_COOKIE } from '../common/cookies.util';
import { timingSafeEqualStr } from '../common/crypto.util';

interface AccessPayload {
  sub: string;
  sid: string;
  typ: string;
}

function parseCookieHeader(header: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!header) return out;
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const k = part.slice(0, idx).trim();
    const v = part.slice(idx + 1).trim();
    try {
      out[k] = decodeURIComponent(v);
    } catch {
      out[k] = v;
    }
  }
  return out;
}

@Injectable()
export class RealtimeService {
  private readonly logger = new Logger(RealtimeService.name);
  private io: Server | null = null;
  private readonly userSockets = new Map<string, Set<string>>();

  constructor(private readonly prisma: PrismaService) {}

  isOnline(userId: string): boolean {
    const set = this.userSockets.get(userId);
    return Boolean(set && set.size > 0);
  }

  getPresenceMap(userIds: string[]): Record<string, boolean> {
    const out: Record<string, boolean> = {};
    for (const id of userIds) {
      out[id] = this.isOnline(id);
    }
    return out;
  }

  emitToUser(userId: string, event: string, payload: unknown): void {
    if (!this.io) return;
    this.io.to(`user:${userId}`).emit(event, payload);
  }

  emitToUsers(userIds: string[], event: string, payload: unknown): void {
    if (!this.io) return;
    for (const uid of new Set(userIds)) {
      this.io.to(`user:${uid}`).emit(event, payload);
    }
  }

  private addSocket(userId: string, socketId: string): boolean {
    let set = this.userSockets.get(userId);
    const wasOffline = !set || set.size === 0;
    if (!set) {
      set = new Set();
      this.userSockets.set(userId, set);
    }
    set.add(socketId);
    return wasOffline;
  }

  private removeSocket(userId: string, socketId: string): boolean {
    const set = this.userSockets.get(userId);
    if (!set) return false;
    set.delete(socketId);
    if (set.size === 0) {
      this.userSockets.delete(userId);
      return true;
    }
    return false;
  }

  private async getPeerUserIds(userId: string): Promise<string[]> {
    const convs = await this.prisma.conversation.findMany({
      where: { OR: [{ clientUserId: userId }, { advocateUserId: userId }] },
      select: { clientUserId: true, advocateUserId: true },
    });
    const peers = new Set<string>();
    for (const c of convs) {
      const peer = c.clientUserId === userId ? c.advocateUserId : c.clientUserId;
      if (peer !== userId) peers.add(peer);
    }
    return Array.from(peers);
  }

  attach(httpServer: HttpServer): Server {
    if (this.io) return this.io;

    const configuredOrigins = (process.env.WEB_URL || 'http://localhost:3000')
      .split(',')
      .map((o) => o.trim())
      .filter(Boolean);
    const allowedOrigins = new Set(configuredOrigins);
    if (process.env.NODE_ENV !== 'production') {
      allowedOrigins.add('http://localhost:3000');
      allowedOrigins.add('http://127.0.0.1:3000');
    }

    const io = new Server(httpServer, {
      cors: {
        origin: (origin, cb) => {
          if (!origin || allowedOrigins.has(origin)) {
            cb(null, true);
          } else {
            cb(new Error('Origin not allowed'));
          }
        },
        credentials: true,
      },
      pingInterval: 25_000,
      pingTimeout: 20_000,
    });

    // Authenticate Socket.IO handshake using HTTP-only access cookie + live Neon session
    const internalProxySecret = (process.env.INTERNAL_PROXY_SECRET || '').trim();
    io.use(async (socket, next) => {
      try {
        if (internalProxySecret) {
          const rawProxyHeader = socket.handshake.headers['x-inquirex-proxy-secret'];
          const providedSecret = typeof rawProxyHeader === 'string' ? rawProxyHeader : '';
          if (!providedSecret || !timingSafeEqualStr(providedSecret, internalProxySecret)) {
            next(new Error('Direct origin access forbidden'));
            return;
          }
        }
        const origin = socket.handshake.headers.origin;
        if (origin && !allowedOrigins.has(origin)) {
          next(new Error('Forbidden origin'));
          return;
        }
        const cookies = parseCookieHeader(socket.handshake.headers.cookie);
        const token = cookies[ACCESS_COOKIE];
        if (!token) {
          next(new Error('Authentication required'));
          return;
        }

        const secret = process.env.JWT_ACCESS_SECRET;
        if (!secret) {
          next(new Error('Server auth misconfigured'));
          return;
        }

        const payload = jwt.verify(token, secret, {
          issuer: process.env.JWT_ISSUER || 'https://api.inquirex.local',
          audience: process.env.JWT_AUDIENCE || 'inquirex-api',
        }) as AccessPayload;

        if (!payload?.sub || !payload?.sid || payload.typ !== 'access') {
          next(new Error('Invalid access token'));
          return;
        }

        const session = await this.prisma.userSession.findUnique({
          where: { id: payload.sid },
          include: { user: { select: { id: true, displayName: true, accountStatus: true } } },
        });
        if (
          !session ||
          session.revokedAt ||
          session.expiresAt < new Date() ||
          session.user.accountStatus !== AccountStatus.ACTIVE
        ) {
          next(new Error('Session inactive'));
          return;
        }

        socket.data.userId = session.user.id;
        socket.data.displayName = session.user.displayName;
        next();
      } catch {
        next(new Error('Invalid authentication token'));
      }
    });

    io.on('connection', async (socket: Socket) => {
      const userId = String(socket.data.userId);
      await socket.join(`user:${userId}`);
      const becameOnline = this.addSocket(userId, socket.id);

      if (becameOnline) {
        const peers = await this.getPeerUserIds(userId).catch(() => []);
        this.emitToUsers(peers, 'presence:update', {
          userId,
          isOnline: true,
          lastSeenAt: new Date().toISOString(),
        });
      }

      // Matter-scoped typing indicator (server verifies conversation membership)
      socket.on(
        'chat:typing',
        async (payload: { conversationId?: string; isTyping?: boolean }) => {
          if (!payload?.conversationId || typeof payload.isTyping !== 'boolean') return;
          const conv = await this.prisma.conversation
            .findUnique({
              where: { id: payload.conversationId },
              select: { clientUserId: true, advocateUserId: true },
            })
            .catch(() => null);
          if (!conv) return;
          if (conv.clientUserId !== userId && conv.advocateUserId !== userId) return;
          const peerId = conv.clientUserId === userId ? conv.advocateUserId : conv.clientUserId;
          this.emitToUser(peerId, 'chat:typing', {
            conversationId: payload.conversationId,
            userId,
            isTyping: payload.isTyping,
          });
        },
      );

      // Participant-verified WebRTC signaling relay (SDP offer / answer / ICE candidates)
      const relaySignal = async (
        eventName: 'webrtc:offer' | 'webrtc:answer' | 'webrtc:ice-candidate',
        payload: { callId?: string; sdp?: unknown; candidate?: unknown },
      ) => {
        if (!payload?.callId) return;
        const call = await this.prisma.callSession
          .findUnique({
            where: { id: payload.callId },
            select: { callerUserId: true, calleeUserId: true, status: true },
          })
          .catch(() => null);
        if (!call) return;
        if (call.callerUserId !== userId && call.calleeUserId !== userId) return;
        if (call.status !== 'RINGING' && call.status !== 'ACTIVE') return;
        const peerId = call.callerUserId === userId ? call.calleeUserId : call.callerUserId;
        this.emitToUser(peerId, eventName, {
          callId: payload.callId,
          fromUserId: userId,
          ...(payload.sdp !== undefined ? { sdp: payload.sdp } : {}),
          ...(payload.candidate !== undefined ? { candidate: payload.candidate } : {}),
        });
      };

      socket.on('webrtc:offer', (payload) => void relaySignal('webrtc:offer', payload));
      socket.on('webrtc:answer', (payload) => void relaySignal('webrtc:answer', payload));
      socket.on(
        'webrtc:ice-candidate',
        (payload) => void relaySignal('webrtc:ice-candidate', payload),
      );

      socket.on('disconnect', async () => {
        const becameOffline = this.removeSocket(userId, socket.id);
        if (becameOffline) {
          const peers = await this.getPeerUserIds(userId).catch(() => []);
          this.emitToUsers(peers, 'presence:update', {
            userId,
            isOnline: false,
            lastSeenAt: new Date().toISOString(),
          });
        }
      });
    });

    this.io = io;
    this.logger.log('Socket.IO real-time messaging & call signaling attached.');
    return io;
  }
}

@Global()
@Module({
  providers: [RealtimeService],
  exports: [RealtimeService],
})
export class RealtimeModule {}
