import type { Response } from "express";

export type ApiErrorItem = {
  field?: string;
  message: string;
};

export function sendSuccess<T>(
  res: Response,
  data: T,
  options?: { message?: string; status?: number },
): void {
  res.status(options?.status ?? 200).json({
    success: true,
    message: options?.message ?? "Operation completed successfully",
    data,
  });
}

export function sendFailure(
  res: Response,
  message: string,
  options?: { status?: number; errors?: ApiErrorItem[] },
): void {
  res.status(options?.status ?? 400).json({
    success: false,
    message,
    errors: options?.errors ?? [],
  });
}