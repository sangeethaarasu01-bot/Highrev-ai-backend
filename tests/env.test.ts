import { describe, expect, it } from "vitest";
import { parseEnv } from "../src/config/env.js";

describe("environment validation", () => {
  it("accepts valid configuration", () => {
    const env = parseEnv({
      NODE_ENV: "test",
      PORT: "5000",
      MONGODB_URI: "mongodb://127.0.0.1:27017/highrev-test",
      FRONTEND_URL: "http://localhost:3000",
      LOG_LEVEL: "silent",
      SESSION_COOKIE_NAME: "highrev_session",
      SESSION_TTL_SECONDS: "604800",
      RATE_LIMIT_WINDOW_MS: "900000",
      RATE_LIMIT_REGISTER_MAX: "5",
      RATE_LIMIT_LOGIN_MAX: "10",
      MONGODB_MAX_POOL_SIZE: "20",
      MONGODB_MIN_POOL_SIZE: "0",
      MONGODB_SERVER_SELECTION_TIMEOUT_MS: "10000",
      MONGODB_SOCKET_TIMEOUT_MS: "45000",
      DATABASE_AUTO_INDEX: "false",
      SALESFORCE_CLIENT_ID: "test-salesforce-client-id",
      SALESFORCE_CLIENT_SECRET: "test-salesforce-client-secret",
      SALESFORCE_OAUTH_CALLBACK_URL: "http://localhost:5000/api/salesforce/callback",
      SALESFORCE_TOKEN_ENCRYPTION_KEY: Buffer.alloc(32, 1).toString("base64"),
      SALESFORCE_METADATA_CONCURRENCY: "5",
      SALESFORCE_METADATA_MAX_RETRIES: "4",
      RATE_LIMIT_SALESFORCE_METADATA_EXTRACT_MAX: "10",
      GOOGLE_CLIENT_ID: "test-google-client-id",
      GOOGLE_CLIENT_SECRET: "test-google-client-secret",
    });

    expect(env.PORT).toBe(5000);
    expect(env.FRONTEND_URL).toBe("http://localhost:3000");
  });

  it("rejects invalid configuration with clear errors", () => {
    expect(() =>
      parseEnv({
        NODE_ENV: "development",
        PORT: "not-a-number",
        MONGODB_URI: "",
        FRONTEND_URL: "not-a-url",
        LOG_LEVEL: "info",
      }),
    ).toThrowError(/Invalid environment configuration/);
  });
});