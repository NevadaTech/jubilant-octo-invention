import { create } from "zustand";
import { persist, createJSONStorage } from "zustand/middleware";
import type { User } from "@/modules/authentication/domain/entities/user";
import type { LoginCredentials } from "@/modules/authentication/domain/ports/auth-repository.port";
import { getContainer } from "@/config/di/container";
import { TokenService } from "@/modules/authentication/infrastructure/services/token.service";
import { AuthApiError } from "@/modules/authentication/infrastructure/errors/auth-api.error";
import { refreshSession } from "@/modules/authentication/infrastructure/services/session-refresh";
import { UserMapper } from "@/modules/authentication/infrastructure/mappers/user.mapper";

interface AuthState {
  user: User | null;
  isAuthenticated: boolean;
  isLoading: boolean;
  isHydrated: boolean;
  error: string | null;
}

interface AuthActions {
  login: (credentials: LoginCredentials) => Promise<void>;
  logout: () => Promise<void>;
  forceLogout: () => Promise<void>;
  hydrate: () => Promise<void>;
  setHydrated: (hydrated: boolean) => void;
  clearError: () => void;
}

type AuthStore = AuthState & AuthActions;

const authRepository = getContainer().authRepository;

export const useAuthStore = create<AuthStore>()(
  persist(
    (set, _get) => ({
      // State
      user: null,
      isAuthenticated: false,
      isLoading: false,
      isHydrated: false,
      error: null,

      // Actions
      login: async (credentials: LoginCredentials) => {
        set({ isLoading: true, error: null });

        try {
          const { user } = await authRepository.login(credentials);

          set({
            user,
            isAuthenticated: true,
            isHydrated: true,
            isLoading: false,
            error: null,
          });
        } catch (error) {
          const message =
            error instanceof Error ? error.message : "Login failed";
          set({
            user: null,
            isAuthenticated: false,
            isLoading: false,
            error: message,
          });
          throw error;
        }
      },

      logout: async () => {
        set({ isLoading: true });

        try {
          await authRepository.logout();
        } finally {
          set({
            user: null,
            isAuthenticated: false,
            isLoading: false,
            error: null,
          });
        }
      },

      forceLogout: async () => {
        // Start the BFF logout first: it reads the org slug before the local
        // session is cleared, and it clears the access, refresh and
        // nevada_session cookies. Without it the session marker lets the
        // route guard send the user back to the dashboard (NEV-165).
        const serverLogout = authRepository.logout().catch(() => undefined);

        // Local state is cleared at once, without waiting for the network
        TokenService.clearSession();
        set({
          user: null,
          isAuthenticated: false,
          isLoading: false,
          error: null,
        });

        await serverLogout;
      },

      hydrate: async () => {
        const hasSession = TokenService.hasValidSession();

        if (!hasSession) {
          if (!TokenService.getUser()) {
            set({ isHydrated: true, isAuthenticated: false, user: null });
            return;
          }

          // The access token expired but the refresh session may still be
          // valid (the route guard let us in on the session marker): refresh
          // through the shared single-flight path instead of logging out.
          set({ isLoading: true });
          const outcome = await refreshSession();
          // Re-read: a successful refresh merges the latest user data.
          const storedUser =
            outcome === "expired" ? null : TokenService.getUser();

          if (!storedUser) {
            TokenService.clearSession();
            set({
              user: null,
              isAuthenticated: false,
              isLoading: false,
              isHydrated: true,
            });
            return;
          }

          // refreshed / rotated: the cookies hold a valid session.
          // unavailable: transient failure; keep the user, the next 401
          // refreshes again.
          set({
            user: UserMapper.toDomain(storedUser),
            isAuthenticated: true,
            isLoading: false,
            isHydrated: true,
          });
          return;
        }

        set({ isLoading: true });

        try {
          // Check if token is about to expire and refresh via BFF
          if (TokenService.isTokenAboutToExpire()) {
            await authRepository.refreshToken().catch((error: unknown) => {
              // A transient refresh failure keeps the still-valid session;
              // the next 401 will refresh again.
              if (error instanceof AuthApiError && error.statusCode === 503) {
                return;
              }
              throw error;
            });
          }

          const user = await authRepository.getCurrentUser();

          if (user) {
            set({
              user,
              isAuthenticated: true,
              isLoading: false,
              isHydrated: true,
            });
          } else {
            TokenService.clearSession();
            set({
              user: null,
              isAuthenticated: false,
              isLoading: false,
              isHydrated: true,
            });
          }
        } catch {
          TokenService.clearSession();
          set({
            user: null,
            isAuthenticated: false,
            isLoading: false,
            isHydrated: true,
          });
        }
      },

      setHydrated: (hydrated: boolean) => {
        set({ isHydrated: hydrated });
      },

      clearError: () => {
        set({ error: null });
      },
    }),
    {
      name: "nevada-auth-store",
      storage: createJSONStorage(() => localStorage),
      partialize: (state) => ({
        // Only persist minimal data, tokens are handled by TokenService
        isAuthenticated: state.isAuthenticated,
      }),
      onRehydrateStorage: () => (state) => {
        if (state) {
          state.setHydrated(true);
        }
      },
    },
  ),
);
