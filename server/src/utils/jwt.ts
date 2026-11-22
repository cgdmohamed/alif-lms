import { createHash, randomUUID } from 'node:crypto';
import jwt from 'jsonwebtoken';
import { env } from '../env.js';
import type { AccessTokenPayload, AuthContext } from '../types/auth.js';

const accessTtl = env.ACCESS_TOKEN_TTL as jwt.SignOptions['expiresIn'];
const refreshTtl = env.REFRESH_TOKEN_TTL as jwt.SignOptions['expiresIn'];

export function signAccessToken(auth: AuthContext): string {
  const payload: AccessTokenPayload = { ...auth, type: 'access' };
  return jwt.sign(payload, env.JWT_ACCESS_SECRET, { expiresIn: accessTtl });
}

export function verifyAccessToken(token: string): AccessTokenPayload {
  const decoded = jwt.verify(token, env.JWT_ACCESS_SECRET);
  if (!decoded || typeof decoded === 'string' || decoded.type !== 'access') {
    throw new Error('Invalid access token');
  }
  return decoded as AccessTokenPayload;
}

export function signRefreshToken(userId: string): string {
  // jti keeps concurrent logins unique; tokenHash is a unique column.
  return jwt.sign({ userId, type: 'refresh', jti: randomUUID() }, env.JWT_REFRESH_SECRET, {
    expiresIn: refreshTtl,
  });
}

export function verifyRefreshToken(token: string): { userId: string } {
  const decoded = jwt.verify(token, env.JWT_REFRESH_SECRET);
  if (!decoded || typeof decoded === 'string' || decoded.type !== 'refresh' || !decoded.userId) {
    throw new Error('Invalid refresh token');
  }
  return { userId: String(decoded.userId) };
}

export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

export function tokenExpiry(token: string): Date {
  const decoded = jwt.decode(token);
  if (!decoded || typeof decoded === 'string' || !decoded.exp) {
    throw new Error('Token has no expiry');
  }
  return new Date(decoded.exp * 1000);
}
