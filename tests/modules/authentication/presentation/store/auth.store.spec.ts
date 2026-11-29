import { describe, it, expect, beforeEach, vi } from "vitest";
import { User } from "@/modules/authentication/domain/entities/user";
import { Session } from "@/modules/authentication/domain/value-objects/session";

// Use vi.hoisted to avoid temporal dead zone with vi.mock hoisting
const { mockAuthRepository, mockTokenService, mockRefreshSession } = vi.hoisted(
  () => ({
    mockRefreshSession: vi.fn(),
    mockAuthRepository: {
      login: vi.fn(),
      logout: vi.fn(),
      getCurrentUser: vi.fn(),
      refreshToken: vi.fn(),
    },
    mockTokenService: {
      hasValidSession: vi.fn(),
      hasValidToken: vi.fn(),
      isTokenAboutToExpire: vi.fn(),
      clearSession: vi.fn(),
      clearTokens: vi.fn(),
      setUser: vi.fn(),
      getUser: vi.fn(),
      setExpiresAt: vi.fn(),
      getOrganizationSlug: vi.fn(),
      setOrganizationSlug: vi.fn(),
      setOrganizationId: vi.fn(),
      getAccessToken: vi.fn().mockReturnValue(null),
      getRefreshToken: vi.fn().mockReturnValue(null),
      setTokens: vi.fn(),
    },
  }),
);

vi.mock("@/config/di/container", () => ({
  getContainer: () => ({ authRepository: mockAuthRepository }),
}));

vi.mock(
  "@/modules/authentication/infrastructure/services/session-refresh",
  () => ({ refreshSession: mockRefreshSession }),
);

vi.mock(
  "@/modules/authentication/infrastructure/services/token.service",
  () => ({
    TokenService: mockTokenService,
  }),
);

import { useAuthStore } from "@/modules/authentication/presentation/store/auth.store";
import { TokenService } from "@/modules/authentication/infrastructure/services/token.service";
import { AuthApiError } from "@/modules/authentication/infrastructure/errors/auth-api.error";
import { UserMapper } from "@/modules/authentication/infrastructure/mappers/user.mapper";
import type { StoredUser } from "@/modules/authentication/infrastructure/services/token.service";

const storedUser: StoredUser = {
  id: "user-1",
  email: "john@test.com",
  username: "johndoe",
  firstName: "John",
  lastName: "Doe",
  roles: ["ADMIN"],
  permissions: ["PRODUCTS:READ"],
};

const { getState, setState } = useAuthStore;

function resetStore(): void {
  setState({
    user: null,
    isAuthenticated: false,
    isLoading: false,
    isHydrated: false,
    error: null,
  });
}

function createTestUser(): User {
  return User.create({
    id: "user-1",
    email: "john@test.com",
    username: "johndoe",
    firstName: "John",
    lastName: "Doe",
    roles: ["ADMIN"],
    permissions: ["PRODUCTS:READ"],
  });
}

function createTestSession(): Session {
  return Session.create(new Date(Date.now() + 3600000));
}

describe("useAuthStore", () => {
  beforeEach(() => {
    resetStore();
    vi.clearAllMocks();
  });

  describe("initial state", () => {
    it("Given: a fresh store When: reading state Then: should have correct defaults", () => {
      const state = getState();
      expect(state.user).toBeNull();
      expect(state.isAuthenticated).toBe(false);
      expect(state.isLoading).toBe(false);
      expect(state.isHydrated).toBe(false);
      expect(state.error).toBeNull();
    });
  });

  describe("login", () => {
    it("Given: valid credentials When: login succeeds Then: should set user and isAuthenticated", async () => {
      const user = createTestUser();
      const session = createTestSession();
      mockAuthRepository.login.mockResolvedValue({ user, session });

      await getState().login({
        organizationSlug: "test-org",
        email: "john@test.com",
        password: "password123",
      });

      const state = getState();
      expect(state.user).toBe(user);
      expect(state.isAuthenticated).toBe(true);
      expect(state.isHydrated).toBe(true);
      expect(state.isLoading).toBe(false);
      expect(state.error).toBeNull();
    });

    it("Given: valid credentials When: login starts Then: should set isLoading true and clear error", async () => {
      let resolveLogin!: (value: unknown) => void;
      mockAuthRepository.login.mockReturnValue(
        new Promise((resolve) => {
          resolveLogin = resolve;
        }),
      );
      setState({ error: "previous error" });

      const loginPromise = getState().login({
        organizationSlug: "test-org",
        email: "john@test.com",
        password: "password123",
      });

      expect(getState().isLoading).toBe(true);
      expect(getState().error).toBeNull();

      resolveLogin({ user: createTestUser(), session: createTestSession() });
      await loginPromise;
    });

    it("Given: invalid credentials When: login fails Then: should set error and clear user", async () => {
      const errorMessage = "Invalid email or password";
      mockAuthRepository.login.mockRejectedValue(new Error(errorMessage));

      await expect(
        getState().login({
          organizationSlug: "test-org",
          email: "wrong@test.com",
          password: "wrongpass",
        }),
      ).rejects.toThrow(errorMessage);

      const state = getState();
      expect(state.user).toBeNull();
      expect(state.isAuthenticated).toBe(false);
      expect(state.isLoading).toBe(false);
      expect(state.error).toBe(errorMessage);
    });

    it("Given: non-Error rejection When: login fails Then: should set generic error message", async () => {
      mockAuthRepository.login.mockRejectedValue("network failure");

      await expect(
        getState().login({
          organizationSlug: "test-org",
          email: "john@test.com",
          password: "password123",
        }),
      ).rejects.toBe("network failure");

      expect(getState().error).toBe("Login failed");
    });
  });

  describe("logout", () => {
    it("Given: authenticated user When: logout succeeds Then: should clear user and authentication state", async () => {
      setState({
        user: createTestUser(),
        isAuthenticated: true,
        isHydrated: true,
      });
      mockAuthRepository.logout.mockResolvedValue(undefined);

      await getState().logout();

      const state = getState();
      expect(state.user).toBeNull();
      expect(state.isAuthenticated).toBe(false);
      expect(state.isLoading).toBe(false);
      expect(state.error).toBeNull();
    });

    it("Given: authenticated user When: logout API fails Then: should still clear local state", async () => {
      setState({
        user: createTestUser(),
        isAuthenticated: true,
      });
      mockAuthRepository.logout.mockRejectedValue(new Error("Network error"));

      await expect(getState().logout()).rejects.toThrow("Network error");

      const state = getState();
      expect(state.user).toBeNull();
      expect(state.isAuthenticated).toBe(false);
      expect(state.isLoading).toBe(false);
    });
  });

  describe("forceLogout", () => {
    it("Given: authenticated user When: forceLogout called Then: should clear local state at once and the server cookies through the BFF logout", async () => {
      setState({
        user: createTestUser(),
        isAuthenticated: true,
        isHydrated: true,
      });
      let finishLogout!: () => void;
      mockAuthRepository.logout.mockReturnValue(
        new Promise<void>((resolve) => (finishLogout = resolve)),
      );

      const pending = getState().forceLogout();

      // Local state is cleared synchronously, before the BFF answers
      expect(TokenService.clearSession).toHaveBeenCalled();
      expect(getState().isAuthenticated).toBe(false);
      // The BFF logout clears the access, refresh and nevada_session cookies (NEV-165:
      // otherwise the session marker sends the user straight back to the dashboard)
      expect(mockAuthRepository.logout).toHaveBeenCalledTimes(1);

      let settled = false;
      void pending.then(() => (settled = true));
      await Promise.resolve();
      expect(settled).toBe(false);
      finishLogout();
      await pending;
      expect(settled).toBe(true);
      const state = getState();
      expect(state.user).toBeNull();
      expect(state.isAuthenticated).toBe(false);
      expect(state.isLoading).toBe(false);
      expect(state.error).toBeNull();
    });

    it("Given: the BFF logout fails When: forceLogout called Then: should still resolve with the local session cleared", async () => {
      setState({
        user: createTestUser(),
        isAuthenticated: true,
        isHydrated: true,
      });
      mockAuthRepository.logout.mockRejectedValue(new Error("offline"));

      await expect(getState().forceLogout()).resolves.toBeUndefined();

      expect(TokenService.clearSession).toHaveBeenCalled();
      expect(getState().isAuthenticated).toBe(false);
    });
  });

  describe("hydrate", () => {
    it("Given: no valid session When: hydrating Then: should set isHydrated true without user", async () => {
      mockTokenService.hasValidSession.mockReturnValue(false);

      await getState().hydrate();

      const state = getState();
      expect(state.isHydrated).toBe(true);
      expect(state.isAuthenticated).toBe(false);
      expect(state.user).toBeNull();
    });

    it("Given: valid non-expiring session When: hydrating Then: should set user from getCurrentUser", async () => {
      const user = createTestUser();
      mockTokenService.hasValidSession.mockReturnValue(true);
      mockTokenService.isTokenAboutToExpire.mockReturnValue(false);
      mockAuthRepository.getCurrentUser.mockResolvedValue(user);

      await getState().hydrate();

      const state = getState();
      expect(state.user).toBe(user);
      expect(state.isAuthenticated).toBe(true);
      expect(state.isHydrated).toBe(true);
      expect(state.isLoading).toBe(false);
      expect(mockRefreshSession).not.toHaveBeenCalled();
      expect(mockAuthRepository.refreshToken).not.toHaveBeenCalled();
    });

    describe("with an expired (or missing) stored expiry (NEV-165)", () => {
      beforeEach(() => {
        mockTokenService.hasValidSession.mockReturnValue(false);
      });

      it("Given: no stored user When: hydrating Then: logged out without refreshing (unchanged)", async () => {
        mockTokenService.getUser.mockReturnValue(null);

        await getState().hydrate();

        expect(mockRefreshSession).not.toHaveBeenCalled();
        expect(getState()).toMatchObject({
          user: null,
          isAuthenticated: false,
          isHydrated: true,
          isLoading: false,
        });
      });

      it("Given: a stored user When: the shared refresh succeeds Then: authenticated with the stored user as refreshed", async () => {
        const refreshedUser = { ...storedUser, firstName: "Johnny" };
        mockTokenService.getUser
          .mockReturnValueOnce(storedUser)
          .mockReturnValue(refreshedUser);
        mockRefreshSession.mockResolvedValue("refreshed");

        await getState().hydrate();

        expect(mockRefreshSession).toHaveBeenCalledTimes(1);
        expect(mockAuthRepository.refreshToken).not.toHaveBeenCalled();
        expect(TokenService.clearSession).not.toHaveBeenCalled();
        expect(getState()).toMatchObject({
          user: UserMapper.toDomain(refreshedUser),
          isAuthenticated: true,
          isHydrated: true,
          isLoading: false,
        });
      });

      it("Given: a stored user When: another tab already rotated the token Then: authenticated", async () => {
        mockTokenService.getUser.mockReturnValue(storedUser);
        mockRefreshSession.mockResolvedValue("rotated");

        await getState().hydrate();

        expect(mockRefreshSession).toHaveBeenCalledTimes(1);
        expect(TokenService.clearSession).not.toHaveBeenCalled();
        expect(getState()).toMatchObject({
          user: UserMapper.toDomain(storedUser),
          isAuthenticated: true,
          isHydrated: true,
          isLoading: false,
        });
      });

      it("Given: a stored user When: the refresh session is over (expired) Then: the session is cleared and logged out", async () => {
        mockTokenService.getUser.mockReturnValue(storedUser);
        mockRefreshSession.mockResolvedValue("expired");

        await getState().hydrate();

        expect(mockRefreshSession).toHaveBeenCalledTimes(1);
        expect(TokenService.clearSession).toHaveBeenCalledTimes(1);
        expect(getState()).toMatchObject({
          user: null,
          isAuthenticated: false,
          isHydrated: true,
          isLoading: false,
        });
      });

      it("Given: a stored user When: the refresh is temporarily unavailable Then: stays logged in with the stored user (the next 401 retries)", async () => {
        mockTokenService.getUser.mockReturnValue(storedUser);
        mockRefreshSession.mockResolvedValue("unavailable");

        await getState().hydrate();

        expect(mockRefreshSession).toHaveBeenCalledTimes(1);
        expect(TokenService.clearSession).not.toHaveBeenCalled();
        expect(getState()).toMatchObject({
          user: UserMapper.toDomain(storedUser),
          isAuthenticated: true,
          isHydrated: true,
          isLoading: false,
        });
      });
    });

    it("Given: session about to expire When: hydrating Then: should refresh via BFF before fetching user", async () => {
      const user = createTestUser();
      mockTokenService.hasValidSession.mockReturnValue(true);
      mockTokenService.isTokenAboutToExpire.mockReturnValue(true);
      mockAuthRepository.refreshToken.mockResolvedValue(createTestSession());
      mockAuthRepository.getCurrentUser.mockResolvedValue(user);

      await getState().hydrate();

      expect(mockAuthRepository.refreshToken).toHaveBeenCalledWith();
      expect(getState().user).toBe(user);
      expect(getState().isAuthenticated).toBe(true);
    });

    it("Given: session about to expire When: the refresh is temporarily unavailable (503) Then: should keep the still-valid session", async () => {
      const user = createTestUser();
      mockTokenService.hasValidSession.mockReturnValue(true);
      mockTokenService.isTokenAboutToExpire.mockReturnValue(true);
      mockAuthRepository.refreshToken.mockRejectedValue(
        new AuthApiError(
          "Token refresh temporarily unavailable",
          "serverError",
          503,
        ),
      );
      mockAuthRepository.getCurrentUser.mockResolvedValue(user);

      await getState().hydrate();

      expect(TokenService.clearSession).not.toHaveBeenCalled();
      expect(getState().user).toBe(user);
      expect(getState().isAuthenticated).toBe(true);
    });

    it("Given: session about to expire When: the refresh is rejected (401) Then: should clear the session", async () => {
      mockTokenService.hasValidSession.mockReturnValue(true);
      mockTokenService.isTokenAboutToExpire.mockReturnValue(true);
      mockAuthRepository.refreshToken.mockRejectedValue(
        new AuthApiError("Token refresh failed", "unauthorized", 401),
      );

      await getState().hydrate();

      expect(TokenService.clearSession).toHaveBeenCalled();
      expect(getState().isAuthenticated).toBe(false);
    });

    it("Given: valid session but getCurrentUser returns null When: hydrating Then: should clear session", async () => {
      mockTokenService.hasValidSession.mockReturnValue(true);
      mockTokenService.isTokenAboutToExpire.mockReturnValue(false);
      mockAuthRepository.getCurrentUser.mockResolvedValue(null);

      await getState().hydrate();

      expect(TokenService.clearSession).toHaveBeenCalled();
      const state = getState();
      expect(state.user).toBeNull();
      expect(state.isAuthenticated).toBe(false);
      expect(state.isHydrated).toBe(true);
    });

    it("Given: valid session but getCurrentUser throws When: hydrating Then: should clear session", async () => {
      mockTokenService.hasValidSession.mockReturnValue(true);
      mockTokenService.isTokenAboutToExpire.mockReturnValue(false);
      mockAuthRepository.getCurrentUser.mockRejectedValue(
        new Error("Network error"),
      );

      await getState().hydrate();

      expect(TokenService.clearSession).toHaveBeenCalled();
      const state = getState();
      expect(state.user).toBeNull();
      expect(state.isAuthenticated).toBe(false);
      expect(state.isHydrated).toBe(true);
    });
  });

  describe("setHydrated", () => {
    it("Given: isHydrated is false When: setting to true Then: should update isHydrated", () => {
      getState().setHydrated(true);
      expect(getState().isHydrated).toBe(true);
    });
  });

  describe("clearError", () => {
    it("Given: an error in state When: clearing error Then: should set error to null", () => {
      setState({ error: "Something went wrong" });
      getState().clearError();
      expect(getState().error).toBeNull();
    });

    it("Given: no error in state When: clearing error Then: should remain null", () => {
      getState().clearError();
      expect(getState().error).toBeNull();
    });
  });
});
