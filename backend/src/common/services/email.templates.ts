function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

export interface VerificationEmailTemplateInput {
  recipientName?: string | null;
  verificationUrl: string;
  expiresInHours: number;
}

export function buildVerificationEmailTemplate(input: VerificationEmailTemplateInput): {
  subject: string;
  html: string;
  text: string;
} {
  const greetingName = input.recipientName ? escapeHtml(input.recipientName) : "Trader";
  const safeUrl = escapeHtml(input.verificationUrl);

  const subject = "Verify your Sikka Exchange email address";

  const text = [
    `Hello ${input.recipientName || "Trader"},`,
    "",
    "Welcome to Sikka Exchange (Paper Trading & Learning Platform).",
    "Verify your email address to activate your account and unlock your $100,000 virtual USD demo trading balance:",
    "",
    input.verificationUrl,
    "",
    `This link expires in ${input.expiresInHours} hours and can be used once.`,
    "Note: Sikka Exchange uses simulated virtual funds only—demo balances are non-withdrawable learning funds.",
    "",
    "If you did not create an account on Sikka Exchange, you can safely ignore this email.",
  ].join("\n");

  const html = `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>${subject}</title>
  </head>
  <body style="margin:0;padding:24px;background-color:#090B10;color:#F1F5F9;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px;margin:0 auto;background-color:#10141D;border:1px solid #1E2433;border-radius:12px;overflow:hidden;">
      <tr>
        <td style="padding:28px 32px;border-bottom:1px solid #1E2433;">
          <span style="display:inline-block;padding:4px 10px;border-radius:999px;background-color:rgba(16,185,129,0.14);color:#10B981;font-size:11px;font-weight:700;letter-spacing:0.06em;text-transform:uppercase;">
            Sikka Exchange • Paper Trading
          </span>
          <h1 style="margin:14px 0 6px;font-size:22px;font-weight:700;color:#F8FAFC;">
            Verify your email address
          </h1>
          <p style="margin:0;font-size:14px;line-height:1.6;color:#94A3B8;">
            Hi ${greetingName}, confirm your email address to activate your account and explore live spot order books with <strong style="color:#F8FAFC;">$100,000 virtual USD</strong> demo funds.
          </p>
        </td>
      </tr>
      <tr>
        <td style="padding:28px 32px;">
          <a href="${safeUrl}" style="display:inline-block;padding:12px 24px;border-radius:8px;background-color:#10B981;color:#04130D;font-size:14px;font-weight:700;text-decoration:none;">
            Verify Email Address
          </a>
          <p style="margin:20px 0 8px;font-size:12px;color:#94A3B8;">
            Or copy and paste this link into your browser:
          </p>
          <p style="margin:0;padding:10px 12px;border-radius:8px;background-color:#090B10;border:1px solid #1E2433;font-family:monospace;font-size:12px;line-height:1.5;word-break:break-all;color:#CBD5E1;">
            ${safeUrl}
          </p>
          <p style="margin:20px 0 0;font-size:12px;line-height:1.5;color:#64748B;">
            This single-use link expires in <strong>${input.expiresInHours} hours</strong>. All demo balances on Sikka Exchange are virtual paper-trading funds and cannot be withdrawn as real currency. If you did not create this account, ignore this email safely.
          </p>
        </td>
      </tr>
    </table>
  </body>
</html>`;

  return { subject, html, text };
}
