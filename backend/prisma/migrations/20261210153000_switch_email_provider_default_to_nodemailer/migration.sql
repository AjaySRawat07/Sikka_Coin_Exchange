-- Update default provider label on email_delivery_logs from RESEND to NODEMAILER_SMTP
ALTER TABLE "email_delivery_logs" ALTER COLUMN "provider" SET DEFAULT 'NODEMAILER_SMTP';
