// scripts/check-prefix.ts
//
// Fails if any source file under src/ hard-codes the "mtrl" prefix outside the
// two canonical configuration sources (src/core/config.ts and
// src/styles/abstract/_base.scss). Internal data-mtrl-* coordination/SSR
// attributes and internal Sass map variable names ($mtrl-*) are intentionally
// invariant across prefixes (#1950).
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, resolve } from "node:path";

const root = resolve(import.meta.dir, "..");
const srcDir = join(root, "src");

const ALLOWED_SOURCE_FILES = new Set([
  "src/core/config.ts",
  "src/styles/abstract/_base.scss",
]);

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    const st = statSync(full);
    if (st.isDirectory()) walk(full, out);
    else if (/\.(ts|tsx|scss|css)$/.test(name)) out.push(full);
  }
  return out;
}

const stripComments = (line: string): string => {
  const trimmed = line.trim();
  if (trimmed.startsWith("//") || trimmed.startsWith("*") || trimmed.startsWith("/*")) return "";
  // Strip inline // comments outside quotes/URLs
  return line.replace(/(?<!:)\/\/.*$/, "");
};

const violations: string[] = [];

for (const file of walk(srcDir).sort()) {
  const rel = relative(root, file).replace(/\\/g, "/");
  if (ALLOWED_SOURCE_FILES.has(rel)) continue;
  const lines = readFileSync(file, "utf8").split("\n");
  for (let i = 0; i < lines.length; i++) {
    const code = stripComments(lines[i]!);
    if (!code || !code.includes("mtrl")) continue;
    // Remove allowed internal data-mtrl-* attributes and Sass $mtrl-* map variable names
    const scrubbed = code
      .replace(/data-mtrl-[a-zA-Z0-9_-]*/g, "")
      .replace(/\$mtrl-[a-zA-Z0-9_-]+/g, "");
    if (
      /["']mtrl["']/.test(scrubbed) ||
      /--mtrl-[a-zA-Z0-9_-]+/.test(scrubbed) ||
      /(?<![a-zA-Z0-9_/-])mtrl-[a-zA-Z0-9_-]+/.test(scrubbed)
    ) {
      violations.push(`${rel}:${i + 1}: ${lines[i]!.trim()}`);
    }
  }
}

if (violations.length > 0) {
  console.error(`prefix:check found ${violations.length} hard-coded mtrl reference(s) outside config:`);
  for (const v of violations) console.error(`  ${v}`);
  process.exit(1);
}
console.log("prefix:check passed: zero hard-coded mtrl references outside config.");
