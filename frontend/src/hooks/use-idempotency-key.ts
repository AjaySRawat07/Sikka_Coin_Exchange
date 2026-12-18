"use client";

import { useCallback, useRef } from "react";

/**
 * Generates one stable idempotency key per user action intent.
 * Retrying a failed network request reuses the same key; editing fields or
 * completing the action rotates to a fresh UUID.
 */
export function useIdempotencyKey() {
  const keyRef = useRef<string | null>(null);

  const getKey = useCallback((): string => {
    if (!keyRef.current) {
      keyRef.current = crypto.randomUUID();
    }
    return keyRef.current;
  }, []);

  const rotateKey = useCallback((): void => {
    keyRef.current = null;
  }, []);

  return { getKey, rotateKey };
}
