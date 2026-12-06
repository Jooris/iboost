import { z } from 'zod';

export const signInSchema = z.object({
  email: z.string().trim().max(320),
  password: z.string().max(4096),
});
export type SignIn = z.infer<typeof signInSchema>;

export const forgotPasswordSchema = z.object({ email: z.string().trim().max(320) });
export type ForgotPassword = z.infer<typeof forgotPasswordSchema>;

/** Rules apply when a password is set, never at sign-in, so older passwords keep working. */
export const newPasswordSchema = z.string().min(10, 'At least 10 characters').max(1024);

export const setPasswordSchema = z.object({
  token: z.string().min(1).max(200),
  password: newPasswordSchema,
});
export type SetPassword = z.infer<typeof setPasswordSchema>;
