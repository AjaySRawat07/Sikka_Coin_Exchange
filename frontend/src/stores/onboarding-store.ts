import { create } from "zustand";

export type GuidedStep = "pick_price" | "place_dummy" | "connect_account" | "done";

const STORAGE_KEY = "sikka_guided_onboarding_v1";

interface OnboardingState {
  hydrated: boolean;
  step: GuidedStep;
  spotDepositCueDismissed: boolean;
  hydrate: () => void;
  advanceFrom: (expected: GuidedStep) => void;
  nextStep: () => void;
  dismissTour: () => void;
  dismissSpotDepositCue: () => void;
  replayTour: () => void;
}

const STEP_ORDER: GuidedStep[] = [
  "pick_price",
  "place_dummy",
  "connect_account",
  "done",
];

function persist(step: GuidedStep, spotDepositCueDismissed: boolean): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({ step, spotDepositCueDismissed }),
    );
  } catch {
    // Ignore storage errors
  }
}

export const useOnboardingStore = create<OnboardingState>((set, get) => ({
  hydrated: false,
  step: "pick_price",
  spotDepositCueDismissed: false,

  hydrate: () => {
    if (get().hydrated || typeof window === "undefined") return;
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (!raw) {
        set({ hydrated: true });
        return;
      }
      const parsed = JSON.parse(raw) as {
        step?: GuidedStep;
        spotDepositCueDismissed?: boolean;
      };
      const validStep =
        parsed.step && STEP_ORDER.includes(parsed.step)
          ? parsed.step
          : "pick_price";
      set({
        hydrated: true,
        step: validStep,
        spotDepositCueDismissed: Boolean(parsed.spotDepositCueDismissed),
      });
    } catch {
      set({ hydrated: true });
    }
  },

  advanceFrom: (expected) => {
    const current = get().step;
    if (current !== expected) return;
    const idx = STEP_ORDER.indexOf(current);
    const next = STEP_ORDER[Math.min(idx + 1, STEP_ORDER.length - 1)] ?? "done";
    set({ step: next });
    persist(next, get().spotDepositCueDismissed);
  },

  nextStep: () => {
    const current = get().step;
    const idx = STEP_ORDER.indexOf(current);
    const next = STEP_ORDER[Math.min(idx + 1, STEP_ORDER.length - 1)] ?? "done";
    set({ step: next });
    persist(next, get().spotDepositCueDismissed);
  },

  dismissTour: () => {
    set({ step: "done" });
    persist("done", get().spotDepositCueDismissed);
  },

  dismissSpotDepositCue: () => {
    set({ spotDepositCueDismissed: true });
    persist(get().step, true);
  },

  replayTour: () => {
    set({ step: "pick_price", spotDepositCueDismissed: false });
    persist("pick_price", false);
  },
}));
