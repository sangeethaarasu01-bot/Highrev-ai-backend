import type { FilterQuery, Types } from "mongoose";

export type TenantScopedFilter<T> = FilterQuery<T> & {
  workspaceId: Types.ObjectId | string;
};

export function buildWorkspaceScopedFilter<T>(
  workspaceId: string,
  additional: FilterQuery<T> = {},
): TenantScopedFilter<T> {
  return {
    ...additional,
    workspaceId,
  };
}