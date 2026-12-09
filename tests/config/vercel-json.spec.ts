import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

interface VercelHeaderRule {
  source: string;
  headers: Array<{ key: string; value: string }>;
}

const vercel = JSON.parse(
  readFileSync(join(process.cwd(), "vercel.json"), "utf8"),
) as { headers: VercelHeaderRule[] };

const immutableRules = vercel.headers.filter((rule) =>
  rule.headers.some(
    (h) =>
      h.key.toLowerCase() === "cache-control" && h.value.includes("immutable"),
  ),
);

/**
 * Vercel matches `source` with path-to-regexp, where a parenthesised group is
 * a raw regular expression. The rule only uses groups, so it is also a valid
 * JavaScript regular expression once anchored.
 */
function matches(source: string, path: string): boolean {
  return new RegExp(`^${source}$`).test(path);
}

describe("vercel.json immutable cache rule (NEV-173)", () => {
  it("Given: vercel.json When: parsed Then: there is exactly one immutable static-asset rule", () => {
    expect(immutableRules).toHaveLength(1);
  });

  it.each([
    "/_next/static/chunks/main.js",
    "/_next/static/css/app.css",
    "/favicon.ico",
    "/images/logo.png",
    "/fonts/inter.woff2",
  ])(
    "Given: the static asset %s When: matched Then: the immutable rule applies",
    (path) => {
      expect(matches(immutableRules[0].source, path)).toBe(true);
    },
  );

  it.each([
    "/api/proxy/reports/logo.png",
    "/api/proxy/files/app.js",
    "/api/proxy/assets/style.css",
    "/api/auth/x.ico",
    "/api/proxy/a/b/c/report.svg",
  ])(
    "Given: the API path %s When: matched Then: the immutable rule never applies",
    (path) => {
      expect(matches(immutableRules[0].source, path)).toBe(false);
    },
  );
});
