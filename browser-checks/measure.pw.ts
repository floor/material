import assert from "node:assert/strict";
import { compileString, Logger } from "sass";
import { engines, test } from "./fixtures";

engines("chromium", "firefox", "webkit");

const compile = (source: string) => compileString(source, {
  loadPaths: ["src/styles"], logger: Logger.silent,
}).css;

test("reading measure follows the available width, direction, and font size", async ({ page }) => {
  const full = compile('@use "main";');
  assert(!full.includes(".mtrl-measure"));
  const css = compile('@use "breakpoints"; @use "abstract/mixins" as m; .custom { @include m.measure(50ch); }');
  const customPrefix = compile('@use "config" with ($prefix: "demo"); @use "breakpoints";');
  assert.match(customPrefix, /\.demo-measure\s*\{\s*max-inline-size:\s*min\(100%,\s*var\(--demo-measure,\s*60ch\)\)/);
  assert(!customPrefix.includes(".mtrl-measure"));

  await page.setContent(`<!doctype html><style>${css}
    body { font: 16px monospace }
    #container { width: 1400px }
    #ch { width: 1ch }
  </style><section id="container"><p id="prose" class="mtrl-measure">Readable text</p><div id="ch"></div></section>`);
  const result = await page.evaluate(() => {
    const container = document.getElementById("container")!;
    const prose = document.getElementById("prose")!;
    const ch = document.getElementById("ch")!;
    const read = () => ({
      width: prose.getBoundingClientRect().width,
      ch: ch.getBoundingClientRect().width,
      rightGap: container.getBoundingClientRect().right - prose.getBoundingClientRect().right,
    });
    const wide = read();
    container.style.width = "240px";
    const narrow = read();
    container.style.width = "1400px";
    container.dir = "rtl";
    const rtl = read();
    container.style.fontSize = "200%";
    const enlarged = read();
    prose.className = "custom";
    const sassFallback = read();
    container.style.setProperty("--mtrl-measure", "42ch");
    const inheritedOverride = read();
    return { wide, narrow, rtl, enlarged, sassFallback, inheritedOverride };
  });
  const near = (actual: number, expected: number) => assert(Math.abs(actual - expected) < 1.5, `${actual} ≈ ${expected}`);
  const { wide, narrow, rtl, enlarged, sassFallback, inheritedOverride } = result;
  near(wide.width, 60 * wide.ch);
  near(narrow.width, 240);
  near(rtl.width, wide.width);
  near(rtl.rightGap, 0);
  near(enlarged.width, 2 * wide.width);
  near(sassFallback.width, 50 * enlarged.ch);
  near(inheritedOverride.width, 42 * enlarged.ch);
});
