import pino from "pino";

const redactPaths = [
  "req.headers.authorization",
  "req.headers.cookie",
  "req.headers['x-api-key']",
  "password",
  "token",
  "accessToken",
  "refreshToken",
  "MONGODB_URI",
];

export function createLogger(logLevel: string) {
  return pino({
    level: logLevel,
    redact: {
      paths: redactPaths,
      censor: "[Redacted]",
    },
  });
}