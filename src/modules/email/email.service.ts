import type { Env } from "../../config/env.js";
import type { Logger } from "pino";
import { AppError } from "../../middleware/error-handler.js";
import type { SendEmailInput } from "./email.types.js";
import {
  buildWorkspaceInvitationEmail,
  formatInvitationRoleLabel,
} from "./workspace-invitation-email.js";

export type EmailServiceDeps = {
  env: Env;
  logger?: Logger;
};

export function createEmailService(deps: EmailServiceDeps) {
  const { env, logger } = deps;

  async function sendEmail(input: SendEmailInput): Promise<void> {
    if (env.EMAIL_PROVIDER === "console") {
      logger?.info(
        {
          email: {
            to: input.to,
            subject: input.subject,
            textPreview: input.text?.slice(0, 200),
          },
        },
        "Email (console provider)",
      );
      return;
    }

    if (env.EMAIL_PROVIDER === "resend") {
      const response = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${env.RESEND_API_KEY}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          from: env.EMAIL_FROM,
          to: [input.to],
          subject: input.subject,
          html: input.html,
          text: input.text,
        }),
      });

      const payload = (await response.json().catch(() => ({}))) as {
        message?: string;
        name?: string;
      };

      if (!response.ok) {
        logger?.error({ payload, status: response.status }, "Resend email failed");
        throw new AppError(
          payload.message ?? "Failed to send invitation email",
          502,
        );
      }
      return;
    }

    throw new AppError("Unsupported email provider", 500);
  }

  async function sendWorkspaceInvitationEmail(input: {
    to: string;
    workspaceName: string;
    inviterName: string;
    role: string;
    acceptUrl: string;
    expiresAt: Date;
  }): Promise<void> {
    const roleLabel = formatInvitationRoleLabel(input.role);
    const { subject, html, text } = buildWorkspaceInvitationEmail({
      ...input,
      roleLabel,
    });
    await sendEmail({ to: input.to, subject, html, text });
  }

  async function sendPasswordResetEmail(input: {
    to: string;
    resetUrl: string;
  }): Promise<void> {
    const subject = "Reset your TekziIQ password";
    const text = [
      "We received a request to reset your password.",
      "",
      `Reset your password: ${input.resetUrl}`,
      "",
      "If you did not request this, you can ignore this email.",
    ].join("\n");

    const html = `
      <p>We received a request to reset your password.</p>
      <p><a href="${escapeHtml(input.resetUrl)}">Reset your password</a></p>
      <p style="color:#555;font-size:14px;">If you did not request this, you can ignore this email.</p>
    `.trim();

    await sendEmail({ to: input.to, subject, html, text });
  }

  async function sendEmailVerification(input: {
    to: string;
    fullName: string;
    verifyUrl: string;
  }): Promise<void> {
    const subject = "Verify your TekziIQ email address";
    const text = [
      `Hi ${input.fullName},`,
      "",
      `Verify your email: ${input.verifyUrl}`,
    ].join("\n");

    const html = `
      <p>Hi ${escapeHtml(input.fullName)},</p>
      <p><a href="${escapeHtml(input.verifyUrl)}">Verify your email address</a></p>
    `.trim();

    await sendEmail({ to: input.to, subject, html, text });
  }

  return {
    sendEmail,
    sendWorkspaceInvitationEmail,
    sendPasswordResetEmail,
    sendEmailVerification,
  };
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export type EmailService = ReturnType<typeof createEmailService>;