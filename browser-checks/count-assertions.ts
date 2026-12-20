/**
 * Compare how much a spec asserts with the script it was converted from.
 *
 *   bun browser-checks/count-assertions.ts scripts/check-x.ts browser-checks/x.pw.ts
 *
 * Exits 1 when the spec holds fewer `assert` or `expect` calls than the
 * script, when it kept a `process.exit`, or when it has fewer throws than the
 * script had failing exits (`process.exit(1)`, `process.exitCode = 1`): a
 * failing exit that was deleted makes a failing check pass.
 * A lower count of `.push(` onto a failure list or of `throw` is
 * printed, not failed: the lines that only gathered one engine's error for the
 * script's final summary go away with its launch code, and each of them is
 * named in the batch report.
 *
 * This counts text. It does not prove a spec runs what it holds: that is the
 * planted failure's job (CONVERTING.md).
 */
import { readFileSync } from "node:fs";

const [scriptPath, specPath] = process.argv.slice(2);
if (!scriptPath || !specPath) {
  console.error("Usage: bun browser-checks/count-assertions.ts <script> <spec>");
  process.exit(2);
}

const PATTERNS = {
  assert: /\bassert(?:\.\w+)?\(/g,
  expect: /\bexpect\(/g,
  push: /\b\w*(?:fail|error|mismatch|problem|issue|violation)\w*\.push\(/gi,
  throw: /\bthrow\b/g,
  failExit: /process\.exit\(\s*(?!0\s*\))[^)]*\)|process\.exitCode\s*=\s*(?!0\b)/g,
  anyExit: /process\.exit\(/g,
} as const;

type Kind = keyof typeof PATTERNS;

const count = (path: string): Record<Kind, number> => {
  // Comment lines hold no assertions.
  const code = readFileSync(path, "utf8").split("\n").filter((line) => !/^\s*(?:\/\/|\*|\/\*)/.test(line)).join("\n");
  return Object.fromEntries(Object.entries(PATTERNS).map(([kind, pattern]) => [kind, code.match(pattern)?.length ?? 0])) as Record<Kind, number>;
};

const script = count(scriptPath);
const spec = count(specPath);
for (const kind of Object.keys(PATTERNS) as Kind[]) {
  console.log(`${kind.padEnd(8)} script ${String(script[kind]).padStart(4)}   spec ${String(spec[kind]).padStart(4)}`);
}
if (spec.push < script.push) console.log(`${script.push - spec.push} fewer push: name each removed line in the batch report.`);
// A failing exit counts as a throw the spec must hold.
const scriptFails = script.throw + script.failExit;
if (spec.throw < scriptFails) console.log(`${scriptFails - spec.throw} of the script's throws and failing exits have no throw in the spec: name each removed line in the batch report.`);
if (spec.anyExit > 0) {
  console.error("FAIL: the spec still calls process.exit. A failing exit becomes a throw; any other goes.");
  process.exit(1);
}
if (spec.throw < script.failExit) {
  console.error(`FAIL: the script has ${script.failExit} failing exit(s) and the spec only ${spec.throw} throw(s). Each failing exit becomes a throw.`);
  process.exit(1);
}
if (spec.assert + spec.expect < script.assert + script.expect) {
  console.error(`FAIL: the spec asserts less than the script (${spec.assert + spec.expect} < ${script.assert + script.expect}).`);
  process.exit(1);
}
console.log("OK: the spec asserts at least as much as the script.");
