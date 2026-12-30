import type { AuthContext, CustomerAuthContext } from './auth.js';

declare module 'express-serve-static-core' {
  interface Request {
    auth?: AuthContext;
    /** Buyer session (modules/individuals); never set on staff routes. */
    customer?: CustomerAuthContext;
    requestId?: string;
    /** Exact bytes of the JSON body, needed to verify LiveKit webhook signatures. */
    rawBody?: Buffer;
  }
}

export type { AuthContext, CustomerAuthContext } from './auth.js';
