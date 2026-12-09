// NEV-154: regenerates schema.d.ts from the committed openapi.json snapshot.
//
//   bun run api:types

import { writeFile } from "node:fs/promises";
import path from "node:path";
import { ROOT, TYPES_PATH, generateTypes } from "./lib.mjs";

await writeFile(TYPES_PATH, await generateTypes(), "utf8");
console.log(`Generated ${path.relative(ROOT, TYPES_PATH)}`);
