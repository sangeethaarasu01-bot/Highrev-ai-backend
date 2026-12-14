# Backend integration tests

## MongoDB

Integration tests use `tests/db.ts`:

1. **Recommended (fast):** Run MongoDB as a single-node replica set and set:

   ```bash
   set TEST_MONGODB_URI=mongodb://127.0.0.1:27017/highrev_test?replicaSet=rs0
   npm test
   ```

2. **Default:** `mongodb-memory-server` downloads a MongoDB binary on first run (large download). Vitest `hookTimeout` is raised to allow the first download to finish.

3. **System binary:** If `mongod` is on your `PATH`, set `MONGOMS_SYSTEM_BINARY=true` before running tests.

Vitest runs with `maxWorkers: 1` to avoid spawning multiple `mongod` processes on Windows.