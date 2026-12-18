import { create } from "zustand";
import type { WalletScope } from "@/types/wallet";

const STORAGE_KEYS = {
  accountMode: "sikka:account-mode",
  hideBalances: "sikka:hide-balances",
  favorites: "sikka:favorite-markets",
} as const;

const DEFAULT_FAVORITES = [
  "BTC_VUSD",
  "ETH_VUSD",
  "SOL_VUSD",
  "BTC_USDT",
  "ETH_USDT",
  "SOL_USDT",
];

interface AccountModeState {
  mode: WalletScope;
  hideBalances: boolean;
  favorites: string[];
  hydrated: boolean;
  setMode: (mode: WalletScope) => void;
  toggleMode: () => WalletScope;
  toggleHideBalances: () => void;
  toggleFavorite: (symbol: string) => void;
  hydrateFromStorage: () => void;
}

function safeWrite(key: string, value: string): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // Ignore storage quota/privacy failures
  }
}

export const useAccountModeStore = create<AccountModeState>((set, get) => ({
  mode: "DEMO",
  hideBalances: false,
  favorites: DEFAULT_FAVORITES,
  hydrated: false,

  setMode: (mode) => {
    set({ mode });
    safeWrite(STORAGE_KEYS.accountMode, mode);
  },

  toggleMode: () => {
    const next: WalletScope = get().mode === "DEMO" ? "STANDARD" : "DEMO";
    set({ mode: next });
    safeWrite(STORAGE_KEYS.accountMode, next);
    return next;
  },

  toggleHideBalances: () => {
    const next = !get().hideBalances;
    set({ hideBalances: next });
    safeWrite(STORAGE_KEYS.hideBalances, next ? "1" : "0");
  },

  toggleFavorite: (rawSymbol) => {
    const symbol = rawSymbol.trim().toUpperCase();
    const prev = get().favorites;
    const next = prev.includes(symbol)
      ? prev.filter((item) => item !== symbol)
      : [...prev, symbol];
    set({ favorites: next });
    safeWrite(STORAGE_KEYS.favorites, JSON.stringify(next));
  },

  hydrateFromStorage: () => {
    if (get().hydrated || typeof window === "undefined") {
      return;
    }

    let mode: WalletScope = "DEMO";
    let hideBalances = false;
    let favorites = DEFAULT_FAVORITES;

    try {
      const savedMode = window.localStorage.getItem(STORAGE_KEYS.accountMode);
      if (savedMode === "DEMO" || savedMode === "STANDARD") {
        mode = savedMode;
      }

      hideBalances = window.localStorage.getItem(STORAGE_KEYS.hideBalances) === "1";

      const rawFavs = window.localStorage.getItem(STORAGE_KEYS.favorites);
      if (rawFavs) {
        const parsed = JSON.parse(rawFavs) as unknown;
        if (Array.isArray(parsed)) {
          favorites = parsed.filter((s): s is string => typeof s === "string");
        }
      }
    } catch {
      // Use clean defaults on parse/storage issues
    }

    set({ mode, hideBalances, favorites, hydrated: true });
  },
}));
