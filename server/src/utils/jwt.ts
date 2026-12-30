import { createHash, randomUUID } from 'node:crypto';
import jwt from 'jsonwebtoken';
import { env } from '../env.js';
import type { AccessTokenPayload, AuthContext } from '../types/auth.js';
import { unauthorized } from './http-error.js';

const accessTtl = env.ACCESS_TOKEN_TTL as jwt.SignOptions['expiresIn'];
const refreshTtl = env.REFRESH_TOKEN_TTL as jwt.SignOptions['expiresIn'];

export function signAccessToken(auth: AuthContext): string {
  const payload: AccessTokenPayload = { ...auth, type: 'access' };
  return jwt.sign(payload, env.JWT_ACCESS_SECRET, { expiresIn: accessTtl });
}

export function verifyAccessToken(token: string): AccessTokenPayload {
  const decoded = jwt.verify(token, env.JWT_ACCESS_SECRET);
  if (
    !decoded ||
    typeof decoded === 'string' ||
    decoded.type !== 'access' ||
    // Buyer tokens live on a separate surface; they must never pass staff auth.
    decoded.scope === 'customer' ||
    !decoded.userId
  ) {
    throw new Error('Invalid access token');
  }
  return decoded as AccessTokenPayload;
}

/** Buyer (customer) sessions: a distinct token surface from staff/students. */
export type CustomerAccessTokenPayload = {
  type: 'access';
  scope: 'customer';
  customerId: string;
  sessionId: string;
};

export function signCustomerAccessToken(customerId: string, sessionId: string): string {
  const payload: CustomerAccessTokenPayload = { type: 'access', scope: 'customer', customerId, sessionId };
  return jwt.sign(payload, env.JWT_ACCESS_SECRET, { expiresIn: accessTtl });
}

export function verifyCustomerAccessToken(token: string): CustomerAccessTokenPayload {
  const decoded = jwt.verify(token, env.JWT_ACCESS_SECRET);
  if (
    !decoded ||
    typeof decoded === 'string' ||
    decoded.type !== 'access' ||
    decoded.scope !== 'customer' ||
    !decoded.customerId ||
    !decoded.sessionId
  ) {
    throw new Error('Invalid customer access token');
  }
  return decoded as CustomerAccessTokenPayload;
}

export function signCustomerRefreshToken(customerId: string): string {
  // jti keeps concurrent logins unique; tokenHash is a unique column.
  return jwt.sign({ customerId, type: 'customer-refresh', jti: randomUUID() }, env.JWT_REFRESH_SECRET, {
    expiresIn: refreshTtl,
  });
}

/**
 * An expired or invalid refresh token is a rejection (401), not a server fault:
 * clients end the session on 401 and keep it on 5xx.
 */
function verifyRefresh(token: string) {
  try {
    return jwt.verify(token, env.JWT_REFRESH_SECRET);
  } catch {
    throw unauthorized('الجلسة منتهية');
  }
}

export function verifyCustomerRefreshToken(token: string): { customerId: string } {
  const decoded = verifyRefresh(token);
  if (!decoded || typeof decoded === 'string' || decoded.type !== 'customer-refresh' || !decoded.customerId) {
    throw unauthorized('الجلسة منتهية');
  }
  return { customerId: String(decoded.customerId) };
}

export function signRefreshToken(userId: string): string {
  // jti keeps concurrent logins unique; tokenHash is a unique column.
  return jwt.sign({ userId, type: 'refresh', jti: randomUUID() }, env.JWT_REFRESH_SECRET, {
    expiresIn: refreshTtl,
  });
}

export function verifyRefreshToken(token: string): { userId: string } {
  const decoded = verifyRefresh(token);
  if (!decoded || typeof decoded === 'string' || decoded.type !== 'refresh' || !decoded.userId) {
    throw unauthorized('الجلسة منتهية');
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
