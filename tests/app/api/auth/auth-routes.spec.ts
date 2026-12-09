import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { NextRequest } from "next/server";

const {
  mockSetAuthCookies,
  mockClearAuthCookies,
  mockGetRefreshToken,
  mockGetAccessToken,
  mockEnv,
} = vi.hoisted(() => ({
  mockSetAuthCookies: vi.fn(),
  mockClearAuthCookies: vi.fn(),
  mockGetRefreshToken: vi.fn(),
  mockGetAccessToken: vi.fn(),
  mockEnv: {
    NEXT_PUBLIC_API_URL: "https://api.validated.example",
    API_PROXY_TIMEOUT_MS: 30000,
    API_PROXY_EXPORT_TIMEOUT_MS: 55000,
  },
}));

vi.mock("@/config/env", () => ({ env: mockEnv }));

// The cookie writers run for real (spied) so tests can assert Set-Cookie.
vi.mock("@/app/api/auth/cookies", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@/app/api/auth/cookies")>();
  mockSetAuthCookies.mockImplementation(actual.setAuthCookies);
  mockClearAuthCookies.mockImplementation(actual.clearAuthCookies);
  return {
    setAuthCookies: mockSetAuthCookies,
    clearAuthCookies: mockClearAuthCookies,
    getRefreshTokenFromCookie: mockGetRefreshToken,
    getAccessTokenFromCookie: mockGetAccessToken,
  };
});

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
      expect.anything(),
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
      expect.anything(),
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

    const headers = new Headers(
      (fetchMock.mock.calls[0] as [string, RequestInit])[1].headers,
    );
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

    const headers = new Headers(
      (fetchMock.mock.calls[0] as [string, RequestInit])[1].headers,
    );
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

/** Set-Cookie lines reduced to `name|path|max-age|value`. */
function setCookieSummary(response: Response): string[] {
  return response.headers.getSetCookie().map((line) => {
    const [pair, ...attrs] = line.split(";").map((p) => p.trim());
    const attr = (key: string) =>
      attrs.find((a) => a.toLowerCase().startsWith(`${key}=`))?.split("=")[1];
    const [name, value] = pair.split("=");
    return `${name}|${attr("path")}|${attr("max-age") === "0" ? "cleared" : "set"}|${value}`;
  });
}

/** A backend that never answers until the request signal aborts. */
function hangingBackend(_url: string, init: RequestInit) {
  return new Promise<Response>((_resolve, reject) => {
    init.signal?.addEventListener("abort", () => reject(init.signal?.reason));
  });
}

const UPSTREAM_TIMEOUT = { success: false, message: "Upstream timeout" };

function loginRequest(body: unknown = validLogin) {
  return new NextRequest(`${APP_ORIGIN}/api/auth/login`, {
    method: "POST",
    headers: jsonSameOrigin,
    body: JSON.stringify(body),
  });
}

function postTo(path: string) {
  return new NextRequest(`${APP_ORIGIN}${path}`, {
    method: "POST",
    headers: sameOrigin,
  });
}

describe("BFF auth routes use the validated env base URL (NEV-164)", () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal("fetch", fetchMock);
    vi.stubEnv("NEXT_PUBLIC_API_URL", "https://raw-process-env.example");
    mockGetRefreshToken.mockResolvedValue("old-refresh");
    mockGetAccessToken.mockResolvedValue("access-jwt");
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    mockGetAccessToken.mockReset();
  });

  it("Given: a login When: calling the backend Then: it uses env.NEXT_PUBLIC_API_URL", async () => {
    fetchMock.mockResolvedValue(backendOk({ ...tokens }));

    await login(loginRequest());

    expect(fetchMock.mock.calls[0][0]).toBe(
      "https://api.validated.example/auth/login",
    );
  });

  it("Given: a refresh When: calling the backend Then: it uses env.NEXT_PUBLIC_API_URL", async () => {
    fetchMock.mockResolvedValue(backendOk({ ...tokens }));

    await refresh(postTo("/api/auth/refresh"));

    expect(fetchMock.mock.calls[0][0]).toBe(
      "https://api.validated.example/auth/refresh",
    );
  });

  it("Given: a logout with an access cookie When: calling the backend Then: it uses env.NEXT_PUBLIC_API_URL and sends the bearer", async () => {
    fetchMock.mockResolvedValue(new Response(null, { status: 204 }));

    const response = await logout(postTo("/api/auth/logout"));

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("https://api.validated.example/auth/logout");
    expect(new Headers(init.headers).get("authorization")).toBe(
      "Bearer access-jwt",
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ success: true });
  });
});

describe("BFF auth routes time out the backend call (NEV-158)", () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal("fetch", fetchMock);
    mockGetRefreshToken.mockResolvedValue("old-refresh");
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    mockEnv.API_PROXY_TIMEOUT_MS = 30000;
    mockGetAccessToken.mockReset();
  });

  it.each([
    ["login", () => login(loginRequest())],
    ["refresh", () => refresh(postTo("/api/auth/refresh"))],
    ["logout", () => logout(postTo("/api/auth/logout"))],
  ])(
    "Given: a %s When: calling the backend Then: the request carries AbortSignal.timeout(env.API_PROXY_TIMEOUT_MS)",
    async (_name, call) => {
      mockGetAccessToken.mockResolvedValue("access-jwt");
      const timeoutSpy = vi.spyOn(AbortSignal, "timeout");
      fetchMock.mockResolvedValue(backendOk({ ...tokens }));

      await call();

      expect(timeoutSpy).toHaveBeenCalledWith(30000);
      const init = fetchMock.mock.calls[0][1] as RequestInit;
      expect(init.signal).toBe(timeoutSpy.mock.results[0].value);
    },
  );

  it("Given: a login slower than the timeout When: logging in Then: 504 Upstream timeout and no cookies", async () => {
    mockEnv.API_PROXY_TIMEOUT_MS = 20;
    fetchMock.mockImplementation(hangingBackend);

    const response = await login(loginRequest());

    expect(response.status).toBe(504);
    expect(await response.json()).toEqual(UPSTREAM_TIMEOUT);
    expect(response.headers.getSetCookie()).toEqual([]);
    expect(mockSetAuthCookies).not.toHaveBeenCalled();
  });

  it("Given: a refresh slower than the timeout When: refreshing Then: 504 Upstream timeout and the session cookies stay", async () => {
    mockEnv.API_PROXY_TIMEOUT_MS = 20;
    fetchMock.mockImplementation(hangingBackend);

    const response = await refresh(postTo("/api/auth/refresh"));

    expect(response.status).toBe(504);
    expect(await response.json()).toEqual(UPSTREAM_TIMEOUT);
    expect(response.headers.getSetCookie()).toEqual([]);
    expect(mockClearAuthCookies).not.toHaveBeenCalled();
    expect(mockSetAuthCookies).not.toHaveBeenCalled();
  });

  it("Given: a logout slower than the timeout When: logging out Then: 504 Upstream timeout but the cookies are still cleared", async () => {
    mockEnv.API_PROXY_TIMEOUT_MS = 20;
    mockGetAccessToken.mockResolvedValue("access-jwt");
    fetchMock.mockImplementation(hangingBackend);

    const response = await logout(postTo("/api/auth/logout"));

    expect(response.status).toBe(504);
    expect(await response.json()).toEqual(UPSTREAM_TIMEOUT);
    expect(setCookieSummary(response)).toEqual([
      "nevada_access_token|/|cleared|",
      "nevada_refresh_token|/api/auth|cleared|",
      "nevada_refresh_token|/|cleared|",
      "nevada_session|/|cleared|",
    ]);
  });

  it("Given: a logout whose backend is unreachable (not a timeout) When: logging out Then: 200 and cookies cleared (unchanged)", async () => {
    mockGetAccessToken.mockResolvedValue("access-jwt");
    fetchMock.mockRejectedValue(new TypeError("fetch failed"));

    const response = await logout(postTo("/api/auth/logout"));

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ success: true });
    expect(setCookieSummary(response)).toHaveLength(4);
  });
});

describe("BFF auth cookies use the /api/auth refresh path (NEV-173)", () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal("fetch", fetchMock);
    mockGetRefreshToken.mockResolvedValue("old-refresh");
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  const issued = [
    "nevada_access_token|/|set|access-jwt",
    "nevada_refresh_token|/api/auth|set|refresh-jwt",
    "nevada_refresh_token|/|cleared|",
    "nevada_session|/|set|1",
  ];
  const cleared = [
    "nevada_access_token|/|cleared|",
    "nevada_refresh_token|/api/auth|cleared|",
    "nevada_refresh_token|/|cleared|",
    "nevada_session|/|cleared|",
  ];

  it("Given: a successful login When: cookies are set Then: refresh lives on /api/auth and the legacy / one is cleared", async () => {
    fetchMock.mockResolvedValue(backendOk({ ...tokens, user: { id: "u1" } }));

    const response = await login(loginRequest());

    expect(setCookieSummary(response)).toEqual(issued);
  });

  it("Given: a successful refresh When: cookies rotate Then: refresh lives on /api/auth and the legacy / one is cleared", async () => {
    fetchMock.mockResolvedValue(backendOk({ ...tokens }));

    const response = await refresh(postTo("/api/auth/refresh"));

    expect(response.status).toBe(200);
    expect(setCookieSummary(response)).toEqual(issued);
  });

  it("Given: the backend rejects the refresh with 401 When: refreshing Then: both refresh paths and the access cookie are cleared", async () => {
    fetchMock.mockResolvedValue(
      new Response(JSON.stringify({ success: false, message: "expired" }), {
        status: 401,
        headers: { "content-type": "application/json" },
      }),
    );

    const response = await refresh(postTo("/api/auth/refresh"));

    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({
      success: false,
      message: "expired",
    });
    expect(setCookieSummary(response)).toEqual(cleared);
  });

  it("Given: a transient refresh failure When: refreshing Then: 503 and no Set-Cookie at all (NEV-170 unchanged)", async () => {
    fetchMock.mockResolvedValue(new Response("oops", { status: 500 }));

    const response = await refresh(postTo("/api/auth/refresh"));

    expect(response.status).toBe(503);
    expect(response.headers.getSetCookie()).toEqual([]);
  });

  it("Given: a logout When: cookies are cleared Then: both refresh paths and the access cookie expire", async () => {
    const response = await logout(postTo("/api/auth/logout"));

    expect(response.status).toBe(200);
    expect(setCookieSummary(response)).toEqual(cleared);
  });
});

describe("BFF login validates the backend response (NEV-173)", () => {
  const fetchMock = vi.fn();
  const INVALID_AUTH = {
    success: false,
    message: "Invalid authentication response",
  };

  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  const { accessToken: _a, ...withoutAccess } = tokens;
  const { refreshToken: _r, ...withoutRefresh } = tokens;
  const { accessTokenExpiresAt: _ae, ...withoutAccessExpiry } = tokens;
  const { refreshTokenExpiresAt: _re, ...withoutRefreshExpiry } = tokens;

  it.each([
    ["no accessToken", () => backendOk(withoutAccess)],
    ["no refreshToken", () => backendOk(withoutRefresh)],
    ["no accessTokenExpiresAt", () => backendOk(withoutAccessExpiry)],
    ["no refreshTokenExpiresAt", () => backendOk(withoutRefreshExpiry)],
    ["an empty accessToken", () => backendOk({ ...tokens, accessToken: "" })],
    [
      "an unparseable refreshTokenExpiresAt",
      () => backendOk({ ...tokens, refreshTokenExpiresAt: "soon" }),
    ],
    [
      "no data",
      () => new Response(JSON.stringify({ success: true }), { status: 200 }),
    ],
    [
      "a non-JSON body",
      () =>
        new Response("<html>ok</html>", {
          status: 200,
          headers: { "content-type": "text/html" },
        }),
    ],
  ])(
    "Given: a 2xx backend response with %s When: logging in Then: 502 Invalid authentication response and no cookies",
    async (_label, backendResponse) => {
      fetchMock.mockResolvedValue(backendResponse());

      const response = await login(loginRequest());

      expect(response.status).toBe(502);
      expect(await response.json()).toEqual(INVALID_AUTH);
      expect(response.headers.getSetCookie()).toEqual([]);
      expect(mockSetAuthCookies).not.toHaveBeenCalled();
    },
  );

  it("Given: a backend login error with extra fields When: logging in Then: only success, message, error and statusCode are returned with the backend status", async () => {
    fetchMock.mockResolvedValue(
      new Response(
        JSON.stringify({
          success: false,
          message: "Invalid credentials",
          error: "Unauthorized",
          statusCode: 401,
          stack: "Error: at AuthService.login",
          details: { userId: "u1", attempts: 3 },
          timestamp: "2030-01-01T00:00:00.000Z",
        }),
        { status: 401, headers: { "content-type": "application/json" } },
      ),
    );

    const response = await login(loginRequest());

    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({
      success: false,
      message: "Invalid credentials",
      error: "Unauthorized",
      statusCode: 401,
    });
    expect(response.headers.getSetCookie()).toEqual([]);
    expect(mockSetAuthCookies).not.toHaveBeenCalled();
  });

  it("Given: a backend validation error with a message list When: logging in Then: the list is kept", async () => {
    fetchMock.mockResolvedValue(
      new Response(
        JSON.stringify({
          message: ["email must be an email"],
          error: "Bad Request",
          statusCode: 400,
        }),
        { status: 400, headers: { "content-type": "application/json" } },
      ),
    );

    const response = await login(loginRequest());

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({
      success: false,
      message: ["email must be an email"],
      error: "Bad Request",
      statusCode: 400,
    });
  });

  it("Given: a backend error page that is not JSON When: logging in Then: the status is kept with { success: false } only", async () => {
    fetchMock.mockResolvedValue(
      new Response("<html>Bad gateway</html>", {
        status: 502,
        headers: { "content-type": "text/html" },
      }),
    );

    const response = await login(loginRequest());

    expect(response.status).toBe(502);
    expect(await response.json()).toEqual({ success: false });
    expect(mockSetAuthCookies).not.toHaveBeenCalled();
  });
});

describe("BFF auth routes keep the session marker cookie in step with the session (NEV-165)", () => {
  const fetchMock = vi.fn();
  const NOW = new Date("2030-01-01T00:00:00.000Z");
  /** tokens.refreshTokenExpiresAt (2030-02-01) minus NOW, in seconds. */
  const REFRESH_LIFETIME = String(31 * 24 * 60 * 60);

  /** The Set-Cookie line of the marker, parsed; undefined when absent. */
  function marker(response: Response) {
    const line = response.headers
      .getSetCookie()
      .find((l) => l.startsWith("nevada_session="));
    if (!line) return undefined;
    const [pair, ...attrs] = line.split(";").map((p) => p.trim());
    return { pair, attrs: attrs.map((a) => a.toLowerCase()) };
  }

  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(NOW);
    vi.stubGlobal("fetch", fetchMock);
    mockGetRefreshToken.mockResolvedValue("old-refresh");
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    mockEnv.API_PROXY_TIMEOUT_MS = 30000;
    mockGetAccessToken.mockReset();
  });

  it("Given: a successful login When: cookies are set Then: nevada_session=1 is HttpOnly, SameSite=Lax, on / and lives as long as the refresh token", async () => {
    fetchMock.mockResolvedValue(backendOk({ ...tokens, user: { id: "u1" } }));

    const response = await login(loginRequest());

    expect(response.status).toBe(200);
    expect(marker(response)).toEqual({
      pair: "nevada_session=1",
      attrs: [
        "path=/",
        `max-age=${REFRESH_LIFETIME}`,
        "httponly",
        "samesite=lax",
      ],
    });
  });

  it("Given: a successful refresh When: cookies rotate Then: nevada_session=1 is renewed with the new refresh expiry", async () => {
    fetchMock.mockResolvedValue(backendOk({ ...tokens }));

    const response = await refresh(postTo("/api/auth/refresh"));

    expect(response.status).toBe(200);
    expect(marker(response)).toEqual({
      pair: "nevada_session=1",
      attrs: [
        "path=/",
        `max-age=${REFRESH_LIFETIME}`,
        "httponly",
        "samesite=lax",
      ],
    });
  });

  it.each([401, 403])(
    "Given: the backend rejects the refresh with %i When: refreshing Then: the marker is cleared with the auth cookies",
    async (status) => {
      fetchMock.mockResolvedValue(
        new Response(JSON.stringify({ success: false }), {
          status,
          headers: { "content-type": "application/json" },
        }),
      );

      const response = await refresh(postTo("/api/auth/refresh"));

      expect(response.status).toBe(status);
      expect(marker(response)).toEqual({
        pair: "nevada_session=",
        attrs: ["path=/", "max-age=0", "httponly", "samesite=lax"],
      });
    },
  );

  it("Given: no refresh cookie When: refreshing Then: 401 and the marker is cleared with the auth cookies, so /login cannot bounce back to /dashboard", async () => {
    mockGetRefreshToken.mockResolvedValue(undefined);

    const response = await refresh(postTo("/api/auth/refresh"));

    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({
      success: false,
      message: "No refresh token",
    });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(setCookieSummary(response)).toEqual([
      "nevada_access_token|/|cleared|",
      "nevada_refresh_token|/api/auth|cleared|",
      "nevada_refresh_token|/|cleared|",
      "nevada_session|/|cleared|",
    ]);
  });

  it("Given: a logout When: cookies are cleared Then: the marker is cleared too", async () => {
    const response = await logout(postTo("/api/auth/logout"));

    expect(response.status).toBe(200);
    expect(marker(response)?.pair).toBe("nevada_session=");
    expect(marker(response)?.attrs).toContain("max-age=0");
  });

  it.each([
    [
      "503 (backend 500)",
      () => fetchMock.mockResolvedValue(new Response("oops", { status: 500 })),
      503,
    ],
    [
      "409 (rotated by another tab)",
      () =>
        fetchMock.mockResolvedValue(
          new Response(JSON.stringify({ success: false }), {
            status: 409,
            headers: { "content-type": "application/json" },
          }),
        ),
      409,
    ],
    [
      "504 (upstream timeout)",
      () => {
        mockEnv.API_PROXY_TIMEOUT_MS = 20;
        fetchMock.mockImplementation(hangingBackend);
      },
      504,
    ],
  ])(
    "Given: a transient refresh failure %s When: refreshing Then: no Set-Cookie, so the marker stays",
    async (_label, arrange, status) => {
      arrange();

      const response = await refresh(postTo("/api/auth/refresh"));

      expect(response.status).toBe(status);
      expect(response.headers.getSetCookie()).toEqual([]);
    },
  );

  it("Given: a login whose backend response lacks the refresh expiry When: logging in Then: 502 and no marker", async () => {
    const { refreshTokenExpiresAt: _r, ...withoutRefreshExpiry } = tokens;
    fetchMock.mockResolvedValue(backendOk(withoutRefreshExpiry));

    const response = await login(loginRequest());

    expect(response.status).toBe(502);
    expect(marker(response)).toBeUndefined();
  });
});

describe("BFF refresh never forwards backend error internals (verify follow-up)", () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal("fetch", fetchMock);
    mockGetRefreshToken.mockResolvedValue("old-refresh");
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it.each([401, 403])(
    "Given: the backend rejects the refresh with %i and internal fields When: refreshing Then: only whitelisted fields reach the browser and the session ends",
    async (status) => {
      fetchMock.mockResolvedValue(
        new Response(
          JSON.stringify({
            success: false,
            message: "token_blacklisted",
            error: "Unauthorized",
            statusCode: status,
            stack: "LEAK",
            details: { jti: "secret" },
          }),
          { status, headers: { "content-type": "application/json" } },
        ),
      );

      const response = await refresh(
        new NextRequest(`${APP_ORIGIN}/api/auth/refresh`, {
          method: "POST",
          headers: sameOrigin,
        }),
      );

      expect(response.status).toBe(status);
      expect(await response.json()).toEqual({
        success: false,
        message: "token_blacklisted",
        error: "Unauthorized",
        statusCode: status,
      });
      const cleared = response.headers
        .getSetCookie()
        .filter((line) => line.includes("Max-Age=0"));
      expect(cleared.some((line) => line.startsWith("nevada_session="))).toBe(
        true,
      );
    },
  );

  it("Given: the backend rejects the refresh with 401 and a non-JSON body When: refreshing Then: 401 with only success: false and the session ends", async () => {
    fetchMock.mockResolvedValue(
      new Response("<html>Unauthorized</html>", {
        status: 401,
        headers: { "content-type": "text/html" },
      }),
    );

    const response = await refresh(
      new NextRequest(`${APP_ORIGIN}/api/auth/refresh`, {
        method: "POST",
        headers: sameOrigin,
      }),
    );

    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({ success: false });
    expect(mockClearAuthCookies).toHaveBeenCalledTimes(1);
  });
});

describe("BFF login only forwards validated fields (native review R3-001/R3-002/R3-007)", () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  function loginRequest() {
    return new NextRequest(`${APP_ORIGIN}/api/auth/login`, {
      method: "POST",
      headers: jsonSameOrigin,
      body: JSON.stringify(validLogin),
    });
  }

  it("Given: a backend success body with extra top-level and data fields When: logging in Then: the browser gets only success, message and the whitelisted data", async () => {
    fetchMock.mockResolvedValue(
      new Response(
        JSON.stringify({
          success: true,
          message: "Login successful",
          accessToken: "top-level-leak",
          debug: { query: "SELECT *" },
          data: {
            ...tokens,
            user: { id: "u1", email: "a@b.c", orgId: "org-1" },
            sessionId: "s1",
            passwordHash: "hash-leak",
          },
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      ),
    );

    const response = await login(loginRequest());
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body).toEqual({
      success: true,
      message: "Login successful",
      data: {
        user: { id: "u1", email: "a@b.c", orgId: "org-1" },
        sessionId: "s1",
        accessTokenExpiresAt: tokens.accessTokenExpiresAt,
      },
    });
    expect(JSON.stringify(body)).not.toContain("leak");
    expect(mockSetAuthCookies).toHaveBeenCalledTimes(1);
  });

  it("Given: a backend error body claiming success: true When: logging in Then: the browser still gets success: false", async () => {
    fetchMock.mockResolvedValue(
      new Response(
        JSON.stringify({ success: true, message: "Invalid", statusCode: 401 }),
        { status: 401, headers: { "content-type": "application/json" } },
      ),
    );

    const response = await login(loginRequest());

    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({
      success: false,
      message: "Invalid",
      statusCode: 401,
    });
  });
});
