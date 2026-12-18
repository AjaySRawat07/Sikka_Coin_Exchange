import { Suspense } from "react";
import { Skeleton } from "@/components/ui/skeleton";
import { AuthSplitShell } from "@/features/auth/auth-split-shell";
import { VerifyEmailCard } from "@/features/auth/verify-email-card";

export default function VerifyEmailPage() {
  return (
    <AuthSplitShell
      headline="Activate your trading account."
      subtitle="Once verified, your $100,000 VUSD Demo portfolio is ready immediately."
    >
      <Suspense fallback={<Skeleton className="h-[320px] w-full rounded-xl bg-secondary/60" />}>
        <VerifyEmailCard />
      </Suspense>
    </AuthSplitShell>
  );
}
