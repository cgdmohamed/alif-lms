export class HttpError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly details?: unknown,
    public readonly headers?: Record<string, string>,
  ) {
    super(message);
  }
}

export const badRequest = (message: string, details?: unknown) =>
  new HttpError(400, 'BAD_REQUEST', message, details);
export const unauthorized = (message = 'غير مصرح') => new HttpError(401, 'UNAUTHORIZED', message);
export const forbidden = (message = 'غير مسموح') => new HttpError(403, 'FORBIDDEN', message);
export const notFound = (message = 'غير موجود') => new HttpError(404, 'NOT_FOUND', message);
export const conflict = (message: string) => new HttpError(409, 'CONFLICT', message);
export const tooManyAttempts = (message: string) => new HttpError(429, 'TOO_MANY_ATTEMPTS', message);
