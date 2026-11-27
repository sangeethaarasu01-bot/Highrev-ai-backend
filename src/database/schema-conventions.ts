import type { SchemaOptions } from "mongoose";

export const DEFAULT_SCHEMA_OPTIONS: SchemaOptions = {
  timestamps: true,
  strict: true,
  minimize: false,
  toJSON: {
  virtuals: true,
    transform: (_doc, ret: Record<string, unknown>) => {
      if (ret._id && typeof ret._id === "object" && "toString" in ret._id) {
        ret.id = (ret._id as { toString(): string }).toString();
      }
      delete ret.__v;
      return ret;
    },
  },
  toObject: {
    virtuals: true,
  },
};