import type { Request } from 'express';
import rateLimit from 'express-rate-limit';
import { verifyAccessToken, verifyCustomerAccessToken } from '../utils/jwt.js';

/** Per signed-in account. */
const SIGNED_IN_LIMIT = 120;
/** Per address for everyone else: a whole class signs in from one school network. */
const ANONYMOUS_LIMIT = 300;

/** The account behind a genuine token. Forged or expired tokens count against the address. */
function accountKey(req: Request): string | null {
  const header = req.headers.authorization;
  if (!header?.startsWith('Bearer ')) return null;
  const token = header.slice('Bearer '.length);
  try {
    return `user:${verifyAccessToken(token).userId}`;
  } catch {
    try {
      return `customer:${verifyCustomerAccessToken(token).customerId}`;
    } catch {
      return null;
    }
  }
}

export function apiRateLimit() {
  return rateLimit({
    windowMs: 60_000,
    limit: (req) => (accountKey(req) ? SIGNED_IN_LIMIT : ANONYMOUS_LIMIT),
    keyGenerator: (req) => accountKey(req) ?? req.ip ?? 'unknown',
    standardHeaders: 'draft-7',
    legacyHeaders: false,
  });
}
