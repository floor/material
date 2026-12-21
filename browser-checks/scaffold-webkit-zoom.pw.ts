/**
 * Verifies #982: scaffold split-pane, third-pane, and pre-upgrade cutoffs stay
 * zoom-invariant under ancestor CSS zoom (0.9, 1, 1.1) at DPR 2 in Chromium
 * and WebKit (no WebKit double-zoom on container query units).
 */
import assert from "node:assert/strict";
import { join } from "node:path";

import { engines, test } from "./fixtures";
import type { Page } from "./fixtures";

engines("chromium", "webkit");

let scaffoldCss: string;
let clientJs: string;
let server: ReturnType<typeof Bun.serve>;
test.beforeAll(async () => {
scaffoldCss = await Bun.file(join(process.cwd(), "dist/styles/scaffold.css")).text();
const bundle = await Bun.build({
  entrypoints: ["scaffold-zoom-entry.ts"],
  target: "browser",
  format: "esm",
  plugins: [{
    name: "entry",
    setup(build) {
      build.onResolve({ filter: /^scaffold-zoom-entry\.ts$/ }, () => ({ path: join(process.cwd(), "scaffold-zoom-entry.ts") }));
      build.onLoad({ filter: /scaffold-zoom-entry\.ts$/ }, () => ({
        contents: `import ${JSON.stringify(join(process.cwd(), "dist/elements/css/scaffold.js"))};\nimport { defineScaffold } from ${JSON.stringify(join(process.cwd(), "dist/components/scaffold/element.js"))};\ndefineScaffold();\n`,
        loader: "ts",
      }));
    },
  }],
});
assert(bundle.success, String(bundle.logs));
clientJs = await bundle.outputs[0]!.text();

const htmlFor = (width: number, zoom: number, body: string) => `<!doctype html>
<html><head><meta charset="utf-8"><style>${scaffoldCss}</style>
<style>html,body{margin:0;padding:0}#stage{zoom:${zoom};width:${width}px}</style>
</head><body><main id="stage">${body}</main></body></html>`;

server = Bun.serve({
  port: 0,
  fetch(req) {
    const url = new URL(req.url);
    if (url.pathname === "/client.js") return new Response(clientJs, { headers: { "content-type": "text/javascript" } });
    const w = Number(url.searchParams.get("w") ?? 900);
    const z = Number(url.searchParams.get("z") ?? 1);
    if (url.pathname === "/split") {
      return new Response(htmlFor(w, z, `<m-scaffold layout="split-pane"><div slot="primary" style="height:80px">P</div><div slot="secondary" style="height:80px">S</div></m-scaffold>`), { headers: { "content-type": "text/html; charset=utf-8" } });
    }
    if (url.pathname === "/extra") {
      return new Response(htmlFor(w, z, `<m-scaffold layout="list-detail" extra-open extra-width="900"><div slot="list" style="height:80px">L</div><div slot="detail" style="height:80px">D</div><div slot="extra" style="height:80px">E</div></m-scaffold>`), { headers: { "content-type": "text/html; charset=utf-8" } });
    }
    return new Response("404", { status: 404 });
  },
});

});
test.afterAll(() => { server.stop(); });

const upgrade = async (page: Page) => {
  await page.addScriptTag({ url: `http://127.0.0.1:${server.port}/client.js`, type: "module" });
  await page.waitForFunction(() => document.querySelector("m-scaffold")?.matches(":defined"));
  await page.evaluate(() => new Promise<void>(r => requestAnimationFrame(() => requestAnimationFrame(() => r()))));
};

test("scaffold webkit zoom", async ({ launchBrowser, browserName: engine }) => {
    const browser = await launchBrowser();
    try {
      for (const z of [0.9, 1, 1.1]) {
        // 1. Split-pane equal 50/50 columns (pre-upgrade and upgraded)
        const ctx = await browser.newContext({ viewport: { width: 2000, height: 900 }, deviceScaleFactor: 2 });
        const page = await ctx.newPage();
        await page.goto(`http://127.0.0.1:${server.port}/split?w=900&z=${z}`, { waitUntil: "load" });
        const readDiff = () => page.evaluate(() => {
          const p = document.querySelector("[slot=primary]")!.getBoundingClientRect();
          const s = document.querySelector("[slot=secondary]")!.getBoundingClientRect();
          return Math.abs(p.width - s.width);
        });
        const preDiff = await readDiff();
        await upgrade(page);
        const postDiff = await readDiff();
        assert(preDiff <= 0.5, `${engine} split-pane z=${z} pre-upgrade |pW - sW| = ${preDiff.toFixed(2)}px (> 0.5px)`);
        assert(postDiff <= 0.5, `${engine} split-pane z=${z} upgraded |pW - sW| = ${postDiff.toFixed(2)}px (> 0.5px)`);
        await ctx.close();

        // 2. Third-pane extra-open cutoff (extra-width=900 -> min=1728px outer frame)
        for (const [w, expectShown] of [[1620, false], [1760, true], [1950, true]] as const) {
          const ectx = await browser.newContext({ viewport: { width: 2400, height: 900 }, deviceScaleFactor: 2 });
          const epage = await ectx.newPage();
          await epage.goto(`http://127.0.0.1:${server.port}/extra?w=${w}&z=${z}`, { waitUntil: "load" });
          await upgrade(epage);
          const shown = await epage.evaluate(() => {
            const e = document.querySelector("[slot=extra]")!;
            return e.getBoundingClientRect().width > 1 && getComputedStyle(e).visibility !== "hidden";
          });
          assert.equal(shown, expectShown, `${engine} third-pane w=${w} z=${z}: expected extra shown=${expectShown}, got ${shown}`);
          await ectx.close();
        }
      }
      console.log(`check-scaffold-webkit-zoom (${engine}): PASS`);
    } finally {
      await browser.close();
    }
});
