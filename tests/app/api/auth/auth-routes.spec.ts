import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { NextRequest } from "next/server";

const { mockSetAuthCookies, mockClearAuthCookies, mockGetRefreshToken } =
  vi.hoisted(() => ({
    mockSetAuthCookies: vi.fn(),
    mockClearAuthCookies: vi.fn(),
    mockGetRefreshToken: vi.fn(),
  }));

vi.mock("@/app/api/auth/cookies", () => ({
  setAuthCookies: mockSetAuthCookies,
  clearAuthCookies: mockClearAuthCookies,
  getRefreshTokenFromCookie: mockGetRefreshToken,
  getAccessTokenFromCookie: vi.fn(),
}));

import { POST as login } from "@/app/api/auth/login/route";
import { POST as refresh } from "@/app/api/auth/refresh/route";

const tokens = {
  accessToken: "access-jwt",
  refreshToken: "refresh-jwt",
  accessTokenExpiresAt: "2030-01-01T00:00:00.000Z",
  refreshTokenExpiresAt: "2030-02-01T00:00:00.000Z",
};

function backendOk(data: unknown) {
  return new Response(JSON.stringify({ success: true, data }), {
    status: 200,
    headers: { "content-type": "application/json" },
  });
}

describe("BFF auth routes keep tokens out of the browser", () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("Given: a successful login When: the BFF responds Then: tokens go to cookies and the body has neither token", async () => {
    fetchMock.mockResolvedValue(
      backendOk({ ...tokens, user: { id: "u1", email: "a@b.c" } }),
    );
    const request = new NextRequest("https://app.example.com/api/auth/login", {
      method: "POST",
      body: JSON.stringify({
        organizationSlug: "acme",
        email: "a@b.c",
        password: "secret",
      }),
    });

    const response = await login(request);
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(mockSetAuthCookies).toHaveBeenCalledWith(
      "access-jwt",
      "refresh-jwt",
      tokens.accessTokenExpiresAt,
      tokens.refreshTokenExpiresAt,
    );
    expect(body.data.accessToken).toBeUndefined();
    expect(body.data.refreshToken).toBeUndefined();
    expect(body.data.accessTokenExpiresAt).toBe(tokens.accessTokenExpiresAt);
    expect(body.data.user).toEqual({ id: "u1", email: "a@b.c" });
    expect(JSON.stringify(body)).not.toContain("access-jwt");
    expect(JSON.stringify(body)).not.toContain("refresh-jwt");
  });

  it("Given: a successful refresh When: the BFF responds Then: tokens go to cookies and the body has neither token", async () => {
    mockGetRefreshToken.mockResolvedValue("old-refresh");
    fetchMock.mockResolvedValue(backendOk({ ...tokens, user: { id: "u1" } }));
    const request = new NextRequest(
      "https://app.example.com/api/auth/refresh",
      { method: "POST" },
    );

    const response = await refresh(request);
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(mockSetAuthCookies).toHaveBeenCalledWith(
      "access-jwt",
      "refresh-jwt",
      tokens.accessTokenExpiresAt,
      tokens.refreshTokenExpiresAt,
    );
    expect(body.data.accessToken).toBeUndefined();
    expect(body.data.refreshToken).toBeUndefined();
    expect(body.data.accessTokenExpiresAt).toBe(tokens.accessTokenExpiresAt);
    expect(body.data.user).toEqual({ id: "u1" });
    expect(JSON.stringify(body)).not.toContain("access-jwt");
  });
});

describe("BFF refresh keeps the session on transient backend failures", () => {
  const fetchMock = vi.fn();

  function refreshRequest() {
    return new NextRequest("https://app.example.com/api/auth/refresh", {
      method: "POST",
    });
  }

  function backendError(status: number, body: unknown = { success: false }) {
    return new Response(JSON.stringify(body), {
      status,
      headers: { "content-type": "application/json" },
    });
  }

  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal("fetch", fetchMock);
    mockGetRefreshToken.mockResolvedValue("old-refresh");
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it.each([401, 403])(
    "Given: the backend rejects the refresh with %i When: refreshing Then: cookies are cleared and the status is kept",
    async (status) => {
      fetchMock.mockResolvedValue(
        backendError(status, { success: false, message: "token_invalid" }),
      );

      const response = await refresh(refreshRequest());

      expect(response.status).toBe(status);
      expect(mockClearAuthCookies).toHaveBeenCalledTimes(1);
      expect(mockSetAuthCookies).not.toHaveBeenCalled();
    },
  );

  it.each([400, 429, 500, 502, 503])(
    "Given: the backend answers %i When: refreshing Then: 503 and the cookies stay",
    async (status) => {
      fetchMock.mockResolvedValue(backendError(status));

      const response = await refresh(refreshRequest());
      const body = await response.json();

      expect(response.status).toBe(503);
      expect(body).toEqual({
        success: false,
        message: "Refresh temporarily unavailable",
      });
      expect(mockClearAuthCookies).not.toHaveBeenCalled();
      expect(mockSetAuthCookies).not.toHaveBeenCalled();
    },
  );

  it("Given: the backend is unreachable When: refreshing Then: 503 and the cookies stay", async () => {
    fetchMock.mockRejectedValue(new TypeError("fetch failed"));

    const response = await refresh(refreshRequest());

    expect(response.status).toBe(503);
    expect(mockClearAuthCookies).not.toHaveBeenCalled();
  });

  it("Given: the backend answers an HTML error page (cold start) When: refreshing Then: 503 and the cookies stay", async () => {
    fetchMock.mockResolvedValue(
      new Response("<html>Service waking up</html>", {
        status: 200,
        headers: { "content-type": "text/html" },
      }),
    );

    const response = await refresh(refreshRequest());

    expect(response.status).toBe(503);
    expect(mockClearAuthCookies).not.toHaveBeenCalled();
    expect(mockSetAuthCookies).not.toHaveBeenCalled();
  });

  it("Given: no refresh cookie When: refreshing Then: 401 without calling the backend (unchanged)", async () => {
    mockGetRefreshToken.mockResolvedValue(undefined);

    const response = await refresh(refreshRequest());

    expect(response.status).toBe(401);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
