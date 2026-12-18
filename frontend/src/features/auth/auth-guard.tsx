"use client";

import { useEffect, type ReactNode } from "react";
import { usePathname, useRouter } from "next/navigation";
import { Skeleton } from "@/components/ui/skeleton";
import { useAuthStore } from "@/features/auth/auth-store";

export function AuthGuard({ children }: { children: ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const hydrated = useAuthStore((s) => s.hydrated);
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);

  useEffect(() => {
    if (hydrated && !isAuthenticated) {
      const nextParam = encodeURIComponent(pathname || "/wallets");
      router.replace(`/login?next=${nextParam}`);
    }
  }, [hydrated, isAuthenticated, pathname, router]);

  if (!hydrated || !isAuthenticated) {
    return (
      <div className="mx-auto max-w-6xl space-y-6 p-6">
        <div className="grid gap-4 sm:grid-cols-3">
          <Skeleton className="h-28 rounded-xl bg-surface" />
          <Skeleton className="h-28 rounded-xl bg-surface" />
          <Skeleton className="h-28 rounded-xl bg-surface" />
        </div>
        <Skeleton className="h-80 rounded-xl bg-surface" />
      </div>
    );
  }

  return <>{children}</>;
}
