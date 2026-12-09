import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";

// Read as text: importing vitest.config.ts pulls Vite/esbuild into the jsdom
// test environment, which breaks esbuild's TextEncoder check.
const source = readFileSync("vitest.config.ts", "utf8");
const coverage = source.slice(source.indexOf("coverage: {"));
const thresholds = coverage.slice(
  coverage.indexOf("thresholds: {"),
  coverage.indexOf("reportsDirectory"),
);
const excludes = coverage.slice(coverage.indexOf("exclude: ["));
const METRICS = ["statements", "branches", "functions", "lines"] as const;

function block(name: string): string {
  const start = thresholds.indexOf(`"${name}": {`);
  return start < 0
    ? ""
    : thresholds.slice(start, thresholds.indexOf("}", start));
}

function metric(text: string, name: string): number {
  const match = new RegExp(`\\b${name}: (\\d+)`).exec(text);
  return match ? Number(match[1]) : 0;
}

describe("coverage gate (NEV-163)", () => {
  it("Given: the coverage config When: read Then: the BFF routes and the proxy are measured", () => {
    expect(excludes).not.toContain('"src/app/**"');
    expect(excludes).not.toContain('"src/app/api/**"');
    expect(excludes).not.toContain('"src/proxy.ts"');
  });

  it("Given: the coverage config When: read Then: global, BFF and proxy thresholds are all above zero", () => {
    const global = thresholds.slice(0, thresholds.indexOf('"src/'));
    for (const name of METRICS) {
      expect({ name, global: metric(global, name) > 0 }).toEqual({
        name,
        global: true,
      });
      expect({ name, api: metric(block("src/app/api/**"), name) > 0 }).toEqual({
        name,
        api: true,
      });
      expect({ name, proxy: metric(block("src/proxy.ts"), name) > 0 }).toEqual({
        name,
        proxy: true,
      });
    }
  });
});
