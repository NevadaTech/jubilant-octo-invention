// NEV-154: OpenAPI drift check.
//
//   bun run api:check           types: schema.d.ts matches the snapshot
//   bun run api:check:contract  contract: the snapshot matches the backend
//
// The contract check reads ../improved-parakeet/docs/api/openapi.json by
// default; set OPENAPI_CONTRACT_PATH to read another file (CI checks the
// backend out and points it there). Exits 1 on drift, with the fix to run.

import { readFile } from "node:fs/promises";
import path from "node:path";
import {
  ROOT,
  SNAPSHOT_PATH,
  TYPES_PATH,
  generateTypes,
  readContract,
  resolveContractPath,
  toLf,
} from "./lib.mjs";

const rel = (file) => path.relative(ROOT, file);

async function checkTypes() {
  const expected = await generateTypes();
  let actual = null;
  try {
    actual = toLf(await readFile(TYPES_PATH, "utf8"));
  } catch {
    // Reported below as drift.
  }
  if (actual !== expected) {
    return `${rel(TYPES_PATH)} does not match ${rel(SNAPSHOT_PATH)}. Run \`bun run api:types\` and commit the result.`;
  }
  console.log(`OK: ${rel(TYPES_PATH)} matches ${rel(SNAPSHOT_PATH)}.`);
  return null;
}

async function checkContract() {
  const source = resolveContractPath();
  const [contract, snapshot] = await Promise.all([
    readContract(source),
    readContract(SNAPSHOT_PATH),
  ]);
  if (contract !== snapshot) {
    return `${rel(SNAPSHOT_PATH)} differs from the backend contract at ${source}. Run \`bun run api:sync\`, fix any type errors in the adapters, and commit the result.`;
  }
  console.log(`OK: ${rel(SNAPSHOT_PATH)} matches ${source}.`);
  return null;
}

const mode = process.argv[2] ?? "types";
const checks = { types: checkTypes, contract: checkContract };
if (!(mode in checks)) {
  console.error(`Unknown check "${mode}"; use "types" or "contract".`);
  process.exit(2);
}

try {
  const failure = await checks[mode]();
  if (failure) {
    console.error(`OpenAPI drift: ${failure}`);
    process.exit(1);
  }
} catch (error) {
  console.error(`OpenAPI drift check failed: ${error.message}`);
  process.exit(1);
}
