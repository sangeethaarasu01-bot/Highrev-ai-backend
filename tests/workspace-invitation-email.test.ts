import { describe, expect, it } from "vitest";
import { buildWorkspaceInvitationEmail } from "../src/modules/email/workspace-invitation-email.js";

describe("workspace invitation email template", () => {
  it("renders dynamic workspace, inviter, recipient, role, and accept URL", () => {
    const expiresAt = new Date("2026-12-18T12:00:00.000Z");
    const { subject, html, text } = buildWorkspaceInvitationEmail({
      to: "baba@yopmail.com",
      workspaceName: "Acme RevOps",
      inviterName: "John Smith",
      role: "member",
      roleLabel: "Member",
      acceptUrl:
        "http://localhost:3000/invite/setup?token=abc123def456ghi789",
      expiresAt,
    });

    expect(subject).toBe("You're invited to join Acme RevOps on TekziIQ");
    expect(text).toContain("John Smith");
    expect(text).toContain("Acme RevOps");
    expect(text).toContain("Member");
    expect(text).toContain("baba@yopmail.com");
    expect(text).toContain(
      "http://localhost:3000/invite/setup?token=abc123def456ghi789",
    );
    expect(html).toContain("Accept Invitation");
    expect(html).toContain("Acme RevOps");
    expect(html).not.toContain("join John on");
  });
});