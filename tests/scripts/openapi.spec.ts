import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  SNAPSHOT_PATH,
  stubUnresolvedRefs,
  toLf,
} from "../../scripts/openapi/lib.mjs";

// NEV-154: the OpenAPI drift check (scripts/openapi/check.mjs).

const ROOT = path.resolve(__dirname, "../..");
const CHECK = path.join(ROOT, "scripts", "openapi", "check.mjs");

const scratch: string[] = [];

afterEach(() => {
  for (const dir of scratch.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

function contractFile(content: string): string {
  const dir = mkdtempSync(path.join(os.tmpdir(), "nev154-contract-"));
  scratch.push(dir);
  const file = path.join(dir, "openapi.json");
  writeFileSync(file, content, "utf8");
  return file;
}

function runCheck(mode: string, contractPath?: string) {
  const env = { ...process.env };
  delete env.OPENAPI_CONTRACT_PATH;
  if (contractPath) env.OPENAPI_CONTRACT_PATH = contractPath;
  return spawnSync(process.execPath, [CHECK, mode], {
    cwd: ROOT,
    env,
    encoding: "utf8",
  });
}

describe("api:check:contract", () => {
  const snapshot = readFileSync(SNAPSHOT_PATH, "utf8");

  it("Given: a backend contract identical to the snapshot When: the contract check runs Then: it exits 0", () => {
    const result = runCheck("contract", contractFile(snapshot));

    expect(result.status).toBe(0);
    expect(result.stdout).toContain("OK:");
    expect(result.stderr).toBe("");
  });

  it("Given: the same contract with CRLF line endings When: the contract check runs Then: it exits 0", () => {
    const result = runCheck(
      "contract",
      contractFile(toLf(snapshot).replace(/\n/g, "\r\n")),
    );

    expect(result.status).toBe(0);
  });

  it("Given: a backend contract that differs from the snapshot When: the contract check runs Then: it exits 1 and says how to fix it", () => {
    const changed = JSON.parse(snapshot);
    changed.info.version = `${changed.info.version}-changed`;

    const result = runCheck(
      "contract",
      contractFile(JSON.stringify(changed, null, 2)),
    );

    expect(result.status).toBe(1);
    expect(result.stderr).toContain("OpenAPI drift:");
    expect(result.stderr).toContain("bun run api:sync");
  });

  it("Given: a contract path that does not exist When: the contract check runs Then: it exits 1 naming the path", () => {
    const missing = path.join(os.tmpdir(), "nev154-missing", "openapi.json");

    const result = runCheck("contract", missing);

    expect(result.status).toBe(1);
    expect(result.stderr).toContain("Cannot read the OpenAPI contract");
    expect(result.stderr).toContain(missing);
  });

  it("Given: an unknown mode When: the check runs Then: it exits 2", () => {
    const result = runCheck("nope");

    expect(result.status).toBe(2);
    expect(result.stderr).toContain('Unknown check "nope"');
  });
});

describe("api:check (types)", () => {
  it("Given: the committed schema.d.ts When: the types check runs Then: it matches the snapshot", () => {
    const result = runCheck("types");

    expect(result.status).toBe(0);
    expect(result.stdout).toContain("OK:");
  });
});

describe("stubUnresolvedRefs", () => {
  it("Given: a $ref to an undefined schema When: stubbing Then: it becomes an empty schema and is reported", () => {
    const spec = {
      components: {
        schemas: {
          Known: { type: "string" },
          Holder: {
            properties: {
              known: { $ref: "#/components/schemas/Known" },
              list: { items: { $ref: "#/components/schemas/Missing" } },
            },
          },
        },
      },
    };

    const missing = stubUnresolvedRefs(spec);

    expect(missing).toEqual(["Missing"]);
    expect(spec.components.schemas.Holder.properties.known).toEqual({
      $ref: "#/components/schemas/Known",
    });
    expect(spec.components.schemas.Holder.properties.list.items).toEqual({
      description:
        "Contract gap: #/components/schemas/Missing is referenced but not defined in openapi.json.",
    });
  });
});
