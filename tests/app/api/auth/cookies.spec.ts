import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  setAuthCookies,
  clearAuthCookies,
  getAccessTokenFromCookie,
  getRefreshTokenFromCookie,
} from "@/app/api/auth/cookies";

const { mockCookieStore } = vi.hoisted(() => ({
  mockCookieStore: new Map<string, string>(),
}));

vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) =>
      mockCookieStore.has(name)
        ? { name, value: mockCookieStore.get(name) }
        : undefined,
  }),
}));

interface ParsedCookie {
  name: string;
  value: string;
  attributes: Record<string, string | true>;
}

function parseSetCookies(headers: Headers): ParsedCookie[] {
  return headers.getSetCookie().map((line) => {
    const [pair, ...attrs] = line.split(";").map((part) => part.trim());
    const eq = pair.indexOf("=");
    const attributes: Record<string, string | true> = {};
    for (const attr of attrs) {
      const i = attr.indexOf("=");
      if (i === -1) attributes[attr.toLowerCase()] = true;
      else attributes[attr.slice(0, i).toLowerCase()] = attr.slice(i + 1);
    }
    return { name: pair.slice(0, eq), value: pair.slice(eq + 1), attributes };
  });
}

const NOW = new Date("2030-01-01T00:00:00.000Z");

describe("auth cookies (NEV-173 refresh cookie path)", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("Given: valid tokens When: setting the auth cookies Then: access on /, refresh on /api/auth and the legacy / refresh cookie is cleared and the session marker lives on / until the refresh expiry (NEV-165)", () => {
    const headers = new Headers();

    setAuthCookies(
      headers,
      "access-jwt",
      "refresh-jwt",
      "2030-01-01T00:15:00.000Z",
      "2030-01-08T00:00:00.000Z",
    );

    expect(parseSetCookies(headers)).toEqual([
      {
        name: "nevada_access_token",
        value: "access-jwt",
        attributes: {
          path: "/",
          "max-age": "900",
          httponly: true,
          samesite: "Lax",
        },
      },
      {
        name: "nevada_refresh_token",
        value: "refresh-jwt",
        attributes: {
          path: "/api/auth",
          "max-age": "604800",
          httponly: true,
          samesite: "Lax",
        },
      },
      {
        name: "nevada_refresh_token",
        value: "",
        attributes: {
          path: "/",
          "max-age": "0",
          httponly: true,
          samesite: "Lax",
        },
      },
      {
        name: "nevada_session",
        value: "1",
        attributes: {
          path: "/",
          "max-age": "604800",
          httponly: true,
          samesite: "Lax",
        },
      },
    ]);
  });

  it("Given: an expiry already in the past When: setting Then: max-age is 1, never a session cookie", () => {
    const headers = new Headers();

    setAuthCookies(
      headers,
      "a",
      "r",
      "2029-12-31T00:00:00.000Z",
      "2029-12-31T00:00:00.000Z",
    );

    const [access, refresh, , marker] = parseSetCookies(headers);
    expect(access.attributes["max-age"]).toBe("1");
    expect(refresh.attributes["max-age"]).toBe("1");
    expect(marker.name).toBe("nevada_session");
    expect(marker.attributes["max-age"]).toBe("1");
  });

  it.each([
    ["a missing access expiry", undefined, "2030-01-08T00:00:00.000Z"],
    ["an invalid refresh expiry", "2030-01-01T00:15:00.000Z", "not-a-date"],
  ])(
    "Given: %s When: setting Then: it throws and writes no cookie",
    (_label, accessExpiry, refreshExpiry) => {
      const headers = new Headers();

      expect(() =>
        setAuthCookies(
          headers,
          "a",
          "r",
          accessExpiry as unknown as string,
          refreshExpiry,
        ),
      ).toThrow(
        "setAuthCookies: invalid or missing token expiry dates from backend",
      );
      expect(headers.getSetCookie()).toEqual([]);
    },
  );

  it("Given: a session When: clearing the auth cookies Then: access on /, refresh on /api/auth and the legacy / refresh cookie and the session marker expire (NEV-165)", () => {
    const headers = new Headers();

    clearAuthCookies(headers);

    expect(
      parseSetCookies(headers).map((c) => [
        c.name,
        c.value,
        c.attributes.path,
        c.attributes["max-age"],
        c.attributes.httponly,
      ]),
    ).toEqual([
      ["nevada_access_token", "", "/", "0", true],
      ["nevada_refresh_token", "", "/api/auth", "0", true],
      ["nevada_refresh_token", "", "/", "0", true],
      ["nevada_session", "", "/", "0", true],
    ]);
  });
});

describe("auth cookies in production", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  it("Given: NODE_ENV=production When: setting and clearing Then: every cookie is Secure (unchanged)", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.resetModules();
    const mod = await import("@/app/api/auth/cookies");
    const headers = new Headers();

    mod.setAuthCookies(
      headers,
      "a",
      "r",
      "2999-01-01T00:00:00.000Z",
      "2999-01-01T00:00:00.000Z",
    );
    mod.clearAuthCookies(headers);

    const cookies = parseSetCookies(headers);
    expect(cookies).toHaveLength(8);
    expect(cookies.filter((c) => c.name === "nevada_session")).toHaveLength(2);
    expect(cookies.every((c) => c.attributes.secure === true)).toBe(true);
  });
});

describe("auth cookie readers (BFF routes)", () => {
  afterEach(() => {
    mockCookieStore.clear();
  });

  it("Given: access and refresh cookies When: reading them Then: each reader returns its own token", async () => {
    mockCookieStore.set("nevada_access_token", "access-jwt");
    mockCookieStore.set("nevada_refresh_token", "refresh-jwt");

    expect(await getAccessTokenFromCookie()).toBe("access-jwt");
    expect(await getRefreshTokenFromCookie()).toBe("refresh-jwt");
  });

  it("Given: no auth cookies When: reading them Then: both readers return null", async () => {
    expect(await getAccessTokenFromCookie()).toBeNull();
    expect(await getRefreshTokenFromCookie()).toBeNull();
  });
});
