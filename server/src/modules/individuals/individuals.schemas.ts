import { z } from 'zod';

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

export const selectLearnerProfileSchema = z.object({ learnerProfileId: z.string().uuid() });

export type CustomerSignupInput = z.infer<typeof customerSignupSchema>;
export type CustomerLoginInput = z.infer<typeof customerLoginSchema>;
export type CustomerRefreshInput = z.infer<typeof customerRefreshSchema>;
export type VerifyEmailInput = z.infer<typeof verifyEmailSchema>;
export type ForgotPasswordInput = z.infer<typeof forgotPasswordSchema>;
export type ResetPasswordInput = z.infer<typeof resetPasswordSchema>;
export type CreateLearnerProfileInput = z.infer<typeof createLearnerProfileSchema>;
export type UpdateLearnerProfileInput = z.infer<typeof updateLearnerProfileSchema>;
export type SelectLearnerProfileInput = z.infer<typeof selectLearnerProfileSchema>;
