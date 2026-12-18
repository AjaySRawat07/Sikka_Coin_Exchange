"use client";

import { useEffect } from "react";
import { useAuthStore } from "@/features/auth/auth-store";

export function AuthBootstrap() {
  const bootstrap = useAuthStore((s) => s.bootstrap);

  useEffect(() => {
    void bootstrap();
  }, [bootstrap]);

  return null;
}
