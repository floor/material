/**
 * Tap measured dial targets through the factory and custom element.
 * Converted from scripts/check-timepicker-dial-targets.ts.
 */
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { compileString, Logger } from "sass";
import { timepickerElement } from "../src/elements/timepicker";
import { baseStyles, componentStyles } from "../scripts/style-manifest";
import { engines, test, type Page } from "./fixtures";

const compile = (...entries: string[]) => compileString(
  entries.map(name => `@use "${name}";`).join("\n"),
  { loadPaths: [resolve("src/styles")], style: "compressed", logger: Logger.silent },
).css;

let css: string;
let script: string;

engines("chromium", "webkit");
test.use({ contextOptions: { viewport: { width: 800, height: 720 }, reducedMotion: "reduce", hasTouch: true } });

test.beforeAll(async () => {
  const sheets = Object.fromEntries([
    ["ripple", compile("utilities/ripple")],
    ...timepickerElement.spec.styles.map(name => [name, compile(componentStyles[name]!.source)]),
  ]);
  css = compile(...baseStyles) + Object.values(sheets).join("");
  const entry = resolve("timepicker-dial-targets-entry.ts");
  const bundle = await Bun.build({
    entrypoints: [entry], target: "browser", format: "iife",
    plugins: [{ name: "timepicker-dial-targets", setup(build) {
      build.onResolve({ filter: /timepicker-dial-targets-entry\.ts$/ }, () => ({ path: entry }));
      build.onLoad({ filter: /timepicker-dial-targets-entry\.ts$/ }, () => ({
        loader: "ts",
        contents: `
          import createTimePicker from "./src/components/timepicker";
          import { defineTimepicker } from "./src/elements/timepicker";
          import { registerStyles } from "./src/elements/styles";
          registerStyles(${JSON.stringify(sheets)});
          defineTimepicker();
          let picker;
          window.mountDial = ({ api, format, unit }) => {
            picker?.destroy();
            document.body.replaceChildren();
            const value = "07:17";
            let root;
            if (api === "factory") {
              picker = createTimePicker({ type: "dial", format, value });
              document.body.append(picker.element);
              picker.open();
              root = document;
            } else {
              picker = undefined;
              const host = document.createElement("m-timepicker");
              host.setAttribute("format", format);
              host.setAttribute("value", value);
              document.body.append(host);
              host.show();
              root = host.shadowRoot;
            }
            if (unit === "minute") root.querySelector('[data-type="minute"]').click();
          };
        `,
      }));
    } }],
  });
  assert(bundle.success, String(bundle.logs));
  script = await bundle.outputs[0]!.text();
});

interface Settings { api: "factory" | "element"; format: "12h" | "24h"; unit: "hour" | "minute" }
const face = (page: Page) => page.getByRole("listbox");
const mount = async (page: Page, settings: Settings) => {
  await page.evaluate(settings => (window as unknown as { mountDial(settings: Settings): void }).mountDial(settings), settings);
  await face(page).waitFor();
};

// Count only the numbered tap targets; the keyboard-only off-mark fine option
// carries role="option" for listbox accessibility, has pointer-events: none,
// and is not a numbered tap target.
const targets = (page: Page) => face(page).locator('[role="option"]:not(.mtrl-time-picker__dial-number--fine)').evaluateAll(options => options.map(option => {
  const { x, y, width, height } = option.getBoundingClientRect();
  return { x: x + width / 2, y: y + height / 2, width, height, value: Number((option as HTMLElement).dataset.value) };
}));
const selected = async (page: Page, unit: Settings["unit"]) =>
  Number(await page.locator(`[data-type="${unit}"]`).textContent());

const circleOffsets = [
  [0, 0],
  [22, 0], [0, 22], [-22, 0], [0, -22],
  [15, 15], [-15, 15], [-15, -15], [15, -15],
] as const;
const squareCorner = [[23, 23]] as const;

test("timepicker dial targets", async ({ page, browserName: engine }) => {
  let passed = 0;
  const failures: string[] = [];
  const gestures: string[] = [];

  await page.setContent('<!doctype html><html lang="en" data-theme="baseline"><body></body></html>');
  await page.addStyleTag({ content: css });
  await page.addScriptTag({ content: script });

  for (const api of ["factory", "element"] as const) {
    for (const [format, unit] of [["12h", "hour"], ["24h", "hour"], ["24h", "minute"]] as const) {
      const settings = { api, format, unit };
      const scope = `${engine} ${api} ${format} ${unit}`;
      await mount(page, settings);
      const numbers = await targets(page);
      assert.equal(numbers.length, format === "24h" && unit === "hour" ? 24 : 12, scope);
      if (unit === "minute") {
        // The off-mark fine option for 07:17 sits between 15 and 20; verify it
        // stays pointer-events: none so it never steals taps from neighbours.
        const finePointerEvents = await face(page).locator(".mtrl-time-picker__dial-number--fine").evaluate(el => {
          const rest = getComputedStyle(el).pointerEvents;
          (el as HTMLElement).focus();
          const focused = getComputedStyle(el).pointerEvents;
          (el as HTMLElement).blur();
          return { rest, focused };
        });
        assert.deepEqual(finePointerEvents, { rest: "none", focused: "none" }, `${scope} fine option pointer-events`);
      }
      for (const number of numbers) {
        assert.deepEqual([number.width, number.height], [48, 48], `${scope} target ${number.value}`);
        // The two rings overlap. Test the portion of a number's circle that
        // belongs to its nearest centre, including overlap on either ring.
        const topSingleRing = (format === "12h" && number.value === 12) || (unit === "minute" && number.value === 0);
        const samples = topSingleRing ? [...circleOffsets, ...squareCorner] : circleOffsets;
        let edgePoints = 0;
        for (const [dx, dy] of samples) {
          const x = number.x + dx;
          const y = number.y + dy;
          if (numbers.some(other => other !== number
            && Math.abs(x - other.x) <= other.width / 2 && Math.abs(y - other.y) <= other.height / 2
            && Math.hypot(x - other.x, y - other.y) <= Math.hypot(dx, dy) + 1)) continue;
          if (dx || dy) edgePoints++;
          await mount(page, settings);
          await page.touchscreen.tap(x, y);
          const value = await selected(page, unit);
          if (value === number.value) passed++;
          else failures.push(`${scope} ${number.value} at (${dx}, ${dy}) selected ${value}`);
        }
        assert(edgePoints > 0, `${scope} number ${number.value} has no near-edge measurements`);
      }
    }
    // The unlabeled face and drag release still support single-minute precision.
    const minute = { api, format: "24h", unit: "minute" } as const;
    await mount(page, minute);
    const bounds = await face(page).boundingBox();
    assert(bounds);
    const point = (angle: number, radius: number) => ({
      x: bounds.x + bounds.width / 2 + Math.sin(angle * Math.PI / 180) * radius,
      y: bounds.y + bounds.height / 2 - Math.cos(angle * Math.PI / 180) * radius,
    });
    const between = point(12, 65);
    await page.touchscreen.tap(between.x, between.y);
    const unlabeled = await selected(page, "minute");
    // At this edge the tap target says 00, while the angle reads 02.
    // Keep the label through small pointer movement, then follow the angle.
    const start = point(12, 101);
    const withinSlop = point(12, 98);
    const pastSlop = point(12, 95);
    const end = point(96, 101);
    await page.mouse.move(start.x, start.y);
    await page.mouse.down();
    const preview = await selected(page, "minute");
    await page.mouse.move(withinSlop.x, withinSlop.y);
    const beforeDrag = await selected(page, "minute");
    await page.mouse.move(pastSlop.x, pastSlop.y);
    const duringDrag = await selected(page, "minute");
    await page.mouse.move(end.x, end.y);
    await page.mouse.up();
    const released = await selected(page, "minute");
    const scope = `${engine} ${api}`;
    if (unlabeled !== 2) gestures.push(`${scope} unlabeled face selected ${unlabeled} instead of 2`);
    const values = [preview, beforeDrag, duringDrag, released].join(" → ");
    const expected = "0 → 0 → 2 → 16";
    if (values !== expected) gestures.push(`${scope} edge-start drag: ${values}, expected ${expected}`);
  }

  if (failures.length || gestures.length) {
    const lines: string[] = [];
    for (const api of ["factory", "element"]) {
      const scope = failures.filter(failure => failure.startsWith(`${engine} ${api} `));
      for (const mode of ["12h hour", "24h hour", "24h minute"]) {
        const example = scope.find(failure => failure.includes(` ${mode} `));
        if (example) {
          console.error(example);
          lines.push(example);
        }
      }
      const summary = `${engine} ${api}: ${scope.length} incorrect taps`;
      console.error(summary);
      lines.push(summary);
    }
    for (const gesture of gestures) {
      console.error(gesture);
      lines.push(gesture);
    }
    const footer = `${passed}/${passed + failures.length} dial taps passed.`;
    console.error(footer);
    lines.push(footer);
    throw new Error(lines.join("\n"));
  } else {
    console.log(`Time picker dial targets passed (${passed} taps and 2 edge-start drags).`);
  }
});
