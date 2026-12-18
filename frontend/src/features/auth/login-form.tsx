"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { AlertCircle, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { formatApiError } from "@/lib/api-client";
import { switchPairScope } from "@/lib/asset-meta";
import { loginFormSchema, type LoginFormValues } from "@/features/auth/auth-schemas";
import { useAuthStore } from "@/features/auth/auth-store";

function resolveConnectedRedirect(rawNext: string): string {
  if (!rawNext.startsWith("/") || rawNext.startsWith("//")) {
    return "/trade/BTC_USDT";
  }
  if (rawNext.startsWith("/trade/")) {
    const sym = rawNext.split("/trade/")[1]?.split("?")[0] ?? "BTC_USDT";
    return `/trade/${switchPairScope(sym, "STANDARD")}`;
  }
  return rawNext;
}

export function LoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const login = useAuthStore((s) => s.login);
  const [serverError, setServerError] = useState<string | null>(null);

  const rawNext = searchParams.get("next") ?? "";
  const targetRoute = resolveConnectedRedirect(rawNext);

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<LoginFormValues>({
    resolver: zodResolver(loginFormSchema),
    defaultValues: { email: "", password: "" },
  });

  async function onSubmit(values: LoginFormValues) {
    setServerError(null);
    try {
      const user = await login(values);
      toast.success(`Connected as ${user.username || user.email}`);
      router.replace(targetRoute);
    } catch (error) {
      const message = formatApiError(error, "Unable to sign in");
      setServerError(message);
      toast.error(message);
    }
  }

  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight text-foreground">
          Connect Account
        </h1>
        <p className="text-xs text-muted-foreground">
          Sign in to trade Spot markets from 0.00 USDT.
        </p>
      </div>

      <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-4">
        {serverError ? (
          <div
            role="alert"
            className="space-y-1.5 rounded-lg border border-sell/30 bg-sell/10 p-3 text-xs text-sell"
          >
            <div className="flex items-start gap-2">
              <AlertCircle className="mt-0.5 size-4 shrink-0" />
              <span>{serverError}</span>
            </div>
            {serverError.toLowerCase().includes("verif") ? (
              <Link
                href="/verify-email"
                className="inline-block font-medium text-buy underline underline-offset-2"
              >
                Verify email or resend link
              </Link>
            ) : null}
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
            className="h-10 rounded-lg border-border bg-secondary/60 px-3 text-sm"
            {...register("email")}
          />
          {errors.email ? (
            <p className="text-xs text-sell">{errors.email.message}</p>
          ) : null}
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="password" className="text-xs font-medium text-muted-foreground">
            Password
          </Label>
          <Input
            id="password"
            type="password"
            autoComplete="current-password"
            placeholder="Enter password"
            aria-invalid={Boolean(errors.password)}
            className="h-10 rounded-lg border-border bg-secondary/60 px-3 text-sm"
            {...register("password")}
          />
          {errors.password ? (
            <p className="text-xs text-sell">{errors.password.message}</p>
          ) : null}
        </div>

        <Button
          type="submit"
          disabled={isSubmitting}
          className="mt-1 h-10 w-full rounded-lg bg-buy text-sm font-semibold text-primary-foreground hover:bg-buy/90"
        >
          {isSubmitting ? (
            <span className="inline-flex items-center gap-2">
              <Loader2 className="size-4 animate-spin" />
              Connecting...
            </span>
          ) : (
            "Sign In"
          )}
        </Button>
      </form>

      <p className="text-center text-xs text-muted-foreground">
        No account yet?{" "}
        <Link href="/register" className="font-semibold text-buy hover:underline">
          Create Account
        </Link>
      </p>
    </div>
  );
}
