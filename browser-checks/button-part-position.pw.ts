import assert from "node:assert/strict";
import { resolve } from "node:path";
// Converted from scripts/check-button-part-position.ts: its loop over the three
// engines is the project; it opened a page with options per case, so it takes
// launchBrowser (the script called engine.launch() for every engine).
import { compileString, Logger } from "sass";
import { engines, test, type Page } from "./fixtures";

const compile = (entry: string) => compileString(`@use "${entry}";`, {
  loadPaths: [resolve("src/styles")], style: "compressed", logger: Logger.silent,
}).css;
let code: string;

test.beforeAll(async () => {
  const sheets = {
    button: compile("components/button"),
    progress: compile("components/progress"),
    ripple: compile("utilities/ripple"),
  };
  const entry = resolve("button-part-position-entry.ts");
  const bundle = await Bun.build({
    entrypoints: [entry],
    target: "browser",
    format: "iife",
    plugins: [{ name: "button-part-position", setup(build) {
      build.onResolve({ filter: /button-part-position-entry\.ts$/ }, () => ({ path: entry }));
      build.onLoad({ filter: /button-part-position-entry\.ts$/ }, () => ({
        contents: `
        import { defineButton } from "./src/elements/button";
        import { registerStyles } from "./src/elements/styles";
        registerStyles(${JSON.stringify(sheets)});
        defineButton();
      `,
        loader: "ts",
      }));
    } }],
  });
  assert(bundle.success, String(bundle.logs));
  code = await bundle.outputs[0]!.text();
});

async function check(page: Page, position: string, priority: string): Promise<string[]> {
  await page.setContent(`<!doctype html>
    <style>
      main { position: relative; margin: 60px; padding: 48px; height: 200px; }
      m-button::part(button) { position: ${position}${priority}; inset: auto; }
    </style>
    <main><m-button>Confirm</m-button></main>`);
  await page.addScriptTag({ content: code });
  const button = page.locator("m-button button");
  const box = await button.boundingBox();
  assert(box && box.height < 48, "fixture should expose the touch extension");
  const centerX = box.x + box.width / 2;
  const centerY = box.y + box.height / 2;
  await page.mouse.move(centerX, centerY);
  await button.evaluate(async element => {
    await Promise.all(element.getAnimations({ subtree: true }).map(animation => animation.finished));
  });
  const result = await button.evaluate(element => {
    const rect = element.getBoundingClientRect();
    const style = getComputedStyle(element);
    const layer = getComputedStyle(element, "::before");
    const ripple = element.querySelector<HTMLElement>(".mtrl-ripple");
    if (!ripple) throw new Error("Missing ripple container");
    const rippleBox = ripple.getBoundingClientRect();
    const root = element.getRootNode() as ShadowRoot;
    const hits = (x: number, y: number) => element.contains(root.elementFromPoint(x, y));
    const middleX = rect.x + rect.width / 2;
    const middleY = rect.y + rect.height / 2;
    return {
      position: style.position,
      stateLayer: {
        actual: [parseFloat(layer.width), parseFloat(layer.height)],
        expected: [element.clientWidth, element.clientHeight],
        visible: Number(layer.opacity) > 0,
      },
      ripple: {
        actual: [rippleBox.x, rippleBox.y, rippleBox.width, rippleBox.height],
        expected: [rect.x + element.clientLeft, rect.y + element.clientTop, element.clientWidth, element.clientHeight],
      },
      hits: [hits(middleX, middleY - 23), hits(middleX, middleY + 23), hits(middleX, middleY + 26), hits(rect.right + 8, middleY)],
    };
  });
  const failures: string[] = [];
  if (result.position !== position) failures.push(`position ${result.position}, expected ${position}`);
  const sizeMatches = (actual: number[], expected: number[]) =>
    actual.every((value, index) => Math.abs(value - expected[index]!) < 1);
  if (!result.stateLayer.visible || !sizeMatches(result.stateLayer.actual, result.stateLayer.expected)) {
    failures.push(`state layer ${result.stateLayer.actual.join("×")} (expected ${result.stateLayer.expected.join("×")})`);
  }
  if (!sizeMatches(result.ripple.actual, result.ripple.expected)) {
    failures.push(`ripple box ${result.ripple.actual} (expected ${result.ripple.expected})`);
  }
  if (result.hits.join(",") !== "true,true,false,false") failures.push(`touch hits ${result.hits}`);
  return failures;
}

engines("chromium", "firefox", "webkit");

test("button part position", async ({ launchBrowser, browserName }) => {
  let passed = 0;
  const failures: string[] = [];
  const browser = await launchBrowser();
  try {
    for (const position of ["static", "relative", "absolute", "fixed", "sticky"]) {
      for (const priority of ["", " !important"]) {
        const page = await browser.newPage({ reducedMotion: "reduce" });
        try {
          const label = `${browserName} ${position}${priority}`;
          const errors = await check(page, position, priority);
          if (errors.length) failures.push(`${label}: ${errors.join(", ")}`);
          else passed++;
        } finally {
          await page.close();
        }
      }
    }
  } finally {
    await browser.close();
  }
  if (failures.length) console.error(failures.join("\n"));
  assert.equal(failures.length, 0, `${passed}/${passed + failures.length} cases passed`);
  console.log(`${passed}/${passed} button part position cases passed.`);
});

test("button logical icon padding", async ({ page }) => {
  const sizePadding = { xs: 12, s: 16, m: 24, l: 48, xl: 64 } as const;
  const sizeGap = { xs: 4, s: 8, m: 8, l: 12, xl: 16 } as const;
  const sizes = ["xs", "s", "m", "l", "xl"] as const;
  const variants = ["filled", "outlined", "tonal", "elevated", "text"] as const;
  const positions = ["none", "start", "end"] as const;
  const directions = ["ltr", "rtl"] as const;
  const rows = variants.flatMap(variant => sizes.flatMap(size => positions.flatMap(position =>
    directions.map(dir => ({ variant, size, position, dir, id: `${variant}/${size}/${position}/${dir}` }))
  )));
  await page.setContent(rows.map(({ variant, size, position, dir, id }) =>
    `<div dir="${dir}"><m-button data-case="${id}" variant="${variant}" size="${size}"${position === "none" ? "" :
      ` icon="&lt;svg viewBox='0 0 24 24'&gt;&lt;path d='M0 0h24v24H0z'/&gt;&lt;/svg&gt;" icon-position="${position}"`
    }>Save</m-button></div>`
  ).join(""));
  await page.addStyleTag({ content: compile("elements/button") });
  const measure = (phase: "pre-upgrade" | "upgraded") => page.locator("m-button").evaluateAll((hosts, phase) =>
    hosts.map(host => {
      const element = phase === "upgraded" ? host.shadowRoot?.querySelector("button") : host;
      if (!element) throw new Error(`Missing button for ${host.getAttribute("data-case")}`);
      const css = getComputedStyle(element);
      return [css.paddingInlineStart, css.paddingInlineEnd, css.columnGap];
    }), phase);
  const preUpgrade = await measure("pre-upgrade");
  await page.addScriptTag({ content: code });
  const upgraded = await measure("upgraded");

  const failures: string[] = [];
  for (const [phase, readings] of [["pre-upgrade", preUpgrade], ["upgraded", upgraded]] as const) {
    for (const [index, { id, variant, size, position }] of rows.entries()) {
      const base = sizePadding[size];
      let expected = [base, base];
      // Text buttons have separate Compose insets. Keep their measured
      // baseline here, including the larger text button's upgrade differences.
      if (variant === "text") {
        if (size === "xs" || size === "s") {
          expected = position === "start" ? [12, 16] : position === "end" ? [16, 12] : [12, 12];
        } else if (phase === "pre-upgrade" && position === "none") {
          expected = [12, 12];
        } else if (phase === "upgraded" && position === "end") {
          expected = [16, 12];
        }
      }
      const actual = readings[index]!;
      const target = [...expected, sizeGap[size]].map(value => `${value}px`);
      if (actual.join("/") !== target.join("/")) {
        failures.push(`${phase} ${id}: ${actual.join("/")} expected ${target.join("/")}`);
      }
    }
  }
  assert.deepEqual(failures, [], failures.join("\n"));
});
