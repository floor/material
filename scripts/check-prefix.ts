// scripts/check-prefix.ts
//
// Fails if any source file under src/ hard-codes the "mtrl" prefix outside the
// two canonical configuration sources (src/core/config.ts and
// src/styles/abstract/_base.scss). Internal data-mtrl-* coordination/SSR
// attributes, internal Sass map variable names ($mtrl-*), [mtrl] log prefixes,
// and Symbol.for("mtrl.*") keys are intentionally invariant across prefixes (#1950).
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { DEFAULT_CLASS_PREFIX } from "../src/core/config";

const root = resolve(import.meta.dir, "..");
const srcDir = join(root, "src");

export const ALLOWED_PREFIX_FILES = new Set([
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

/**
 * Strips `/* ... *\/` block comments and `// ...` line comments while preserving
 * line numbers and keeping quoted strings intact (so `*:not(.mtrl-button)` and
 * URLs like `https://...` are never treated as comments).
 */
export const stripSourceComments = (source: string): string[] => {
  const out: string[] = [];
  let line = "";
  let inBlock = false;
  let quote = 0; // 0, 34 ("), 39 ('), 96 (`)
  const len = source.length;
  for (let i = 0; i < len; i++) {
    const ch = source.charCodeAt(i);
    const next = i + 1 < len ? source.charCodeAt(i + 1) : 0;
    if (ch === 10) { // \n
      out.push(line);
      line = "";
      if (quote === 34 || quote === 39) quote = 0;
      continue;
    }
    if (inBlock) {
      if (ch === 42 && next === 47) { // */
        inBlock = false;
        i++;
      }
      continue;
    }
    if (quote !== 0) {
      line += source[i]!;
      if (ch === 92 && i + 1 < len && next !== 10) { // backslash escape
        line += source[i + 1]!;
        i++;
        continue;
      }
      if (ch === quote) quote = 0;
      continue;
    }
    if (ch === 47 && next === 42) { // /*
      inBlock = true;
      i++;
      continue;
    }
    if (ch === 47 && next === 47) { // //
      while (i + 1 < len && source.charCodeAt(i + 1) !== 10) i++;
      continue;
    }
    if (ch === 34 || ch === 39 || ch === 96) {
      quote = ch;
    }
    line += source[i]!;
  }
  out.push(line);
  return out;
};

/** Returns `relPath:line: ...` violations for any hard-coded `mtrl` prefix in `source`. */
export const findPrefixViolations = (source: string, relPath: string): string[] => {
  if (ALLOWED_PREFIX_FILES.has(relPath)) return [];
  const rawLines = source.split("\n");
  const codeLines = stripSourceComments(source);
  const violations: string[] = [];
  const prefix = DEFAULT_CLASS_PREFIX;
  const barePrefix = new RegExp("[\"'`]" + prefix + "[\"'`]");
  const prefixCustomProp = new RegExp("--" + prefix + "-");
  const prefixToken = new RegExp("(?<![a-zA-Z0-9_/-])" + prefix + "-");
  for (let i = 0; i < codeLines.length; i++) {
    const code = codeLines[i]!;
    if (!code || !code.includes(prefix)) continue;
    const scrubbed = code
      .replace(/data-mtrl-[a-zA-Z0-9_-]*/g, "")
      .replace(/\$mtrl-[a-zA-Z0-9_-]+/g, "")
      .replaceAll("[" + prefix + "]", "")
      .replace(new RegExp("Symbol\\.for\\([\"']" + prefix + "\\.[^\"']+[\"']\\)", "g"), "");
    if (barePrefix.test(scrubbed) || prefixCustomProp.test(scrubbed) || prefixToken.test(scrubbed)) {
      violations.push(`${relPath}:${i + 1}: ${(rawLines[i] ?? "").trim()}`);
    }
  }
  return violations;
};

if (import.meta.main) {
  const violations: string[] = [];
  for (const file of walk(srcDir).sort()) {
    const rel = relative(root, file).replace(/\\/g, "/");
    violations.push(...findPrefixViolations(readFileSync(file, "utf8"), rel));
  }
  if (violations.length > 0) {
    console.error(`prefix:check found ${violations.length} hard-coded mtrl reference(s) outside config:`);
    for (const v of violations) console.error(`  ${v}`);
    process.exit(1);
  }
  console.log("prefix:check passed: zero hard-coded mtrl references outside config.");
}
