import { describe, it, expect, vi, beforeEach } from "vitest";
import { EmailDeliveryStatus } from "@prisma/client";

const mockPrisma = vi.hoisted(() => ({
  emailDeliveryLog: {
    create: vi.fn(),
    update: vi.fn(),
  },
}));

vi.mock("../../../config/prisma.js", () => ({
  default: mockPrisma,
  prisma: mockPrisma,
}));

import {
  EmailService,
  resolveSmtpConfig,
  type SmtpTransporterLike,
} from "../email.service.js";
import { buildVerificationEmailTemplate } from "../email.templates.js";

describe("EmailService (Nodemailer SMTP) & Templates", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(console, "info").mockImplementation(() => {});
    vi.spyOn(console, "warn").mockImplementation(() => {});
    mockPrisma.emailDeliveryLog.create.mockResolvedValue({ id: "log-1" });
    mockPrisma.emailDeliveryLog.update.mockResolvedValue({});
  });

  it("escapes HTML in verification email templates and includes expiry and paper-trading notice", () => {
    const tpl = buildVerificationEmailTemplate({
      recipientName: "<script>alert(1)</script>",
      verificationUrl: "http://localhost:3000/verify-email?token=abc",
      expiresInHours: 24,
    });

    expect(tpl.html).not.toContain("<script>");
    expect(tpl.html).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
    expect(tpl.html).toContain("24 hours");
    expect(tpl.text).toContain("non-withdrawable");
  });

  it("auto-infers smtp.gmail.com, strips spaces from Gmail App Passwords, and derives EMAIL_FROM", () => {
    const cfg = resolveSmtpConfig({
      SMTP_USER: "sikka.demo@gmail.com",
      SMTP_PASS: "abcd efgh ijkl mnop",
    });

    expect(cfg).toEqual({
      host: "smtp.gmail.com",
      port: 587,
      secure: false,
      user: "sikka.demo@gmail.com",
      pass: "abcdefghijklmnop",
      from: "Sikka Exchange <sikka.demo@gmail.com>",
    });
  });

  it("skips outbound SMTP calls in test mode and marks delivery log SKIPPED", async () => {
    const sendMail = vi.fn();
    const service = new EmailService({
      createTransport: () => ({ sendMail }),
      getEnv: () => ({ NODE_ENV: "test", EMAIL_MODE: "test" }),
    });

    const result = await service.sendVerificationEmail({
      userId: "u-1",
      to: "alice@example.com",
      token: "secret-token-value",
    });

    expect(sendMail).not.toHaveBeenCalled();
    expect(result).toEqual({
      delivered: false,
      status: EmailDeliveryStatus.SKIPPED,
      logId: "log-1",
    });
  });

  it("logs ACCEPTED with SMTP messageId on success, and redacts SMTP_PASS on authentication error", async () => {
    const sendMail = vi
      .fn()
      .mockResolvedValueOnce({
        messageId: "<msg-123@smtp.gmail.com>",
        accepted: ["anyuser@yahoo.com"],
        rejected: [],
        response: "250 2.0.0 OK",
      })
      .mockRejectedValueOnce(
        new Error("535-5.7.8 Username and Password superSecretAppPass123 not accepted"),
      );

    const fakeTransporter: SmtpTransporterLike = {
      sendMail,
      verify: vi.fn().mockResolvedValue(true),
    };

    const service = new EmailService({
      createTransport: () => fakeTransporter,
      getEnv: () => ({
        NODE_ENV: "production",
        EMAIL_MODE: "live",
        SMTP_HOST: "smtp.gmail.com",
        SMTP_PORT: "587",
        SMTP_USER: "sender@gmail.com",
        SMTP_PASS: "superSecretAppPass123",
        EMAIL_FROM: "Sikka Exchange <sender@gmail.com>",
        APP_BASE_URL: "https://sikka.example.com",
      }),
    });

    const ok = await service.sendVerificationEmail({
      userId: "u-1",
      to: "anyuser@yahoo.com",
      token: "raw-token-abc",
      idempotencyKey: "k-1",
    });
    expect(ok).toEqual({
      delivered: true,
      status: EmailDeliveryStatus.ACCEPTED,
      logId: "log-1",
      providerMessageId: "<msg-123@smtp.gmail.com>",
    });

    const fail = await service.sendVerificationEmail({
      userId: "u-2",
      to: "other@example.com",
      token: "raw-token-def",
    });
    expect(fail.delivered).toBe(false);
    expect(fail.status).toBe(EmailDeliveryStatus.FAILED);
    expect(fail.errorMessage).not.toContain("superSecretAppPass123");
    expect(fail.errorMessage).toContain("[REDACTED]");

    const verifyRes = await service.verifyConnection();
    expect(verifyRes.ok).toBe(true);
  });

  it("supports EMAIL_MODE=ethereal for zero-domain local inbox preview URLs", async () => {
    const sendMail = vi.fn().mockResolvedValue({
      messageId: "<ethereal-1@ethereal.email>",
      accepted: ["learner@gmail.com"],
      rejected: [],
    });

    const service = new EmailService({
      createEtherealAccount: vi.fn().mockResolvedValue({
        user: "ethereal.user@ethereal.email",
        pass: "ethereal_pass_1234",
        smtp: { host: "smtp.ethereal.email", port: 587, secure: false },
      }),
      createTransport: () => ({ sendMail }),
      getPreviewUrl: () => "https://ethereal.email/message/preview-123",
      getEnv: () => ({
        NODE_ENV: "development",
        EMAIL_MODE: "ethereal",
      }),
    });

    const res = await service.sendVerificationEmail({
      userId: "u-eth",
      to: "learner@gmail.com",
      token: "tok-ethereal",
    });

    expect(res).toEqual({
      delivered: true,
      status: EmailDeliveryStatus.ACCEPTED,
      logId: "log-1",
      providerMessageId: "<ethereal-1@ethereal.email>",
      previewUrl: "https://ethereal.email/message/preview-123",
    });
  });
});
