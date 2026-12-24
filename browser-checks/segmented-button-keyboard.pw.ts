// Segmented button keyboard.
// https://m3.material.io/components/segmented-buttons/accessibility read 2026-12-10.
// One tab stop, on the first segment even when another is selected. Arrow keys
// move between segments and do not change the selection. ArrowRight moves
// toward the start when CSS direction is rtl. The page starts as light-DOM
// hosts and segments, the server shape with no shadow; defining the element
// upgrades them. Direction comes from a stylesheet. No host has a dir attribute.
//
// Converted from scripts/check-segmented-button-keyboard.ts.
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { engines, test } from "./fixtures";

const repoRoot = resolve(import.meta.dir, "..");

const row = (id: string, attrs: string, disabled = ""): string =>
  `<m-segmented-button id="${id}" ${attrs}><m-segment value="day">Day</m-segment><m-segment value="week" ${disabled}>Week</m-segment><m-segment value="month">Month</m-segment></m-segmented-button>`;

const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><style>#rtl{direction:rtl}</style></head><body>
<button id="before" type="button">Before</button>
${row("ltr", 'value="week"')}
<button id="after" type="button">After</button>
${row("skip", 'value="day"', "disabled")}
<div id="rtl">${row("rtl-row", 'value="week"')}</div>
${row("semantics", 'selection-semantics value="week"')}
</body></html>`;

engines("chromium");

let js: string;

test.beforeAll(async () => {
  const bundle = await Bun.build({
    entrypoints: ["segmented-keyboard-entry.ts"],
    target: "browser",
    format: "iife",
    plugins: [{
      name: "virtual-entry",
      setup(build) {
        build.onResolve({ filter: /^segmented-keyboard-entry\.ts$/ }, () => ({
          path: resolve(repoRoot, "segmented-keyboard-entry.ts"),
        }));
        build.onLoad({ filter: /segmented-keyboard-entry\.ts$/ }, () => ({
          contents: `
          import { defineSegmentedButton } from ${JSON.stringify(resolve(repoRoot, "src/components/segmented-button/element.ts"))};
          defineSegmentedButton();
          document.documentElement.dataset.segmentedKeyboard = "ready";
        `,
          loader: "ts",
        }));
      },
    }],
  });
  assert(bundle.success, bundle.logs.map((log) => log.message).join("\n"));
  js = await bundle.outputs[0]!.text();
  assert.equal(typeof js, "string");
});

test("segmented button keyboard", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.setContent(html);
  await page.addScriptTag({ content: js });
  await page.waitForFunction(() => document.documentElement.dataset.segmentedKeyboard === "ready");
  await page.waitForFunction(() => document.getElementById("ltr")?.shadowRoot?.querySelector("button"));

  const read = (id: string) => page.evaluate((id) => {
    const host = document.getElementById(id)!;
    const buttons = [...host.shadowRoot!.querySelectorAll("button")];
    return {
      tabs: buttons.map((button) => button.tabIndex),
      value: (host as HTMLElement & { value: unknown }).value,
      dir: host.getAttribute("dir"),
      direction: getComputedStyle(host).direction,
      focused: buttons.findIndex((button) => button === host.shadowRoot!.activeElement),
      checked: buttons.map((button) => button.getAttribute("aria-checked")),
      pressed: buttons.map((button) => button.hasAttribute("aria-pressed")),
    };
  }, id);

  const focusSegment = (id: string, index: number) => page.evaluate(({ id, index }) => {
    document.getElementById(id)!.shadowRoot!.querySelectorAll("button")[index]!.focus();
  }, { id, index });

  assert.deepEqual(errors, [], errors.join("\n"));

  await page.locator("#before").focus();
  await page.keyboard.press("Tab");
  let ltr = await read("ltr");
  assert.deepEqual(ltr.tabs, [0, -1, -1], "one tab stop on the first segment");
  assert.equal(ltr.focused, 0, "Tab lands on the first segment, not the selected one");
  assert.equal(ltr.value, "week");
  assert.equal(ltr.dir, null);
  await page.keyboard.press("Tab");
  assert.equal(await page.evaluate(() => document.activeElement?.id), "after", "the next Tab leaves the row");

  await focusSegment("ltr", 0);
  await page.keyboard.press("ArrowRight");
  ltr = await read("ltr");
  assert.equal(ltr.focused, 1, "ArrowRight moves to the next segment");
  assert.deepEqual(ltr.tabs, [-1, 0, -1]);
  assert.equal(ltr.value, "week", "an arrow does not change the selection");
  await page.keyboard.press("ArrowLeft");
  assert.equal((await read("ltr")).focused, 0, "ArrowLeft moves back");
  await page.keyboard.press("ArrowLeft");
  assert.equal((await read("ltr")).focused, 0, "ArrowLeft does not wrap");

  await focusSegment("skip", 0);
  await page.keyboard.press("ArrowRight");
  const skip = await read("skip");
  assert.equal(skip.focused, 2, "a disabled segment is skipped");
  assert.deepEqual(skip.tabs, [-1, -1, 0]);

  assert.equal((await read("rtl-row")).dir, null, "rtl comes from CSS, with no dir attribute");
  assert.equal((await read("rtl-row")).direction, "rtl");
  await focusSegment("rtl-row", 1);
  await page.keyboard.press("ArrowRight");
  assert.equal((await read("rtl-row")).focused, 0, "ArrowRight moves toward the start");
  assert.equal((await read("rtl-row")).value, "week");
  await focusSegment("rtl-row", 1);
  await page.keyboard.press("ArrowLeft");
  assert.equal((await read("rtl-row")).focused, 2, "ArrowLeft moves toward the end");

  await focusSegment("semantics", 0);
  await page.keyboard.press("ArrowRight");
  const semantics = await read("semantics");
  assert.equal(semantics.value, "week", "an arrow leaves the opted-in selection alone");
  assert.equal(semantics.focused, 1);
  assert.deepEqual(semantics.checked, ["false", "true", "false"]);
  assert.deepEqual(semantics.pressed, [false, false, false]);
  assert.deepEqual(errors, [], errors.join("\n"));

  console.log("Segmented button keyboard check passed.");
});
