/** Measure the painted period group separately from its AM/PM target boxes. */
import assert from "node:assert/strict";
import { resolve } from "node:path";
import * as sass from "sass";
import type createTimePicker from "../src/components/timepicker";
import { baseStyles } from "../scripts/style-manifest";
import { engines, test, type Page } from "./fixtures";

const compile = (...entries: string[]) => sass.compileString(entries.map(name => `@use "${name}";`).join("\n"), {
  loadPaths: [resolve("src/styles")], style: "compressed", logger: sass.Logger.silent,
}).css;
let sheets: Record<string, string>;
let base: string;
const entry = resolve("timepicker-dialog-targets-entry.ts");
let code: string;

type Surface = "factory" | "element";
type Fixture = {
  type: "dial" | "input" | "scroll";
  orientation: "vertical" | "horizontal";
  showSeconds?: boolean;
  title?: string;
  width: number;
  viewportHeight?: number;
  expectedHeight?: number;
  expectedFieldTop?: number;
  variant?: "expressive" | "baseline";
};
const fixtures: Fixture[] = [
  // The baseline dial keeps its fixed heights on the labelled baseline variant.
  { type: "dial", orientation: "vertical", width: 900, variant: "baseline", expectedHeight: 482, expectedFieldTop: 0 },
  { type: "input", orientation: "vertical", width: 900, expectedHeight: 202, expectedFieldTop: 0 },
  { type: "dial", orientation: "vertical", width: 900, variant: "baseline", title: "Select time", expectedHeight: 520, expectedFieldTop: 56 },
  { type: "input", orientation: "vertical", width: 900, title: "Select time", expectedHeight: 258, expectedFieldTop: 56 },
  { type: "dial", orientation: "horizontal", width: 900, variant: "baseline" },
  { type: "input", orientation: "horizontal", width: 900 },
  // The expressive dial (default), vertical and horizontal, and at compact widths with seconds.
  { type: "dial", orientation: "vertical", width: 900 },
  { type: "dial", orientation: "horizontal", width: 900 },
  { type: "dial", orientation: "vertical", width: 360, showSeconds: true },
  { type: "dial", orientation: "vertical", width: 320, showSeconds: true },
  { type: "input", orientation: "vertical", width: 360, showSeconds: true },
  { type: "input", orientation: "vertical", width: 320, showSeconds: true },
  { type: "scroll", orientation: "vertical", width: 360 },
];

async function mount(page: Page, surface: Surface, fixture: Fixture, dir: "ltr" | "rtl") {
  await page.setViewportSize({ width: fixture.width, height: fixture.viewportHeight ?? 800 });
  await page.setContent(`<!doctype html><html dir="${dir}" data-theme="baseline"><body></body></html>`);
  await page.addStyleTag({ content: surface === "factory" ? base + Object.values(sheets).join("") : base });
  await page.addScriptTag({ content: code });
  await page.evaluate(({ surface, fixture }) => {
    const { type, orientation, showSeconds, title, variant } = fixture;
    if (surface === "factory") {
      const create = (window as unknown as { createTimePicker: typeof createTimePicker }).createTimePicker;
      const picker = create({ format: "12h", value: "07:00", type, orientation, showSeconds, ...(variant ? { variant } : {}), ...(title ? { title } : {}) });
      document.body.append(picker.element);
      picker.open();
    } else {
      const picker = document.createElement("m-timepicker") as HTMLElement & { show(): void };
      for (const [key, value] of Object.entries({ format: "12h", value: "07:00", type, orientation })) {
        picker.setAttribute(key, value);
      }
      if (variant) picker.setAttribute("variant", variant);
      if (showSeconds) picker.setAttribute("show-seconds", "");
      if (title) picker.setAttribute("label", title);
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

// 2/255 per channel. Firefox antialiases this dialog corner: the same pixel
// came back [171,166,172] and [171,167,172]. A visible red probe is far outside 2.
const CORNER_CHANNEL_TOLERANCE = 2;

async function checkDialogOverflow(page: Page, scenario: "compact landscape" | "short landscape" | "rounded corner") {
  const horizontal = scenario !== "rounded corner";
  const group = await mount(page, "factory", {
    type: "dial",
    orientation: horizontal ? "horizontal" : "vertical",
    width: scenario === "compact landscape" ? 360 : 900,
    viewportHeight: scenario === "short landscape" ? 440 : 800,
    title: scenario === "short landscape" ? "A long heading for this scheduling window. ".repeat(24) : "Select time",
    variant: "baseline",
  }, "ltr");
  const dialog = group.locator("xpath=ancestor::dialog");
  if (scenario === "rounded corner") {
    const box = (await dialog.boundingBox())!;
    const clip = { x: Math.ceil(box.x) + 1, y: Math.ceil(box.y) + 1, width: 1, height: 1 };
    const pixel = async () => {
      const screenshot = await page.screenshot({ clip });
      return page.evaluate(async data => {
        const image = new Image();
        image.src = `data:image/png;base64,${data}`;
        await image.decode();
        const canvas = document.createElement("canvas");
        canvas.width = canvas.height = 1;
        const context = canvas.getContext("2d")!;
        context.drawImage(image, 0, 0);
        return Array.from(context.getImageData(0, 0, 1, 1).data);
      }, screenshot.toString("base64"));
    };
    const before = await pixel();
    await dialog.evaluate(element => {
      const probe = document.createElement("span");
      probe.style.cssText = "position:absolute;inset:0 auto auto 0;width:10px;height:10px;background:red";
      element.append(probe);
    });
    const after = await pixel();
    const clipped = after.length === before.length && after.every((channel, index) =>
      Math.abs(channel - before[index]!) <= CORNER_CHANNEL_TOLERANCE);
    assert(clipped, `dialog content must be clipped at the rounded corner: [${after}] vs [${before}]`);
    return;
  }
  const geometry = await dialog.evaluate(element => {
    const content = element.querySelector<HTMLElement>(".mtrl-time-picker__content")!;
    const footer = element.querySelector(".mtrl-time-picker__confirm")!.getBoundingClientRect();
    const box = element.getBoundingClientRect();
    content.scrollTop = content.scrollHeight;
    return { footerBottom: footer.bottom - box.top, dialogHeight: box.height, scrollTop: content.scrollTop };
  });
  if (scenario === "short landscape") {
    assert(geometry.scrollTop > 0, "wrapped landscape content must retain its scroll range");
  }
  assert(Math.abs(geometry.footerBottom - 496) <= 0.5 && geometry.footerBottom <= geometry.dialogHeight,
    `OK must stay 496 px from the dialog top, inside the dialog (got ${geometry.footerBottom.toFixed(2)} px)`);
}

// The script ran in all three engines.
engines("chromium", "firefox", "webkit");
test.use({ plainChromium: true });

test.beforeAll(async () => {
  sheets = {
    ripple: compile("utilities/ripple"),
    progress: compile("components/progress"),
    button: compile("components/button"),
    "icon-button": compile("components/icon-button"),
    timepicker: compile("components/timepicker"),
  };
  base = compile(...baseStyles);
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
  code = await bundle.outputs[0]!.text();
});

test("timepicker dialog AM/PM targets", async ({ launchBrowser, browserName: engine }) => {
  const failures: string[] = [];
  let minWidth = Infinity;
  let minHeight = Infinity;
  let passed = 0;
  const browser = await launchBrowser();
  try {
    for (const scenario of ["compact landscape", "short landscape", "rounded corner"] as const) {
      const page = await browser.newPage({ reducedMotion: "reduce" });
      try {
        await checkDialogOverflow(page, scenario);
        passed++;
        console.log(`${engine} ${scenario}: dialog clipping and layout passed`);
      } catch (error) {
        failures.push(`${engine} ${scenario}: ${(error as Error).message}`);
      } finally {
        await page.close();
      }
    }
    for (const surface of ["factory", "element"] as const) {
      // A fresh document gets its own custom element registry.
      for (const fixture of fixtures) {
        for (const dir of ["ltr", "rtl"] as const) {
          const page = await browser.newPage({ reducedMotion: "reduce" });
          const label = `${engine} ${surface} ${fixture.type}/${fixture.orientation} ${fixture.width}px ${dir}${fixture.title ? " titled" : ""}${fixture.showSeconds ? " with seconds" : ""}`;
          try {
            const group = await mount(page, surface, fixture, dir);
            const { painted, targets, topDelta, dialogHeight, fieldTop } = await group.evaluate(element => {
              const dialog = element.closest("dialog")!;
              const dialogRect = dialog.getBoundingClientRect();
              const bounds = element.getBoundingClientRect();
              const hours = dialog.querySelector(".mtrl-time-picker__hours");
              const hoursRect = hours?.getBoundingClientRect() ?? null;
              const topDelta = hoursRect ? bounds.top - hoursRect.top : null;
              const dialogHeight = dialogRect.height;
              const fieldTop = hoursRect ? hoursRect.top - dialogRect.top : null;
              const outline = getComputedStyle(element, "::before");
              const painted = outline.content === '""'
                ? { width: parseFloat(outline.width), height: parseFloat(outline.height) }
                : { width: bounds.width, height: bounds.height };
              const targets = [...element.querySelectorAll("[role=radio]")].map(option => {
                const rect = option.getBoundingClientRect();
                let area = getComputedStyle(option, "::before");
                // The expressive dial's period options carry their hit extension on ::after.
                if (area.content !== '""') {
                  const after = getComputedStyle(option, "::after");
                  if (after.content === '""') area = after;
                }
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
                  if (area.position === "fixed") {
                    left += (rect.width - width) / 2;
                    top = rect.bottom - height;
                  } else {
                    const blockStart = area.top === "auto"
                      ? paddingHeight - parseFloat(area.bottom) - height : parseFloat(area.top);
                    left += borderLeft + parseFloat(area.left) + translate.m41;
                    top += borderTop + blockStart + translate.m42;
                  }
                  right = left + width;
                  bottom = top + height;
                }
                const middleX = left + width / 2;
                const middleY = top + height / 2;
                const root = option.getRootNode() as Document | ShadowRoot;
                const hits = [[left + 1, middleY], [right - 1, middleY], [middleX, top + 1], [middleX, bottom - 1]]
                  .every(([x, y]) => option.contains(root.elementFromPoint(x!, y!)));
                return { width, height, hits, left, right, top, bottom };
              });
              return { painted, targets, topDelta, dialogHeight, fieldTop };
            });
            if (engine === "chromium" && surface === "factory" && dir === "ltr") {
              const align = topDelta === null ? "" : `, topDelta ${topDelta.toFixed(1)} px`;
              const geom = fixture.expectedHeight === undefined ? "" : `, dialog ${dialogHeight.toFixed(1)} px, fieldTop ${fieldTop?.toFixed(1)} px`;
              console.log(`${label}: paint ${painted.width}×${painted.height} px, targets ${targets.map(target => `${target.width}×${target.height}`).join(" and ")} px${align}${geom}`);
            }
            if (fixture.expectedHeight !== undefined) {
              assert(Math.abs(dialogHeight - fixture.expectedHeight) <= 0.5,
                `dialog height must stay ${fixture.expectedHeight} px (got ${dialogHeight.toFixed(2)} px)`);
            }
            if (fixture.expectedFieldTop !== undefined) {
              assert(fieldTop !== null && Math.abs(fieldTop - fixture.expectedFieldTop) <= 0.5,
                `hour field top must stay ${fixture.expectedFieldTop} px (got ${fieldTop?.toFixed(2)} px)`);
            }
            if (fixture.type !== "scroll" && fixture.orientation === "vertical") {
              assert(topDelta !== null && Math.abs(topDelta) <= 0.5,
                `AM/PM top must align with the hour field within 0.5 px (got ${topDelta?.toFixed(2)} px)`);
              assert(targets.length === 2 && targets[0]!.bottom <= targets[1]!.top + 0.5,
                "AM and PM hit areas must stay separate");
            }
            if (fixture.type !== "scroll") {
              const expressiveDial = fixture.type === "dial" && fixture.variant !== "baseline";
              const expected = expressiveDial
                ? fixture.orientation === "horizontal"
                  ? { width: 216, height: 40 }
                  : { width: fixture.showSeconds && fixture.width < 488 ? 44 : 56, height: 120 }
                : {
                    width: fixture.orientation === "horizontal" ? 216 : fixture.showSeconds ? 44 : 52,
                    height: fixture.type === "input" ? 72 : fixture.orientation === "vertical" ? 80 : 38,
                  };
              assert.deepEqual(painted, expected, "outlined period paint size");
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
  for (const failure of failures) console.error(failure);
  if (failures.length) {
    console.error(`${passed}/${passed + failures.length} dialog AM/PM target cases passed.`);
    throw new Error(`${passed}/${passed + failures.length} dialog AM/PM target cases passed.`);
  } else {
    console.log(`${passed}/${passed} dialog AM/PM target cases passed (minimum ${minWidth}×${minHeight} px).`);
  }
});

test("timepicker dialog keeps its layout below 600px", async ({ launchBrowser, browserName: engine }) => {
  const browser = await launchBrowser();
  try {
    for (const [width, expectedWidth] of [[480, 328], [320, 288], [280, 280]] as const) {
      const page = await browser.newPage({ reducedMotion: "reduce" });
      try {
        const group = await mount(page, "factory", { type: "input", orientation: "vertical", width, viewportHeight: 800 }, "ltr");
        const dialog = group.locator("xpath=ancestor::dialog");
        const geometry = await dialog.evaluate(element => {
          const style = getComputedStyle(element);
          const rect = element.getBoundingClientRect();
          return {
            width: rect.width,
            left: rect.left,
            right: window.innerWidth - rect.right,
            radius: style.borderRadius,
            minWidth: style.minWidth,
          };
        });
        assert.ok(geometry.width <= 328.5 && geometry.width >= 279.5,
          `${engine} ${width}px: dialog keeps the M3 width (got ${geometry.width.toFixed(1)} px)`);
        assert.ok(Math.abs(geometry.width - expectedWidth) <= 1.5,
          `${engine} ${width}px: dialog width ${geometry.width.toFixed(1)} px, expected ${expectedWidth} px`);
        if (width > expectedWidth) {
          assert.ok(geometry.width < width - 1,
            `${engine} ${width}px: dialog is not full width (got ${geometry.width.toFixed(1)} of ${width} px)`);
          assert.ok(geometry.left > 1 && Math.abs(geometry.left - geometry.right) <= 1,
            `${engine} ${width}px: dialog stays centered (left ${geometry.left.toFixed(1)}, right ${geometry.right.toFixed(1)})`);
        }
        assert.equal(geometry.radius, "28px", `${engine} ${width}px: dialog keeps the extra-large corner`);
        assert.equal(geometry.minWidth, "280px", `${engine} ${width}px: 280px minimum width stays`);
      } finally {
        await page.close();
      }
    }
  } finally {
    await browser.close();
  }
});
