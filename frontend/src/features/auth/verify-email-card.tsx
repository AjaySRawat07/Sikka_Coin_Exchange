"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  Loader2,
  Send,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { authApi, formatApiError } from "@/lib/api-client";
import type { UserDTO } from "@/types/auth";

export function VerifyEmailCard() {
  const searchParams = useSearchParams();
  const initialToken = searchParams.get("token")?.trim() ?? "";
  const initialEmail = searchParams.get("email")?.trim() ?? "";

  const [tokenInput, setTokenInput] = useState(initialToken);
  const [resendEmail, setResendEmail] = useState(initialEmail);
  const [status, setStatus] = useState<"idle" | "verifying" | "verified" | "error">(
    initialToken ? "verifying" : "idle",
  );
  const [verifiedUser, setVerifiedUser] = useState<UserDTO | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [resending, setResending] = useState(false);

  const autoSubmittedRef = useRef(false);

  async function submitToken(rawToken: string) {
    const cleanToken = rawToken.trim();
    if (!cleanToken) {
      setStatus("error");
      setErrorMessage("Please enter a valid verification token.");
      return;
    }

    setStatus("verifying");
    setErrorMessage(null);

    try {
      const result = await authApi.verifyEmail(cleanToken);
      setVerifiedUser(result.user);
      setStatus("verified");
      toast.success("Email verified — $100,000 VUSD Demo ready");
    } catch (error) {
      const msg = formatApiError(error, "Unable to verify email token");
      setErrorMessage(msg);
      setStatus("error");
      toast.error(msg);
    }
  }

  useEffect(() => {
    if (initialToken && !autoSubmittedRef.current) {
      autoSubmittedRef.current = true;
      void submitToken(initialToken);
    }
  }, [initialToken]);

  async function handleResend(e: React.FormEvent) {
    e.preventDefault();
    const email = resendEmail.trim();
    if (!email) {
      toast.error("Enter the email address you registered with");
      return;
    }

    setResending(true);
    try {
      const res = await authApi.resendVerification(email);
      toast.success(res.message || "Verification link sent if account is pending.");
    } catch (error) {
      toast.error(formatApiError(error, "Unable to resend verification email"));
    } finally {
      setResending(false);
    }
  }

  if (status === "verified" && verifiedUser) {
    return (
      <div className="space-y-6">
        <div className="flex size-11 items-center justify-center rounded-full bg-buy/12 text-buy">
          <CheckCircle2 className="size-6" />
        </div>

        <div className="space-y-1.5">
          <h1 className="text-2xl font-semibold tracking-tight text-foreground">
            Account verified
          </h1>
          <p className="text-xs text-muted-foreground">
            <span className="break-all font-mono text-foreground">{verifiedUser.email}</span> is verified and ready to trade.
          </p>
        </div>

        <div className="space-y-2.5">
          <Button
            asChild
            className="h-11 w-full gap-2 rounded-xl bg-buy text-sm font-semibold text-primary-foreground hover:bg-buy/90"
          >
            <Link href="/login?next=/trade/BTC_USDT">
              Continue to Sign In
              <ArrowRight className="size-4" />
            </Link>
          </Button>
          <Button asChild variant="outline" className="h-10 w-full rounded-xl text-xs">
            <Link href="/trade/BTC_VUSD">Explore BTC / VUSD</Link>
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="space-y-1.5">
        <h1 className="text-2xl font-semibold tracking-tight text-foreground">
          Verify your email
        </h1>
        <p className="text-sm text-muted-foreground">
          Confirm your email to activate trading and receive $100,000 VUSD.
        </p>
      </div>

      {status === "verifying" ? (
        <div className="flex items-center gap-3 rounded-xl border border-border bg-secondary/50 p-4 text-xs">
          <Loader2 className="size-4 animate-spin text-buy" />
          <span>Verifying your email...</span>
        </div>
      ) : null}

      {status === "error" && errorMessage ? (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-xl border border-sell/30 bg-sell/10 p-3 text-xs text-sell"
        >
          <AlertCircle className="mt-0.5 size-4 shrink-0" />
          <span>{errorMessage}</span>
        </div>
      ) : null}

      <div className="space-y-2">
        <Label htmlFor="verify-token" className="text-xs font-medium text-muted-foreground">
          Verification token
        </Label>
        <div className="flex gap-2">
          <Input
            id="verify-token"
            type="text"
            placeholder="Paste token from your email"
            value={tokenInput}
            onChange={(e) => setTokenInput(e.target.value)}
            className="h-10 rounded-xl border-border bg-secondary/60 font-mono text-xs"
          />
          <Button
            type="button"
            disabled={status === "verifying" || !tokenInput.trim()}
            onClick={() => void submitToken(tokenInput)}
            className="h-10 rounded-xl bg-buy px-4 text-xs font-semibold text-primary-foreground hover:bg-buy/90"
          >
            Verify
          </Button>
        </div>
      </div>

      <form onSubmit={handleResend} className="space-y-2 border-t border-border pt-5">
        <Label htmlFor="resend-email" className="text-xs text-muted-foreground">
          Need a new link?
        </Label>
        <div className="flex gap-2">
          <Input
            id="resend-email"
            type="email"
            placeholder="name@example.com"
            value={resendEmail}
            onChange={(e) => setResendEmail(e.target.value)}
            className="h-10 rounded-xl border-border bg-secondary/60 text-xs"
          />
          <Button
            type="submit"
            variant="outline"
            disabled={resending}
            className="h-10 gap-1.5 rounded-xl px-4 text-xs"
          >
            {resending ? <Loader2 className="size-3.5 animate-spin" /> : <Send className="size-3.5" />}
            Resend
          </Button>
        </div>
      </form>

      <div className="flex items-center justify-between text-xs text-muted-foreground">
        <Link href="/login" className="font-medium text-buy hover:underline">
          Back to Sign In
        </Link>
        <Link href="/register" className="hover:text-foreground">
          Create Account
        </Link>
      </div>
    </div>
  );
}
