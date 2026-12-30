process.env.NODE_ENV = "test";
process.env.PORT = "5000";
// Default URI is overwritten by tests/db.ts (memory server or TEST_MONGODB_URI).
process.env.MONGODB_URI = "mongodb://127.0.0.1:27017/highrev-test";
// Optional: point at a local replica set to skip mongodb-memory-server download, e.g.
// TEST_MONGODB_URI=mongodb://127.0.0.1:27017/highrev_test?replicaSet=rs0
process.env.FRONTEND_URL = "http://localhost:3000";
process.env.LOG_LEVEL = "silent";
process.env.SESSION_COOKIE_NAME = "highrev_session";
process.env.SESSION_TTL_SECONDS = "604800";
process.env.RATE_LIMIT_WINDOW_MS = "900000";
process.env.RATE_LIMIT_REGISTER_MAX = "5";
process.env.RATE_LIMIT_LOGIN_MAX = "10";
process.env.MONGODB_MAX_POOL_SIZE = "20";
process.env.MONGODB_MIN_POOL_SIZE = "0";
process.env.MONGODB_SERVER_SELECTION_TIMEOUT_MS = "10000";
process.env.MONGODB_SOCKET_TIMEOUT_MS = "45000";
process.env.DATABASE_AUTO_INDEX = "false";
process.env.SALESFORCE_CLIENT_ID = "test-salesforce-client-id";
process.env.SALESFORCE_CLIENT_SECRET = "test-salesforce-client-secret";
process.env.SALESFORCE_OAUTH_CALLBACK_URL = "http://localhost:5000/api/salesforce/callback";
process.env.SALESFORCE_TOKEN_ENCRYPTION_KEY = Buffer.alloc(32, 9).toString("base64");
process.env.RATE_LIMIT_SALESFORCE_CONNECT_MAX = "100";
process.env.SALESFORCE_METADATA_CONCURRENCY = "3";
process.env.SALESFORCE_METADATA_MAX_RETRIES = "4";
process.env.SALESFORCE_METADATA_READ_BATCH_SIZE = "10";
process.env.RATE_LIMIT_SALESFORCE_METADATA_EXTRACT_MAX = "100";
process.env.SALESFORCE_APEX_MAX_SOURCE_BYTES = "1048576";
process.env.SALESFORCE_FLOW_MAX_METADATA_BYTES = "1048576";
process.env.GOOGLE_CLIENT_ID = "test-google-client-id";
process.env.GOOGLE_CLIENT_SECRET = "test-google-client-secret";
process.env.GOOGLE_OAUTH_CALLBACK_URL =
  "http://localhost:5000/api/auth/google/callback";
process.env.EMAIL_PROVIDER = "console";
process.env.AI_PROVIDER = "anthropic";
process.env.ANTHROPIC_API_KEY = "test-anthropic-key";
process.env.ANTHROPIC_MODEL = "claude-sonnet-4-20250514";
process.env.ORGANIZATION_ANALYSIS_TIMEOUT_MS = "5000";
process.env.ORGANIZATION_ANALYSIS_MAX_PROVIDER_RETRIES = "2";
process.env.ORGANIZATION_ANALYSIS_RETRY_BASE_MS = "1";
// Allow first-run MongoDB Memory Server binary download without hook timeouts (see vitest hookTimeout).
process.env.MONGOMS_DOWNLOAD_TIMEOUT = "120000";