"use client";

import { useEffect, useState, type ReactNode } from "react";
import { QueryClientProvider } from "@tanstack/react-query";
import { ThemeProvider } from "next-themes";
import { TooltipProvider } from "@/components/ui/tooltip";
import { Toaster } from "@/components/ui/sonner";
import { AuthBootstrap } from "@/features/auth/auth-bootstrap";
import { getQueryClient } from "@/lib/query-client";
import { useAccountModeStore } from "@/stores/account-mode-store";
import { useGuestSandboxStore } from "@/stores/guest-sandbox-store";
import { useOnboardingStore } from "@/stores/onboarding-store";

function StoreHydrator() {
  const hydrateMode = useAccountModeStore((s) => s.hydrateFromStorage);
  const hydrateGuest = useGuestSandboxStore((s) => s.hydrateFromStorage);
  const hydrateOnboarding = useOnboardingStore((s) => s.hydrate);

  useEffect(() => {
    hydrateMode();
    hydrateGuest();
    hydrateOnboarding();
  }, [hydrateMode, hydrateGuest, hydrateOnboarding]);

  return null;
}

export function Providers({ children }: { children: ReactNode }) {
  const [queryClient] = useState(() => getQueryClient());

  return (
    <ThemeProvider attribute="class" defaultTheme="dark" forcedTheme="dark" enableSystem={false}>
      <QueryClientProvider client={queryClient}>
        <TooltipProvider delayDuration={180}>
          <StoreHydrator />
          <AuthBootstrap />
          {children}
          <Toaster position="bottom-right" richColors closeButton />
        </TooltipProvider>
      </QueryClientProvider>
    </ThemeProvider>
  );
}
