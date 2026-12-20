/**
 * Verifies #1061, #1062, #1064, #1065 in Chromium and WebKit (LTR + CSS-RTL):
 * - #1061: selected dragged input chip leading icon is on-secondary-container
 *   (InputChipTokens.kt:113-114 SelectedDraggedLeadingIconColor, 08ec699d)
 * - #1062: selected dragged input chip trailing icon is primary
 *   (InputChipTokens.kt:147-148 SelectedDraggedTrailingIconColor, 08ec699d)
 * - #1064: unselected filter chip pressed state layer is on-secondary-container
 *   (md.comp.filter-chip.unselected.pressed.state-layer.color, vault 2026-11-19_06-20-01)
 * - #1065: selected filter chip pressed state layer is on-surface-variant
 *   (md.comp.filter-chip.selected.pressed.state-layer.color, vault 2026-11-19_06-20-01)
 *
 *   bun run scripts/check-drift-1061.ts
 *
 * Converted from that script: one test per engine. Its
 * `--skip-missing-webkit` flag is on no package.json line, so the spec runs
 * the bare command, where a WebKit that does not start fails the run.
 */
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import * as sass from "sass";

import { directionArmsPrelude, sassOptions } from "../../scripts/build-styles";
import { engines, test, type Browser, type BrowserContext, type Page } from "../fixtures";

let css: string;
let scratch: string;
let factorySource: string;

test.beforeAll(async () => {
  css = sass.compileString(
    directionArmsPrelude() + (await Bun.file("src/styles/main.scss").text()),
    sassOptions(),
  ).css;

  scratch = mkdtempSync(join(tmpdir(), "chips-colours-"));
  const bundle = await Bun.build({
    entrypoints: ["src/components/chips/index.ts"],
    target: "browser",
    outdir: join(scratch, "factory"),
  });
  assert(bundle.success, String(bundle.logs));
  const factory = bundle.outputs[0];
  assert(factory, "the chips bundle was not emitted");
  factorySource = `data:text/javascript;base64,${Buffer.from(await factory.text()).toString("base64")}`;
});

test.afterAll(() => {
  if (scratch) rmSync(scratch, { recursive: true, force: true });
});

const PRIMARY = "rgb(103, 80, 164)";
const ON_SECONDARY_CONTAINER = "rgb(29, 25, 43)";
const ON_SURFACE_VARIANT = "rgb(73, 69, 79)";

async function runDirection(page: Page, engine: string, direction: "ltr" | "rtl"): Promise<void> {
  const errors: string[] = [];
  const onError = (error: Error) => errors.push(error.message);
  page.on("pageerror", onError);
  try {
    await page.setContent(
      `<!doctype html><html data-theme="baseline"><body style="margin:16px;direction:${direction}"></body></html>`,
    );
    await page.addStyleTag({ content: css });
    const dragged = await page.evaluate(async (source) => {
      const module = (await import(source)) as {
        createInputChip: (config: Record<string, unknown>) => { element: HTMLElement };
        createFilterChip: (config: Record<string, unknown>) => { element: HTMLElement };
      };
      const icon = '<svg viewBox="0 0 24 24"><path d="M4 4h16v16H4z"/></svg>';
      const input = module.createInputChip({
        label: "Input",
        selected: true,
        icon,
        trailingIcon: icon,
        removeLabel: "Remove",
      });
      input.element.id = "input-dragged";
      input.element.draggable = true;
      document.body.append(input.element);
      input.element.dispatchEvent(new Event("dragstart", { bubbles: true }));

      const filterUnsel = module.createFilterChip({ label: "Unselected", selected: false });
      filterUnsel.element.id = "filter-unsel";
      document.body.append(filterUnsel.element);

      const filterSel = module.createFilterChip({ label: "Selected", selected: true });
      filterSel.element.id = "filter-sel";
      document.body.append(filterSel.element);

      const lead = input.element.querySelector(".mtrl-chip__leading-icon")!;
      const trail = input.element.querySelector(".mtrl-chip__remove svg, .mtrl-chip__trailing-icon svg")!;
      return {
        leading: getComputedStyle(lead).color,
        trailing: getComputedStyle(trail).color,
      };
    }, factorySource);

    console.log(`${engine} ${direction} input/selected/dragged: leading=${dragged.leading} trailing=${dragged.trailing}`);
    assert.equal(dragged.leading, ON_SECONDARY_CONTAINER, `${engine} ${direction} #1061: leading ${dragged.leading}, expected ${ON_SECONDARY_CONTAINER}`);
    assert.equal(dragged.trailing, PRIMARY, `${engine} ${direction} #1062: trailing ${dragged.trailing}, expected ${PRIMARY}`);

    for (const [id, expected, issue] of [
      ["filter-unsel", ON_SECONDARY_CONTAINER, "#1064"],
      ["filter-sel", ON_SURFACE_VARIANT, "#1065"],
    ] as const) {
      const action = page.locator(`#${id} .mtrl-chip__action`);
      const box = await action.boundingBox();
      assert(box, `${engine} ${direction} ${id}: missing bounding box`);
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await page.mouse.down();
      let waveBg = "";
      try {
        waveBg = await page.evaluate((chipId) => {
          const wave = document.querySelector(`#${chipId} .mtrl-ripple-wave`);
          return wave ? getComputedStyle(wave).backgroundColor : "";
        }, id);
      } finally {
        await page.mouse.up();
      }
      console.log(`${engine} ${direction} ${id}/pressed: ripple=${waveBg}`);
      assert.equal(waveBg, expected, `${engine} ${direction} ${issue}: pressed ripple ${waveBg}, expected ${expected}`);
    }
    assert.deepEqual(errors, [], `${engine} ${direction}: page errors ${errors.join("; ")}`);
  } finally {
    page.off("pageerror", onError);
  }
}

// The script ran Chromium, then WebKit, each with this viewport and scale.
engines("chromium", "webkit");

test("chip colours #1061 #1062 #1064 #1065", async ({ launch, browserName }) => {
  if (browserName === "chromium") {
    const chromium = await launch({ viewport: { width: 800, height: 600 }, deviceScaleFactor: 1 }) as BrowserContext;
    assert(chromium.browser(), "Chromium did not start");
    const page = await chromium.newPage();
    try {
      await runDirection(page, "chromium", "ltr");
      await runDirection(page, "chromium", "rtl");
    } finally {
      await page.close();
    }
  }
  if (browserName === "webkit") {
    const browser = await launch() as Browser;
    const wpage = await browser.newPage({ viewport: { width: 800, height: 600 }, deviceScaleFactor: 1 });
    try {
      await runDirection(wpage, "webkit", "ltr");
      await runDirection(wpage, "webkit", "rtl");
    } finally {
      await wpage.close();
    }
  }
  console.log("Passed #1061, #1062, #1064, #1065 chip colours in Chromium and WebKit (LTR + CSS-RTL).");
});
