/**
 * Equal-width button groups share the widest label's natural width
 * (floor/material#815).
 *
 * m3.material.io, button groups, guidelines "Resizing": buttons can be fixed
 * or flexible; a flexible button group grows until every flexible button is
 * at its largest width. The library's equal width took flex-basis 0, which
 * splits the group's own content width equally instead — every button at the
 * average, and the widest label cut. The component now measures the widest
 * text button and hands the flex basis that width; a width set on the group
 * or the custom element's host is shared out on top of it, equally.
 *
 * Measured per engine, through the factory and the custom element, at xs and
 * s, in LTR and RTL: without equal width the labels hug and none clips; with
 * it every text button shares one width that fits the widest label; given a
 * 256 px host, the buttons stay equal, fill the host, and clip nothing.
 */
import assert from "node:assert/strict";
import { chromium, firefox, webkit, type Page } from "playwright";
import * as sass from "sass";
import { resolve } from "node:path";

const repoRoot = resolve(import.meta.dir, "..");
const sheet = (source: string) =>
  sass.compileString(source, { loadPaths: [resolve(repoRoot, "src/styles")], style: "compressed", logger: sass.Logger.silent }).css;
const documentCss = [
  sheet(`@use "themes/baseline";`),
  sheet(`@use "base/reset";`),
  sheet(`@use "utilities/ripple";`),
  sheet(`@use "components/button";`),
  sheet(`@use "components/icon-button";`),
  sheet(`@use "components/button-group";`),
].join("\n");
const elementStyles = {
  progress: sheet(`@use "components/progress";`),
  button: sheet(`@use "components/button";`),
  "icon-button": sheet(`@use "components/icon-button";`),
  "button-group": sheet(`@use "components/button-group";`),
};

const bundle = await Bun.build({
  entrypoints: ["button-group-equal-entry.ts"],
  target: "browser",
  format: "iife",
  plugins: [{
    name: "button-group-equal",
    setup(build) {
      build.onResolve({ filter: /^button-group-equal-entry\.ts$/ }, () => ({ path: "button-group-equal-entry.ts", namespace: "button-group-equal" }));
      build.onLoad({ filter: /.*/, namespace: "button-group-equal" }, () => ({
        contents: `
          import { createButtonGroup } from ${JSON.stringify(resolve(repoRoot, "src/components/button-group/index.ts"))};
          import { defineButtonGroup } from ${JSON.stringify(resolve(repoRoot, "src/elements/button-group.ts"))};
          import { registerStyles } from ${JSON.stringify(resolve(repoRoot, "src/elements/styles.ts"))};
          registerStyles(${JSON.stringify(elementStyles)});
          defineButtonGroup();
          Object.assign(window, { mtrl: { createButtonGroup } });
        `,
        loader: "ts",
      }));
    },
  }],
});
assert(bundle.success, "the equal-width entry must bundle");
const script = await bundle.outputs[0]!.text();

type Row = {
  widths: number[];
  groupWidth: number;
  hostWidth: number;
  clipped: string[];
  labels: { scroll: number; client: number }[];
};

const measure = (page: Page, config: Record<string, unknown>) =>
  page.evaluate(async (caseConfig) => {
    const { mode, equalWidth, width, dir, size } = caseConfig as {
      mode: "element" | "factory"; equalWidth: boolean; width?: string; dir: "ltr" | "rtl"; size: "xs" | "s";
    };
    const words = ["bun", "npm", "pnpm", "yarn"];
    const host = document.getElementById("host")!;
    host.replaceChildren();
    const frame = document.createElement("div");
    frame.dir = dir;
    frame.style.display = "block";
    frame.style.margin = "8px";
    let group: HTMLElement;
    if (mode === "element") {
      const element = document.createElement("m-button-group");
      element.setAttribute("kind", "connected");
      element.setAttribute("selection", "single");
      element.setAttribute("required", "");
      element.setAttribute("size", size);
      element.setAttribute("variant", "tonal");
      if (equalWidth) element.setAttribute("equal-width", "");
      element.setAttribute("value", "pnpm");
      element.setAttribute("aria-label", "Package manager");
      for (const word of words) {
        const item = document.createElement("m-button-group-item");
        item.setAttribute("value", word);
        item.textContent = word;
        element.append(item);
      }
      if (width) element.style.width = width;
      frame.append(element);
      host.append(frame);
      group = (element as HTMLElement & { shadowRoot: ShadowRoot }).shadowRoot.querySelector(".mtrl-button-group")!;
    } else {
      const created = (window as unknown as { mtrl: { createButtonGroup: (c: object) => { element: HTMLElement } } }).mtrl.createButtonGroup({
        kind: "connected", selection: "single", required: true, size, variant: "tonal",
        equalWidth, value: "pnpm",
        buttons: words.map(word => ({ text: word, value: word })),
      });
      if (width) created.element.style.width = width;
      frame.append(created.element);
      host.append(frame);
      group = created.element;
    }
    const frames = (count: number) =>
      new Promise<void>(resolve => {
        let left = count;
        const tick = () => (left -= 1) > 0 ? requestAnimationFrame(tick) : resolve();
        requestAnimationFrame(tick);
      });
    await frames(3);
    const buttons = [...group.querySelectorAll<HTMLElement>(".mtrl-button")];
    const labelOf = (button: HTMLElement) =>
      button.querySelector<HTMLElement>(".mtrl-button__text, [part~=\"text\"]") ?? button;
    return {
      widths: buttons.map(button => button.getBoundingClientRect().width),
      groupWidth: group.getBoundingClientRect().width,
      hostWidth: mode === "element" ? (group.getRootNode() as ShadowRoot).host.getBoundingClientRect().width : group.getBoundingClientRect().width,
      clipped: buttons.filter(button => labelOf(button).scrollWidth > labelOf(button).clientWidth + 1)
        .map(button => (button.textContent ?? "").trim()),
      labels: buttons.map(button => ({ scroll: labelOf(button).scrollWidth, client: labelOf(button).clientWidth })),
    } as Row;
  }, config);

const near = (a: number, b: number, tolerance = 0.6) => Math.abs(a - b) <= tolerance;
const spread = (values: number[]) => Math.max(...values) - Math.min(...values);

const engineChecks: { name: string; launch: () => Promise<import("playwright").Browser> }[] = [
  { name: "chromium", launch: () => chromium.launch() },
  { name: "firefox", launch: () => firefox.launch() },
  { name: "webkit", launch: () => webkit.launch() },
];

const failures: string[] = [];
const check = (ok: boolean, message: string) => { if (!ok) failures.push(message); };

for (const engine of engineChecks) {
  const browser = await engine.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 900, height: 700 }, reducedMotion: "reduce" });
    const errors: string[] = [];
    page.on("pageerror", error => errors.push(error.message));
    await page.setContent('<!doctype html><html lang="en" data-theme="baseline"><body><div id="host"></div></body></html>');
    await page.addStyleTag({ content: documentCss });
    await page.addScriptTag({ content: script });
    for (const mode of ["element", "factory"] as const) {
      for (const size of ["xs", "s"] as const) {
        for (const dir of ["ltr", "rtl"] as const) {
          const label = `${engine.name} ${mode} ${size} ${dir}`;
          const natural = await measure(page, { mode, size, dir, equalWidth: false });
          check(natural.clipped.length === 0, `${label}: the natural group clips ${natural.clipped.join(", ")}`);
          check(spread(natural.widths) > 1, `${label}: the natural widths must differ for this fixture (${natural.widths.join("/")})`);
          const widest = Math.max(...natural.widths);

          const equal = await measure(page, { mode, size, dir, equalWidth: true });
          check(spread(equal.widths) <= 0.6, `${label} equal: the buttons must share one width (${equal.widths.map(w => w.toFixed(2)).join("/")})`);
          check(equal.clipped.length === 0, `${label} equal: labels cut (${equal.clipped.join(", ")})`);
          check(equal.widths.every(width => width + 0.6 >= widest), `${label} equal: a button is narrower than the natural widest ${widest.toFixed(2)} (${equal.widths.map(w => w.toFixed(2)).join("/")})`);
          check(near(spread(equal.widths), 0), `${label} equal: the buttons are not equal (${equal.widths.join("/")})`);

          const sized = await measure(page, { mode, size, dir, equalWidth: true, width: "256px" });
          check(spread(sized.widths) <= 0.6, `${label} host 256: the buttons must stay equal (${sized.widths.map(w => w.toFixed(2)).join("/")})`);
          check(sized.clipped.length === 0, `${label} host 256: labels cut (${sized.clipped.join(", ")})`);
          // The group never falls below n times the widest button plus the
          // gaps; a host width above that is shared out, a narrower one keeps
          // the floor so no label is cut.
          const gapTotal = natural.groupWidth - natural.widths.reduce((sum, width) => sum + width, 0);
          const floor = widest * natural.widths.length + gapTotal;
          const expected = Math.max(floor, 256);
          check(near(sized.groupWidth, expected, 1), `${label} host 256: the group must be ${expected.toFixed(2)} wide (${sized.groupWidth.toFixed(2)})`);
          check(sized.widths.every(width => width + 0.6 >= widest), `${label} host 256: a button is narrower than the widest ${widest.toFixed(2)} (${sized.widths.map(w => w.toFixed(2)).join("/")})`);
          if (floor < 256) {
            check(sized.widths.every(width => width > widest + 0.4), `${label} host 256: the host width must be shared out (${sized.widths.map(w => w.toFixed(2)).join("/")})`);
          }
        }
      }
    }
    check(errors.length === 0, `${engine.name}: page errors ${errors.join("; ")}`);
    await page.close();
  } finally {
    await browser.close();
  }
}

if (failures.length) {
  console.error(failures.join("\n"));
  process.exitCode = 1;
} else {
  console.log(`button-group equal width: ${engineChecks.length} engines, every case equal, filling, and uncut.`);
}
