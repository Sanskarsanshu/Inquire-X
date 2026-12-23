import { io, type Socket } from 'socket.io-client';
import { API_BASE_URL } from './api';

function resolveSocketOrigin(): string {
  if (API_BASE_URL.startsWith('/')) {
    return typeof window !== 'undefined' ? window.location.origin : 'http://localhost:3000';
  }
  try {
    const u = new URL(API_BASE_URL);
    return u.origin;
  } catch {
    return 'http://localhost:4000';
  }
}

let socketInstance: Socket | null = null;

export function connectInquireSocket(): Socket {
  if (socketInstance) {
    if (!socketInstance.connected) {
      socketInstance.connect();
    }
    return socketInstance;
  }

  socketInstance = io(resolveSocketOrigin(), {
    withCredentials: true,
    transports: ['websocket', 'polling'],
    autoConnect: true,
    reconnection: true,
    reconnectionDelay: 1000,
    reconnectionDelayMax: 10000,
  });

  return socketInstance;
}

export function getInquireSocket(): Socket | null {
  return socketInstance;
}

export function disconnectInquireSocket(): void {
  if (socketInstance) {
    socketInstance.disconnect();
    socketInstance = null;
  }
}
