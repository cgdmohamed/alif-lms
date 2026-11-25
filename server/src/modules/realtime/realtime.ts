import type { Server as HttpServer } from 'node:http';
import { randomUUID } from 'node:crypto';
import { WebSocket, WebSocketServer } from 'ws';
import { withSystem } from '../../db.js';
import { env } from '../../env.js';
import { logger } from '../../middleware/logger.js';
import type { AuthContext } from '../../types/auth.js';
import { verifyAccessToken } from '../../utils/jwt.js';

export type RealtimeEvent = {
  id: string;
  type: string;
  data: unknown;
  createdAt: string;
};

type SocketState = {
  auth: AuthContext;
  alive: boolean;
};

/**
 * Shared realtime transport. Notifications use it now; the same user rooms and
 * event envelope are intentionally generic so a future messaging module can
 * reuse them without another socket endpoint.
 */
class RealtimeHub {
  private readonly wss = new WebSocketServer({ noServer: true });
  private readonly byUser = new Map<string, Set<WebSocket>>();
  private readonly bySession = new Map<string, Set<WebSocket>>();
  private readonly states = new WeakMap<WebSocket, SocketState>();
  private heartbeat: NodeJS.Timeout | null = null;

  attach(server: HttpServer) {
    server.on('upgrade', (request, socket, head) => {
      const pathname = new URL(request.url ?? '/', 'http://localhost').pathname;
      if (pathname !== '/ws') return;
      this.wss.handleUpgrade(request, socket, head, (ws) => {
        this.wss.emit('connection', ws, request);
      });
    });

    this.wss.on('connection', (socket) => this.onConnection(socket));
    this.heartbeat = setInterval(() => this.ping(), env.WS_HEARTBEAT_MS);
    this.heartbeat.unref();
    logger.info('Realtime WebSocket hub attached at /ws');
  }

  close() {
    if (this.heartbeat) clearInterval(this.heartbeat);
    for (const socket of this.wss.clients) socket.terminate();
    this.wss.close();
  }

  /** Close every socket backed by a revoked/invalid refresh session. */
  closeSession(sessionId: string) {
    const sockets = this.bySession.get(sessionId);
    if (!sockets) return;
    for (const socket of sockets) {
      socket.close(4001, 'Session revoked');
    }
  }

  publish(userId: string, event: Omit<RealtimeEvent, 'id' | 'createdAt'> & { id?: string }) {
    const message: RealtimeEvent = {
      id: event.id ?? randomUUID(),
      type: event.type,
      data: event.data,
      createdAt: new Date().toISOString(),
    };
    const encoded = JSON.stringify(message);
    for (const socket of this.byUser.get(`user:${userId}`) ?? []) {
      if (socket.readyState === WebSocket.OPEN) socket.send(encoded);
    }
  }

  publishAll(userIds: string[], event: Omit<RealtimeEvent, 'id' | 'createdAt'> & { id?: string }) {
    for (const userId of new Set(userIds)) this.publish(userId, event);
  }

  private onConnection(socket: WebSocket) {
    let authenticated = false;

    socket.on('pong', () => {
      const state = this.states.get(socket);
      if (state) state.alive = true;
    });

    socket.on('message', (raw) => {
      let message: unknown;
      try {
        message = JSON.parse(String(raw));
      } catch {
        if (!authenticated) socket.close(4000, 'Invalid auth frame');
        return;
      }
      if (typeof message !== 'object' || message === null) return;
      const frame = message as { type?: unknown; token?: unknown };

      if (!authenticated) {
        if (frame.type !== 'auth' || typeof frame.token !== 'string') {
          socket.close(4000, 'Auth required');
          return;
        }
        void this.authenticate(socket, frame.token, () => {
          authenticated = true;
        });
        return;
      }
      // Future client messages (typing, presence, chat) are handled here.
    });

    socket.on('close', () => this.forget(socket));
    socket.on('error', () => this.forget(socket));

    const timeout = setTimeout(() => {
      if (!authenticated) socket.close(4000, 'Auth timeout');
    }, 10000);
    timeout.unref();
  }

  private async authenticate(socket: WebSocket, token: string, onSuccess: () => void) {
    try {
      const auth = verifyAccessToken(token);
      if (auth.sessionId) {
        const session = await withSystem((tx) =>
          tx.refreshToken.findFirst({
            where: {
              id: auth.sessionId,
              userId: auth.userId,
              revokedAt: null,
              expiresAt: { gt: new Date() },
            },
            select: { id: true },
          }),
        );
        if (!session) throw new Error('Session revoked');
      }
      this.states.set(socket, { auth, alive: true });
      this.add(socket, `user:${auth.userId}`);
      if (auth.sessionId) {
        let sessions = this.bySession.get(auth.sessionId);
        if (!sessions) {
          sessions = new Set();
          this.bySession.set(auth.sessionId, sessions);
        }
        sessions.add(socket);
      }
      onSuccess();
      socket.send(
        JSON.stringify({
          type: 'auth:ok',
          data: { userId: auth.userId, schoolId: auth.schoolId ?? null },
          createdAt: new Date().toISOString(),
        }),
      );
    } catch {
      socket.close(4001, 'Unauthorized');
    }
  }

  private add(socket: WebSocket, room: string) {
    let sockets = this.byUser.get(room);
    if (!sockets) {
      sockets = new Set();
      this.byUser.set(room, sockets);
    }
    sockets.add(socket);
  }

  private forget(socket: WebSocket) {
    const state = this.states.get(socket);
    if (!state) return;
    const userRoom = this.byUser.get(`user:${state.auth.userId}`);
    userRoom?.delete(socket);
    if (userRoom?.size === 0) this.byUser.delete(`user:${state.auth.userId}`);
    if (state.auth.sessionId) {
      const sessionRoom = this.bySession.get(state.auth.sessionId);
      sessionRoom?.delete(socket);
      if (sessionRoom?.size === 0) this.bySession.delete(state.auth.sessionId);
    }
    this.states.delete(socket);
  }

  private ping() {
    for (const socket of this.wss.clients) {
      const state = this.states.get(socket);
      if (!state) continue;
      if (!state.alive) {
        socket.terminate();
        continue;
      }
      state.alive = false;
      socket.ping();
    }
  }
}

export const realtime = new RealtimeHub();
