export type AuditAction =
  | "create"
  | "update"
  | "delete"
  | "access"
  | "login"
  | "logout"
  | string;

export type AuditRecordInput = {
  actorId: string;
  workspaceId?: string;
  action: AuditAction;
  resourceType: string;
  resourceId: string;
  metadata?: Record<string, unknown>;
  timestamp?: Date;
};

export type SafeAuditRecord = {
  actorId: string;
  workspaceId?: string;
  action: AuditAction;
  resourceType: string;
  resourceId: string;
  metadata: Record<string, unknown>;
  timestamp: string;
};