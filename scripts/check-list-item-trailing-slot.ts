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
import { webkit, type Page } from "playwright";
import { launchChromium } from "./browser-profile";
import { renderElement } from "../dist/ssr/index.js";

const root = resolve(import.meta.dir, "..");
const dist = resolve(root, "dist");
const { expect } = await import(resolve(root, "node_modules/playwright/test.mjs"));

const ICON = '<svg viewBox="0 0 24 24" width="24" height="24" fill="currentColor" aria-hidden="true"><circle cx="12" cy="12" r="3"/></svg>';

const item = (headline: string, supporting: string, control: string) =>
  `<m-list-item headline="${headline}" supporting-text="${supporting}">${control}</m-list-item>`;
const ssrHtml = renderElement(
  "m-list",
  { "aria-label": "Results" },
  item("Result 1", "Details 1", `<m-icon-button slot="trailing" aria-label="More actions" icon='${ICON}'></m-icon-button>`) +
    item("Result 2", "Details 2", `<m-chip slot="trailing">Filter results</m-chip>`),
);

// A synchronous read of the pre-upgrade paint runs before the module defines
// the elements; everything else is measured once `__ready` is set.
const pageHtml = `<!doctype html>
<html lang="en" data-theme="baseline">
<head>
  <meta charset="utf-8">
  <link rel="stylesheet" href="/dist/styles.css">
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
        };
      });
    };
    window.__pre = readBoxes();
  </script>
</head>
<body style="margin:0;width:360px">
  <section id="ssr">${ssrHtml}</section>
  <section id="client">
    <m-list aria-label="Client results">
      ${item("Result 1", "Details 1", `<m-icon-button slot="trailing" aria-label="More actions" icon='${ICON}'></m-icon-button>`)}
      ${item("Result 2", "Details 2", `<m-chip slot="trailing">Filter results</m-chip>`)}
      <m-list-item headline="Result 3" trailing-text="100+">Attribute row</m-list-item>
    </m-list>
  </section>
  <section id="factory"></section>
  <script type="module">
    import { defineList, defineIconButton, defineChips } from "/dist/elements/index.js";
    import createList from "/dist/components/list/index.js";
    import createIconButton from "/dist/components/icon-button/index.js";
    import { createAssistChip } from "/dist/components/chips/index.js";
    defineIconButton();
    defineChips();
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
  const rows = [...scope.querySelectorAll(".mtrl-list__item")];
  return rows.map((row) => {
    const box = (node) => node.getBoundingClientRect();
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
    // Wait for the slotted controls to be laid out in their boxes before
    // measuring: an upgrade can land a frame before its styles paint.
    await page.waitForFunction(() => {
      for (const section of ["client", "ssr"]) {
        const host = document.querySelector(`#${section} m-list`);
        const controls = [...(host?.shadowRoot?.querySelectorAll(".mtrl-list__trailing > *") ?? [])];
        if (controls.length !== 2) return false;
        if (controls.some((control) => control.getBoundingClientRect().height === 0)) return false;
      }
      return true;
    });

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

    // The slotted controls paint the factory's boxes in the element form.
    assert.equal(client.length, 3, `${engine}: client rows`);
    sameBoxes(client[0]!, factory[0]!, `${engine} client icon-button`, failures);
    sameBoxes(client[1]!, factory[1]!, `${engine} client chip`, failures);
    assert.ok(client[0]!.control && near(client[0]!.control[0], 40) && near(client[0]!.control[1], 40),
      `${engine} client: the icon button is the trailing control`);
    assert.ok(client[1]!.control && near(client[1]!.control[1], 32), `${engine} client: the chip is the trailing control`);
    assert.equal(client[2]!.trailing?.[1], 20, `${engine} client: the trailing-text attribute keeps its box`);

    // The server markup paints the same boxes, before and after the upgrade.
    assert.equal(ssr.length, 2, `${engine}: ssr rows`);
    sameBoxes(ssr[0]!, factory[0]!, `${engine} ssr icon-button`, failures);
    sameBoxes(ssr[1]!, factory[1]!, `${engine} ssr chip`, failures);
    if (pre) {
      for (const [i, label] of [["0", "icon-button"], ["1", "chip"]] as const) {
        const before = pre[Number(i)];
        if (before) sameBoxes(before as unknown as RowBoxes, ssr[Number(i)]!, `${engine} pre-upgrade ${label}`, failures);
      }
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

    // The real Tab order matches the factory reading order.
    const order: string[] = [];
    await page.focus("body");
    for (let i = 0; i < 8; i++) {
      await page.keyboard.press("Tab");
      const name = await page.evaluate(() => {
        const node = document.activeElement as HTMLElement | null;
        if (!node) return null;
        const label = node.getAttribute("aria-label");
        return label ?? (node.textContent ?? "").trim().split("\n")[0] ?? null;
      });
      if (name) order.push(name);
    }
    assert.deepEqual(order.slice(0, 4), ["Result 1", "More actions", "Result 2", "Filter results"],
      `${engine}: the Tab order matches the factory`);

    // A click on a slotted control fires the control and never the row.
    await page.evaluate(() => {
      const host = document.querySelector("#client m-list");
      const counts = { rows: 0, controls: [0, 0] };
      host.addEventListener("activate", () => counts.rows++);
      const controls = [...host.shadowRoot.querySelectorAll(".mtrl-list__trailing > *")];
      controls.forEach((control, i) => control.addEventListener("click", () => counts.controls[i]++));
      (window as unknown as { __counts: unknown }).__counts = counts;
    });
    await page.locator("#client m-list").getByRole("button", { name: "More actions", exact: true }).click();
    await page.locator("#client m-list").getByRole("button", { name: "Filter results", exact: true }).click();
    const counts = await page.evaluate(() => (window as unknown as { __counts: { rows: number; controls: number[] } }).__counts);
    assert.equal(counts.rows, 0, `${engine}: no row activation from a control click`);
    assert.deepEqual(counts.controls, [1, 1], `${engine}: both controls fire once`);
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
}

const failures: string[] = [];
for (const engine of ["chromium", "webkit"] as const) {
  await checkEngine(engine, failures);
}
server.stop(true);
assert.deepEqual(failures, [], `List item trailing slot failures:\n${failures.join("\n")}`);
console.log("All list item trailing slot checks passed across Chromium and WebKit.");
