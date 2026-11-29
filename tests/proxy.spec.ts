import { describe, it, expect, vi } from "vitest";
import { NextRequest, NextResponse } from "next/server";

// The i18n middleware is replaced by a pass-through tagged response so the
// tests can tell "let through" (i18n response) from a guard redirect.
vi.mock("next-intl/middleware", () => ({
  default: () => () => {
    const response = NextResponse.next();
    response.headers.set("x-test-i18n", "1");
    return response;
  },
}));

import { proxy } from "@/proxy";

const APP = "https://app.example.com";

function request(path: string, cookies: Record<string, string> = {}) {
  const cookie = Object.entries(cookies)
    .map(([name, value]) => `${name}=${value}`)
    .join("; ");
  return new NextRequest(`${APP}${path}`, {
    headers: cookie ? { cookie } : {},
  });
}

function outcome(response: Response) {
  return {
    status: response.status,
    location: response.headers.get("location"),
    passedThrough: response.headers.get("x-test-i18n") === "1",
  };
}

const LET_THROUGH = { status: 200, location: null, passedThrough: true };

function redirectTo(location: string) {
  return { status: 307, location, passedThrough: false };
}

describe("route guard lets a refreshable session through (NEV-165)", () => {
  it("Given: a protected route with only the session marker When: navigating Then: it is let through (no /login redirect)", () => {
    const response = proxy(request("/es/dashboard", { nevada_session: "1" }));

    expect(outcome(response)).toEqual(LET_THROUGH);
  });

  it("Given: a protected route with neither the access cookie nor the marker When: navigating Then: it redirects to /login with callbackUrl (unchanged)", () => {
    const response = proxy(request("/es/inventory/products"));

    expect(outcome(response)).toEqual(
      redirectTo(`${APP}/es/login?callbackUrl=%2Fes%2Finventory%2Fproducts`),
    );
  });

  it("Given: a marker cookie with a value other than 1 When: navigating to a protected route Then: it still redirects to /login", () => {
    const response = proxy(request("/en/dashboard", { nevada_session: "" }));

    expect(outcome(response)).toEqual(
      redirectTo(`${APP}/en/login?callbackUrl=%2Fen%2Fdashboard`),
    );
  });

  it("Given: a protected route with the access cookie When: navigating Then: it is let through (unchanged)", () => {
    const response = proxy(
      request("/en/dashboard", { nevada_access_token: "jwt" }),
    );

    expect(outcome(response)).toEqual(LET_THROUGH);
  });

  it("Given: /login with only the session marker When: navigating Then: it redirects to /dashboard", () => {
    const response = proxy(request("/en/login", { nevada_session: "1" }));

    expect(outcome(response)).toEqual(redirectTo(`${APP}/en/dashboard`));
  });

  it("Given: /login with the access cookie When: navigating Then: it redirects to /dashboard (unchanged)", () => {
    const response = proxy(
      request("/es/login", { nevada_access_token: "jwt" }),
    );

    expect(outcome(response)).toEqual(redirectTo(`${APP}/es/dashboard`));
  });

  it("Given: /login with neither cookie When: navigating Then: the login page is served (unchanged)", () => {
    const response = proxy(request("/es/login"));

    expect(outcome(response)).toEqual(LET_THROUGH);
  });

  it("Given: another public route with the marker When: navigating Then: it is served, not redirected (unchanged)", () => {
    const response = proxy(
      request("/es/forgot-password", { nevada_session: "1" }),
    );

    expect(outcome(response)).toEqual(LET_THROUGH);
  });
});

describe("route guard forced password change (unchanged)", () => {
  it.each([
    ["the access cookie", { nevada_access_token: "jwt" }],
    ["only the session marker", { nevada_session: "1" }],
  ])(
    "Given: %s and nevada_must_change_pwd=1 When: navigating to a protected route Then: it redirects to /change-password",
    (_label, cookies) => {
      const response = proxy(
        request("/es/dashboard", { ...cookies, nevada_must_change_pwd: "1" }),
      );

      expect(outcome(response)).toEqual(
        redirectTo(`${APP}/es/change-password`),
      );
    },
  );

  it("Given: nevada_must_change_pwd=1 When: navigating to /change-password Then: it is served", () => {
    const response = proxy(
      request("/es/change-password", {
        nevada_access_token: "jwt",
        nevada_must_change_pwd: "1",
      }),
    );

    expect(outcome(response)).toEqual(LET_THROUGH);
  });

  it("Given: nevada_must_change_pwd=1 but no session at all When: navigating to a protected route Then: it redirects to /login first", () => {
    const response = proxy(
      request("/es/dashboard", { nevada_must_change_pwd: "1" }),
    );

    expect(outcome(response)).toEqual(
      redirectTo(`${APP}/es/login?callbackUrl=%2Fes%2Fdashboard`),
    );
  });
});
