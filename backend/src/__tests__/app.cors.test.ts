import { describe, it, expect } from "vitest";
import request from "supertest";
import app from "../app.js";

describe("Express CORS Configuration", () => {
  it("allows localhost:3000 with credentials, Authorization, and Idempotency-Key headers", async () => {
    const res = await request(app)
      .options("/api/orders")
      .set("Origin", "http://localhost:3000")
      .set("Access-Control-Request-Method", "POST")
      .set("Access-Control-Request-Headers", "Content-Type, Authorization, Idempotency-Key");

    expect(res.status).toBe(204);
    expect(res.headers["access-control-allow-origin"]).toBe("http://localhost:3000");
    expect(res.headers["access-control-allow-credentials"]).toBe("true");
    expect(res.headers["access-control-allow-headers"]).toContain("Idempotency-Key");
    expect(res.headers["access-control-allow-headers"]).toContain("Authorization");
  });

  it("withholds CORS headers for untrusted origins", async () => {
    const res = await request(app)
      .get("/")
      .set("Origin", "https://evil.example.com");

    expect(res.headers["access-control-allow-origin"]).toBeUndefined();
  });
});
