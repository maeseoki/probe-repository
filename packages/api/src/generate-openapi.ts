import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { buildOpenApiDocument } from "./openapi.js";

export function writeStaticOpenApiSpec(repoRoot: string): string {
  const outPath = path.join(repoRoot, "docs", "openapi", "v1.openapi.json");
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  const doc = buildOpenApiDocument({ serverUrl: "https://api.probearchive.org" });
  fs.writeFileSync(outPath, `${JSON.stringify(doc, null, 2)}\n`, "utf8");
  return outPath;
}

const invokedHref = process.argv[1] ? pathToFileURL(path.resolve(process.argv[1])).href : "";
if (import.meta.url === invokedHref) {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const repoRoot = path.resolve(here, "../../..");
  const written = writeStaticOpenApiSpec(repoRoot);
  console.log("Generated:", path.relative(repoRoot, written));
}
