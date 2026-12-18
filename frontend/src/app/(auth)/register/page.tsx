import { Suspense } from "react";
import { Skeleton } from "@/components/ui/skeleton";
import { AuthSplitShell } from "@/features/auth/auth-split-shell";
import { RegisterForm } from "@/features/auth/register-form";

export default function RegisterPage() {
  return (
    <AuthSplitShell
      headline="Practice with $100,000 in virtual liquidity."
      subtitle="Verify your email to unlock instant demo trading across BTC, ETH, SOL, BNB, XRP, ADA, DOGE, and LTC."
    >
      <Suspense fallback={<Skeleton className="h-[380px] w-full rounded-xl bg-secondary/60" />}>
        <RegisterForm />
      </Suspense>
    </AuthSplitShell>
  );
}
