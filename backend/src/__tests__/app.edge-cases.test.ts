import { describe, it, expect, vi, afterEach } from "vitest";
import request from "supertest";
import app from "../app.js";
import { GeminiLlmAdapter } from "../modules/ai/ai.service.js";

describe("Express Edge-Case Hardening (Malformed JSON, 413 Payload, JSON 404, AI Flag Sync)", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("returns 400 INVALID_JSON instead of 500 on malformed JSON body", async () => {
    const res = await request(app)
      .post("/api/auth/login")
      .set("Content-Type", "application/json")
      .send('{"email": "broken@sikka.io", ');

    expect(res.status).toBe(400);
    expect(res.body).toEqual({
      success: false,
      code: "INVALID_JSON",
      message: "Malformed JSON request body",
    });
  });

  it("returns 413 PAYLOAD_TOO_LARGE instead of 500 when body exceeds 256KB", async () => {
    const huge = JSON.stringify({ pad: "x".repeat(300 * 1024) });
    const res = await request(app)
      .post("/api/auth/login")
      .set("Content-Type", "application/json")
      .send(huge);

    expect(res.status).toBe(413);
    expect(res.body.code).toBe("PAYLOAD_TOO_LARGE");
  });

  it("returns structured JSON 404 ROUTE_NOT_FOUND for unknown /api/* paths", async () => {
    const res = await request(app).get("/api/does-not-exist");
    expect(res.status).toBe(404);
    expect(res.headers["content-type"]).toContain("application/json");
    expect(res.body).toMatchObject({
      success: false,
      code: "ROUTE_NOT_FOUND",
    });
  });

  it("keeps GeminiLlmAdapter disabled unless ENABLE_AI_FEATURES is explicitly 'true'", () => {
    vi.stubEnv("GEMINI_API_KEY", "present-key");
    vi.stubEnv("ENABLE_AI_FEATURES", "false");
    const adapter = new GeminiLlmAdapter();
    expect(adapter.isConfigured()).toBe(false);

    vi.stubEnv("ENABLE_AI_FEATURES", "true");
    expect(adapter.isConfigured()).toBe(true);
  });
});
