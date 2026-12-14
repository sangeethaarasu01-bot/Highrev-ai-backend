import { z } from "zod";

export const registerSchema = z.object({
  fullName: z.string().trim().min(2, "Full name is required").max(120),
  email: z.string().trim().email("A valid email is required").max(320),
  password: z
    .string()
    .min(8, "Password must be at least 8 characters")
    .max(128, "Password is too long"),
  next: z.string().max(2048).optional(),
});

export const loginSchema = z.object({
  email: z.string().trim().email("A valid email is required").max(320),
  password: z.string().min(1, "Password is required").max(128),
});

export type RegisterInput = z.infer<typeof registerSchema>;
export type LoginInput = z.infer<typeof loginSchema>;

export const googleAuthStartQuerySchema = z.object({
  returnTo: z.string().max(512).optional(),
});

export const googleAuthCallbackQuerySchema = z.object({
  code: z.string().min(1).optional(),
  state: z.string().min(1).optional(),
  error: z.string().min(1).optional(),
  error_description: z.string().optional(),
});

export type GoogleAuthStartQuery = z.infer<typeof googleAuthStartQuerySchema>;
export type GoogleAuthCallbackQuery = z.infer<typeof googleAuthCallbackQuerySchema>;

export const forgotPasswordSchema = z.object({
  email: z.string().trim().email("A valid email is required").max(320),
});

export const resetPasswordSchema = z.object({
  token: z.string().trim().min(16, "Reset token is required"),
  password: z
    .string()
    .min(8, "Password must be at least 8 characters")
    .max(128, "Password is too long"),
});

export const verifyEmailSchema = z.object({
  token: z.string().trim().min(16, "Verification token is required"),
});

export const resendVerificationSchema = z.object({
  next: z.string().max(2048).optional(),
});

export const updateProfileSchema = z.object({
  fullName: z.string().trim().min(2, "Full name is required").max(120).optional(),
});

export const changeEmailSchema = z.object({
  email: z.string().trim().email("A valid email is required").max(320),
});

export const changePasswordSchema = z.object({
  currentPassword: z.string().min(1, "Current password is required").max(128),
  newPassword: z
    .string()
    .min(8, "Password must be at least 8 characters")
    .max(128, "Password is too long"),
});