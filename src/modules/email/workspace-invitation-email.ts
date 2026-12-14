export type WorkspaceInvitationEmailInput = {
  to: string;
  workspaceName: string;
  inviterName: string;
  role: string;
  roleLabel: string;
  acceptUrl: string;
  expiresAt: Date;
};

export function formatInvitationRoleLabel(role: string): string {
  if (role === "admin") {
    return "Admin";
  }
  if (role === "member") {
    return "Member";
  }
  return role.charAt(0).toUpperCase() + role.slice(1);
}

function formatExpiryDate(expiresAt: Date): string {
  return expiresAt.toLocaleString("en-US", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "UTC",
  });
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function buildWorkspaceInvitationEmail(
  input: WorkspaceInvitationEmailInput,
): { subject: string; html: string; text: string } {
  const expiryLabel = formatExpiryDate(input.expiresAt);
  const subject = `You're invited to join ${input.workspaceName} on TekziIQ`;

  const text = [
    `Hi,`,
    ``,
    `${input.inviterName} has invited you to join the ${input.workspaceName} workspace on TekziIQ as a ${input.roleLabel}.`,
    ``,
    `Click below to accept your invitation and get started.`,
    ``,
    `Accept Invitation: ${input.acceptUrl}`,
    ``,
    `This invitation was sent to ${input.to}.`,
    ``,
    `If you don't have a TekziIQ account yet, open the link above to set your password and join this workspace.`,
    ``,
    `If you weren't expecting this invitation, you can safely ignore this email.`,
    ``,
    `Thanks,`,
    `TekziIQ Team`,
  ].join("\n");

  const html = `
<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>${escapeHtml(subject)}</title>
  </head>
  <body style="margin:0;padding:0;background:#f4f4f5;font-family:Segoe UI,Roboto,Helvetica,Arial,sans-serif;color:#18181b;">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#f4f4f5;padding:24px 12px;">
      <tr>
        <td align="center">
          <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px;background:#ffffff;border-radius:12px;border:1px solid #e4e4e7;padding:32px 28px;">
            <tr>
              <td>
                <p style="margin:0 0 16px;font-size:15px;line-height:1.5;">Hi,</p>
                <p style="margin:0 0 20px;font-size:15px;line-height:1.6;">
                  <strong>${escapeHtml(input.inviterName)}</strong> has invited you to join the
                  <strong>${escapeHtml(input.workspaceName)}</strong> workspace on TekziIQ as a
                  <strong>${escapeHtml(input.roleLabel)}</strong>.
                </p>
                <p style="margin:0 0 24px;font-size:15px;line-height:1.6;">
                  Click below to accept your invitation and get started.
                </p>
                <p style="margin:0 0 28px;text-align:center;">
                  <a href="${escapeHtml(input.acceptUrl)}" style="display:inline-block;background:#0d9488;color:#ffffff;text-decoration:none;font-weight:600;font-size:15px;padding:12px 22px;border-radius:8px;">
                    Accept Invitation
                  </a>
                </p>
                <p style="margin:0 0 12px;font-size:13px;line-height:1.6;color:#52525b;">
                  This invitation was sent to <strong>${escapeHtml(input.to)}</strong>.
                </p>
                <p style="margin:0 0 12px;font-size:13px;line-height:1.6;color:#52525b;">
                  If you don't have a TekziIQ account yet, open the link above to set your password and join this workspace.
                </p>
                <p style="margin:0 0 12px;font-size:13px;line-height:1.6;color:#71717a;">
                  Expires <strong>${escapeHtml(expiryLabel)} (UTC)</strong>.
                </p>
                <p style="margin:0;font-size:13px;line-height:1.6;color:#52525b;">
                  If you weren't expecting this invitation, you can safely ignore this email.
                </p>
                <p style="margin:28px 0 0;font-size:13px;line-height:1.6;color:#52525b;">
                  Thanks,<br />
                  TekziIQ Team
                </p>
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`.trim();

  return { subject, html, text };
}