# Sikka Exchange — Email Verification & Nodemailer SMTP Delivery Lifecycle

## Architecture & Security
- **Provider:** **Nodemailer SMTP** (`nodemailer` in `backend/src/common/services/email.service.ts`) — zero custom domain DNS requirement. Works directly with Gmail App Passwords (`smtp.gmail.com`), Brevo, Mailtrap, Amazon SES SMTP, or `EMAIL_MODE="ethereal"` for instant zero-credential local browser inbox previews.
- **Verification Tokens (`email_verification_tokens`):** Cryptographically random 32-byte tokens stored strictly as SHA-256 hashes (`tokenHash`) with 24h TTL (`expiresAt`) and single-use atomic claim (`FOR UPDATE` row lock + UTC `consumedAt`/`expiresAt` validation).
- **Onboarding & Demo Grant Policy:** Registered users start in `PENDING_VERIFICATION` (`POST /api/auth/login` returns `403` until verified). `POST /api/auth/verify-email` atomically activates the account and grants the `$100,000.00 VUSD` welcome bonus (`DemoGrant`) in one transaction.
- **Anti-Enumeration:** `POST /api/auth/resend-verification` invalidates prior unused tokens cleanly and returns uniform `200` responses without leaking account existence.
- **Templates (`email.templates.ts`):** Responsive HTML + plain-text emails with HTML-escaped user inputs (`escapeHtml`), branded Sikka header, explicit 24h expiry notice, and `$100,000 VUSD` paper-trading notification.

## Delivery Telemetry & Health Checks
- **`email_delivery_logs`:** Tracks `QUEUED`, `ACCEPTED` (`providerMessageId`, SMTP `250` response), `FAILED` (with `SMTP_PASS` strictly redacted via `sanitizeErrorMessage`), and `SKIPPED` (`EMAIL_MODE=test|disabled`).
- **Health Endpoints (`GET /health/email` & `GET /api/auth/email-health`):** Return non-secret configuration telemetry (`provider`, `mode`, `configured`, `host`, `port`, `secure`, `fromConfigured`). Appending `?verify=true` on `GET /health/email?verify=true` runs `transporter.verify()` against the configured SMTP server.
- **Honest Auth UI (`register-form.tsx`):** Queries `/api/auth/email-health` so if `EMAIL_MODE="live"` has blank SMTP credentials in local dev, the post-registration card warns the developer instead of falsely claiming an email is waiting in the inbox.

## Quick Setup in `backend/.env` (No Custom Domain Required)

### Option A — Real Delivery to Any Inbox via Gmail App Password
1. Enable 2-Step Verification on your Google Account, open **Google Account -> App Passwords**, and generate a 16-character App Password.
2. Set in `backend/.env`:
   ```env
   SMTP_HOST="smtp.gmail.com"
   SMTP_PORT=587
   SMTP_SECURE="false"
   SMTP_USER="your-email@gmail.com"
   SMTP_PASS="xxxx xxxx xxxx xxxx"
   EMAIL_FROM="Sikka Exchange <your-email@gmail.com>"
   EMAIL_MODE="live"
   ```
   *(Spaces in Gmail App Passwords are normalized automatically by `resolveSmtpConfig`.)*

### Option B — Zero-Credential Local Inbox Previews (`Ethereal`)
Set `EMAIL_MODE="ethereal"` in `backend/.env`. Nodemailer automatically provisions an Ethereal SMTP test inbox and prints a clickable `previewUrl` (`https://ethereal.email/message/...`) in the backend console whenever a user registers or requests a resend.
