import { describe, it, expect } from "vitest";
import { NextRequest } from "next/server";
import { proxy } from "@/proxy";

// Runs the proxy against the real next-intl middleware (no mock) to prove the
// per-request nonce reaches the page render through next-intl's own
// request-header forwarding (NEV-161).

const APP = "https://app.example.com";

function forwarded(response: Response): Record<string, string> {
  const keys = response.headers.get("x-middleware-override-headers") ?? "";
  const result: Record<string, string> = {};
  for (const key of keys.split(",").filter(Boolean)) {
    result[key] = response.headers.get(`x-middleware-request-${key}`) ?? "";
  }
  return result;
}

describe("proxy + real next-intl middleware forward the CSP nonce (NEV-161)", () => {
  it("Given: an authenticated request to a localized page When: proxied Then: the render receives x-nonce, the CSP and the locale", () => {
    const response = proxy(
      new NextRequest(`${APP}/es/dashboard`, {
        headers: { cookie: "nevada_access_token=jwt" },
      }),
    );
    const csp = response.headers.get("content-security-policy") ?? "";
    const nonce = csp.match(/'nonce-([^']+)'/)?.[1];
    const headers = forwarded(response);

    expect(response.headers.get("x-middleware-next")).toBe("1");
    expect(nonce).toBeTruthy();
    expect(headers["x-nonce"]).toBe(nonce);
    expect(headers["content-security-policy"]).toBe(csp);
    expect(headers["x-next-intl-locale"]).toBe("es");
    expect(headers.cookie).toBe("nevada_access_token=jwt");
  });

  it("Given: the root path When: next-intl redirects to the default locale Then: the redirect still carries a nonce CSP", () => {
    const response = proxy(
      new NextRequest(`${APP}/`, {
        headers: { cookie: "nevada_access_token=jwt" },
      }),
    );
    const csp = response.headers.get("content-security-policy") ?? "";

    expect(response.status).toBeGreaterThanOrEqual(300);
    expect(response.status).toBeLessThan(400);
    expect(csp).toMatch(/'nonce-[^']+'/);
  });
});
