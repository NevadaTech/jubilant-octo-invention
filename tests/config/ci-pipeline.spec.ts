import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";

const ci = readFileSync(".github/workflows/ci.yml", "utf8");
const hook = readFileSync(".husky/pre-commit", "utf8");
const pkg = JSON.parse(readFileSync("package.json", "utf8")) as {
  scripts: Record<string, string>;
};

describe("CI pipeline (NEV-163)", () => {
  it("Given: ci.yml When: read Then: it runs format:check, test:ci and an e2e job", () => {
    expect(ci).toMatch(/run: bun run format:check/);
    expect(ci).toMatch(/run: bun run test:ci/);
    expect(ci).toMatch(/^\s{2}e2e:/m);
    expect(ci).toMatch(/run: bun run test:e2e/);
  });

  it("Given: the pre-commit hook When: read Then: it only runs lint-staged and test:ci enforces coverage", () => {
    expect(hook).toMatch(/lint-staged/);
    expect(hook).not.toMatch(/bun run (build|test)/);
    expect(pkg.scripts["test:ci"]).toMatch(/--coverage.*--maxWorkers=2/);
  });
});
