export const PROJECT_NAME_MAX_LENGTH = 150;
export const PROJECT_PROMPT_MAX_LENGTH = 8_000;
export const PROJECT_ORIGINAL_FILENAME_MAX_LENGTH = 255;

export const DEFAULT_PROJECT_MAX_FILE_BYTES = 10 * 1024 * 1024;
export const DEFAULT_PROJECT_MAX_DOCUMENTS = 10;

export const PROJECT_ALLOWED_EXTENSIONS = [".pdf", ".doc", ".docx", ".txt"] as const;

export type ProjectAllowedExtension = (typeof PROJECT_ALLOWED_EXTENSIONS)[number];

export const PROJECT_ALLOWED_MIME_TYPES = [
  "application/pdf",
  "application/msword",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/zip",
  "application/octet-stream",
  "text/plain",
] as const;

export const PROJECT_MIME_TYPES_BY_EXTENSION: Record<
  ProjectAllowedExtension,
  readonly string[]
> = {
  ".pdf": ["application/pdf", "application/octet-stream"],
  ".doc": ["application/msword", "application/octet-stream"],
  ".docx": [
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    "application/zip",
    "application/octet-stream",
  ],
  ".txt": ["text/plain", "application/octet-stream"],
};

export const PROJECT_STATUSES = ["active", "archived"] as const;
export type ProjectStatus = (typeof PROJECT_STATUSES)[number];
