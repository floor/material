// Development diagnostics for a trailing listener on a decorative text-field icon.
// --source reproduces RED/GREEN without a full library build; CI checks dist.
//
// Converted from scripts/check-text-field-warning.ts. Its check function is
// unchanged but for the fixture path, which was relative to scripts/. Its main
// block is the test at the end. The script has no line in package.json, so the
// bare command is the one test; --source is a development flag.
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { writeFile } from "node:fs/promises";
import { gzipSync } from "node:zlib";
import { build as buildVite } from "vite";
import type { WarningRow } from "../scripts/fixtures/text-field-warning/client";
import { createPackageFixture } from "../scripts/package-fixture";
import { engines, test, type Browser, type BrowserContext } from "./fixtures";

export async function checkTextFieldWarning(browser: Browser, source = false): Promise<void> {
  const failures: string[] = [];
  for (const mode of ["development", "production", "raw-browser", "missing-env"] as const) {
    const result = await Bun.build({
      entrypoints: [resolve(import.meta.dir, "../scripts/fixtures/text-field-warning/client.ts")],
      target: "browser", format: "iife", minify: true,
      define: mode === "development" || mode === "production" ? { "process.env.NODE_ENV": JSON.stringify(mode) } : { "process.env.NODE_ENV": "globalThis.process.env.NODE_ENV" },
      plugins: source ? [{ name: "warning-source", setup(build) {
        build.onResolve({ filter: /\.\.\/\.\.\/\.\.\/dist\// }, ({ path }) => ({ path: resolve(import.meta.dir, "../src", path.split("dist/")[1].replace(/\.js$/, ".ts")) }));
      } }] : [],
    });
    assert(result.success, String(result.logs));
    const js = await result.outputs[0].text();
    const diagnosticPresent = js.includes("trailingIconLabel/trailing-icon-label");
    assert.equal(diagnosticPresent, mode !== "production", "diagnostic is present in development bundles and stripped from production");
    const unknownKeyDiagnostic = js.includes('unknown config key "');
    assert.equal(unknownKeyDiagnostic, mode !== "production", "unknown-key diagnostic is present in development bundles and stripped from production");
    const page = await browser.newPage();
    try {
      await page.setContent("<!doctype html><html><body></body></html>");
      // Preserve warnDev's runtime process guard; raw browser ESM stays unsubstituted.
      if (mode !== "raw-browser") await page.evaluate(mode => { Object.assign(window, { process: { env: mode === "missing-env" ? null : { NODE_ENV: mode } } }); }, mode);
      await page.addScriptTag({ content: js });
      const rows = await page.evaluate(() => (window as unknown as { warningRows: WarningRow[] }).warningRows);
      for (const row of rows) {
        if (mode === "raw-browser" || mode === "missing-env") row.expected = 0;
        console.log(`${mode}: ${JSON.stringify(row)}`);
        const tokens = row.tokens ?? ["trailingIconLabel", "trailing-icon-label"];
        if (row.count !== row.expected || !row.unchanged || row.messages.some(message => !tokens.every(token => message.includes(token)))) failures.push(`${mode}: ${row.name}: expected ${row.expected}, got ${row.count}; unchanged=${row.unchanged}`);
      }
    } finally { await page.close(); }
  }
  assert.deepEqual(failures, [], "trailing listener warnings");
  // Keep the root figure visible even if a component budget stops size:check first.
  if (!source) {
    const fixture = await createPackageFixture();
    try {
      for (const [name, source] of [["all-js", "export * from 'material';"], ["text-field", "export { createTextField } from 'material';"]]) {
        const entry = resolve(fixture.directory, `${name}.ts`);
        await writeFile(entry, source);
        for (const mode of ["default", "production"] as const) {
          const result = await Bun.build({ entrypoints: [entry], format: "esm", target: "browser", minify: true,
            define: mode === "production" ? { "process.env.NODE_ENV": '"production"' } : {},
          });
          assert(result.success && result.outputs.length === 1, String(result.logs));
          const code = await result.outputs[0].text();
          const diagnosticIncluded = code.includes("trailingIconLabel/trailing-icon-label") || code.includes('unknown config key "');
          console.log(`warning ${name} ${mode}: ${JSON.stringify({ raw: Buffer.byteLength(code), gzip: gzipSync(code, { level: 9 }).length, diagnosticIncluded })}`);
          if (mode === "production") assert(!diagnosticIncluded, `${name} production bundle strips the diagnostic`);
        }
        if (name === "text-field") {
          const result = await buildVite({ root: fixture.directory, configFile: false, envFile: false, logLevel: "error",
            define: { "process.env.NODE_ENV": '"production"' }, build: { write: false, minify: true, lib: { entry, formats: ["es"] } },
          });
          assert(!("on" in result), "Unexpected Vite watcher");
          const chunks = (Array.isArray(result) ? result : [result]).flatMap(output => output.output).filter(output => output.type === "chunk");
          const diagnosticIncluded = chunks.some(chunk => chunk.code.includes("trailingIconLabel/trailing-icon-label") || chunk.code.includes('unknown config key "'));
          console.log(`warning text-field Vite production: ${JSON.stringify({ gzip: chunks.reduce((sum, chunk) => sum + gzipSync(chunk.code, { level: 9 }).length, 0), diagnosticIncluded })}`);
          assert(!diagnosticIncluded, "Vite production bundle strips the diagnostic");
        }
      }
    } finally { await fixture.cleanup(); }
  }
  console.log(`Text field warning checks passed (${source ? "source" : "dist"})`);
}

engines("chromium");

test("text field warning", async ({ launch }) => {
  const browser = await launch() as BrowserContext;
  await checkTextFieldWarning(browser.browser()!, false);
});
