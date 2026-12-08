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
  kinds: string[];
  groupWidth: number;
  hostWidth: number;
  clipped: string[];
  labels: { scroll: number; client: number }[];
};

const measure = (page: Page, config: Record<string, unknown>) =>
  page.evaluate(async (caseConfig) => {
    const { mode, equalWidth, width, dir, size, zoom, orientation, withIcon } = caseConfig as {
      mode: "element" | "factory"; equalWidth: boolean; width?: string; dir: "ltr" | "rtl"; size: "xs" | "s";
      zoom?: number; orientation?: "horizontal" | "vertical"; withIcon?: boolean;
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
      if (orientation) element.setAttribute("orientation", orientation);
      if (equalWidth) element.setAttribute("equal-width", "");
      element.setAttribute("value", "pnpm");
      element.setAttribute("aria-label", "Package manager");
      const iconMarkup = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8" fill="currentColor"/></svg>';
      for (const word of words) {
        const item = document.createElement("m-button-group-item");
        item.setAttribute("value", word);
        if (withIcon && word === "npm") {
          item.setAttribute("icon", iconMarkup);
          item.setAttribute("aria-label", "npm");
        } else {
          item.textContent = word;
        }
        element.append(item);
      }
      if (width) element.style.width = width;
      frame.append(element);
      host.append(frame);
      group = (element as HTMLElement & { shadowRoot: ShadowRoot }).shadowRoot.querySelector(".mtrl-button-group")!;
    } else {
      const iconMarkup = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8" fill="currentColor"/></svg>';
      const created = (window as unknown as { mtrl: { createButtonGroup: (c: object) => { element: HTMLElement } } }).mtrl.createButtonGroup({
        kind: "connected", selection: "single", required: true, size, variant: "tonal",
        equalWidth, value: "pnpm",
        ...(orientation ? { orientation } : {}),
        buttons: words.map(word => withIcon && word === "npm"
          ? { icon: iconMarkup, ariaLabel: "npm", value: word }
          : { text: word, value: word }),
      });
      if (width) created.element.style.width = width;
      frame.append(created.element);
      host.append(frame);
      group = created.element;
    }
    if (zoom) {
      // An ancestor's CSS zoom scales the rendered size, not the layout.
      frame.style.zoom = String(zoom);
    }
    const frames = (count: number) =>
      new Promise<void>(resolve => {
        let left = count;
        const tick = () => (left -= 1) > 0 ? requestAnimationFrame(tick) : resolve();
        requestAnimationFrame(tick);
      });
    await frames(3);
    const buttons = [...group.querySelectorAll<HTMLElement>(".mtrl-button, .mtrl-icon-button")];
    const labelOf = (button: HTMLElement) =>
      button.querySelector<HTMLElement>(".mtrl-button__text, [part~=\"text\"]") ?? button;
    return {
      widths: buttons.map(button => button.getBoundingClientRect().width),
      kinds: buttons.map(button => button.classList.contains("mtrl-icon-button") ? "icon" : "text"),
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

    // Vertical: a column is one width already. Its floor is the widest button
    // itself, so the count must not multiply it.
    for (const mode of ["element", "factory"] as const) {
      for (const dir of ["ltr", "rtl"] as const) {
        const label = `${engine.name} ${mode} vertical ${dir}`;
        const natural = await measure(page, { mode, size: "xs", dir, equalWidth: false, orientation: "vertical" });
        check(natural.clipped.length === 0, `${label}: the natural column clips ${natural.clipped.join(", ")}`);
        const widest = Math.max(...natural.widths);
        const equal = await measure(page, { mode, size: "xs", dir, equalWidth: true, orientation: "vertical" });
        check(spread(equal.widths) <= 0.6, `${label} equal: the column must be one width (${equal.widths.map(w => w.toFixed(2)).join("/")})`);
        check(equal.clipped.length === 0, `${label} equal: labels cut (${equal.clipped.join(", ")})`);
        check(near(equal.groupWidth, widest, 1), `${label} equal: the column must be as wide as its widest button ${widest.toFixed(2)} (${equal.groupWidth.toFixed(2)})`);
      }
    }

    // CSS zoom: the rendered widths scale with the ancestor; the floor is
    // measured in layout pixels and must not scale with them.
    for (const zoom of [0.55, 2]) {
      for (const mode of ["element", "factory"] as const) {
        const label = `${engine.name} ${mode} zoom ${zoom}`;
        const natural = await measure(page, { mode, size: "xs", dir: "ltr", equalWidth: false, zoom });
        const widest = Math.max(...natural.widths);
        const equal = await measure(page, { mode, size: "xs", dir: "ltr", equalWidth: true, zoom });
        check(spread(equal.widths) <= 0.6, `${label} equal: the buttons must share one width (${equal.widths.map(w => w.toFixed(2)).join("/")})`);
        check(equal.clipped.length === 0, `${label} equal: labels cut (${equal.clipped.join(", ")})`);
        check(equal.widths.every(width => width + 0.6 >= widest), `${label} equal: a button is narrower than the rendered widest ${widest.toFixed(2)} (${equal.widths.map(w => w.toFixed(2)).join("/")})`);
        check(equal.widths.every(width => width <= widest + 1.6), `${label} equal: the floor was scaled twice, wider than the rendered widest ${widest.toFixed(2)} (${equal.widths.map(w => w.toFixed(2)).join("/")})`);
      }
    }

    // A fixed icon button beside the text buttons keeps its own width; the
    // floor must leave it its space and still give the texts the widest.
    for (const mode of ["element", "factory"] as const) {
      const label = `${engine.name} ${mode} icon`;
      const natural = await measure(page, { mode, size: "xs", dir: "ltr", equalWidth: false, withIcon: true });
      const textWidths = (row: Row) => row.widths.filter((_, index) => row.kinds[index] === "text");
      const iconWidth = (row: Row) => row.widths[row.kinds.indexOf("icon")] ?? Number.NaN;
      const widestText = Math.max(...textWidths(natural));
      check(natural.clipped.length === 0, `${label}: the natural group clips ${natural.clipped.join(", ")}`);
      const equal = await measure(page, { mode, size: "xs", dir: "ltr", equalWidth: true, withIcon: true });
      check(spread(textWidths(equal)) <= 0.6, `${label} equal: the text buttons must share one width (${textWidths(equal).map(w => w.toFixed(2)).join("/")})`);
      check(equal.clipped.length === 0, `${label} equal: labels cut (${equal.clipped.join(", ")})`);
      check(textWidths(equal).every(width => width + 0.6 >= widestText), `${label} equal: a text button is narrower than the natural widest ${widestText.toFixed(2)} (${textWidths(equal).map(w => w.toFixed(2)).join("/")})`);
      check(near(iconWidth(equal), iconWidth(natural), 1), `${label} equal: the icon button keeps its width (${iconWidth(equal).toFixed(2)} against ${iconWidth(natural).toFixed(2)})`);
    }

    // A label changed after mount: the width follows it without a resize or
    // a re-render, and a host width below the new widest cannot cut it.
    for (const mode of ["element", "factory"] as const) {
      const label = `${engine.name} ${mode} relabel`;
      const natural = await measure(page, { mode, size: "xs", dir: "ltr", equalWidth: false });
      const widest = Math.max(...natural.widths);
      // The reviewer's fixture: equal width in a 256 px host, then a label
      // grows past it.
      await measure(page, { mode, size: "xs", dir: "ltr", equalWidth: true, width: "256px" });
      const relabelled = await page.evaluate(async (caseMode) => {
        const host = document.getElementById("host")!;
        const button = host.querySelector<HTMLElement>("m-button-group")?.shadowRoot?.querySelectorAll<HTMLElement>(".mtrl-button")[0]
          ?? host.querySelector<HTMLElement>(".mtrl-button-group .mtrl-button");
        const group = caseMode === "element"
          ? (host.querySelector("m-button-group") as (HTMLElement & { shadowRoot: ShadowRoot }) | null)?.shadowRoot?.querySelector<HTMLElement>(".mtrl-button-group")
          : host.querySelector<HTMLElement>(".mtrl-button-group");
        if (!group || !button) return null;
        const text = button.querySelector<HTMLElement>(".mtrl-button__text, [part~=\"text\"]") ?? button;
        text.textContent = "A conspicuously long package manager label";
        await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
        const buttons = [...group.querySelectorAll<HTMLElement>(".mtrl-button")];
        const widths = buttons.map(el => el.getBoundingClientRect().width);
        const cut = buttons.filter(el => {
          const text = el.querySelector<HTMLElement>(".mtrl-button__text, [part~=\"text\"]") ?? el;
          return text.scrollWidth > text.clientWidth + 1;
        }).map(el => (el.textContent ?? "").trim());
        return { widths, group: group.getBoundingClientRect().width, cut };
      }, mode);
      check(relabelled !== null, `${label}: the group must be found for the relabel`);
      if (relabelled) {
        check(spread(relabelled.widths) <= 0.6, `${label} equal: the buttons must stay equal after the label grows (${relabelled.widths.map(w => w.toFixed(2)).join("/")})`);
        check(relabelled.widths.every(width => width > widest), `${label} equal: the columns must follow the new widest label (${relabelled.widths.map(w => w.toFixed(2)).join("/")})`);
        check(relabelled.cut.length === 0, `${label} equal: labels cut after relabel (${relabelled.cut.join(", ")})`);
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
