/**
 * Compare how much a spec asserts with the script it was converted from.
 *
 *   bun browser-checks/count-assertions.ts scripts/check-x.ts browser-checks/x.pw.ts
 *
 * Exits 1 when the spec holds fewer `assert` or `expect` calls than the
 * script, when it kept a `process.exit`, or when it has fewer throws than the
 * script had failing exits (`process.exit(1)`, `process.exitCode = 1`): a
 * failing exit that was deleted makes a failing check pass.
 * It also fails a spec that reads `process.argv` (the runner's, under the
 * test runner), and a spec that opens Chromium another way than its script:
 * a script that called `chromium.launch()` needs `plainChromium: true` or
 * `launchBrowser`, and a script that called `launchChromium()` neither.
 * A script that takes its pages from `context.browser()` keeps those lines:
 * fewer `.browser()` calls in the spec fail.
 * An assertion that only validated a removed engine flag is written in the
 * spec as a comment, `// removed: assert(...)`: those lines count, and are
 * printed.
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
  profileBrowser: /\.browser\(\)/g,
} as const;

type Kind = keyof typeof PATTERNS;

const count = (path: string): Record<Kind, number> => {
  // Comment lines hold no assertions.
  const code = readFileSync(path, "utf8").split("\n").filter((line) => !/^\s*(?:\/\/|\*|\/\*)/.test(line)).join("\n");
  return Object.fromEntries(Object.entries(PATTERNS).map(([kind, pattern]) => [kind, code.match(pattern)?.length ?? 0])) as Record<Kind, number>;
};

const script = count(scriptPath);
const spec = count(specPath);
const scriptText = readFileSync(scriptPath, "utf8");
const specText = readFileSync(specPath, "utf8");
const removed = specText.match(/^\s*\/\/ removed: .*\bassert(?:\.\w+)?\(.*$/gm) ?? [];
// The profile launcher is the one imported from browser-profile: a script may name a function of its own launchChromium.
const scriptUsesProfile = /from\s*"\.\/browser-profile"/.test(scriptText);
const scriptLaunchesPlain = !scriptUsesProfile && /import\s*(?:type\s*)?\{[^}]*\bchromium\b[^}]*\}\s*from\s*"playwright"/.test(scriptText);
const specPlain = /plainChromium:\s*true|\blaunchBrowser\b/.test(specText);
for (const kind of Object.keys(PATTERNS) as Kind[]) {
  console.log(`${kind.padEnd(8)} script ${String(script[kind]).padStart(4)}   spec ${String(spec[kind]).padStart(4)}`);
}
if (spec.push < script.push) console.log(`${script.push - spec.push} fewer push: name each removed line in the batch report.`);
// A failing exit counts as a throw the spec must hold.
const scriptFails = script.throw + script.failExit;
if (spec.throw < scriptFails) console.log(`${scriptFails - spec.throw} of the script's throws and failing exits have no throw in the spec: name each removed line in the batch report.`);
for (const line of removed) console.log(`named as removed: ${line.trim()}`);
if (/process\.argv/.test(specText.split("\n").filter((line) => !/^\s*(?:\/\/|\*|\/\*)/.test(line)).join("\n"))) {
  console.error("FAIL: the spec reads process.argv, which is the runner's. An engine flag becomes browserName; a flag no command line passes becomes its default value.");
  process.exit(1);
}
if (scriptLaunchesPlain && !specPlain) {
  console.error("FAIL: the script launches Chromium with chromium.launch(). The spec sets test.use({ plainChromium: true }), or takes launchBrowser.");
  process.exit(1);
}
if (scriptLaunchesPlain && /\bawait launch\(/.test(specText)) {
  console.error("FAIL: the script launches Chromium with chromium.launch(), and the spec takes launch (the persistent context). It takes launchBrowser.");
  process.exit(1);
}
if (scriptUsesProfile && /plainChromium:\s*true/.test(specText)) {
  console.error("FAIL: the script launches Chromium with launchChromium(), and the spec sets plainChromium.");
  process.exit(1);
}
if (spec.profileBrowser < script.profileBrowser) {
  console.error(`FAIL: the script calls .browser() ${script.profileBrowser} time(s) and the spec ${spec.profileBrowser}. A page taken from context.browser() is in a new context: keep those lines and replace only launchChromium, with launch.`);
  process.exit(1);
}
if (spec.anyExit > 0) {
  console.error("FAIL: the spec still calls process.exit. A failing exit becomes a throw; any other goes.");
  process.exit(1);
}
if (spec.throw < script.failExit) {
  console.error(`FAIL: the script has ${script.failExit} failing exit(s) and the spec only ${spec.throw} throw(s). Each failing exit becomes a throw.`);
  process.exit(1);
}
if (spec.assert + spec.expect + removed.length < script.assert + script.expect) {
  console.error(`FAIL: the spec asserts less than the script (${spec.assert + spec.expect} + ${removed.length} named as removed < ${script.assert + script.expect}).`);
  process.exit(1);
}
console.log("OK: the spec asserts at least as much as the script.");
