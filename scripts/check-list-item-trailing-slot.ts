// scripts/check-list-item-trailing-slot.ts
//
// The trailing slot of <m-list-item> (#1879): a child element with
// slot="trailing" renders in the row's trailing box with the factory
// control slot's exact geometry — 16px right inset, 16px gap to the text,
// vertically centred — keeps its own accessible name and description, keeps
// the factory's Tab order, fires no row activation on click, and survives
// the server-rendered upgrade with no shift. The trailing-text attribute
// keeps its rendering.
// https://m3.material.io/components/lists/specs and
// https://m3.material.io/components/lists/accessibility, read 2026-12-16.
import assert from "node:assert/strict";
import { resolve } from "node:path";
import * as sass from "sass";
import { webkit, type Page } from "playwright";
import { launchChromium } from "./browser-profile";
import { renderElement } from "../dist/ssr/index.js";

const root = resolve(import.meta.dir, "..");
const dist = resolve(root, "dist");
const { expect } = await import(resolve(root, "node_modules/playwright/test.mjs"));

// The element's shadow root adopts the sheets the page registers, as the
// search avatar entry does: the list and icon button component CSS and the
// shared ripple.
const sassOptions = { loadPaths: [resolve(root, "src/styles")], style: "compressed" as const, logger: sass.Logger.silent };
const sheets = {
  list: sass.compileString('@use "components/list";', sassOptions).css,
  "icon-button": sass.compileString('@use "components/icon-button";', sassOptions).css,
  ripple: sass.compileString('@use "utilities/ripple";', sassOptions).css,
};

const ICON = '<svg viewBox="0 0 24 24" width="24" height="24" fill="currentColor" aria-hidden="true"><circle cx="12" cy="12" r="3"/></svg>';

// The element forms slot two icon buttons (a real standalone element); the
// factory reference pairs an icon button with an assist chip to hold the
// control-slot geometry for a non-square control too.
const item = (headline: string, supporting: string, control: string) =>
  `<m-list-item headline="${headline}" supporting-text="${supporting}">${control}</m-list-item>`;
const iconControl = (label: string) =>
  `<m-icon-button slot="trailing" aria-label="${label}" icon='${ICON}'></m-icon-button>`;
// A text-bearing trailing control on an item with no headline attribute: the
// implicit headline must keep the authored wording, not the control's text.
const implicitItem = `<m-list-item>Wi-Fi <button type="button" slot="trailing">On</button></m-list-item>`;
// A Comment node in the item's light DOM (or an SSR hydration marker) must not
// contribute: only Text nodes and non-trailing Elements form the implicit headline.
const commentItem = `<m-list-item value="wifi-comment">Wi-Fi <!-- marker --><button type="button" slot="trailing">On</button></m-list-item>`;
const ssrHtml = renderElement(
  "m-list",
  { "aria-label": "Results" },
  item("Result 1", "Details 1", iconControl("More actions")) + item("Result 2", "Details 2", iconControl("Filter results")) + implicitItem + commentItem,
);

// A synchronous read of the pre-upgrade paint runs before the module defines
// the elements; everything else is measured once `__ready` is set.
const pageHtml = `<!doctype html>
<html lang="en" data-theme="baseline">
<head>
  <meta charset="utf-8">
  <link rel="stylesheet" href="/dist/styles.css">
</head>
<body style="margin:0;width:360px">
  <section id="ssr">${ssrHtml}</section>
  <section id="client">
    <m-list aria-label="Client results">
      ${item("Result 1", "Details 1", iconControl("More actions"))}
      ${item("Result 2", "Details 2", iconControl("Filter results"))}
      ${implicitItem}
      ${commentItem}
      <m-list-item headline="Result 3" trailing-text="100+">Attribute row</m-list-item>
    </m-list>
  </section>
  <section id="factory"></section>
  <script>
    window.__pre = null;
    const readBoxes = () => {
      const host = document.querySelector("#ssr m-list");
      if (!host || !host.shadowRoot) return null;
      return [...host.shadowRoot.querySelectorAll(".mtrl-list__item")].map((row) => {
        const trailing = row.querySelector(".mtrl-list__trailing");
        const text = row.querySelector(".mtrl-list__text");
        if (!trailing || !text) return null;
        const box = (node) => node.getBoundingClientRect();
        const rowBox = box(row);
        return {
          row: [rowBox.width, rowBox.height],
          trailing: [box(trailing).width, box(trailing).height],
          inset: rowBox.right - box(trailing).right,
          gap: box(trailing).left - box(text).right,
          top: box(trailing).top - rowBox.top,
          bottom: rowBox.bottom - box(trailing).bottom,
          headline: row.querySelector(".mtrl-list__headline")?.textContent ?? "",
        };
      });
    };
    window.__pre = readBoxes();
  </script>
  <script type="module">
    import { defineList, defineIconButton, registerStyles } from "/dist/elements/index.js";
    registerStyles((await (await fetch("/manifest.json")).json()).sheets);
    import createList from "/dist/components/list/index.js";
    import createIconButton from "/dist/components/icon-button/index.js";
    import { createAssistChip } from "/dist/components/chips/index.js";
    defineIconButton();

    defineList();
    const controls = [
      createIconButton({ ariaLabel: "More actions", icon: ${JSON.stringify(ICON)} }),
      createAssistChip({ label: "Filter results" }),
    ];
    const list = createList({
      ariaLabel: "Factory results",
      items: controls.map((content, index) => ({
        id: index + 1, headline: "Result " + (index + 1), supportingText: "Details " + (index + 1),
        trailing: { type: "control", content },
      })),
    });
    document.getElementById("factory").append(list.element);
    window.__ready = true;
  </script>
</body>
</html>`;

const server = Bun.serve({
  hostname: "127.0.0.1",
  port: 0,
  fetch(request) {
    const path = new URL(request.url).pathname;
    if (path === "/") return new Response(pageHtml, { headers: { "content-type": "text/html; charset=utf-8" } });
    if (path === "/manifest.json") return new Response(JSON.stringify({ sheets }), { headers: { "content-type": "application/json" } });
    const file = resolve(root, `.${path}`);
    if (file.startsWith(`${dist}/`)) return new Response(Bun.file(file));
    return new Response(null, { status: 404 });
  },
});

interface RowBoxes {
  row: [number, number];
  trailing: [number, number] | null;
  control: [number, number] | null;
  inset: number | null;
  gap: number | null;
  top: number | null;
  bottom: number | null;
}

const near = (a: number, b: number, tolerance = 0.5): boolean => Math.abs(a - b) <= tolerance;

const measure = (page: Page, section: string): Promise<RowBoxes[]> => page.evaluate((section) => {
  // The factory builds a .mtrl-list div; the element forms own a shadow root.
  const factoryHost = document.querySelector(`#${section} .mtrl-list`);
  const elementHost = document.querySelector(`#${section} m-list`);
  const scope = factoryHost ?? elementHost?.shadowRoot;
  if (!scope) throw new Error(`${section}: no list to measure`);
  const rows = [...scope.querySelectorAll<HTMLElement>(".mtrl-list__item")];
  return rows.map((row) => {
    const box = (node: Element) => node.getBoundingClientRect();
    const trailing = row.querySelector(".mtrl-list__trailing");
    const text = row.querySelector(".mtrl-list__text");
    const rowBox = box(row);
    const control = trailing?.firstElementChild ?? null;
    return {
      row: [rowBox.width, rowBox.height],
      trailing: trailing ? [box(trailing).width, box(trailing).height] : null,
      control: control ? [box(control).width, box(control).height] : null,
      inset: trailing ? rowBox.right - box(trailing).right : null,
      gap: trailing && text ? box(trailing).left - box(text).right : null,
      top: trailing ? box(trailing).top - rowBox.top : null,
      bottom: trailing ? rowBox.bottom - box(trailing).bottom : null,
    };
  });
}, section);

const sameBoxes = (a: RowBoxes, b: RowBoxes, label: string, failures: string[]): void => {
  if (!near(a.row[0], b.row[0]) || !near(a.row[1], b.row[1])) failures.push(`${label}: row ${a.row} vs ${b.row}`);
  if (!a.trailing || !b.trailing) { failures.push(`${label}: trailing box missing (${a.trailing ? "element" : "reference"})`); return; }
  if (!near(a.trailing[1], b.trailing[1]) || !near(a.trailing[0] / a.trailing[1], b.trailing[0] / b.trailing[1], 0.2))
    failures.push(`${label}: trailing ${a.trailing} vs ${b.trailing}`);
  for (const key of ["inset", "gap", "top", "bottom"] as const) {
    if (a[key] === null || b[key] === null || !near(a[key]!, b[key]!)) failures.push(`${label}: ${key} ${a[key]} vs ${b[key]}`);
  }
};

async function checkEngine(engine: "chromium" | "webkit", failures: string[]) {
  const browser = engine === "chromium" ? await launchChromium() : await webkit.launch();
  try {
    const page = await browser.newPage();
    await page.goto(`http://${server.hostname}:${server.port}/`);
    await page.waitForFunction(() => (window as unknown as { __ready?: boolean }).__ready === true);
    // An element's adopted sheets can apply a beat after its box first reads
    // non-zero, so poll the trailing boxes until two consecutive frames
    // agree — the settled state, per the repo's measurement convention.
    await page.waitForFunction(() => {
      const read = () => {
        const boxes: string[] = [];
        for (const section of ["client", "ssr"]) {
          const host = document.querySelector(`#${section} m-list`);
          const controls = [...(host?.shadowRoot?.querySelectorAll(".mtrl-list__trailing > *") ?? [])];
          boxes.push(controls.map((control) => {
            const { width, height } = control.getBoundingClientRect();
            return `${Math.round(width * 4)}x${Math.round(height * 4)}`;
          }).join("|"));
        }
        return boxes.join(";");
      };
      const current = read();
      const window_ = window as unknown as { __settledRead?: string };
      if (window_.__settledRead === undefined || window_.__settledRead !== current) {
        window_.__settledRead = current;
        return false;
      }
      return !current.includes("0x0");
    }, undefined, { polling: "raf" });

    const factory = await measure(page, "factory");
    const client = await measure(page, "client");
    const ssr = await measure(page, "ssr");
    const pre = await page.evaluate(() => (window as unknown as { __pre: (RowBoxesPre | null)[] | null }).__pre);

    // The factory reference: the control slot's geometry, as measured in the
    // baseline for #1879 (row 360x72, 16px inset and gap, centring).
    assert.equal(factory.length, 2, `${engine}: factory rows`);
    assert.deepEqual(factory[0]!.row, [360, 72], `${engine}: factory icon row`);
    for (const [i, key, expected] of [[0, "inset", 16], [0, "gap", 16], [0, "top", 16], [0, "bottom", 16],
      [1, "inset", 16], [1, "gap", 16], [1, "top", 20], [1, "bottom", 20]] as const) {
      assert.ok(near(factory[i]![key]!, expected), `${engine}: factory row ${i} ${key} ${factory[i]![key]}`);
    }

    // The slotted controls paint the factory's icon-button boxes in the element
    // form; the chip's non-square geometry is held by the factory reference.
    assert.equal(client.length, 5, `${engine}: client rows`);
    sameBoxes(client[0]!, factory[0]!, `${engine} client icon-button`, failures);
    sameBoxes(client[1]!, factory[0]!, `${engine} client second icon-button`, failures);
    for (const i of [0, 1]) {
      assert.ok(client[i]!.control && near(client[i]!.control[0], 40) && near(client[i]!.control[1], 40),
        `${engine} client row ${i}: the icon button is the trailing control ${JSON.stringify(client[i])}`);
    }
    assert.equal(client[4]!.trailing?.[1], 16, `${engine} client: the trailing-text attribute keeps its label-small line box`);
    // The implicit headline excludes the slotted control's text and any Comment
    // node: only Text and non-trailing Element nodes contribute.
    assert.equal(client[2]!.row[1], 56, `${engine} client: the implicit-headline row keeps the one-line height`);
    assert.equal(client[3]!.row[1], 56, `${engine} client: the comment-bearing implicit-headline row keeps the one-line height`);
    const clientList = page.locator("#client m-list");
    assert.equal(await clientList.getByRole("button", { name: "Wi-Fi", exact: true }).count(), 2,
      `${engine} client: both implicit headlines read exactly "Wi-Fi"`);
    for (const polluted of ["Wi-Fi On", "Wi-Fi  marker"]) {
      assert.equal(await clientList.getByRole("button", { name: polluted, exact: true }).count(), 0,
        `${engine} client: no polluted headline ${JSON.stringify(polluted)}`);
    }

    // The server markup paints the same boxes, before and after the upgrade.
    assert.equal(ssr.length, 4, `${engine}: ssr rows`);
    const ssrList = page.locator("#ssr m-list");
    assert.equal(await ssrList.getByRole("button", { name: "Wi-Fi", exact: true }).count(), 2,
      `${engine} ssr: both implicit headlines exclude the control's text after upgrade`);
    for (const polluted of ["Wi-Fi On", "Wi-Fi  marker"]) {
      assert.equal(await ssrList.getByRole("button", { name: polluted, exact: true }).count(), 0,
        `${engine} ssr: no polluted name ${JSON.stringify(polluted)} survives the upgrade`);
    }
    sameBoxes(ssr[0]!, factory[0]!, `${engine} ssr icon-button`, failures);
    sameBoxes(ssr[1]!, factory[0]!, `${engine} ssr second icon-button`, failures);
    if (pre) {
      for (const i of [0, 1]) {
        const before = pre[i];
        if (before) sameBoxes(before as unknown as RowBoxes, ssr[i]!, `${engine} pre-upgrade row ${i}`, failures);
      }
      assert.equal(pre[2]?.headline, "Wi-Fi", `${engine} ssr before upgrade: implicit headline excludes the control`);
      assert.equal(pre[3]?.headline, "Wi-Fi", `${engine} ssr before upgrade: comment-bearing headline excludes the Comment node`);
    } else {
      failures.push(`${engine}: the pre-upgrade paint was not measured`);
    }

    // Names: the control keeps its own exact name; the row keeps its own name
    // and description, in both the client and the upgraded server markup.
    for (const section of ["client", "ssr"] as const) {
      const list = page.locator(`#${section} m-list`);
      for (const i of [1, 2]) {
        const action = list.getByRole("button", { name: `Result ${i}`, exact: true });
        assert.equal(await action.count(), 1, `${engine} ${section}: row ${i} keeps its action's exact name`);
        await expect(action).toHaveAccessibleDescription(`Details ${i}`);
      }
      assert.equal(await list.getByRole("button", { name: "More actions", exact: true }).count(), 1,
        `${engine} ${section}: the icon button keeps its exact name`);
      await expect(list.getByRole("button", { name: "More actions", exact: true })).toHaveAccessibleDescription("");
      assert.equal(await list.getByRole("button", { name: "Filter results", exact: true }).count(), 1,
        `${engine} ${section}: the chip keeps its exact name`);
    }

    // The real Tab order matches the factory reading order, read from inside
    // the client list (the element lists carry the container tabindex).
    const order: string[] = [];
    const readFocus = (): Promise<string | null> => page.evaluate(() => {
      let node = document.activeElement as HTMLElement | null;
      while (node?.shadowRoot?.activeElement) node = node.shadowRoot.activeElement as HTMLElement;
      if (!node) return null;
      const labelledby = node.getAttribute("aria-labelledby");
      if (labelledby) {
        const root = node.getRootNode() as ParentNode;
        const text = labelledby.split(/\s+/).map((id) => root.querySelector(`#${CSS.escape(id)}`)?.textContent?.trim() ?? "").join(" ").trim();
        if (text) return text;
      }
      const label = node.getAttribute("aria-label");
      return label ?? (node.textContent ?? "").trim().split("\n")[0] ?? null;
    });
    await page.locator("#client m-list").getByRole("button", { name: "Result 1", exact: true }).focus();
    order.push((await readFocus())!);
    for (let i = 0; i < 3; i++) {
      await page.keyboard.press("Tab");
      const name = await readFocus();
      if (name) order.push(name);
    }
    assert.deepEqual(order, ["Result 1", "More actions", "Result 2", "Filter results"],
      `${engine}: the Tab order matches the factory: ${JSON.stringify(order)}`);

    // A click on a slotted control fires the control and never the row.
    await page.evaluate(() => {
      const host = document.querySelector("#client m-list");
      const controls = [...(host?.shadowRoot?.querySelectorAll(".mtrl-list__trailing > *") ?? [])];
      const counts = { rows: 0, controls: controls.map(() => 0) };
      host?.addEventListener("activate", () => counts.rows++);
      controls.forEach((control, i) => control.addEventListener("click", () => counts.controls[i]++));
      (window as unknown as { __counts: unknown }).__counts = counts;
    });
    await page.locator("#client m-list").getByRole("button", { name: "More actions", exact: true }).click();
    await page.locator("#client m-list").getByRole("button", { name: "Filter results", exact: true }).click();
    const counts = await page.evaluate(() => (window as unknown as { __counts: { rows: number; controls: number[] } }).__counts);
    assert.equal(counts.rows, 0, `${engine}: no row activation from a control click`);
    assert.deepEqual(counts.controls, [1, 1, 0, 0], `${engine}: clicked controls fire once and unclicked controls stay zero`);
    console.log(`${engine}: list item trailing slot checks completed`);
  } finally {
    await browser.close();
  }
}

interface RowBoxesPre {
  row: [number, number];
  trailing: [number, number];
  inset: number;
  gap: number;
  top: number;
  bottom: number;
  headline: string;
}

const failures: string[] = [];
for (const engine of ["chromium", "webkit"] as const) {
  await checkEngine(engine, failures);
}
server.stop(true);
assert.deepEqual(failures, [], `List item trailing slot failures:\n${failures.join("\n")}`);
console.log("All list item trailing slot checks passed across Chromium and WebKit.");
