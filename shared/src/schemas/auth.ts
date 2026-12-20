import { z } from 'zod';
import { LIMITS } from '../limits';

export const passwordSchema = z
  .string()
  .min(LIMITS.passwordMin, `Use at least ${LIMITS.passwordMin} characters`)
  .refine((value) => new TextEncoder().encode(value).length <= LIMITS.passwordMaxBytes, {
    message: 'That password is too long',
  })
  .regex(/\p{L}/u, 'Include at least one letter')
  .regex(/\d/, 'Include at least one number');

const usernameSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(LIMITS.usernameMin, `Use at least ${LIMITS.usernameMin} characters`)
  .max(LIMITS.usernameMax, `Use at most ${LIMITS.usernameMax} characters`)
  .regex(/^[a-z0-9_]+$/, 'Use only letters, numbers and underscores');

const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .max(254, 'That email address is too long')
  .pipe(z.email('Enter a valid email address'));

const displayNameSchema = z
  .string()
  .trim()
  .min(1, 'Enter a display name')
  .max(LIMITS.displayNameMax, `Use at most ${LIMITS.displayNameMax} characters`);

/** For passwords that are only compared, so the rules for new passwords do not apply. */
const existingPasswordSchema = z.string().min(1, 'Enter your password').max(1000);

export const registerSchema = z.object({
  username: usernameSchema,
  email: emailSchema,
  displayName: displayNameSchema,
  password: passwordSchema,
});
export type RegisterInput = z.output<typeof registerSchema>;

export const loginSchema = z.object({
  identifier: z.string().trim().toLowerCase().min(1, 'Enter your email or username').max(254),
  password: existingPasswordSchema,
});
export type LoginInput = z.output<typeof loginSchema>;

export const forgotPasswordSchema = z.object({ email: emailSchema });
export type ForgotPasswordInput = z.output<typeof forgotPasswordSchema>;

export const resetPasswordSchema = z.object({ password: passwordSchema });
export type ResetPasswordInput = z.output<typeof resetPasswordSchema>;

export const changePasswordSchema = z.object({
  currentPassword: existingPasswordSchema,
  newPassword: passwordSchema,
});
export type ChangePasswordInput = z.output<typeof changePasswordSchema>;

export const updateProfileSchema = z.object({
  displayName: displayNameSchema.optional(),
  bio: z.string().trim().max(LIMITS.bioMax, `Use at most ${LIMITS.bioMax} characters`).optional(),
});
export type UpdateProfileInput = z.output<typeof updateProfileSchema>;

export const deleteAccountSchema = z.object({ password: existingPasswordSchema });
export type DeleteAccountInput = z.output<typeof deleteAccountSchema>;
