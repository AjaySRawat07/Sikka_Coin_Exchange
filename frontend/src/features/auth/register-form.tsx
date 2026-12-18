"use client";

import { useState } from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { AlertCircle, CheckCircle2, Loader2, Send } from "lucide-react";
import { toast } from "sonner";
import { cn } from "cn";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { authApi, formatApiError } from "@/lib/api-client";
import {
  evaluatePasswordStrength,
  registerFormSchema,
  type RegisterFormValues,
} from "@/features/auth/auth-schemas";
import { useAuthStore } from "@/features/auth/auth-store";
import type { UserDTO } from "@/types/auth";

export function RegisterForm() {
  const registerUser = useAuthStore((s) => s.register);
  const [serverError, setServerError] = useState<string | null>(null);
  const [createdUser, setCreatedUser] = useState<UserDTO | null>(null);
  const [resending, setResending] = useState(false);

  const emailHealthQuery = useQuery({
    queryKey: ["email-health"],
    queryFn: () => authApi.getEmailHealth(),
    staleTime: 30_000,
    retry: 0,
  });
  const smtpUnconfigured =
    emailHealthQuery.data !== undefined &&
    emailHealthQuery.data.mode === "live" &&
    !emailHealthQuery.data.configured;

  const {
    register,
    control,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<RegisterFormValues>({
    resolver: zodResolver(registerFormSchema),
    defaultValues: { email: "", username: "", password: "" },
  });

  const passwordValue = useWatch({ control, name: "password" }) ?? "";
  const strength = evaluatePasswordStrength(passwordValue);

  async function onSubmit(values: RegisterFormValues) {
    setServerError(null);
    try {
      const user = await registerUser({
        email: values.email,
        password: values.password,
        username: values.username ? values.username : undefined,
      });
      setCreatedUser(user);
      toast.success("Account created");
    } catch (error) {
      const message = formatApiError(error, "Unable to create account");
      setServerError(message);
      toast.error(message);
    }
  }

  if (createdUser) {
    async function handleResendEmail() {
      if (!createdUser) return;
      setResending(true);
      try {
        const res = await authApi.resendVerification(createdUser.email);
        toast.success(res.message || "Verification link sent");
      } catch (error) {
        toast.error(formatApiError(error, "Unable to resend verification email"));
      } finally {
        setResending(false);
      }
    }

    return (
      <div className="space-y-6">
        <div className="flex size-11 items-center justify-center rounded-full bg-buy/12 text-buy">
          <CheckCircle2 className="size-6" />
        </div>

        <div className="space-y-1.5">
          <h1 className="text-2xl font-semibold tracking-tight text-foreground">
            {smtpUnconfigured ? "Verify your email" : "Check your inbox"}
          </h1>
          <p className="text-xs text-muted-foreground">
            Verification link sent to{" "}
            <span className="break-all font-mono text-foreground">{createdUser.email}</span>.
          </p>
        </div>

        {smtpUnconfigured ? (
          <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs leading-relaxed text-amber-200">
            Configure <span className="font-mono">SMTP_USER</span> and{" "}
            <span className="font-mono">SMTP_PASS</span> in{" "}
            <span className="font-mono">backend/.env</span>, then click Resend.
          </div>
        ) : null}

        <div className="space-y-2.5">
          <Button
            asChild
            className="h-11 w-full rounded-xl bg-buy text-sm font-semibold text-primary-foreground hover:bg-buy/90"
          >
            <Link href={`/verify-email?email=${encodeURIComponent(createdUser.email)}`}>
              Open Verification Page
            </Link>
          </Button>
          <div className="grid grid-cols-2 gap-2.5">
            <Button
              type="button"
              variant="outline"
              disabled={resending}
              onClick={() => void handleResendEmail()}
              className="h-10 gap-1.5 rounded-xl text-xs"
            >
              {resending ? (
                <Loader2 className="size-3.5 animate-spin" />
              ) : (
                <Send className="size-3.5" />
              )}
              Resend Email
            </Button>
            <Button asChild variant="ghost" className="h-10 rounded-xl text-xs">
              <Link href="/login">Sign In</Link>
            </Button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-7">
      <div className="space-y-1.5">
        <h1 className="text-2xl font-semibold tracking-tight text-foreground">
          Create your account
        </h1>
        <p className="text-sm text-muted-foreground">
          Start with $100,000 in virtual Demo liquidity after email verification.
        </p>
      </div>

      <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-4">
        {serverError ? (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-xl border border-sell/30 bg-sell/10 p-3 text-xs text-sell"
          >
            <AlertCircle className="mt-0.5 size-4 shrink-0" />
            <span>{serverError}</span>
          </div>
        ) : null}

        <div className="space-y-1.5">
          <Label htmlFor="email" className="text-xs font-medium text-muted-foreground">
            Email
          </Label>
          <Input
            id="email"
            type="email"
            autoComplete="email"
            placeholder="name@example.com"
            aria-invalid={Boolean(errors.email)}
            className="h-11 rounded-xl border-border bg-secondary/60 px-3.5 text-sm"
            {...register("email")}
          />
          {errors.email ? (
            <p className="text-xs text-sell">{errors.email.message}</p>
          ) : null}
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="username" className="text-xs font-medium text-muted-foreground">
            Username <span className="opacity-60">(optional)</span>
          </Label>
          <Input
            id="username"
            type="text"
            autoComplete="username"
            placeholder="satoshi"
            aria-invalid={Boolean(errors.username)}
            className="h-11 rounded-xl border-border bg-secondary/60 px-3.5 text-sm"
            {...register("username")}
          />
          {errors.username ? (
            <p className="text-xs text-sell">{errors.username.message}</p>
          ) : null}
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="password" className="text-xs font-medium text-muted-foreground">
            Password
          </Label>
          <Input
            id="password"
            type="password"
            autoComplete="new-password"
            placeholder="At least 8 characters"
            aria-invalid={Boolean(errors.password)}
            className="h-11 rounded-xl border-border bg-secondary/60 px-3.5 text-sm"
            {...register("password")}
          />
          <div className="space-y-1 pt-1">
            <div className="grid grid-cols-4 gap-1.5">
              {[1, 2, 3, 4].map((step) => (
                <div
                  key={step}
                  className={cn(
                    "h-1 rounded-full transition-colors",
                    strength.score >= step
                      ? strength.score >= 3
                        ? "bg-buy"
                        : "bg-amber-400"
                      : "bg-border",
                  )}
                />
              ))}
            </div>
            <div className="flex justify-between text-[11px] text-muted-foreground">
              <span>{strength.label}</span>
              <span>Min 8 chars</span>
            </div>
          </div>
          {errors.password ? (
            <p className="text-xs text-sell">{errors.password.message}</p>
          ) : null}
        </div>

        <Button
          type="submit"
          disabled={isSubmitting}
          className="mt-2 h-11 w-full rounded-xl bg-buy text-sm font-semibold text-primary-foreground hover:bg-buy/90"
        >
          {isSubmitting ? (
            <span className="inline-flex items-center gap-2">
              <Loader2 className="size-4 animate-spin" />
              Creating account...
            </span>
          ) : (
            "Create Account"
          )}
        </Button>
      </form>

      <p className="text-center text-xs text-muted-foreground">
        Already have an account?{" "}
        <Link href="/login" className="font-semibold text-buy hover:underline">
          Sign In
        </Link>
      </p>
    </div>
  );
}
