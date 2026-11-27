import type { Types } from "mongoose";

export type ObjectIdString = string;

export type Timestamps = {
  createdAt: Date;
  updatedAt: Date;
};

export type ActorTracked = {
  createdBy?: Types.ObjectId;
  updatedBy?: Types.ObjectId;
};

export type TenantOwned = {
  workspaceId: Types.ObjectId;
};

export type SoftDeletable = {
  deletedAt?: Date | null;
  isDeleted?: boolean;
};

export function toObjectIdString(value: Types.ObjectId | string): ObjectIdString {
  return typeof value === "string" ? value : value.toString();
}