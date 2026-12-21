// Icon button corner-size shape morph rides Material 3's Expressive fast-spatial
// spring (425ms, linear() curve sampled from ExpressiveMotionTokens stiffness
// 800 / damping 0.6, peaking at 1.094) per
// md.comp.icon-button.*.pressed.container.corner-size.motion.spring.* rather
// than duration-short1 / easing-standard-accelerate.
//
// Converted from scripts/check-icon-button-spring-motion.ts.
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { compileString } from "sass";
import { engines, test, type Browser, type BrowserContext } from "./fixtures";

// The script ran its Chromium checks, then its WebKit checks.
engines("chromium", "webkit");

const repoRoot = resolve(import.meta.dir, "..");
const compile = (source: string): string =>
  compileString(`@use "${source}";`, {
    loadPaths: [resolve(repoRoot, "src/styles")],
    style: "expanded",
  }).css;

let css: string;
let js: string;

test.beforeAll(async () => {
  css = [compile("themes/baseline"), compile("components/icon-button")].join("\n");

  const bundle = await Bun.build({
    entrypoints: ["icon-button-spring-motion-entry.ts"],
    target: "browser",
    format: "iife",
    plugins: [{
      name: "virtual-entry",
      setup(build) {
        build.onResolve({ filter: /^icon-button-spring-motion-entry\.ts$/ }, () => ({
          path: resolve(repoRoot, "icon-button-spring-motion-entry.ts"),
        }));
        build.onLoad({ filter: /icon-button-spring-motion-entry\.ts$/ }, () => ({
          contents: `
import { createIconButton } from ${JSON.stringify(resolve(repoRoot, "src/components/icon-button/index.ts"))};
window.createIconButton = createIconButton;
`,
          loader: "ts",
        }));
      },
    }],
  });
  assert(bundle.success, String(bundle.logs));
  js = await bundle.outputs[0]!.text();
});

const run = async (target: Browser | BrowserContext, engine: string): Promise<void> => {
  const page = await target.newPage();
  try {
    const errors: string[] = [];
    page.on("pageerror", error => errors.push(error.message));
    await page.setContent(`<!doctype html><html lang="en" data-theme="baseline"><head><meta charset="utf-8"></head><body></body></html>`);
    await page.addStyleTag({ content: css });
    await page.addScriptTag({ content: js });

    const measured = await page.evaluate(() => {
      const w = window as unknown as {
        createIconButton: (config: Record<string, unknown>) => { element: HTMLElement };
      };
      const icon = `<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8"/></svg>`;
      const btn = w.createIconButton({ icon, ariaLabel: "Star", variant: "filled" });
      document.body.append(btn.element);
      const s = getComputedStyle(btn.element);
      const props = s.transitionProperty.split(",").map(p => p.trim());
      const durs = s.transitionDuration.split(",").map(d => d.trim());
      // Split transition-timing-function on top-level commas (outside parentheses).
      const easings: string[] = [];
      let depth = 0, start = 0;
      const raw = s.transitionTimingFunction;
      for (let i = 0; i < raw.length; i++) {
        if (raw[i] === "(") depth++;
        else if (raw[i] === ")") depth--;
        else if (raw[i] === "," && depth === 0) {
          easings.push(raw.slice(start, i).trim());
          start = i + 1;
        }
      }
      easings.push(raw.slice(start).trim());
      const idx = props.indexOf("border-radius");
      return {
        idx,
        duration: idx >= 0 ? durs[idx % durs.length] : null,
        easing: idx >= 0 ? easings[idx % easings.length] : null,
      };
    });

    console.log(JSON.stringify({ engine, ...measured, errors }));
    assert.deepEqual(errors, [], `${engine}: unexpected page errors`);
    assert.ok(measured.idx >= 0, `${engine}: border-radius missing from transitionProperty`);
    assert.equal(measured.duration, "0.425s", `${engine}: border-radius transition should use spring-fast-spatial duration (0.425s), got ${measured.duration}`);
    assert.match(measured.easing ?? "", /^linear\(.*1\.094/, `${engine}: border-radius transition should use spring-fast-spatial linear() curve (1.094 peak), got ${measured.easing}`);
  } finally {
    await page.close();
  }
};

test("icon button spring motion", async ({ launch, browserName }) => {
  if (browserName === "chromium") {
    const chromiumContext = await launch();
    try {
      await run(chromiumContext, "chromium");
    } finally {
      await chromiumContext.close();
    }
  }

  if (browserName === "webkit") {
    // package.json runs the script without --skip-missing-webkit.
    const skipMissingWebkit = false;
    let webkitBrowser: Browser | null = null;
    try {
      webkitBrowser = (await launch()) as Browser;
    } catch (error) {
      if (!skipMissingWebkit) throw error;
      console.log("icon-button-spring-motion: WebKit not installed here, skipped by --skip-missing-webkit");
    }
    if (webkitBrowser) {
      try {
        await run(webkitBrowser, "webkit");
      } finally {
        await webkitBrowser.close();
      }
    }
  }

  console.log("Icon button spring motion check passed.");
});
