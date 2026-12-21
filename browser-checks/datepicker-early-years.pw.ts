// browser-checks/datepicker-early-years.pw.ts
// Check both built entries in a plain browser page; --dist also accepts a CI baseline artifact.
//
// Converted from scripts/check-datepicker-early-years.ts. The check function
// takes the test's page instead of launching Chromium; its server and the
// rest of its lines are unchanged. --dist= came from the command line of the
// script that ran it (scripts/check-datepicker-deferred.ts, which still
// imports the script), and no package.json line gives it, so dist is "dist".
import assert from "node:assert/strict";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { engines, test, type Page } from "./fixtures";
import type createDatePicker from "../src/components/datepicker";
import type createDeferredDatePicker from "../src/components/datepicker/deferred";
import type { defineDatepicker } from "../src/elements/datepicker";

type PickerWindow = Window & { pickers: {
  eager: typeof createDatePicker; deferred: typeof createDeferredDatePicker;
  defineDatepicker: typeof defineDatepicker;
} };

export async function checkDatePickerEarlyYears(page: Page): Promise<void> {
  const dist = resolve("dist");
  const server = Bun.serve({ hostname: "127.0.0.1", port: 0, async fetch(request) {
    const path = new URL(request.url).pathname;
    if (path === "/") return new Response(`<!doctype html><html><head><link rel="stylesheet" href="/dist/styles.css"></head><body><script type="module">
import { createDatePicker } from '/dist/components/datepicker/index.js';
import { createDeferredDatePicker } from '/dist/components/datepicker/deferred.js';
import '/dist/elements/css/index.js';
import { defineDatepicker } from '/dist/elements/datepicker.js';
window.pickers = { eager:createDatePicker, deferred:createDeferredDatePicker, defineDatepicker };
</script></body></html>`, { headers: { "Content-Type": "text/html" } });
    if (!path.startsWith("/dist/") || path.includes("..")) return new Response("missing", { status: 404 });
    try { return new Response(await readFile(join(dist, path.slice(6))), { headers: {
      "Content-Type": path.endsWith(".css") ? "text/css" : "text/javascript",
    } }); } catch { return new Response("missing", { status: 404 }); }
  } });
  try {
    const errors: string[] = [];
    page.on("pageerror", error => errors.push(error.message));
    await page.goto(String(server.url));
    await page.waitForFunction(() => !!(window as unknown as PickerWindow).pickers);
    const rows = await page.evaluate(async () => {
      const { eager, deferred, defineDatepicker } = (window as unknown as PickerWindow).pickers;
      const factories = [];
      for (const [entry, create] of [["eager", eager], ["deferred", deferred]] as const) {
        for (const year of ["0001", "0009", "0099", "0100", "0999"]) {
          const value = `${year}-01-02`;
          const picker = create({ value, dateFormat: "YYYY-MM-DD" });
          document.body.append(picker.element);
          const formatted = picker.getFormattedValue();
          picker.input.dispatchEvent(new Event("change", { bubbles: true }));
          const held = picker.getValue();
          factories.push({ entry, value, formatted, input: picker.input.value,
            year: held instanceof Date ? held.getFullYear() : null,
            invalid: picker.input.getAttribute("aria-invalid") });
          picker.destroy();
        }
      }
      defineDatepicker();
      const elements = [];
      for (const range of [false, true]) {
        const form = document.createElement("form");
        const element = document.createElement("m-datepicker") as HTMLElement & { value: string };
        const value = range ? "0099-01-02/0099-01-04" : "0099-01-02";
        element.setAttribute("name", "chosen"); element.setAttribute("value", value);
        if (range) element.setAttribute("selection-mode", "range");
        form.append(element); document.body.append(form);
        await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
        const initial = { value: element.value, form: new FormData(form).get("chosen") };
        element.value = range ? "0009-01-02/0009-01-04" : "0009-01-02";
        const assigned = element.value;
        form.reset();
        elements.push({ value, initial, assigned, reset: element.value });
        form.remove();
      }
      const lists = [];
      for (const variant of ["docked", "modal"] as const) {
        for (const [entry, create] of [["eager", eager], ["deferred", deferred]] as const) {
          const picker = create({
            variant,
            value: "0009-06-15",
            minDate: "0001-01-01",
            maxDate: "0099-12-31",
            dateFormat: "YYYY-MM-DD",
            animate: false,
          });
          document.body.append(picker.element);
          picker.open();
          for (let i = 0; i < 50 && !picker.element.querySelector("[data-date]"); i++) {
            await new Promise<void>(r => setTimeout(r, 10));
          }
          const dialog = picker.element.querySelector("dialog")!;
          dialog.querySelector<HTMLButtonElement>('[data-action="year"]')!.click();
          const yearBtns = Array.from(dialog.querySelectorAll<HTMLButtonElement>("[data-year]"));
          const total = yearBtns.length;
          const disabled = yearBtns.filter(b => b.disabled).length;
          dialog.querySelector<HTMLButtonElement>('[data-year="90"]')!.click();
          const viewAfter = picker.calendar.getCurrentView();
          const has0090Day = !!dialog.querySelector('[data-date="0090-06-15"]');
          lists.push({ api: entry, variant, total, disabled, viewAfter, has0090Day });
          picker.destroy();
        }
        const el = document.createElement("m-datepicker") as HTMLElement & {
          component: ReturnType<typeof eager>;
        };
        el.setAttribute("variant", variant);
        el.setAttribute("value", "0009-06-15");
        el.setAttribute("min", "0001-01-01");
        el.setAttribute("max", "0099-12-31");
        el.setAttribute("open", "");
        document.body.append(el);
        await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
        const elDialog = el.shadowRoot!.querySelector("dialog")!;
        elDialog.querySelector<HTMLButtonElement>('[data-action="year"]')!.click();
        const elYears = Array.from(elDialog.querySelectorAll<HTMLButtonElement>("[data-year]"));
        const total = elYears.length;
        const disabled = elYears.filter(b => b.disabled).length;
        elDialog.querySelector<HTMLButtonElement>('[data-year="90"]')!.click();
        const viewAfter = el.component.calendar.getCurrentView();
        const has0090Day = !!elDialog.querySelector('[data-date="0090-06-15"]');
        lists.push({ api: "element", variant, total, disabled, viewAfter, has0090Day });
        el.remove();
      }
      return { factories, elements, lists };
    });
    console.log(`Date picker early-year rows: ${JSON.stringify(rows)}`);
    await mkdir("analysis/browser", { recursive: true });
    await writeFile("analysis/browser/datepicker-early-years.json", JSON.stringify({ dist, ciRun: process.env.GITHUB_RUN_ID ?? null, rows, errors }, null, 2) + "\n");
    assert.deepEqual(errors, []);
    for (const row of rows.factories) {
      assert.equal(row.formatted, row.value, `${row.entry}: YYYY preserves the four-digit year`);
      assert.equal(row.input, row.value);
      assert.equal(row.year, Number(row.value.slice(0, 4)));
      assert.notEqual(row.invalid, "true", `${row.entry}: unchanged text round-trips`);
    }
    for (const row of rows.elements) {
      assert.deepEqual(row.initial, { value: row.value, form: row.value }, "early-year ISO survives element normalization and form serialization");
      assert.equal(row.assigned, row.value.replaceAll("0099", "0009"));
      assert.equal(row.reset, row.value);
    }
    for (const row of rows.lists) {
      assert.equal(row.total, 99, `${row.api} ${row.variant}: renders 99 early years (0001-0099)`);
      assert.equal(row.disabled, 0, `${row.api} ${row.variant}: 0 early years disabled within 0001-0099`);
      assert.equal(row.viewAfter, "day", `${row.api} ${row.variant}: choosing year 90 returns to day view`);
      assert.equal(row.has0090Day, true, `${row.api} ${row.variant}: day view displays 0090-06-15`);
    }
    console.log("Date picker early-year browser check passed for eager, deferred and form-associated element values.");
  } finally { server.stop(true); }
}

engines("chromium");

test("date picker early years", async ({ page }) => {
  await checkDatePickerEarlyYears(page);
});
