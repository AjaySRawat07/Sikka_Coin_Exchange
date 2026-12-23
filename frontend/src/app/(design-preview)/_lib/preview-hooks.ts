"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useReducedMotion } from "motion/react";

/** Number of fixed-height rows that fit in an element; updates on resize (rAF-throttled). */
export function useFitRows<T extends HTMLElement>(rowHeight: number, max: number, fallback: number) {
  const ref = useRef<T | null>(null);
  const [rows, setRows] = useState(fallback);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    let frame = 0;
    const measure = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const next = Math.max(1, Math.min(max, Math.floor(el.clientHeight / rowHeight)));
        setRows((prev) => (prev === next ? prev : next));
      });
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => {
      ro.disconnect();
      cancelAnimationFrame(frame);
    };
  }, [rowHeight, max]);

  return [ref, rows] as const;
}

export function useMediaQuery(query: string): boolean {
  const subscribe = useCallback(
    (onChange: () => void) => {
      const mql = window.matchMedia(query);
      mql.addEventListener("change", onChange);
      return () => mql.removeEventListener("change", onChange);
    },
    [query],
  );
  return useSyncExternalStore(
    subscribe,
    () => window.matchMedia(query).matches,
    () => false,
  );
}

/** Landing-only ambient ticker. Never runs with reduced motion or when disabled. */
export function useAutoTick(enabled: boolean, ms = 2400): number {
  const reduce = useReducedMotion();
  const [seq, setSeq] = useState(0);
  useEffect(() => {
    if (!enabled || reduce) return;
    const id = window.setInterval(() => setSeq((s) => s + 1), ms);
    return () => window.clearInterval(id);
  }, [enabled, reduce, ms]);
  return seq;
}
