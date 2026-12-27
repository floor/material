/** Measure the reserved AM/PM and mode targets in a compact inline time picker. */
import assert from "node:assert/strict";
import { resolve } from "node:path";
import * as sass from "sass";
import { renderElement } from "../src/ssr/index";
import { registerStyles } from "../src/elements/index";
import type createTimePicker from "../src/components/timepicker";
import { preupgradeSheet } from "../src/elements/styles";
import { baseStyles } from "../scripts/style-manifest";
import { engines, expect, test, type Page } from "./fixtures";

const compile = (...entries: string[]) => sass.compileString(entries.map(name => `@use "${name}";`).join("\n"), {
  loadPaths: [resolve("src/styles")], style: "compressed", logger: sass.Logger.silent,
}).css;
let sheets: Record<string, string>;
let base: string;
let beforeUpgrade: ReturnType<typeof preupgradeSheet>;
const entry = resolve("timepicker-inline-targets-entry.ts");
let code: string;


type Surface = "factory" | "element" | "server";
type Mode = "scroll" | "input";
type Direction = "ltr" | "rtl";

async function mount(page: Page, surface: Surface, mode: Mode, dir: Direction, format: "12h" | "24h" = "12h", seconds = false) {
  const value = seconds ? "07:00:15" : "07:00";
  const attrs = { format, value, type: mode, inline: "", ...(seconds ? { "show-seconds": "" } : {}) };
  const markup = surface === "server" ? renderElement("m-timepicker", attrs) : "";
  await page.setContent(`<!doctype html><html dir="${dir}" data-theme="baseline"><body><main style="width: 320px; margin: 24px auto">${markup}</main></body></html>`);
  await page.addStyleTag({ content: surface === "factory" ? base + Object.values(sheets).join("") : base });
  if (surface === "server") {
    assert(await page.locator("m-timepicker").evaluate(host => !!host.shadowRoot), "SSR shadow root before upgrade");
    return;
  }
  await page.addScriptTag({ content: code });
  await page.evaluate(({ surface, attrs, seconds }) => {
    const host = document.querySelector("main")!;
    if (surface === "factory") {
      const create = (window as unknown as { createTimePicker: typeof createTimePicker }).createTimePicker;
      host.append(create({ format: attrs.format, value: attrs.value, type: attrs.type, inline: true, showSeconds: seconds }).element);
    } else {
      const picker = document.createElement("m-timepicker");
      for (const [key, value] of Object.entries(attrs)) picker.setAttribute(key, value);
      host.append(picker);
    }
  }, { surface, attrs, seconds });
}

const reservationCases = (["12h", "24h"] as const).flatMap(format =>
  (["scroll", "input"] as const).flatMap(mode =>
    ([
      { name: "labelled", attribute: 'label="Alarm"', headline: 24 },
      { name: "no label", attribute: "", headline: 0 },
      { name: "empty label", attribute: 'label=""', headline: 0 },
    ] as const).map(({ name, attribute, headline }) => ({
      name: `${format} ${mode} ${name}`,
      markup: `<m-timepicker inline format="${format}" type="${mode}" value="07:00" ${attribute}></m-timepicker>`,
      height: 136 + headline,
    })),
  ),
);
reservationCases.push({
  name: "closed dialog",
  markup: '<m-timepicker label="Alarm" type="scroll" value="07:00"></m-timepicker>',
  height: 0,
});

async function reservedHeight(page: Page) {
  return page.evaluate(() => {
    const start = document.querySelector("main")!.getBoundingClientRect().top;
    const following = document.querySelector("#following")!.getBoundingClientRect().top;
    return following - start;
  });
}

const labelCases = ["Alarm", "CollaborativeScheduling CollaborativeScheduling", "CollaborativeScheduling CollaborativeScheduling CollaborativeScheduling"];

async function checkLabelUpgrade(page: Page, format: "12h" | "24h", dir: Direction, label: string) {
  await page.setContent(`<!doctype html><html dir="${dir}" data-theme="baseline"><body><main style="width:240px;margin:36px auto 0"><m-timepicker inline format="${format}" type="scroll" value="07:00" label="${label}"></m-timepicker><div id="following">Following content</div></main></body></html>`);
  await page.addStyleTag({ content: base + beforeUpgrade });
  await page.evaluate(() => document.fonts.ready);
  const before = await reservedHeight(page);
  const first = await page.evaluate(script => {
    const following = document.querySelector("#following")!;
    const stage = document.querySelector("main")!;
    const entry = document.createElement("script");
    entry.textContent = script;
    document.head.append(entry);
    // Sample the frame in the same evaluation that defines the element.
    return new Promise<number>(resolve => requestAnimationFrame(() => {
      resolve(following.getBoundingClientRect().top - stage.getBoundingClientRect().top);
    }));
  }, code);
  await page.locator("m-timepicker:defined").waitFor({ state: "attached" });
  await page.evaluate(async () => {
    for (const animation of document.getAnimations()) {
      if (animation.effect?.getComputedTiming().endTime !== Infinity) await animation.finished;
    }
  });
  const after = await reservedHeight(page);
  const lines = await page.locator("m-timepicker .mtrl-time-picker__title").evaluate(title => {
    const style = getComputedStyle(title);
    return Math.round((title.getBoundingClientRect().height - parseFloat(style.paddingBottom)) / parseFloat(style.lineHeight));
  });
  return { before, first, after, lines };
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
  registerStyles(sheets);
  base = compile(...baseStyles);
  beforeUpgrade = preupgradeSheet(compile("elements/timepicker"));
  const bundle = await Bun.build({
    entrypoints: [entry],
    target: "browser",
    format: "iife",
    plugins: [{ name: "timepicker-inline-targets", setup(build) {
      build.onResolve({ filter: /timepicker-inline-targets-entry\.ts$/ }, () => ({ path: entry }));
      build.onLoad({ filter: /timepicker-inline-targets-entry\.ts$/ }, () => ({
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

test("timepicker inline targets", async ({ launchBrowser, browserName: engine }) => {
  const failures: string[] = [];
  const reservationFailures: string[] = [];
  let passed = 0;
  let reservationsPassed = 0;
  const browser = await launchBrowser();
  // Give the 320px picker exactly 4px of viewport space on each side so we
  // can hit-test the entire target beyond the visible column.
  const compactViewport = { width: 328, height: 640 };
  try {
    for (const surface of ["factory", "element", "server"] as const) {
      for (const mode of ["scroll", "input"] as const) {
        for (const dir of ["ltr", "rtl"] as const) {
          const page = await browser.newPage({ viewport: compactViewport, reducedMotion: "reduce" });
          const label = `${engine} ${surface} ${mode} ${dir}`;
          try {
            await mount(page, surface, mode, dir, "12h", true);
            const buttons = page.getByRole("radiogroup", { name: "AM or PM" }).getByRole("radio")
              .or(page.getByRole("button", { name: mode === "scroll" ? "Toggle input picker" : "Toggle scroll picker" }));
            await buttons.first().waitFor();
            const targets = await buttons.evaluateAll(options => options.map(option => {
              const { width, height, left, top } = option.getBoundingClientRect();
              const x = left + width / 2;
              const y = top + height / 2;
              const root = option.getRootNode() as Document | ShadowRoot;
              // Sample a pixel inside the target edges so engines that round
              // coordinates do not sample the neighbouring box at the seam.
              const offsets = Array.from({ length: 48 }, (_, index) => 46 * index / 47 - 23);
              const hitsAt = (x: number, y: number) => option.contains(root.elementFromPoint(x, y));
              const hitWidth = offsets.filter(offset => hitsAt(x + offset, y)).length;
              const hitHeight = offsets.filter(offset => hitsAt(x, y + offset)).length;
              return { name: option.textContent?.trim() || option.getAttribute("aria-label"), width, height, top, hitWidth, hitHeight };
            }));
            assert.equal(targets.length, 3);
            // md.comp.time-pickers.inline.period-selector.width = 40dp: the
            // period option is visually 40x40dp; its ::after box keeps the
            // 48dp hit target. The mode toggle uses the same visible and hit sizes.
            assert(targets.every(({ width, height, hitWidth, hitHeight }) =>
              width >= 40 && height >= 40 && hitWidth === 48 && hitHeight === 48), JSON.stringify(targets));
            const geometry = await buttons.evaluateAll(([am, pm, toggle]) => {
              const first = am!.getBoundingClientRect();
              const second = pm!.getBoundingClientRect();
              const last = toggle!.getBoundingClientRect();
              const paint = getComputedStyle(toggle!, "::before");
              const hitBox = getComputedStyle(toggle!, "::after");
              const inlineReach = (parseFloat(hitBox.width) - last.width) / 2;
              const hitTop = last.top - (parseFloat(hitBox.height) - last.height) / 2;
              const root = toggle!.getRootNode() as Document | ShadowRoot;
              const row = toggle!.closest(".mtrl-time-picker__input-container")!;
              const rowBox = row.getBoundingClientRect();
              const host = document.querySelector("main")!.getBoundingClientRect();
              const field = row.querySelector(".mtrl-time-picker__seconds")!.getBoundingClientRect();
              const fields = row.querySelector(".mtrl-time-picker__selectors")!.getBoundingClientRect();
              const rtl = getComputedStyle(row).direction === "rtl";
              const midX = (rect: DOMRect) => rect.left + rect.width / 2;
              const toggleX = (last.left + parseFloat(paint.left) + last.right - parseFloat(paint.right)) / 2;
              const hit = (element: Element, y: number) => element.contains(root.elementFromPoint(midX(second), y));
              return {
                firstGap: second.top - first.bottom,
                toggleGap: last.top + parseFloat(paint.top) - second.bottom,
                periodOffset: midX(first) - midX(second),
                toggleOffset: toggleX - midX(second),
                topOffset: first.top - field.top,
                bottomOffset: last.bottom - parseFloat(paint.bottom) - field.bottom,
                fieldHeight: field.height,
                fieldsGap: rtl ? fields.left - first.right : first.left - fields.right,
                trailingInset: rtl ? first.left - host.left : host.right - first.right,
                targetReach: inlineReach + (rtl ? rowBox.left - last.left : last.right - rowBox.right),
                secondsFit: field.left >= fields.left && field.right <= fields.right,
                horizontalScroll: document.documentElement.scrollWidth - document.documentElement.clientWidth,
                seam: hit(pm!, hitTop - 1) && hit(toggle!, hitTop + 1),
              };
            });
            assert.deepEqual(geometry, {
              firstGap: 8, toggleGap: 8, periodOffset: 0, toggleOffset: 0,
              topOffset: 0, bottomOffset: 0, fieldHeight: 136, fieldsGap: 8, trailingInset: 0,
              targetReach: 4, secondsFit: true, horizontalScroll: 0, seam: true,
            });
            passed++;
          } catch (error) {
            failures.push(`${label}: ${(error as Error).message}`);
          } finally {
            await page.close();
          }
        }
      }
    }
    for (const surface of ["factory", "element", "server"] as const) {
      for (const mode of ["scroll", "input"] as const) {
        for (const dir of ["ltr", "rtl"] as const) {
          const page = await browser.newPage({ viewport: compactViewport, reducedMotion: "reduce" });
          const label = `${engine} ${surface} ${mode} ${dir} 24h with seconds at 320 px`;
          try {
            await mount(page, surface, mode, dir, "24h", true);
            const toggle = page.getByRole("button", { name: mode === "scroll" ? "Toggle input picker" : "Toggle scroll picker" });
            assert.equal(await page.getByRole("radiogroup", { name: "AM or PM" }).count(), 0);
            const layout = await toggle.evaluate(button => {
              const root = button.getRootNode() as Document | ShadowRoot;
              const target = button.getBoundingClientRect();
              const field = root.querySelector(".mtrl-time-picker__seconds")!.getBoundingClientRect();
              const container = button.closest(".mtrl-time-picker__input-container")!;
              const row = container.getBoundingClientRect();
              const fields = container.querySelector(".mtrl-time-picker__selectors")!.getBoundingClientRect();
              const host = document.querySelector("main")!.getBoundingClientRect();
              const paint = getComputedStyle(button, "::before");
              const hitBox = getComputedStyle(button, "::after");
              const hitWidth = parseFloat(hitBox.width);
              const inlineReach = (hitWidth - target.width) / 2;
              const rtl = getComputedStyle(button).direction === "rtl";
              const visibleLeft = target.left + parseFloat(paint.left);
              const visibleRight = target.right - parseFloat(paint.right);
              const y = target.top + target.height / 2;
              const hit = (x: number) => button.contains(root.elementFromPoint(x, y));
              return {
                targetSize: [hitWidth, parseFloat(hitBox.height)],
                bottomOffset: target.bottom - parseFloat(paint.bottom) - field.bottom,
                fieldHeight: field.height,
                fieldsGap: rtl ? fields.left - visibleRight : visibleLeft - fields.right,
                trailingInset: rtl ? visibleLeft - host.left : host.right - visibleRight,
                targetReach: inlineReach + (rtl ? row.left - target.left : target.right - row.right),
                secondsFit: field.left >= fields.left && field.right <= fields.right,
                hitEdges: hit(target.left - inlineReach + 1) && hit(target.right + inlineReach - 1),
                horizontalScroll: document.documentElement.scrollWidth - document.documentElement.clientWidth,
              };
            });
            assert.deepEqual(layout, {
              targetSize: [48, 48], bottomOffset: 0, fieldHeight: 136, fieldsGap: 8, trailingInset: 0,
              targetReach: 4, secondsFit: true, hitEdges: true, horizontalScroll: 0,
            });
            passed++;
          } catch (error) {
            failures.push(`${label}: ${(error as Error).message}`);
          } finally {
            await page.close();
          }
        }
      }
    }
    for (const format of ["12h", "24h"] as const) {
      for (const dir of ["ltr", "rtl"] as const) {
        for (const [index, label] of labelCases.entries()) {
          const page = await browser.newPage({ viewport: { width: 360, height: 640 } });
          const name = `${engine} ${format} ${dir} ${index + 1} line(s) at 240 px`;
          try {
            const { before, first, after, lines } = await checkLabelUpgrade(page, format, dir, label);
            const row = `${name}: ${before.toFixed(2)} → ${first.toFixed(2)} → ${after.toFixed(2)} px (first Δ ${(first - before).toFixed(2)}, settled Δ ${(after - before).toFixed(2)})`;
            assert.equal(lines, index + 1, `${row}; label occupied ${lines} line(s)`);
            assert(Math.abs(first - before) <= 0.5 && Math.abs(after - before) <= 0.5, row);
            console.log(row);
            reservationsPassed++;
          } catch (error) {
            reservationFailures.push(`${name}: ${(error as Error).message}`);
          } finally {
            await page.close();
          }
        }
      }
    }
    for (const { name, markup, height } of reservationCases) {
      const page = await browser.newPage({ viewport: { width: 360, height: 640 }, reducedMotion: "reduce" });
      try {
        await page.setContent(`<!doctype html><html dir="ltr" data-theme="baseline"><body><main style="width: 320px; margin: auto">${markup}<div id="following">Following content</div></main></body></html>`);
        await page.addStyleTag({ content: base + beforeUpgrade });
        const before = await reservedHeight(page);
        await page.addScriptTag({ content: code });
        await page.locator("m-timepicker:defined").waitFor({ state: "attached" });
        const after = await reservedHeight(page);
        const row = `${engine} ${name}: expected ${height} px, ${before.toFixed(2)} → ${after.toFixed(2)} px`;
        const matches = Math.abs(before - height) <= 0.5 && Math.abs(after - height) <= 0.5 && Math.abs(after - before) <= 0.5;
        if (matches) {
          console.log(row);
          reservationsPassed++;
        } else reservationFailures.push(row);
      } finally {
        await page.close();
      }
    }
  } finally {
    await browser.close();
  }
  for (const failure of failures) console.error(failure);
  console.log(`${passed}/${passed + failures.length} inline geometry and target cases passed.`);
  for (const failure of reservationFailures) console.error(failure);
  console.log(`${reservationsPassed}/${reservationsPassed + reservationFailures.length} pre-upgrade reservation cases passed.`);
  if (failures.length || reservationFailures.length) throw new Error(`${passed}/${passed + failures.length} inline geometry and target cases passed.\n${reservationsPassed}/${reservationsPassed + reservationFailures.length} pre-upgrade reservation cases passed.`);
});

test("timepicker inline focus rings and toggle layers", async ({ launchBrowser, browserName }) => {
  const browser = await launchBrowser();
  const page = await browser.newPage({ viewport: { width: 360, height: 190 }, deviceScaleFactor: 2, reducedMotion: "reduce" });
  try {
    for (const forcedColors of browserName === "chromium" ? ["none", "active"] as const : ["none"] as const) {
      await page.emulateMedia({ forcedColors });
      await mount(page, "factory", "scroll", "ltr");
      await page.keyboard.press("Tab");
      const pm = page.getByRole("radio", { name: "PM", exact: true });
      const toggle = page.locator(".mtrl-time-picker__toggle-type");
      const outlines = [];
      for (const button of [pm, toggle]) {
        await button.focus();
        outlines.push(await button.evaluate(element => {
          const { width, height } = element.getBoundingClientRect();
          const style = getComputedStyle(element);
          const thickness = parseFloat(style.outlineWidth);
          const offset = parseFloat(style.outlineOffset);
          return {
            focusVisible: element.matches(":focus-visible"),
            style: style.outlineStyle,
            color: style.outlineColor,
            thickness,
            offset,
            outer: [width + 2 * (thickness + offset), height + 2 * (thickness + offset)],
          };
        }));
      }
      const [period, mode] = outlines;
      assert.deepEqual(mode, period, forcedColors);
      assert.deepEqual(period, {
        focusVisible: true, style: "solid", color: period?.color, thickness: 3, offset: 2, outer: [50, 50],
      });

      await toggle.blur();
      await toggle.hover();
      await expect.poll(() => toggle.evaluate(button => getComputedStyle(button, "::before").opacity)).toBe("0.08");
      const layers = await toggle.evaluate(button => {
        const { width, height } = button.getBoundingClientRect();
        const hover = getComputedStyle(button, "::before");
        const ripple = button.querySelector(".mtrl-ripple")!;
        const box = ripple.getBoundingClientRect();
        return {
          hovered: button.matches(":hover"),
          hover: [width - parseFloat(hover.left) - parseFloat(hover.right), height - parseFloat(hover.top) - parseFloat(hover.bottom)],
          ripple: [box.width, box.height],
          radius: getComputedStyle(ripple).borderTopLeftRadius,
          clip: getComputedStyle(ripple).overflow,
        };
      });
      assert.deepEqual(layers, { hovered: true, hover: [40, 40], ripple: [40, 40], radius: "20px", clip: "hidden" });
      await page.mouse.down();
      const wave = await toggle.locator(".mtrl-ripple-wave.active").elementHandle({ timeout: 2000 });
      await page.mouse.up();
      assert.equal(await toggle.getAttribute("aria-label"), "Toggle scroll picker");
      assert(await wave.evaluate(node => node.isConnected), "the pressed ripple survives the mode switch");
    }
  } finally {
    await browser.close();
  }
});
