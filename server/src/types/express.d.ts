import type { AuthContext } from './auth.js';

declare module 'express-serve-static-core' {
  interface Request {
    auth?: AuthContext;
    requestId?: string;
    /** Exact bytes of the JSON body, needed to verify LiveKit webhook signatures. */
    rawBody?: Buffer;
  }
}

export type { AuthContext } from './auth.js';
