import { ApiError } from './client';

export type UserFacingError = {
  /** Short, actionable Arabic copy shown in the primary banner. */
  message: string;
  /** Raw server/detail text, only exposed behind «تفاصيل تقنية». */
  technical?: string;
  retryable: boolean;
};

const byCode: Record<string, string> = {
  NETWORK: 'تعذّر الاتصال بالإنترنت. تحقق من الشبكة ثم أعد المحاولة.',
  UNAUTHORIZED: 'انتهت جلستك. سجّل الدخول من جديد.',
  FORBIDDEN: 'لا تملك صلاحية هذا الإجراء.',
  NOT_FOUND: 'لم يتم العثور على المطلوب. قد يكون حُذف.',
  CONFLICT: 'تعذّر إكمال الطلب لتعارض في البيانات.',
  INTERNAL_ERROR: 'حدث خطأ مؤقت في الخدمة. حاول مرة أخرى.',
  BAD_REQUEST: 'البيانات المُدخلة غير صحيحة. راجعها ثم أعد المحاولة.',
  AGORA_RECORDING_UNAVAILABLE: 'التسجيل غير متاح حالياً. تواصل مع مسؤول المنصة.',
  AGORA_RECORDING_ERROR: 'التسجيل غير متاح حالياً. تواصل مع مسؤول المنصة.',
};

/**
 * Never render a raw backend string as the main message. Known codes get short
 * Arabic guidance; the original text stays available as collapsed detail.
 */
export function describeError(error: unknown, fallback = 'تعذّر إكمال الطلب. حاول مرة أخرى.'): UserFacingError {
  if (error instanceof ApiError) {
    const guessed =
      byCode[error.code] ??
      (error.status === 0
        ? byCode.NETWORK
        : error.status === 401
          ? byCode.UNAUTHORIZED
          : error.status === 403
            ? byCode.FORBIDDEN
            : error.status === 404
              ? byCode.NOT_FOUND
              : error.status >= 500
                ? byCode.INTERNAL_ERROR
                : undefined);
    return {
      message: guessed ?? fallback,
      technical: error.message,
      retryable: error.status === 0 || error.status >= 500 || error.status === 409,
    };
  }
  return {
    message: fallback,
    technical: error instanceof Error ? error.message : undefined,
    retryable: true,
  };
}
