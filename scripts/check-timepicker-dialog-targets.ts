/** Measure the painted period group separately from its AM/PM target boxes. */
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { chromium, firefox, webkit, type Page } from "playwright";
import * as sass from "sass";
import type createTimePicker from "../src/components/timepicker";
import { baseStyles } from "./style-manifest";

const compile = (...entries: string[]) => sass.compileString(entries.map(name => `@use "${name}";`).join("\n"), {
  loadPaths: [resolve("src/styles")], style: "compressed", logger: sass.Logger.silent,
}).css;
const sheets = {
  ripple: compile("utilities/ripple"),
  progress: compile("components/progress"),
  button: compile("components/button"),
  "icon-button": compile("components/icon-button"),
  timepicker: compile("components/timepicker"),
};
const base = compile(...baseStyles);
const entry = resolve("timepicker-dialog-targets-entry.ts");
const bundle = await Bun.build({
  entrypoints: [entry],
  target: "browser",
  format: "iife",
  plugins: [{ name: "timepicker-dialog-targets", setup(build) {
    build.onResolve({ filter: /timepicker-dialog-targets-entry\.ts$/ }, () => ({ path: entry }));
    build.onLoad({ filter: /timepicker-dialog-targets-entry\.ts$/ }, () => ({
      contents: `
        import createTimePicker from "./src/components/timepicker";
        import { defineTimepicker, registerStyles } from "./src/elements";
        registerStyles(${JSON.stringify(sheets)});
        defineTimepicker();
        window.createTimePicker = createTimePicker;
      `,
      loader: "ts",
    }));
  } }],
});
assert(bundle.success, String(bundle.logs));
const code = await bundle.outputs[0]!.text();

type Surface = "factory" | "element";
type Fixture = {
  type: "dial" | "input" | "scroll";
  orientation: "vertical" | "horizontal";
  showSeconds?: boolean;
  width: number;
};
const fixtures: Fixture[] = [
  { type: "dial", orientation: "vertical", width: 900 },
  { type: "input", orientation: "vertical", width: 900 },
  { type: "dial", orientation: "horizontal", width: 900 },
  { type: "input", orientation: "horizontal", width: 900 },
  { type: "dial", orientation: "vertical", width: 360, showSeconds: true },
  { type: "input", orientation: "vertical", width: 360, showSeconds: true },
  { type: "dial", orientation: "vertical", width: 320, showSeconds: true },
  { type: "input", orientation: "vertical", width: 320, showSeconds: true },
  { type: "scroll", orientation: "vertical", width: 360 },
];

async function mount(page: Page, surface: Surface, fixture: Fixture, dir: "ltr" | "rtl") {
  await page.setViewportSize({ width: fixture.width, height: 800 });
  await page.setContent(`<!doctype html><html dir="${dir}" data-theme="baseline"><body></body></html>`);
  await page.addStyleTag({ content: surface === "factory" ? base + Object.values(sheets).join("") : base });
  await page.addScriptTag({ content: code });
  await page.evaluate(({ surface, fixture }) => {
    const { type, orientation, showSeconds } = fixture;
    if (surface === "factory") {
      const create = (window as unknown as { createTimePicker: typeof createTimePicker }).createTimePicker;
      const picker = create({ format: "12h", value: "07:00", type, orientation, showSeconds });
      document.body.append(picker.element);
      picker.open();
    } else {
      const picker = document.createElement("m-timepicker") as HTMLElement & { show(): void };
      for (const [key, value] of Object.entries({ format: "12h", value: "07:00", type, orientation })) {
        picker.setAttribute(key, value);
      }
      if (showSeconds) picker.setAttribute("show-seconds", "");
      document.body.append(picker);
      picker.show();
    }
  }, { surface, fixture });
  const group = page.getByRole("radiogroup", { name: "AM or PM" });
  await group.waitFor();
  await group.evaluate(async element => {
    const dialog = element.closest("dialog")!;
    await Promise.all(dialog.getAnimations().map(animation => animation.finished));
  });
  return group;
}

const failures: string[] = [];
let minWidth = Infinity;
let minHeight = Infinity;
let passed = 0;
for (const [engine, browserType] of Object.entries({ chromium, firefox, webkit })) {
  const browser = await browserType.launch({ headless: true });
  try {
    for (const surface of ["factory", "element"] as const) {
      // A fresh document gets its own custom element registry.
      for (const fixture of fixtures) {
        for (const dir of ["ltr", "rtl"] as const) {
          const page = await browser.newPage({ reducedMotion: "reduce" });
          const label = `${engine} ${surface} ${fixture.type}/${fixture.orientation} ${fixture.width}px ${dir}${fixture.showSeconds ? " with seconds" : ""}`;
          try {
            const group = await mount(page, surface, fixture, dir);
            const { painted, targets, topDelta } = await group.evaluate(element => {
              const bounds = element.getBoundingClientRect();
              const hours = element.closest("dialog")!.querySelector(".mtrl-time-picker__hours");
              const topDelta = hours ? bounds.top - hours.getBoundingClientRect().top : null;
              const outline = getComputedStyle(element, "::before");
              const painted = outline.content === '""'
                ? { width: parseFloat(outline.width), height: parseFloat(outline.height) }
                : { width: bounds.width, height: bounds.height };
              const targets = [...element.querySelectorAll("[role=radio]")].map(option => {
                const rect = option.getBoundingClientRect();
                const area = getComputedStyle(option, "::before");
                let { width, height, left, right, top, bottom } = rect;
                if (area.content === '""') {
                  // The extension is positioned against the radio's padding box.
                  const style = getComputedStyle(option);
                  const borderTop = parseFloat(style.borderTopWidth);
                  const borderLeft = parseFloat(style.borderLeftWidth);
                  const paddingHeight = height - borderTop - parseFloat(style.borderBottomWidth);
                  const translate = new DOMMatrixReadOnly(area.transform);
                  width = parseFloat(area.width);
                  height = parseFloat(area.height);
                  const blockStart = area.top === "auto"
                    ? paddingHeight - parseFloat(area.bottom) - height : parseFloat(area.top);
                  left += borderLeft + parseFloat(area.left) + translate.m41;
                  top += borderTop + blockStart + translate.m42;
                  right = left + width;
                  bottom = top + height;
                }
                const middleX = left + width / 2;
                const middleY = top + height / 2;
                const root = option.getRootNode() as Document | ShadowRoot;
                const hits = [[left + 1, middleY], [right - 1, middleY], [middleX, top + 1], [middleX, bottom - 1]]
                  .every(([x, y]) => option.contains(root.elementFromPoint(x!, y!)));
                return { width, height, hits };
              });
              return { painted, targets, topDelta };
            });
            if (engine === "chromium" && surface === "factory" && dir === "ltr") {
              const align = topDelta === null ? "" : `, topDelta ${topDelta.toFixed(1)} px`;
              console.log(`${label}: paint ${painted.width}×${painted.height} px, targets ${targets.map(target => `${target.width}×${target.height}`).join(" and ")} px${align}`);
            }
            if (fixture.type !== "scroll" && fixture.orientation === "vertical") {
              assert(topDelta !== null && Math.abs(topDelta) <= 0.5,
                `AM/PM top must align with the hour field within 0.5 px (got ${topDelta?.toFixed(2)} px)`);
            }
            if (fixture.type !== "scroll") {
              const expectedHeight = fixture.type === "input" ? 72 : fixture.orientation === "vertical" ? 80 : 38;
              const expectedWidth = fixture.orientation === "horizontal" ? 216 : fixture.showSeconds ? 44 : 52;
              assert.deepEqual(painted, { width: expectedWidth, height: expectedHeight }, "outlined period paint size");
            }
            assert.equal(targets.length, 2);
            assert(targets.every(({ width, height, hits }) => width >= 48 && height >= 48 && hits),
              `AM/PM each need a reachable 48×48 px box: ${JSON.stringify(targets)}`);
            minWidth = Math.min(minWidth, ...targets.map(target => target.width));
            minHeight = Math.min(minHeight, ...targets.map(target => target.height));
            passed++;
          } catch (error) {
            failures.push(`${label}: ${(error as Error).message}`);
          } finally {
            await page.close();
          }
        }
      }
    }
  } finally {
    await browser.close();
  }
}
for (const failure of failures) console.error(failure);
if (failures.length) {
  console.error(`${passed}/${passed + failures.length} dialog AM/PM target cases passed.`);
  process.exitCode = 1;
} else {
  console.log(`${passed}/${passed} dialog AM/PM target cases passed (minimum ${minWidth}×${minHeight} px).`);
}
