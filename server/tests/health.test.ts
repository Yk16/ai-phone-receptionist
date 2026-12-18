import request from "supertest";
import { describe, expect, it } from "vitest";
import { app } from "../src/app.js";

describe("GET /api/health", () => {
  it("returns the public success envelope", async () => {
    const response = await request(app).get("/api/health").expect(200);

    expect(response.body).toMatchObject({
      success: true,
      message: "AI Receptionist API is running",
    });

    expect(response.body.data).toMatchObject({
      status: "ok",
      service: "AI Receptionist API",
      environment: "test",
    });

    expect(typeof response.body.data.uptimeSeconds).toBe("number");
    expect(typeof response.body.data.timestamp).toBe("string");
  });

  it("returns a request id header for tracing", async () => {
    const response = await request(app).get("/api/health").expect(200);

    expect(response.headers["x-request-id"]).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
    );
  });

  it("echoes a client-provided request id", async () => {
    const response = await request(app)
      .get("/api/health")
      .set("X-Request-Id", "test-request-id")
      .expect(200);

    expect(response.headers["x-request-id"]).toBe("test-request-id");
  });

  it("sets baseline security headers", async () => {
    const response = await request(app).get("/api/health").expect(200);

    expect(response.headers["x-content-type-options"]).toBe("nosniff");
    expect(response.headers["x-powered-by"]).toBeUndefined();
  });
});

describe("CORS", () => {
  it("allows the configured frontend origin", async () => {
    const response = await request(app)
      .get("/api/health")
      .set("Origin", "http://localhost:3000")
      .expect(200);

    expect(response.headers["access-control-allow-origin"]).toBe(
      "http://localhost:3000",
    );
  });

  it("does not grant CORS access to unknown origins", async () => {
    const response = await request(app)
      .get("/api/health")
      .set("Origin", "http://evil.example")
      .expect(200);

    expect(response.headers["access-control-allow-origin"]).toBeUndefined();
  });
});

describe("unknown routes", () => {
  it("returns a structured 404 response", async () => {
    const response = await request(app).get("/api/does-not-exist").expect(404);

    expect(response.body).toMatchObject({
      success: false,
      message: "Route GET /api/does-not-exist not found",
      error: { code: "NOT_FOUND" },
    });

    expect(response.body.requestId).toBeTruthy();
  });
});

describe("malformed request bodies", () => {
  it("returns 400 for invalid JSON", async () => {
    const response = await request(app)
      .post("/api/unknown")
      .set("Content-Type", "application/json")
      .send('{"broken": ')
      .expect(400);

    expect(response.body).toMatchObject({
      success: false,
      message: "Malformed JSON in request body",
      error: { code: "INVALID_JSON" },
    });
  });
});
