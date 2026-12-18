import { create } from "zustand";
import {
  authApi,
  onSessionExpired,
  refreshSession,
  setAccessToken,
  subscribeAccessToken,
} from "@/lib/api-client";
import { clearQueryCache } from "@/lib/query-client";
import { useAccountModeStore } from "@/stores/account-mode-store";
import { useGuestSandboxStore } from "@/stores/guest-sandbox-store";
import type { LoginPayload, RegisterPayload, UserDTO } from "@/types/auth";

interface AuthState {
  user: UserDTO | null;
  isAuthenticated: boolean;
  hydrated: boolean;
  isLoading: boolean;
  setSession: (user: UserDTO, accessToken: string) => void;
  clearSession: () => void;
  bootstrap: () => Promise<void>;
  login: (payload: LoginPayload) => Promise<UserDTO>;
  register: (payload: RegisterPayload) => Promise<UserDTO>;
  logout: () => Promise<void>;
}

let bootstrapPromise: Promise<void> | null = null;
let listenersBound = false;

export const useAuthStore = create<AuthState>((set) => ({
  user: null,
  isAuthenticated: false,
  hydrated: false,
  isLoading: false,

  setSession: (user, accessToken) => {
    setAccessToken(accessToken);
    set({ user, isAuthenticated: true, hydrated: true });
  },

  clearSession: () => {
    setAccessToken(null);
    clearQueryCache();
    set({ user: null, isAuthenticated: false, hydrated: true });
  },

  bootstrap: async () => {
    if (!listenersBound) {
      listenersBound = true;
      subscribeAccessToken((token) => {
        if (!token) {
          set((state) =>
            state.isAuthenticated ? { user: null, isAuthenticated: false } : state,
          );
        }
      });
      onSessionExpired(() => {
        clearQueryCache();
        set({ user: null, isAuthenticated: false, hydrated: true });
      });
    }

    if (bootstrapPromise) {
      return bootstrapPromise;
    }

    bootstrapPromise = (async () => {
      set({ isLoading: true });
      try {
        const session = await refreshSession();
        if (session) {
          useGuestSandboxStore.getState().clearOnConnect();
          set({
            user: session.user,
            isAuthenticated: true,
            hydrated: true,
            isLoading: false,
          });
        } else {
          set({
            user: null,
            isAuthenticated: false,
            hydrated: true,
            isLoading: false,
          });
        }
      } catch {
        set({
          user: null,
          isAuthenticated: false,
          hydrated: true,
          isLoading: false,
        });
      } finally {
        bootstrapPromise = null;
      }
    })();

    return bootstrapPromise;
  },

  login: async (payload) => {
    const data = await authApi.login(payload);
    // Wipe guest dummy sandbox & stale query caches cleanly and default connected user to STANDARD (0.00 balance)
    clearQueryCache();
    useGuestSandboxStore.getState().clearOnConnect();
    useAccountModeStore.getState().setMode("STANDARD");
    set({
      user: data.user,
      isAuthenticated: true,
      hydrated: true,
    });
    return data.user;
  },

  register: async (payload) => {
    const data = await authApi.register(payload);
    return data.user;
  },

  logout: async () => {
    try {
      await authApi.logout();
    } finally {
      clearQueryCache();
      useGuestSandboxStore.getState().resetToDefault();
      useAccountModeStore.getState().setMode("DEMO");
      set({
        user: null,
        isAuthenticated: false,
        hydrated: true,
      });
    }
  },
}));
