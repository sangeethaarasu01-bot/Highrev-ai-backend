import { z } from "zod";

export const createWorkspaceSchema = z.object({
  name: z.string().trim().min(2, "Workspace name is required").max(120),
  description: z.string().trim().max(500).optional(),
});

export const updateWorkspaceSchema = z
  .object({
    name: z.string().trim().min(2, "Workspace name is required").max(120).optional(),
    description: z.string().trim().max(500).optional(),
  })
  .refine((value) => value.name !== undefined || value.description !== undefined, {
    message: "At least one field must be provided",
  });

export const workspaceIdParamSchema = z.object({
  workspaceId: z.string().min(1),
});

export const createInvitationSchema = z.object({
  email: z.string().trim().email("Enter a valid email"),
  role: z.enum(["admin", "member"]).default("member"),
});

export const invitationTokenSchema = z.object({
  token: z.string().trim().min(16, "Invitation token is required"),
});

export const invitationPreviewQuerySchema = z.object({
  token: z.string().trim().min(16, "Invitation token is required"),
});

export const acceptPendingInvitationSchema = z.object({
  invitationId: z.string().min(1, "Invitation id is required"),
});

export const registerFromInvitationSchema = z
  .object({
    token: z.string().trim().min(16, "Invitation token is required"),
    password: z
      .string()
      .min(8, "Password must be at least 8 characters")
      .max(128, "Password is too long"),
    confirmPassword: z
      .string()
      .min(8, "Confirm password is required")
      .max(128, "Password is too long"),
  })
  .refine((value) => value.password === value.confirmPassword, {
    message: "Passwords do not match",
    path: ["confirmPassword"],
  });

export const invitationIdParamSchema = z.object({
  invitationId: z.string().min(1),
});

export const updateMemberRoleSchema = z.object({
  role: z.enum(["admin", "member"]),
});

export const transferOwnershipSchema = z.object({
  newOwnerUserId: z.string().min(1, "New owner is required"),
});

export const memberUserIdParamSchema = z.object({
  memberUserId: z.string().min(1),
});

export type CreateWorkspaceInput = z.infer<typeof createWorkspaceSchema>;
export type UpdateWorkspaceInput = z.infer<typeof updateWorkspaceSchema>;
export type CreateInvitationInput = z.infer<typeof createInvitationSchema>;
export type InvitationTokenInput = z.infer<typeof invitationTokenSchema>;
export type UpdateMemberRoleInput = z.infer<typeof updateMemberRoleSchema>;