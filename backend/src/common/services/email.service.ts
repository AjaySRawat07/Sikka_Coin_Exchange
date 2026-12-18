import crypto from "node:crypto";
import nodemailer, { type SentMessageInfo } from "nodemailer";
import type SMTPTransport from "nodemailer/lib/smtp-transport/index.js";
import { EmailDeliveryStatus } from "@prisma/client";
import prisma from "../../config/prisma.js";
import { buildVerificationEmailTemplate } from "./email.templates.js";

export interface SmtpSendMailOptions {
  from: string;
  to: string | string[];
  subject: string;
  html: string;
  text: string;
  headers?: Record<string, string>;
}

export interface SmtpSentMessageInfo {
  messageId?: string;
  accepted?: Array<string | { address: string }>;
  rejected?: Array<string | { address: string }>;
  response?: string;
}

export interface SmtpTransporterLike {
  sendMail(mailOptions: SmtpSendMailOptions): Promise<SmtpSentMessageInfo>;
  verify?(): Promise<boolean>;
}

export interface ResolvedSmtpConfig {
  host: string;
  port: number;
  secure: boolean;
  user: string;
  pass: string;
  from: string;
}

export interface SendVerificationEmailInput {
  userId: string;
  to: string;
  username?: string | null;
  token: string;
  expiresInHours?: number;
  idempotencyKey?: string;
}

export interface EmailDispatchResult {
  delivered: boolean;
  status: EmailDeliveryStatus;
  logId: string;
  providerMessageId?: string;
  previewUrl?: string;
  errorMessage?: string;
}

export interface EmailHealthStatus {
  provider: "NODEMAILER_SMTP" | "NODEMAILER_ETHEREAL";
  mode: "live" | "ethereal" | "test" | "disabled";
  configured: boolean;
  host: string | null;
  port: number;
  secure: boolean;
  fromConfigured: boolean;
}

export interface EmailServiceOptions {
  createTransport?: (config: ResolvedSmtpConfig) => SmtpTransporterLike;
  createEtherealAccount?: () => Promise<{
    user: string;
    pass: string;
    smtp: { host: string; port: number; secure: boolean };
  }>;
  getPreviewUrl?: (info: SmtpSentMessageInfo) => string | false;
  getEnv?: () => NodeJS.ProcessEnv;
}

const DEFAULT_APP_BASE_URL = "http://localhost:3000";

function escapeRegExp(literal: string): string {
  return literal.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function sanitizeErrorMessage(raw: unknown, secretsToRedact: string[] = []): string {
  let msg = raw instanceof Error ? raw.message : String(raw || "SMTP email delivery failed");
  for (const secret of secretsToRedact) {
    const trimmed = secret.trim();
    if (trimmed.length >= 4) {
      msg = msg.replace(new RegExp(escapeRegExp(trimmed), "g"), "[REDACTED]");
    }
  }
  return msg.replace(/re_[A-Za-z0-9_]+/g, "[REDACTED]").slice(0, 500);
}

function resolveMode(env: NodeJS.ProcessEnv): "live" | "ethereal" | "test" | "disabled" {
  const rawMode = (env.EMAIL_MODE || "").trim().toLowerCase();
  if (rawMode === "disabled") return "disabled";
  if (rawMode === "test") return "test";
  if (rawMode === "ethereal") return "ethereal";
  if (env.NODE_ENV === "test" && rawMode !== "live") return "test";
  return "live";
}

function parsePort(rawPort: string | undefined): number {
  const parsed = Number(rawPort);
  if (Number.isInteger(parsed) && parsed >= 1 && parsed <= 65535) {
    return parsed;
  }
  return 587;
}

export function resolveSmtpConfig(env: NodeJS.ProcessEnv): ResolvedSmtpConfig {
  const user = env.SMTP_USER?.trim() || "";
  const rawPass = env.SMTP_PASS?.trim() || "";
  const host =
    env.SMTP_HOST?.trim() ||
    (/@(gmail|googlemail)\.com$/i.test(user) ? "smtp.gmail.com" : "");
  const port = parsePort(env.SMTP_PORT);
  const secure = env.SMTP_SECURE
    ? env.SMTP_SECURE.trim().toLowerCase() === "true"
    : port === 465;

  // Google App Passwords are often copied as "xxxx xxxx xxxx xxxx"
  const pass = host.toLowerCase() === "smtp.gmail.com" ? rawPass.replace(/\s+/g, "") : rawPass;

  const rawFrom = env.EMAIL_FROM?.trim() || "";
  const isLegacyResendSender = /@resend\.dev>?$/i.test(rawFrom);
  const from = (!rawFrom || isLegacyResendSender) && user ? `Sikka Exchange <${user}>` : rawFrom;

  return {
    host,
    port,
    secure,
    user,
    pass,
    from,
  };
}

export class EmailService {
  private readonly createTransportFn: (config: ResolvedSmtpConfig) => SmtpTransporterLike;
  private readonly createEtherealAccountFn: () => Promise<{
    user: string;
    pass: string;
    smtp: { host: string; port: number; secure: boolean };
  }>;
  private readonly getPreviewUrlFn: (info: SmtpSentMessageInfo) => string | false;
  private readonly getEnv: () => NodeJS.ProcessEnv;

  private cachedTransporter: { key: string; transporter: SmtpTransporterLike } | null = null;
  private cachedEtherealConfig: ResolvedSmtpConfig | null = null;

  constructor(options: EmailServiceOptions = {}) {
    this.createTransportFn =
      options.createTransport ??
      ((cfg) => {
        const transportOptions: SMTPTransport.Options & { family?: number } = {
          host: cfg.host,
          port: cfg.port,
          secure: cfg.secure,
          auth: {
            user: cfg.user,
            pass: cfg.pass,
          },
          // Prefer IPv4 to avoid stalled dual-stack IPv6 SMTP routes on consumer/cloud networks
          family: 4,
          connectionTimeout: 10_000,
          greetingTimeout: 10_000,
          socketTimeout: 20_000,
        };
        return nodemailer.createTransport(transportOptions);
      });
    this.createEtherealAccountFn =
      options.createEtherealAccount ?? (() => nodemailer.createTestAccount());
    this.getPreviewUrlFn =
      options.getPreviewUrl ??
      ((info) => nodemailer.getTestMessageUrl(info as SentMessageInfo));
    this.getEnv = options.getEnv ?? (() => process.env);
  }

  getHealth(): EmailHealthStatus {
    const env = this.getEnv();
    const mode = resolveMode(env);
    const cfg = resolveSmtpConfig(env);
    const configured =
      mode === "ethereal" ||
      Boolean(cfg.host && cfg.user && cfg.pass && cfg.from);

    return {
      provider: mode === "ethereal" ? "NODEMAILER_ETHEREAL" : "NODEMAILER_SMTP",
      mode,
      configured,
      host: mode === "ethereal" ? "smtp.ethereal.email" : cfg.host || null,
      port: mode === "ethereal" ? 587 : cfg.port,
      secure: mode === "ethereal" ? false : cfg.secure,
      fromConfigured: mode === "ethereal" ? true : Boolean(cfg.from),
    };
  }

  async verifyConnection(): Promise<{
    ok: boolean;
    provider: "NODEMAILER_SMTP" | "NODEMAILER_ETHEREAL";
    host: string | null;
    port: number;
    error?: string;
  }> {
    const env = this.getEnv();
    const mode = resolveMode(env);
    const rawPass = env.SMTP_PASS?.trim() || "";

    try {
      const cfg = await this.getActiveConfig(env, mode);
      if (!cfg.host || !cfg.user || !cfg.pass) {
        return {
          ok: false,
          provider: mode === "ethereal" ? "NODEMAILER_ETHEREAL" : "NODEMAILER_SMTP",
          host: cfg.host || null,
          port: cfg.port,
          error: "SMTP credentials are not configured (set SMTP_HOST, SMTP_USER, SMTP_PASS)",
        };
      }

      const transporter = this.getOrCreateTransporter(cfg);
      if (transporter.verify) {
        await transporter.verify();
      }
      return {
        ok: true,
        provider: mode === "ethereal" ? "NODEMAILER_ETHEREAL" : "NODEMAILER_SMTP",
        host: cfg.host,
        port: cfg.port,
      };
    } catch (error) {
      const cfg = resolveSmtpConfig(env);
      return {
        ok: false,
        provider: mode === "ethereal" ? "NODEMAILER_ETHEREAL" : "NODEMAILER_SMTP",
        host: cfg.host || null,
        port: cfg.port,
        error: sanitizeErrorMessage(error, [cfg.pass, rawPass]),
      };
    }
  }

  private async getActiveConfig(
    env: NodeJS.ProcessEnv,
    mode: "live" | "ethereal" | "test" | "disabled",
  ): Promise<ResolvedSmtpConfig> {
    if (mode !== "ethereal") {
      return resolveSmtpConfig(env);
    }

    if (this.cachedEtherealConfig) {
      return this.cachedEtherealConfig;
    }

    const account = await this.createEtherealAccountFn();
    this.cachedEtherealConfig = {
      host: account.smtp.host,
      port: account.smtp.port,
      secure: account.smtp.secure,
      user: account.user,
      pass: account.pass,
      from: `Sikka Exchange <${account.user}>`,
    };
    return this.cachedEtherealConfig;
  }

  private getOrCreateTransporter(cfg: ResolvedSmtpConfig): SmtpTransporterLike {
    const passDigest = crypto.createHash("sha256").update(cfg.pass).digest("hex").slice(0, 16);
    const cacheKey = `${cfg.host}:${cfg.port}:${cfg.secure}:${cfg.user}:${passDigest}`;

    if (this.cachedTransporter && this.cachedTransporter.key === cacheKey) {
      return this.cachedTransporter.transporter;
    }

    const transporter = this.createTransportFn(cfg);
    this.cachedTransporter = { key: cacheKey, transporter };
    return transporter;
  }

  async sendVerificationEmail(input: SendVerificationEmailInput): Promise<EmailDispatchResult> {
    const env = this.getEnv();
    const mode = resolveMode(env);
    const provider = mode === "ethereal" ? "NODEMAILER_ETHEREAL" : "NODEMAILER_SMTP";

    const baseUrl = (env.APP_BASE_URL || DEFAULT_APP_BASE_URL).replace(/\/+$/, "");
    const verificationUrl = `${baseUrl}/verify-email?token=${encodeURIComponent(input.token)}`;
    const template = buildVerificationEmailTemplate({
      recipientName: input.username,
      verificationUrl,
      expiresInHours: input.expiresInHours ?? 24,
    });

    const log = await prisma.emailDeliveryLog.create({
      data: {
        userId: input.userId,
        recipient: input.to,
        template: "VERIFY_EMAIL",
        provider,
        status: EmailDeliveryStatus.QUEUED,
      },
      select: { id: true },
    });

    if (mode === "test" || mode === "disabled") {
      await prisma.emailDeliveryLog.update({
        where: { id: log.id },
        data: {
          status: EmailDeliveryStatus.SKIPPED,
          errorMessage: "Outbound SMTP email delivery skipped in test/disabled mode",
        },
      });
      return {
        delivered: false,
        status: EmailDeliveryStatus.SKIPPED,
        logId: log.id,
      };
    }

    const rawPass = env.SMTP_PASS?.trim() || "";
    let cfg: ResolvedSmtpConfig;
    try {
      cfg = await this.getActiveConfig(env, mode);
    } catch (error) {
      const errMsg = sanitizeErrorMessage(error, [rawPass]);
      await prisma.emailDeliveryLog.update({
        where: { id: log.id },
        data: {
          status: EmailDeliveryStatus.FAILED,
          errorMessage: errMsg,
        },
      });
      return {
        delivered: false,
        status: EmailDeliveryStatus.FAILED,
        logId: log.id,
        errorMessage: errMsg,
      };
    }

    if (!cfg.host || !cfg.user || !cfg.pass || !cfg.from) {
      const missingMsg =
        "Nodemailer SMTP configuration is incomplete (set SMTP_HOST, SMTP_USER, SMTP_PASS, EMAIL_FROM)";
      await prisma.emailDeliveryLog.update({
        where: { id: log.id },
        data: {
          status: EmailDeliveryStatus.FAILED,
          errorMessage: missingMsg,
        },
      });
      console.warn(
        JSON.stringify({
          event: "email.smtp_config_missing",
          logId: log.id,
          template: "VERIFY_EMAIL",
        }),
      );
      return {
        delivered: false,
        status: EmailDeliveryStatus.FAILED,
        logId: log.id,
        errorMessage: missingMsg,
      };
    }

    try {
      const transporter = this.getOrCreateTransporter(cfg);
      const info = await transporter.sendMail({
        from: cfg.from,
        to: input.to,
        subject: template.subject,
        html: template.html,
        text: template.text,
        ...(input.idempotencyKey
          ? { headers: { "X-Entity-Ref-ID": input.idempotencyKey } }
          : {}),
      });

      const rejectedCount = Array.isArray(info.rejected) ? info.rejected.length : 0;
      const acceptedCount = Array.isArray(info.accepted) ? info.accepted.length : 1;

      if (rejectedCount > 0 && acceptedCount === 0) {
        const rejectMsg = "SMTP server rejected recipient address";
        await prisma.emailDeliveryLog.update({
          where: { id: log.id },
          data: {
            status: EmailDeliveryStatus.FAILED,
            lastEventType: "SMTP_REJECTED",
            errorMessage: rejectMsg,
          },
        });
        console.warn(
          JSON.stringify({
            event: "email.smtp_rejected",
            logId: log.id,
            template: "VERIFY_EMAIL",
          }),
        );
        return {
          delivered: false,
          status: EmailDeliveryStatus.FAILED,
          logId: log.id,
          errorMessage: rejectMsg,
        };
      }

      const rawMessageId = info.messageId ? info.messageId.trim() : undefined;
      const previewResult = mode === "ethereal" ? this.getPreviewUrlFn(info) : false;
      const previewUrl = typeof previewResult === "string" ? previewResult : undefined;

      await prisma.emailDeliveryLog.update({
        where: { id: log.id },
        data: {
          status: EmailDeliveryStatus.ACCEPTED,
          providerMessageId: rawMessageId ?? null,
          lastEventType: info.response ? info.response.slice(0, 120) : "SMTP_250_ACCEPTED",
        },
      });

      console.info(
        JSON.stringify({
          event: "email.smtp_accepted",
          logId: log.id,
          provider,
          providerMessageId: rawMessageId ?? null,
          ...(previewUrl ? { previewUrl } : {}),
          template: "VERIFY_EMAIL",
        }),
      );

      return {
        delivered: true,
        status: EmailDeliveryStatus.ACCEPTED,
        logId: log.id,
        ...(rawMessageId ? { providerMessageId: rawMessageId } : {}),
        ...(previewUrl ? { previewUrl } : {}),
      };
    } catch (error) {
      const errMsg = sanitizeErrorMessage(error, [cfg.pass, rawPass]);
      await prisma.emailDeliveryLog.update({
        where: { id: log.id },
        data: {
          status: EmailDeliveryStatus.FAILED,
          lastEventType: "SMTP_ERROR",
          errorMessage: errMsg,
        },
      });
      console.warn(
        JSON.stringify({
          event: "email.smtp_error",
          logId: log.id,
          error: errMsg,
          template: "VERIFY_EMAIL",
        }),
      );
      return {
        delivered: false,
        status: EmailDeliveryStatus.FAILED,
        logId: log.id,
        errorMessage: errMsg,
      };
    }
  }
}

export const emailService = new EmailService();
