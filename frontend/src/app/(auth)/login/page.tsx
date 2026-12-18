import { Suspense } from "react";
import { Skeleton } from "@/components/ui/skeleton";
import { AuthSplitShell } from "@/features/auth/auth-split-shell";
import { LoginForm } from "@/features/auth/login-form";

export default function LoginPage() {
  return (
    <AuthSplitShell>
      <Suspense fallback={<Skeleton className="h-[340px] w-full rounded-xl bg-secondary/60" />}>
        <LoginForm />
      </Suspense>
    </AuthSplitShell>
  );
}
