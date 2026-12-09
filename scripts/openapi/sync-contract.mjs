// NEV-154: copies the backend contract into the committed snapshot and
// regenerates the types from it.
//
//   bun run api:sync
//
// Reads ../improved-parakeet/docs/api/openapi.json by default; set
// OPENAPI_CONTRACT_PATH to read another file.

import { writeFile } from "node:fs/promises";
import path from "node:path";
import {
  ROOT,
  SNAPSHOT_PATH,
  TYPES_PATH,
  generateTypes,
  readContract,
  resolveContractPath,
} from "./lib.mjs";

const source = resolveContractPath();
const contract = await readContract(source);
await writeFile(SNAPSHOT_PATH, contract, "utf8");
await writeFile(TYPES_PATH, await generateTypes(), "utf8");

console.log(`Synced ${path.relative(ROOT, SNAPSHOT_PATH)} from ${source}`);
console.log(`Regenerated ${path.relative(ROOT, TYPES_PATH)}`);
