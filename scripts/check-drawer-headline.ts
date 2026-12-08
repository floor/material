#!/usr/bin/env bun
/**
 * The navigation drawer's headline keeps its height when the destinations
 * overflow, and the sheet scrolls.
 * https://m3.material.io/components/navigation-drawer/guidelines (Behavior,
 * Scrolling, read 2026-11-29): if the list is longer than the drawer, the
 * drawer's contents scroll inside the drawer.
 *
 * Factory and element, standard and modal, in Chromium, Firefox, and WebKit.
 * The shipped headline is text only, 36 px, and its text stays fully
 * visible. A second case puts a 24 px control in the headline. A group is
 * expanded and a section label is present. Sheet heights start at the
 * measured content height, then step down by 7, 12 and 20 px, with two
 * shorter cases at 511 and 320 px.
 * The section label is also read inside an items box fixed at 320 px with
 * overflow auto, where dropping its flex-shrink clips it.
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
const TEXT_HEADLINE = 36;
const ITEMS_BOX = 320;

type Reading = {
  height: number;
  headline: number;
  label: number;
  control: number;
  controlVisible: boolean;
  textHeight: number;
  visibleText: number;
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
  shipped: boolean;
  tall: Reading;
  rows: Reading[];
  constrainedLabel: number;
};

const readAll = ({ tall, itemsHeight }: { tall: number; itemsHeight: number }): Sample[] => {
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
    if (!sheet || !headline || !label || !last) {
      throw new Error(`missing drawer parts at ${height}px`);
    }
    const textNode = Array.from(headline.childNodes).find((node) => node.nodeType === Node.TEXT_NODE && (node.textContent ?? "").trim());
    if (!textNode) throw new Error(`the headline has no text at ${height}px`);
    sheet.style.height = `${height}px`;
    sheet.scrollTop = 0;
    const headlineHeight = headline.offsetHeight;
    const labelHeight = label.offsetHeight;
    const controlHeight = control?.offsetHeight ?? 0;
    const headlineBox = headline.getBoundingClientRect();
    const controlBox = control?.getBoundingClientRect();
    const controlVisible = !controlBox || (controlBox.top >= headlineBox.top && controlBox.bottom <= headlineBox.bottom + 1);
    const range = document.createRange();
    range.selectNodeContents(textNode);
    const textBox = range.getBoundingClientRect();
    const visibleText = Math.max(0, Math.min(textBox.bottom, headlineBox.bottom) - Math.max(textBox.top, headlineBox.top));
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
      textHeight: textBox.height,
      visibleText,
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
      for (const shipped of [true, false]) {
        const existing = root.querySelector("[data-headline-control]");
        existing?.remove();
        if (!shipped) arm(root);
        const tallReading = read(root, tall);
        const shortest = read(root, 320);
        const natural = shortest.scroll;
        const heights = [natural, natural - 7, natural - 12, natural - 20, 511];
        const rows = [...heights.map((height) => read(root, height)), shortest];
        const itemsBox = root.querySelector(".mtrl-drawer__items") as HTMLElement | null;
        const label = root.querySelector(".mtrl-drawer__section-label") as HTMLElement | null;
        const sheet = root.querySelector(".mtrl-drawer__sheet") as HTMLElement | null;
        if (!itemsBox || !label || !sheet) throw new Error("missing items or section label");
        // The items rule is flex: 1, so a height alone does not constrain it.
        sheet.style.height = `${tall}px`;
        itemsBox.style.overflow = "auto";
        itemsBox.style.flex = "none";
        itemsBox.style.height = `${itemsHeight}px`;
        const constrainedLabel = label.offsetHeight;
        itemsBox.style.overflow = "";
        itemsBox.style.flex = "";
        itemsBox.style.height = "";
        samples.push({ form, variant, shipped, tall: tallReading, rows, constrainedLabel });
      }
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
  const samples = await page.evaluate(readAll, { tall: TALL, itemsHeight: ITEMS_BOX });
  const textVisible = (reading: Reading, where: string) => {
    assert.ok(reading.textHeight >= 16, `${where}: headline text is ${reading.textHeight}px`);
    assert.ok(
      reading.visibleText >= reading.textHeight - 1,
      `${where}: visible text is ${reading.visibleText}px of ${reading.textHeight}px`,
    );
  };
  for (const sample of samples) {
    const kind = sample.shipped ? "shipped" : "control";
    const where = `${engine} ${sample.form} ${sample.variant} ${kind}`;
    const tall = sample.tall;
    const shortest = sample.rows.find((row) => row.height === 320);
    assert.ok(shortest, `${where}: no 320 px reading`);
    const content = shortest.scroll;
    assert.equal(tall.expanded, true, `${where}: the group is expanded`);
    assert.ok(tall.lastHeight > 0, `${where}: the last destination has no height`);
    assert.ok(tall.label >= 36, `${where}: unoverflowed section label is ${tall.label}px`);
    assert.equal(
      sample.constrainedLabel,
      tall.label,
      `${where}: section label is ${sample.constrainedLabel}px in a ${ITEMS_BOX}px items box, unoverflowed is ${tall.label}px`,
    );
    assert.equal(tall.scrolls, false, `${where}: a ${TALL}px sheet scrolls (${tall.scroll} > ${tall.client})`);
    textVisible(tall, `${where} at ${TALL}px`);
    if (sample.shipped) {
      assert.equal(tall.headline, TEXT_HEADLINE, `${where}: unoverflowed headline is ${tall.headline}px`);
    } else {
      assert.equal(tall.control, 24, `${where}: the headline control is 24 px when nothing overflows`);
      assert.equal(tall.controlVisible, true, `${where}: the headline control is clipped when nothing overflows`);
      assert.ok(tall.headline > TEXT_HEADLINE, `${where}: the control headline is ${tall.headline}px`);
    }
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
      textVisible(row, `${where} at ${row.height}px`);
      const expectScroll = row.height < content;
      assert.equal(
        row.scrolls,
        expectScroll,
        `${where}: the ${row.height}px sheet ${row.scrolls ? "scrolls" : "does not scroll"} (${row.scroll} / ${row.client}), content is ${content}px`,
      );
      if (!sample.shipped) {
        assert.equal(row.control, 24, `${where}: the headline control at ${row.height}px`);
        assert.equal(row.controlVisible, true, `${where}: the headline control is clipped at ${row.height}px`);
      }
    }
    assert.equal(shortest.reachable, true, `${where}: the last destination is not reachable in the 320 px sheet`);
  }
  for (const form of ["factory", "element"] as const) {
    for (const variant of ["standard", "modal"] as const) {
      const shipped = samples.find((sample) => sample.shipped && sample.form === form && sample.variant === variant);
      const control = samples.find((sample) => !sample.shipped && sample.form === form && sample.variant === variant);
      if (!shipped || !control) throw new Error(`${engine} ${form} ${variant}: missing a headline case`);
      const shippedContent = shipped.rows.find((row) => row.height === 320)!.scroll;
      const controlContent = control.rows.find((row) => row.height === 320)!.scroll;
      const extra = control.tall.headline - shipped.tall.headline;
      assert.equal(
        shippedContent,
        controlContent - extra,
        `${engine} ${form} ${variant}: content is ${shippedContent}px without the action and ${controlContent}px with it, headline grows by ${extra}px`,
      );
    }
  }
  assert.deepEqual(errors, [], `${engine}: ${errors.join("\n")}`);
  const shipped = samples.find((sample) => sample.shipped);
  const control = samples.find((sample) => !sample.shipped);
  console.log(`${engine}: shipped headline ${shipped?.tall.headline}px, text ${shipped?.tall.visibleText}px of ${shipped?.tall.textHeight}px; control headline ${control?.tall.headline}px; section label ${shipped?.tall.label}px in a ${ITEMS_BOX}px items box; heights ${shipped?.rows.map(({ height }) => height).join(", ")} (shipped), ${control?.rows.map(({ height }) => height).join(", ")} (control)`);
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
