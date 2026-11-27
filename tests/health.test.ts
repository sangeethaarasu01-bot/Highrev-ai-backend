import { describe, expect, it } from "vitest";
import request from "supertest";
import { createTestApp } from "./helpers.js";

describe("GET /api/health", () => {
  it("returns healthy when database is connected", async () => {
    const app = createTestApp(() => "connected");
    const response = await request(app).get("/api/health");

    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({
      success: true,
      service: "highrev-backend",
      status: "healthy",
      database: "connected",
    });
    expect(typeof response.body.timestamp).toBe("string");
    expect(response.body).not.toHaveProperty("MONGODB_URI");
  });

  it("returns unhealthy when database is disconnected", async () => {
    const app = createTestApp(() => "disconnected");
    const response = await request(app).get("/api/health");

    expect(response.status).toBe(503);
    expect(response.body).toMatchObject({
      success: false,
      service: "highrev-backend",
      status: "unhealthy",
      database: "disconnected",
    });
  });

  it("returns 404 for unknown API routes", async () => {
    const app = createTestApp(() => "connected");
    const response = await request(app).get("/api/unknown-route");

    expect(response.status).toBe(404);
    expect(response.body).toEqual({
      success: false,
      message: "Resource not found",
      errors: [],
    });
  });
});