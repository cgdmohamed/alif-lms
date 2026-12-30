import { z } from 'zod';

/** National mobile format per dial code. Keep in step with the web `PhoneField`. */
const PHONE_RULES: Record<string, RegExp> = {
  '+966': /^5\d{8}$/,
  '+971': /^5\d{8}$/,
  '+965': /^[4569]\d{7}$/,
  '+974': /^[3567]\d{7}$/,
  '+973': /^[36]\d{7}$/,
  '+968': /^[79]\d{7}$/,
  '+962': /^7\d{8}$/,
  '+20': /^1\d{9}$/,
};

/** International format, stored without spaces or dashes. */
export const customerPhone = z
  .string()
  .max(30)
  .transform((value) => value.replace(/[\s-]/g, ''))
  .refine(
    (value) => Object.entries(PHONE_RULES).some(([dial, rule]) => value.startsWith(dial) && rule.test(value.slice(dial.length))),
    { message: 'رقم الجوال غير صحيح لرمز الدولة' },
  );

export const customerSignupSchema = z.object({
  email: z.string().email(),
  password: z.string().min(8).max(72),
  name: z.string().min(2).max(120),
  phone: z.string().max(30).optional(),
  /** Must match the current POLICY_VERSION (consent captured at signup). */
  policyVersion: z.string().min(1),
});

export const customerLoginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

export const customerRefreshSchema = z.object({ refreshToken: z.string().min(1) });

export const verifyEmailSchema = z.object({ token: z.string().min(16) });

export const forgotPasswordSchema = z.object({ email: z.string().email() });

export const resetPasswordSchema = z.object({
  token: z.string().min(16),
  newPassword: z.string().min(8).max(72),
});

export const createLearnerProfileSchema = z.object({
  name: z.string().min(2).max(80),
  grade: z.string().max(50).optional(),
});

export const updateLearnerProfileSchema = z
  .object({
    name: z.string().min(2).max(80).optional(),
    grade: z.string().max(50).optional(),
  })
  .refine((value) => value.name !== undefined || value.grade !== undefined, {
    message: 'لا يوجد تغيير',
  });

export const updateAccountSchema = z
  .object({
    name: z.string().trim().min(2).max(100).optional(),
    phone: customerPhone.optional(),
  })
  .refine((value) => value.name !== undefined || value.phone !== undefined);

export const changePasswordSchema = z.object({
  currentPassword: z.string().min(1).max(72),
  newPassword: z.string().min(8).max(72),
});

export const requestEmailChangeSchema = z.object({
  newEmail: z.string().trim().email(),
  password: z.string().min(1).max(72),
});

export const confirmEmailChangeSchema = z.object({ token: z.string().min(16) });

export const selectLearnerProfileSchema = z.object({ learnerProfileId: z.string().uuid() });

export type CustomerSignupInput = z.infer<typeof customerSignupSchema>;
export type CustomerLoginInput = z.infer<typeof customerLoginSchema>;
export type CustomerRefreshInput = z.infer<typeof customerRefreshSchema>;
export type VerifyEmailInput = z.infer<typeof verifyEmailSchema>;
export type ForgotPasswordInput = z.infer<typeof forgotPasswordSchema>;
export type ResetPasswordInput = z.infer<typeof resetPasswordSchema>;
export type CreateLearnerProfileInput = z.infer<typeof createLearnerProfileSchema>;
export type UpdateLearnerProfileInput = z.infer<typeof updateLearnerProfileSchema>;
export type UpdateAccountInput = z.infer<typeof updateAccountSchema>;
export type ChangePasswordInput = z.infer<typeof changePasswordSchema>;
export type RequestEmailChangeInput = z.infer<typeof requestEmailChangeSchema>;
export type SelectLearnerProfileInput = z.infer<typeof selectLearnerProfileSchema>;
