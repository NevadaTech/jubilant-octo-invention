import { describe, it, expect, vi } from "vitest";
import { NextRequest, NextResponse } from "next/server";

const i18n = vi.hoisted(() => ({ bare: false }));

// The i18n middleware is replaced by a pass-through tagged response so the
// tests can tell "let through" (i18n response) from a guard redirect. Like the
// real next-intl middleware it forwards a copy of the incoming request headers
// plus its locale header; `bare` mimics its NextResponse.next() early return.
vi.mock("next-intl/middleware", () => ({
  default: () => (req: Request) => {
    let response: NextResponse;
    if (i18n.bare) {
      response = NextResponse.next();
    } else {
      const headers = new Headers(req.headers);
      headers.set("x-next-intl-locale", "es");
      response = NextResponse.next({ request: { headers } });
    }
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

/** Request headers the response tells Next to forward to the render. */
function forwarded(response: Response): Record<string, string> | null {
  const keys = response.headers.get("x-middleware-override-headers");
  if (keys === null) return null;
  const result: Record<string, string> = {};
  for (const key of keys.split(",").filter(Boolean)) {
    result[key] = response.headers.get(`x-middleware-request-${key}`) ?? "";
  }
  return result;
}

function scriptSrc(csp: string): string {
  return (
    csp
      .split(";")
      .map((d) => d.trim())
      .find((d) => d.startsWith("script-src ")) ?? ""
  );
}

function nonceOf(csp: string | null): string | undefined {
  return csp?.match(/'nonce-([^']+)'/)?.[1];
}

describe("proxy sets a per-request CSP nonce (NEV-161)", () => {
  it("Given: client-supplied x-nonce and CSP request headers When: proxied Then: the render receives only the server nonce", () => {
    const req = new NextRequest("https://app.example.com/es/login", {
      headers: {
        "x-nonce": "EVIL",
        "content-security-policy": "script-src 'nonce-EVIL'",
      },
    });

    const response = proxy(req);
    const csp = response.headers.get("content-security-policy") ?? "";
    const headers = forwarded(response);

    expect(csp).not.toContain("EVIL");
    expect(headers?.["x-nonce"]).toBe(nonceOf(csp));
    expect(headers?.["content-security-policy"]).toBe(csp);
  });

  it.each([
    [
      "pass-through on a protected route",
      "/es/dashboard",
      { nevada_access_token: "jwt" },
      200,
    ],
    ["pass-through on a public route", "/es/login", {}, 200],
    ["redirect to login", "/es/dashboard", {}, 307],
    [
      "redirect from login to dashboard",
      "/en/login",
      { nevada_session: "1" },
      307,
    ],
    [
      "redirect to change-password",
      "/es/dashboard",
      { nevada_access_token: "jwt", nevada_must_change_pwd: "1" },
      307,
    ],
  ] as const)(
    "Given: %s When: navigating Then: the response carries a nonce CSP with strict-dynamic and no 'unsafe-inline' script",
    (_label, path, cookies, status) => {
      const response = proxy(request(path, { ...cookies }));
      const csp = response.headers.get("content-security-policy");

      expect(response.status).toBe(status);
      expect(nonceOf(csp)).toBeTruthy();
      expect(scriptSrc(csp ?? "")).toContain("'strict-dynamic'");
      expect(scriptSrc(csp ?? "")).not.toContain("'unsafe-inline'");
    },
  );

  it("Given: a let-through request When: proxied Then: the render receives x-nonce and the CSP matching the response CSP, keeping the i18n and original headers", () => {
    const response = proxy(
      request("/es/dashboard", { nevada_access_token: "jwt" }),
    );
    const csp = response.headers.get("content-security-policy");
    const headers = forwarded(response);

    expect(headers).not.toBeNull();
    expect(headers?.["x-nonce"]).toBe(nonceOf(csp));
    expect(headers?.["content-security-policy"]).toBe(csp);
    expect(headers?.["x-next-intl-locale"]).toBe("es");
    expect(headers?.cookie).toBe("nevada_access_token=jwt");
  });

  it("Given: the i18n middleware returns a bare next() When: proxied Then: the nonce headers are still forwarded with the original request headers", () => {
    i18n.bare = true;
    try {
      const response = proxy(
        request("/es/dashboard", { nevada_access_token: "jwt" }),
      );
      const csp = response.headers.get("content-security-policy");
      const headers = forwarded(response);

      expect(headers?.["x-nonce"]).toBe(nonceOf(csp));
      expect(headers?.["content-security-policy"]).toBe(csp);
      expect(headers?.cookie).toBe("nevada_access_token=jwt");
    } finally {
      i18n.bare = false;
    }
  });

  it("Given: two requests When: proxied Then: each gets a different nonce", () => {
    const first = proxy(request("/es/login"));
    const second = proxy(request("/es/login"));

    expect(nonceOf(first.headers.get("content-security-policy"))).not.toBe(
      nonceOf(second.headers.get("content-security-policy")),
    );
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
