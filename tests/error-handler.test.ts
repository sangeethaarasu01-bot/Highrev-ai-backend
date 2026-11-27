import { describe, expect, it } from "vitest";
import express from "express";
import request from "supertest";
import {
  AppError,
  createErrorHandler,
} from "../src/middleware/error-handler.js";
import { createLogger } from "../src/utils/logger.js";
import { createTestApp } from "./helpers.js";

describe("centralized error handling", () => {
  it("handles operational AppError responses", async () => {
    const logger = createLogger("silent");
    const app = express();
    app.get("/fail", () => {
      throw new AppError("Invalid input", 400);
    });
    app.use(
      createErrorHandler({ logger, isProduction: true }),
    );

    const response = await request(app).get("/fail");
    expect(response.status).toBe(400);
    expect(response.body).toEqual({
      success: false,
      message: "Invalid input",
      errors: [],
    });
  });

  it("hides internal error details in production", async () => {
    const logger = createLogger("silent");
    const app = express();
    app.get("/boom", () => {
      throw new Error("sensitive database detail");
    });
    app.use(
      createErrorHandler({ logger, isProduction: true }),
    );

    const response = await request(app).get("/boom");
    expect(response.status).toBe(500);
    expect(response.body.message).toBe("Internal server error");
    expect(response.body.message).not.toContain("sensitive");
  });

  it("returns 400 for invalid JSON payloads", async () => {
    const app = createTestApp(() => "connected");
    const response = await request(app)
      .post("/api/does-not-exist")
      .set("Content-Type", "application/json")
      .send("{ invalid-json");

    expect(response.status).toBe(400);
    expect(response.body).toEqual({
      success: false,
      message: "Invalid JSON in request body",
      errors: [],
    });
  });
});