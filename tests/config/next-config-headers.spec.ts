import { describe, it, expect } from "vitest";
import nextConfig from "../../next.config";

interface HeaderRule {
  source: string;
  headers: Array<{ key: string; value: string }>;
}

async function rules(): Promise<HeaderRule[]> {
  if (!nextConfig.headers) throw new Error("next.config has no headers()");
  return (await nextConfig.headers()) as HeaderRule[];
}

function allHeaders(list: HeaderRule[]) {
  return list.flatMap((rule) => rule.headers);
}

describe("next.config security headers (NEV-161)", () => {
  it("Given: headers() When: evaluated Then: no rule sends the obsolete X-XSS-Protection header", async () => {
    const keys = allHeaders(await rules()).map((h) => h.key.toLowerCase());
    expect(keys).not.toContain("x-xss-protection");
  });

  it("Given: headers() When: evaluated Then: no CSP allows 'unsafe-inline' scripts", async () => {
    const csps = allHeaders(await rules()).filter(
      (h) => h.key.toLowerCase() === "content-security-policy",
    );
    for (const { value } of csps) {
      const scriptSrc = value
        .split(";")
        .map((d) => d.trim())
        .filter((d) => /^(script-src|default-src)\b/.test(d));
      for (const directive of scriptSrc) {
        expect(directive).not.toContain("'unsafe-inline'");
      }
    }
  });

  it("Given: headers() When: evaluated Then: the page-wide rule keeps the other security headers and has no static CSP (the proxy sets it per request)", async () => {
    const all = (await rules()).find((rule) => rule.source === "/(.*)");
    const byKey = Object.fromEntries(
      (all?.headers ?? []).map((h) => [h.key, h.value]),
    );
    expect(byKey).toEqual({
      "X-Frame-Options": "DENY",
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "strict-origin-when-cross-origin",
      "Permissions-Policy": "camera=(self), microphone=(), geolocation=()",
      "Strict-Transport-Security": "max-age=31536000; includeSubDomains",
    });
  });

  it("Given: headers() When: evaluated Then: API responses outside the proxy matcher get a locked-down static CSP", async () => {
    const api = (await rules()).find((rule) => rule.source === "/api/(.*)");
    expect(api?.headers).toEqual([
      {
        key: "Content-Security-Policy",
        value: "default-src 'none'; frame-ancestors 'none'",
      },
    ]);
  });
});
