import { describe, it, expect, beforeEach, afterAll } from "vitest";
import request from "supertest";
import { EmailDeliveryStatus, UserStatus } from "@prisma/client";
import app from "../../src/app.js";
import prisma from "../../src/config/prisma.js";
import { hashRefreshToken } from "../../src/common/utils/token.js";
import { resetTestDatabase } from "./helpers/db-reset.js";

describe("Email Verification & Nodemailer SMTP Lifecycle (Real PostgreSQL sikka_test)", () => {
  beforeEach(async () => {
    await resetTestDatabase();
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it("registers user in PENDING_VERIFICATION, blocks pre-verify login, verifies atomically once under concurrency, and allows login", async () => {
    const email = "verify-user@sikka.test";
    const password = "StrongPassword123!";

    const regRes = await request(app).post("/api/auth/register").send({
      email,
      password,
      username: "verify_tester",
    });

    expect(regRes.status).toBe(201);
    expect(regRes.body.data.user.status).toBe(UserStatus.PENDING_VERIFICATION);

    // Login before email verification must be rejected (403)
    const preLogin = await request(app).post("/api/auth/login").send({ email, password });
    expect(preLogin.status).toBe(403);

    // Seed a deterministic raw verification token for the registered user cleanly in DB
    const userId = regRes.body.data.user.id as string;
    const rawToken = "deterministic_test_verify_token_123456";
    await prisma.emailVerificationToken.create({
      data: {
        userId,
        tokenHash: hashRefreshToken(rawToken),
        expiresAt: new Date(Date.now() + 60_000),
      },
    });

    // Five concurrent verify-email requests with the exact same token -> strictly ONE succeeds
    const results = await Promise.all(
      Array.from({ length: 5 }, () =>
        request(app).post("/api/auth/verify-email").send({ token: rawToken }),
      ),
    );

    const successes = results.filter((r) => r.status === 200);
    const failures = results.filter((r) => r.status === 400);
    expect(successes).toHaveLength(1);
    expect(failures).toHaveLength(4);
    expect(successes[0]!.body.data.user.status).toBe(UserStatus.ACTIVE);

    // EmailDeliveryLog captured the registration dispatch with NODEMAILER_SMTP provider
    const logs = await prisma.emailDeliveryLog.findMany({ where: { userId } });
    expect(logs.length).toBeGreaterThanOrEqual(1);
    expect(logs[0]!.provider).toBe("NODEMAILER_SMTP");
    expect(logs[0]!.status).toBe(EmailDeliveryStatus.SKIPPED);

    // Now login succeeds with ACTIVE account
    const loginRes = await request(app).post("/api/auth/login").send({ email, password });
    expect(loginRes.status).toBe(200);
    expect(loginRes.body.data.accessToken).toEqual(expect.any(String));

    // Security headers from helmet are present
    expect(loginRes.headers["x-content-type-options"]).toBe("nosniff");
  });

  it("exposes non-secret Nodemailer SMTP health telemetry on GET /health/email", async () => {
    const res = await request(app).get("/health/email");

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data).toMatchObject({
      provider: "NODEMAILER_SMTP",
      mode: "test",
    });
    expect(res.body.data.pass).toBeUndefined();
    expect(res.body.data.user).toBeUndefined();
  });
});
