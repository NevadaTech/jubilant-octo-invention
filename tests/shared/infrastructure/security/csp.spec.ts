import { describe, it, expect } from "vitest";
import {
  buildContentSecurityPolicy,
  generateNonce,
} from "@/shared/infrastructure/security/csp";

const API = "https://api.example.com";

function directives(policy: string): Map<string, string[]> {
  const map = new Map<string, string[]>();
  for (const part of policy.split(";")) {
    const [name, ...sources] = part.trim().split(/\s+/);
    if (name) map.set(name, sources);
  }
  return map;
}

function build(isDev: boolean, nonce = "abc123") {
  return directives(buildContentSecurityPolicy(nonce, { isDev, apiUrl: API }));
}

describe("buildContentSecurityPolicy (NEV-161)", () => {
  it("Given: a nonce When: building the production policy Then: script-src is self + nonce + strict-dynamic only", () => {
    expect(build(false).get("script-src")).toEqual([
      "'self'",
      "'nonce-abc123'",
      "'strict-dynamic'",
    ]);
  });

  it.each([false, true])(
    "Given: isDev=%s When: building Then: script-src has no 'unsafe-inline'",
    (isDev) => {
      expect(build(isDev).get("script-src")).not.toContain("'unsafe-inline'");
    },
  );

  it("Given: dev When: building Then: script-src adds 'unsafe-eval' and the impeccable live origin", () => {
    expect(build(true).get("script-src")).toEqual([
      "'self'",
      "'nonce-abc123'",
      "'strict-dynamic'",
      "'unsafe-eval'",
      "http://localhost:8400",
    ]);
  });

  it("Given: production When: building Then: no directive allows 'unsafe-eval' or the dev origin", () => {
    const policy = buildContentSecurityPolicy("n", {
      isDev: false,
      apiUrl: API,
    });
    expect(policy).not.toContain("'unsafe-eval'");
    expect(policy).not.toContain("localhost:8400");
  });

  it("Given: production When: building Then: the other directives keep their previous values and worker-src is added", () => {
    const policy = build(false);
    expect(Object.fromEntries(policy)).toEqual({
      "default-src": ["'self'"],
      "script-src": ["'self'", "'nonce-abc123'", "'strict-dynamic'"],
      "style-src": ["'self'", "'unsafe-inline'"],
      "img-src": ["'self'", "data:", "blob:", "https://ik.imagekit.io"],
      "font-src": ["'self'", "data:"],
      "connect-src": ["'self'", API, "*.sentry.io"],
      "worker-src": ["'self'", "blob:"],
      "object-src": ["'none'"],
      "base-uri": ["'self'"],
      "form-action": ["'self'"],
      "frame-ancestors": ["'none'"],
      "upgrade-insecure-requests": [],
    });
  });

  it("Given: dev When: building Then: connect-src also allows the impeccable live origin", () => {
    expect(build(true).get("connect-src")).toEqual([
      "'self'",
      API,
      "*.sentry.io",
      "http://localhost:8400",
    ]);
  });
});

describe("buildContentSecurityPolicy production script-src (NEV-161)", () => {
  it("Given: production When: built Then: script-src has no dev relaxations", () => {
    const csp = buildContentSecurityPolicy("n", {
      isDev: false,
      apiUrl: "https://api.x",
    });
    const scriptSrc = csp
      .split(";")
      .map((d) => d.trim())
      .find((d) => d.startsWith("script-src"));
    expect(scriptSrc).toBe("script-src 'self' 'nonce-n' 'strict-dynamic'");
    expect(csp).not.toMatch(/unsafe-eval|localhost:8400/);
  });
});

describe("generateNonce (NEV-161)", () => {
  it("Given: two calls When: generating Then: the nonces differ", () => {
    expect(generateNonce()).not.toBe(generateNonce());
  });

  it("Given: a call When: generating Then: the nonce is non-empty base64", () => {
    const nonce = generateNonce();
    expect(nonce).toMatch(/^[A-Za-z0-9+/]+=*$/);
    expect(nonce.length).toBeGreaterThanOrEqual(24);
  });
});
