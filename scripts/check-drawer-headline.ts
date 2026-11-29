#!/usr/bin/env bun
/**
 * The navigation drawer's headline keeps its height when the destinations
 * overflow, and the sheet scrolls.
 * https://m3.material.io/components/navigation-drawer/guidelines (Behavior,
 * Scrolling, read 2026-11-29): if the list is longer than the drawer, the
 * drawer's contents scroll inside the drawer.
 *
 * Factory and element, standard and modal, in Chromium, Firefox, and WebKit.
 * A 24 px control sits in the headline, a group is expanded, and a section
 * label is present. The headline height at a sheet that does not overflow
 * is the height at 531, 525, 515, 511, 480, and 320 px. The short sheets
 * scroll, and the last destination is reachable.
 */
import assert from "node:assert/strict";
import { resolve } from "node:path";

import { firefox, webkit, type Browser, type Page } from "playwright";
import { compileString } from "sass";

import { launchChromium } from "./browser-profile";

const repoRoot = resolve(import.meta.dir, "..");
const css = compileString(`@use "themes/baseline"; @use "components/drawer";`, {
  loadPaths: [resolve(repoRoot, "src/styles")],
  style: "expanded",
}).css;

const bundle = await Bun.build({
  entrypoints: ["drawer-headline-entry.ts"],
  target: "browser",
  format: "iife",
  plugins: [{
    name: "virtual-entry",
    setup(build) {
      build.onResolve({ filter: /^drawer-headline-entry\.ts$/ }, () => ({ path: "drawer-headline-entry.ts", namespace: "drawer-headline" }));
      build.onLoad({ filter: /.*/, namespace: "drawer-headline" }, () => ({
        contents: `import createDrawer from ${JSON.stringify(resolve(repoRoot, "src/components/drawer/index.ts"))};
import { defineDrawer } from ${JSON.stringify(resolve(repoRoot, "src/elements/drawer.ts"))};
import { registerStyles } from ${JSON.stringify(resolve(repoRoot, "src/elements/styles.ts"))};
window.createDrawer = createDrawer;
window.defineDrawer = defineDrawer;
window.registerStyles = registerStyles;`,
        loader: "ts",
      }));
    },
  }],
});
assert(bundle.success, String(bundle.logs));
const js = await bundle.outputs[0]!.text();

const TALL = 2000;
const HEIGHTS = [531, 525, 515, 511, 480, 320];

type Reading = {
  height: number;
  headline: number;
  label: number;
  control: number;
  controlVisible: boolean;
  scrolls: boolean;
  reachable: boolean;
  expanded: boolean;
  lastHeight: number;
  client: number;
  scroll: number;
};

type Sample = {
  form: "factory" | "element";
  variant: "standard" | "modal";
  tall: Reading;
  rows: Reading[];
};

const readAll = ({ tall, heights }: { tall: number; heights: number[] }): Sample[] => {
  const createDrawer = (window as unknown as {
    createDrawer: (config: object) => { element: HTMLElement };
  }).createDrawer;
  (window as unknown as { registerStyles: (css: Record<string, string>) => void }).registerStyles({
    drawer: (window as unknown as { DRAWER_CSS: string }).DRAWER_CSS,
  });
  (window as unknown as { defineDrawer: () => string }).defineDrawer();

  const items = [
    { id: "inbox", label: "Inbox" },
    { id: "starred", label: "Starred" },
    { id: "snoozed", label: "Snoozed" },
    { id: "sent", label: "Sent" },
    { id: "drafts", label: "Drafts" },
    { id: "archive", label: "Archive" },
    { type: "divider" },
    { type: "section", label: "Folders" },
    {
      id: "more",
      label: "More",
      expanded: true,
      items: [
        { id: "one", label: "One" },
        { id: "two", label: "Two" },
        { id: "three", label: "Three" },
        { id: "last", label: "Last" },
      ],
    },
  ];

  const elementMarkup = `
    <m-drawer-item value="inbox">Inbox</m-drawer-item>
    <m-drawer-item value="starred">Starred</m-drawer-item>
    <m-drawer-item value="snoozed">Snoozed</m-drawer-item>
    <m-drawer-item value="sent">Sent</m-drawer-item>
    <m-drawer-item value="drafts">Drafts</m-drawer-item>
    <m-drawer-item value="archive">Archive</m-drawer-item>
    <m-drawer-item type="divider"></m-drawer-item>
    <m-drawer-item type="section">Folders</m-drawer-item>
    <m-drawer-item value="more" expanded>More
      <m-drawer-item value="one">One</m-drawer-item>
      <m-drawer-item value="two">Two</m-drawer-item>
      <m-drawer-item value="three">Three</m-drawer-item>
      <m-drawer-item value="last">Last</m-drawer-item>
    </m-drawer-item>`;

  const read = (root: ParentNode, height: number): Reading => {
    const sheet = root.querySelector(".mtrl-drawer__sheet") as HTMLElement | null;
    const headline = root.querySelector(".mtrl-drawer__headline") as HTMLElement | null;
    const label = root.querySelector(".mtrl-drawer__section-label") as HTMLElement | null;
    const last = root.querySelector('[data-id="last"]') as HTMLElement | null;
    const control = headline?.querySelector("[data-headline-control]") as HTMLElement | null;
    const group = root.querySelector(".mtrl-drawer__group--expanded");
    if (!sheet || !headline || !label || !last || !control) {
      throw new Error(`missing drawer parts at ${height}px`);
    }
    sheet.style.height = `${height}px`;
    sheet.scrollTop = 0;
    const headlineHeight = headline.offsetHeight;
    const labelHeight = label.offsetHeight;
    const controlHeight = control.offsetHeight;
    const controlBox = control.getBoundingClientRect();
    const headlineBox = headline.getBoundingClientRect();
    const controlVisible = controlBox.top >= headlineBox.top && controlBox.bottom <= headlineBox.bottom + 1;
    const lastHeight = last.offsetHeight;
    const scrolls = sheet.scrollHeight > sheet.clientHeight;
    sheet.scrollTop = sheet.scrollHeight;
    const sheetBox = sheet.getBoundingClientRect();
    const lastBox = last.getBoundingClientRect();
    const reachable = lastBox.height > 0
      && lastBox.top < sheetBox.bottom
      && lastBox.bottom > sheetBox.top
      && lastBox.bottom <= sheetBox.bottom + 1;
    return {
      height,
      headline: headlineHeight,
      label: labelHeight,
      control: controlHeight,
      controlVisible,
      scrolls,
      reachable,
      expanded: Boolean(group),
      lastHeight,
      client: sheet.clientHeight,
      scroll: sheet.scrollHeight,
    };
  };

  const arm = (root: ParentNode): void => {
    const headline = root.querySelector(".mtrl-drawer__headline");
    if (!headline) throw new Error("the drawer has no headline");
    const control = document.createElement("button");
    control.type = "button";
    control.setAttribute("aria-label", "Headline action");
    control.setAttribute("data-headline-control", "");
    control.style.cssText = "display:inline-block;vertical-align:middle;width:24px;height:24px;padding:0;border:0";
    headline.append(control);
  };

  const finish = (node: HTMLElement): void => {
    const dialogs = [...Array.from(node.querySelectorAll("dialog"))];
    const host = node.querySelector("m-drawer");
    if (host?.shadowRoot) dialogs.push(...Array.from(host.shadowRoot.querySelectorAll("dialog")));
    for (const dialog of dialogs) {
      if (dialog instanceof HTMLDialogElement && dialog.open) dialog.close();
    }
    node.remove();
  };

  const samples: Sample[] = [];
  for (const form of ["factory", "element"] as const) {
    for (const variant of ["standard", "modal"] as const) {
      const wrapper = document.createElement("div");
      wrapper.style.cssText = "position:relative;height:2000px;width:400px";
      let host: HTMLElement;
      if (form === "factory") {
        const drawer = createDrawer({
          headline: "Mail",
          variant,
          open: true,
          items,
        });
        host = drawer.element;
      } else {
        host = document.createElement("m-drawer");
        host.setAttribute("open", "");
        host.setAttribute("headline", "Mail");
        if (variant === "modal") host.setAttribute("modal", "");
        host.innerHTML = elementMarkup;
      }
      wrapper.append(host);
      document.body.append(wrapper);
      const root = host.shadowRoot ?? host;
      arm(root);
      const tallReading = read(root, tall);
      const rows = heights.map((height) => read(root, height));
      samples.push({ form, variant, tall: tallReading, rows });
      finish(wrapper);
    }
  }
  return samples;
};

const run = async (page: Page, engine: string) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.setContent(`<!doctype html><html lang="en" data-theme="baseline" data-theme-mode="light"><head><meta charset="utf-8"></head><body></body></html>`);
  await page.addStyleTag({ content: css });
  await page.addScriptTag({ content: `${js}\nwindow.DRAWER_CSS = ${JSON.stringify(css)};` });
  const samples = await page.evaluate(readAll, { tall: TALL, heights: HEIGHTS });
  for (const sample of samples) {
    const where = `${engine} ${sample.form} ${sample.variant}`;
    const tall = sample.tall;
    assert.equal(tall.control, 24, `${where}: the headline control is 24 px when nothing overflows`);
    assert.equal(tall.controlVisible, true, `${where}: the headline control is clipped when nothing overflows`);
    assert.equal(tall.expanded, true, `${where}: the group is expanded`);
    assert.ok(tall.lastHeight > 0, `${where}: the last destination has no height`);
    assert.ok(tall.headline >= 36, `${where}: unoverflowed headline is ${tall.headline}px`);
    assert.ok(tall.label >= 36, `${where}: unoverflowed section label is ${tall.label}px`);
    assert.equal(tall.scrolls, false, `${where}: a ${TALL}px sheet scrolls (${tall.scroll} > ${tall.client})`);
    for (const row of sample.rows) {
      assert.equal(
        row.headline,
        tall.headline,
        `${where}: headline at ${row.height}px is ${row.headline}px, unoverflowed is ${tall.headline}px`,
      );
      assert.equal(
        row.label,
        tall.label,
        `${where}: section label at ${row.height}px is ${row.label}px, unoverflowed is ${tall.label}px`,
      );
      assert.equal(row.control, 24, `${where}: the headline control at ${row.height}px`);
      assert.equal(row.controlVisible, true, `${where}: the headline control is clipped at ${row.height}px`);
      assert.equal(row.scrolls, true, `${where}: the ${row.height}px sheet does not scroll (${row.scroll} / ${row.client})`);
    }
    const shortest = sample.rows.find((row) => row.height === 320);
    assert.ok(shortest, `${where}: no 320 px reading`);
    assert.equal(shortest.reachable, true, `${where}: the last destination is not reachable in the 320 px sheet`);
  }
  assert.deepEqual(errors, [], `${engine}: ${errors.join("\n")}`);
  const headline = samples[0]?.tall.headline;
  const label = samples[0]?.tall.label;
  console.log(`${engine}: headline ${headline}px and section label ${label}px at ${TALL} and ${HEIGHTS.join(", ")}; short sheets scroll`);
};

const pageOptions = { viewport: { width: 900, height: 800 }, reducedMotion: "reduce" as const };

const chromiumContext = await launchChromium({ headless: true, ...pageOptions });
try {
  const page = await chromiumContext.newPage();
  await run(page, "chromium");
  await page.close();
} finally {
  await chromiumContext.close();
}

const firefoxBrowser: Browser = await firefox.launch({ headless: true });
const firefoxContext = await firefoxBrowser.newContext(pageOptions);
try {
  const page = await firefoxContext.newPage();
  await run(page, "firefox");
  await page.close();
} finally {
  await firefoxBrowser.close();
}

const webkitBrowser: Browser = await webkit.launch({ headless: true });
const webkitContext = await webkitBrowser.newContext(pageOptions);
try {
  const page = await webkitContext.newPage();
  await run(page, "webkit");
  await page.close();
} finally {
  await webkitBrowser.close();
}

console.log("The drawer headline keeps its height when the items overflow.");
