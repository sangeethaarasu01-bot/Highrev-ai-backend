import type { Env } from "../../config/env.js";
import type { Logger } from "pino";
import { AppError } from "../../middleware/error-handler.js";
import type { SendEmailInput } from "./email.types.js";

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
  }): Promise<void> {
    const subject = `You're invited to ${input.workspaceName} on TekziIQ`;
    const text = [
      `${input.inviterName} invited you to join ${input.workspaceName} as ${input.role}.`,
      "",
      `Accept the invitation: ${input.acceptUrl}`,
      "",
      "If you don't have a TekziIQ account yet, register with this email address first, then open the link again.",
    ].join("\n");

    const html = `
      <p>Hi,</p>
      <p><strong>${escapeHtml(input.inviterName)}</strong> invited you to join
        <strong>${escapeHtml(input.workspaceName)}</strong> on TekziIQ as
        <strong>${escapeHtml(input.role)}</strong>.</p>
      <p><a href="${escapeHtml(input.acceptUrl)}">Accept invitation</a></p>
      <p style="color:#555;font-size:14px;">If you don't have an account yet, sign up with
        <strong>${escapeHtml(input.to)}</strong>, then open this link again.</p>
    `.trim();

    await sendEmail({ to: input.to, subject, html, text });
  }

  return {
    sendEmail,
    sendWorkspaceInvitationEmail,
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