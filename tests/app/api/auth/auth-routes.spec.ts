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
import { POST as logout } from "@/app/api/auth/logout/route";

const APP_ORIGIN = "https://app.example.com";
const sameOrigin = { origin: APP_ORIGIN };
const jsonSameOrigin = {
  origin: APP_ORIGIN,
  "content-type": "application/json",
};
const validLogin = {
  organizationSlug: "acme",
  email: "a@b.c",
  password: "secret",
};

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
      headers: jsonSameOrigin,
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
      { method: "POST", headers: sameOrigin },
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
      headers: sameOrigin,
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

describe("BFF auth routes reject cross-site requests (CSRF)", () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal("fetch", fetchMock);
    mockGetRefreshToken.mockResolvedValue("old-refresh");
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  const routes = [
    ["login", login, "/api/auth/login"],
    ["refresh", refresh, "/api/auth/refresh"],
    ["logout", logout, "/api/auth/logout"],
  ] as const;

  const badOrigins: Array<[string, Record<string, string>]> = [
    ["a missing Origin", { "content-type": "application/json" }],
    [
      "a foreign Origin",
      { origin: "https://evil.example", "content-type": "application/json" },
    ],
    [
      "a lookalike Origin",
      {
        origin: "https://app.example.com.evil.example",
        "content-type": "application/json",
      },
    ],
  ];

  for (const [name, handler, path] of routes) {
    for (const [label, headers] of badOrigins) {
      it(`Given: ${label} When: calling ${name} Then: 403 without calling the backend or touching cookies`, async () => {
        const request = new NextRequest(`${APP_ORIGIN}${path}`, {
          method: "POST",
          headers,
          body: JSON.stringify(validLogin),
        });

        const response = await handler(request);
        const body = await response.json();

        expect(response.status).toBe(403);
        expect(body).toEqual({
          success: false,
          message: "Cross-origin request rejected",
        });
        expect(fetchMock).not.toHaveBeenCalled();
        expect(mockSetAuthCookies).not.toHaveBeenCalled();
        expect(mockClearAuthCookies).not.toHaveBeenCalled();
      });
    }
  }

  it("Given: a same-origin logout When: calling logout Then: cookies are cleared (unchanged)", async () => {
    const request = new NextRequest(`${APP_ORIGIN}/api/auth/logout`, {
      method: "POST",
      headers: sameOrigin,
    });

    const response = await logout(request);

    expect(response.status).toBe(200);
    expect(mockClearAuthCookies).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["text/plain;charset=UTF-8"],
    ["application/x-www-form-urlencoded"],
    ["multipart/form-data; boundary=x"],
  ])(
    "Given: a same-origin login with Content-Type %s When: logging in Then: 415 without calling the backend",
    async (contentType) => {
      const request = new NextRequest(`${APP_ORIGIN}/api/auth/login`, {
        method: "POST",
        headers: { origin: APP_ORIGIN, "content-type": contentType },
        body: JSON.stringify(validLogin),
      });

      const response = await login(request);
      const body = await response.json();

      expect(response.status).toBe(415);
      expect(body).toEqual({
        success: false,
        message: "Content-Type must be application/json",
      });
      expect(fetchMock).not.toHaveBeenCalled();
      expect(mockSetAuthCookies).not.toHaveBeenCalled();
    },
  );

  it.each([
    ["a missing organizationSlug", { email: "a@b.c", password: "secret" }],
    ["an empty organizationSlug", { ...validLogin, organizationSlug: "" }],
    [
      "an organizationSlug with a line break",
      { ...validLogin, organizationSlug: "acme\r\nX-Injected: 1" },
    ],
    ["an invalid email", { ...validLogin, email: "not-an-email" }],
    ["an empty password", { ...validLogin, password: "" }],
    ["a non-string password", { ...validLogin, password: 123 }],
  ])(
    "Given: %s When: logging in Then: 400 without calling the backend",
    async (_label, payload) => {
      const request = new NextRequest(`${APP_ORIGIN}/api/auth/login`, {
        method: "POST",
        headers: jsonSameOrigin,
        body: JSON.stringify(payload),
      });

      const response = await login(request);
      const body = await response.json();

      expect(response.status).toBe(400);
      expect(body).toEqual({
        success: false,
        message: "Invalid login request",
      });
      expect(fetchMock).not.toHaveBeenCalled();
      expect(mockSetAuthCookies).not.toHaveBeenCalled();
    },
  );

  it("Given: a body that is not JSON When: logging in Then: 400 without calling the backend", async () => {
    const request = new NextRequest(`${APP_ORIGIN}/api/auth/login`, {
      method: "POST",
      headers: jsonSameOrigin,
      body: "{not json",
    });

    const response = await login(request);

    expect(response.status).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("BFF auth routes forward the client IP to the backend", () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal("fetch", fetchMock);
    vi.stubEnv("BFF_SHARED_SECRET", "s3cret");
    mockGetRefreshToken.mockResolvedValue("old-refresh");
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it("Given: a shared secret When: logging in Then: the backend gets X-Client-IP and X-BFF-Secret", async () => {
    fetchMock.mockResolvedValue(backendOk({ ...tokens, user: { id: "u1" } }));
    const request = new NextRequest(`${APP_ORIGIN}/api/auth/login`, {
      method: "POST",
      headers: { ...jsonSameOrigin, "x-forwarded-for": "203.0.113.7" },
      body: JSON.stringify(validLogin),
    });

    await login(request);

    const headers = new Headers((fetchMock.mock.calls[0] as [string, RequestInit])[1].headers);
    expect(headers.get("x-client-ip")).toBe("203.0.113.7");
    expect(headers.get("x-bff-secret")).toBe("s3cret");
  });

  it("Given: a shared secret When: refreshing Then: the backend gets X-Client-IP and X-BFF-Secret", async () => {
    fetchMock.mockResolvedValue(backendOk({ ...tokens }));
    const request = new NextRequest(`${APP_ORIGIN}/api/auth/refresh`, {
      method: "POST",
      headers: { ...sameOrigin, "x-real-ip": "203.0.113.8" },
    });

    await refresh(request);

    const headers = new Headers((fetchMock.mock.calls[0] as [string, RequestInit])[1].headers);
    expect(headers.get("x-client-ip")).toBe("203.0.113.8");
    expect(headers.get("x-bff-secret")).toBe("s3cret");
  });
});

describe("BFF refresh when another tab already rotated the token", () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal("fetch", fetchMock);
    mockGetRefreshToken.mockResolvedValue("old-refresh");
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("Given: the backend answers 409 refresh_token_rotated When: refreshing Then: 409 and the cookies stay", async () => {
    fetchMock.mockResolvedValue(
      new Response(
        JSON.stringify({ success: false, error: "refresh_token_rotated" }),
        { status: 409, headers: { "content-type": "application/json" } },
      ),
    );

    const response = await refresh(
      new NextRequest(`${APP_ORIGIN}/api/auth/refresh`, {
        method: "POST",
        headers: sameOrigin,
      }),
    );
    const body = await response.json();

    expect(response.status).toBe(409);
    expect(body).toEqual({
      success: false,
      message: "Refresh token already rotated",
    });
    expect(mockClearAuthCookies).not.toHaveBeenCalled();
    expect(mockSetAuthCookies).not.toHaveBeenCalled();
  });
});
