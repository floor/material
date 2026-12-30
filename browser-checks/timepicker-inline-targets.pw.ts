/** Measure the reserved AM/PM and mode targets in a compact inline time picker. */
import assert from "node:assert/strict";
import { resolve } from "node:path";
import * as sass from "sass";
import { renderElement } from "../src/ssr/index";
import { registerStyles } from "../src/elements/index";
import type createTimePicker from "../src/components/timepicker";
import type { TimepickerElement } from "../src/elements/timepicker";
import { preupgradeSheet } from "../src/elements/styles";
import { baseStyles } from "../scripts/style-manifest";
import { engines, expect, test, type Page } from "./fixtures";

const compile = (...entries: string[]) => sass.compileString(entries.map(name => `@use "${name}";`).join("\n"), {
  loadPaths: [resolve("src/styles")], style: "compressed", logger: sass.Logger.silent,
}).css;
let sheets: Record<string, string>;
let elementSheets: Record<string, string>;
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
  elementSheets = { ...sheets, "scroll-field": compile("components/scroll-field") };
  registerStyles(elementSheets);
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
        import { createScrollField } from "./src/components/scroll-field";
        import { defineScrollField, defineTimepicker, registerStyles } from "./src/elements";
        import { setPrefix } from "./src/core/config";
        registerStyles(${JSON.stringify(elementSheets)});
        const stylePrefix = document.documentElement.dataset.stylePrefix;
        if (stylePrefix) setPrefix(stylePrefix);
        defineTimepicker();
        window.defineScrollField = defineScrollField;
        window.createFixtureScrollField = createScrollField;
        window.createTimePicker = createTimePicker;
      `,
        loader: "ts",
      }));
    } }],
  });
  assert(bundle.success, String(bundle.logs));
  code = await bundle.outputs[0]!.text();
});

test("inline time commits reach listeners and the form before input returns", async ({ launchBrowser }) => {
  const browser = await launchBrowser();
  try {
    const page = await browser.newPage({ reducedMotion: "reduce" });
    await page.setContent('<!doctype html><form></form>');
    await page.addScriptTag({ content: code });
    const observed = await page.evaluate(() => {
      const form = document.querySelector("form")!;
      const submitted = () => new FormData(form).get("appointment");
      const choosePM = (root: ParentNode) =>
        root.querySelector<HTMLElement>(".mtrl-time-picker__period-pm")!.click();
      type Payload = { value: string; draftValue?: string };
      // Snapshot synchronously. A read after click() would miss a late commit.
      const snapshot = (type: string, data: Payload, getter: string | undefined) => ({
        type, value: data.value, draft: data.draftValue ?? null, getter, submitted: submitted(),
      });
      type Row = ReturnType<typeof snapshot>;
      const callbacks: Row[] = [];
      const listeners: Row[] = [];
      const element: Row[] = [];
      const create = (window as unknown as { createTimePicker: typeof createTimePicker }).createTimePicker;
      const picker = create({
        inline: true, type: "input", format: "12h", name: "appointment", value: "09:30",
        onInput: data => { callbacks.push(snapshot("input", data, picker.getValue())); },
        onChange: data => { callbacks.push(snapshot("change", data, picker.getValue())); },
      });
      picker.on("input", data => { listeners.push(snapshot("input", data, picker.getValue())); });
      picker.on("change", data => { listeners.push(snapshot("change", data, picker.getValue())); });
      form.append(picker.element);
      choosePM(picker.dialogElement);
      picker.destroy();

      const host = document.createElement("m-timepicker") as TimepickerElement;
      host.setAttribute("inline", "");
      host.setAttribute("type", "input");
      host.setAttribute("format", "12h");
      host.setAttribute("name", "appointment");
      host.setAttribute("value", "09:30");
      form.replaceChildren(host);
      // Start empty with a deterministic 09:30 on the face.
      host.value = "";
      const empty = [host.value, submitted()];
      for (const type of ["input", "change"]) {
        host.addEventListener(type, event => {
          element.push(snapshot(type, (event as CustomEvent<Payload>).detail, host.value));
        });
      }
      choosePM(host.shadowRoot!);
      return { empty, callbacks, listeners, element };
    });
    const commit = { value: "21:30", getter: "21:30", submitted: "21:30" };
    const events = [{ type: "input", draft: "21:30", ...commit }, { type: "change", draft: null, ...commit }];
    expect(observed).toEqual({ empty: ["", ""], callbacks: events, listeners: events, element: events });
  } finally {
    await browser.close();
  }
});

for (const clear of ["change", "input", "script", "fresh"] as const) {
  test(`empty time picker dialog opens on the current time (${clear})`, async ({ launchBrowser }) => {
    const browser = await launchBrowser();
    try {
      const page = await browser.newPage({ timezoneId: "UTC", reducedMotion: "reduce" });
      await page.clock.setFixedTime(new Date("2026-12-27T14:07:18Z"));
      await page.setContent('<!doctype html><form></form>');
      await page.addScriptTag({ content: code });
      const result = await page.evaluate(source => {
        const form = document.querySelector("form")!;
        const host = document.createElement("m-timepicker");
        host.setAttribute("name", "appointment");
        host.setAttribute("required", "");
        host.setAttribute("type", "input");
        if (source !== "fresh") host.setAttribute("value", "09:30");
        form.append(host);
        const root = host.shadowRoot!;
        const click = (part: string) => root.querySelector<HTMLElement>(`.mtrl-time-picker__${part}`)!.click();
        const events: string[] = [];
        const snapshot = () => ({
          value: host.value, form: new FormData(form).get("appointment"), valid: form.checkValidity(), events: events.splice(0),
        });
        for (const name of ["input", "change", "confirm"]) {
          host.addEventListener(name, e => events.push(`${name}:${(e as CustomEvent<{ value: string }>).detail.value}`));
        }
        if (source === "change" || source === "input") {
          host.addEventListener(source, () => { host.value = ""; }, { once: true });
          host.show();
          click("period-pm");
          click(source === "change" ? "confirm" : "cancel");
        } else if (source === "script") host.value = "";
        const empty = snapshot();
        host.show();
        const field = (unit: string) => root.querySelector<HTMLInputElement>(`[data-type="${unit}"]`)!.value;
        const draft = { ...snapshot(), hour: field("hour"), minute: field("minute"),
          pm: root.querySelector(".mtrl-time-picker__period-pm")!.getAttribute("aria-checked") };
        click("confirm");
        const first = snapshot();
        host.show();
        click("confirm");
        return { empty, draft, first, unchanged: snapshot() };
      }, clear);
      const empty = { value: "", form: "", valid: false, events: [] };
      const filled = { value: "14:07", form: "14:07", valid: true };
      expect(result).toEqual({
        empty: { ...empty, events: clear === "change" ? ["input:09:30", "change:21:30", "confirm:"] : clear === "input" ? ["input:09:30"] : [] },
        draft: { ...empty, hour: "02", minute: "07", pm: "true" },
        first: { ...filled, events: ["change:14:07", "confirm:14:07"] },
        unchanged: { ...filled, events: ["confirm:14:07"] },
      });
    } finally {
      await browser.close();
    }
  });
}

test("empty time picker dialogs show and confirm a selectable draft", async ({ launchBrowser }) => {
  const browser = await launchBrowser();
  try {
    const page = await browser.newPage({ timezoneId: "UTC", reducedMotion: "reduce" });
    await page.clock.setFixedTime(new Date("2026-12-27T14:07:18Z"));
    await page.setContent('<!doctype html><form></form>');
    await page.addScriptTag({ content: code });
    const results = await page.evaluate(() => {
      const form = document.querySelector("form")!;
      const entries = [];
      for (const type of ["dial", "input", "scroll"]) {
        for (const [min, max, step, expected] of [
          ["15:03", "18:00", "900", "15:15"], ["08:00", "13:53", "900", "13:45"],
          ["08:00", "18:00", "900", "14:00"], ["08:00", "18:00", "15", "14:07:15"],
        ]) {
          const host = document.createElement("m-timepicker");
          for (const [name, value] of Object.entries({ name: "time", type, format: "24h", min, max, step })) host.setAttribute(name, value);
          form.append(host);
          for (const source of ["fresh", "cleared"]) {
            if (source === "cleared") {
              host.value = "09:30";
              host.value = "";
            }
            host.show();
            const root = host.shadowRoot!;
            const draft = Array.from(root.querySelectorAll<HTMLElement>("[data-type]"), field =>
              (field instanceof HTMLInputElement ? field.value : field.getAttribute("aria-valuenow") ?? field.textContent ?? "").padStart(2, "0"),
            ).join(":");
            const before = new FormData(form).get("time");
            root.querySelector<HTMLElement>(".mtrl-time-picker__confirm")!.click();
            entries.push({ type, source, expected, before, draft, value: host.value, form: new FormData(form).get("time") });
          }
          host.remove();
        }
      }
      return entries;
    });
    expect(results).toHaveLength(24);
    for (const { type, source, expected, ...actual } of results) {
      expect(actual, `${type} ${source} ${expected}`).toEqual({ before: "", draft: expected, value: expected, form: expected });
    }
  } finally {
    await browser.close();
  }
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
      const expectedOpacity = forcedColors === "active" ? "1" : "0.08";
      await expect.poll(
        () => toggle.evaluate(button => getComputedStyle(button, "::before").opacity),
        { message: `time picker toggle hover opacity with forced colours ${forcedColors}` },
      ).toBe(expectedOpacity);
      if (forcedColors === "active") {
        const highlight = await page.evaluate(() => {
          const sample = document.createElement("span");
          sample.style.color = "Highlight";
          sample.style.forcedColorAdjust = "none";
          document.body.append(sample);
          const color = getComputedStyle(sample).color;
          sample.remove();
          return color;
        });
        const border = await toggle.evaluate(button => {
          const hover = getComputedStyle(button, "::before");
          return [hover.borderTopWidth, hover.borderTopStyle, hover.borderTopColor];
        });
        assert.deepEqual(border, ["2px", "solid", highlight]);
      }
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

test("server-rendered scroll rows hold their positions through upgrade", async ({ launchBrowser }) => {
  const cases = [
    { label: "inline time picker", tag: "m-timepicker", attrs: { inline: true, type: "scroll", value: "07:15" }, pitch: 60 },
    { label: "scroll dialog", tag: "m-timepicker", attrs: { type: "scroll", value: "07:15" }, pitch: 52, dialog: true },
    { label: "plain field", tag: "m-scroll-field", attrs: { values: "1,2,3,4,5", value: "3" }, pitch: 68 },
    { label: "custom item height only", tag: "m-scroll-field", attrs: { values: "1,2,3,4,5", value: "3", style: "--mtrl-scroll-field-item-height: 64px" }, pitch: 80 },
    { label: "custom gap only", tag: "m-scroll-field", attrs: { values: "1,2,3,4,5", value: "3", style: "--mtrl-scroll-field-items-gap: 20px" }, pitch: 72 },
    { label: "minimum row height", tag: "m-scroll-field", attrs: { values: "1,2,3,4,5", value: "3", style: "--mtrl-scroll-field-item-height: 12px; --mtrl-scroll-field-items-gap: 4px" }, pitch: 48 },
    { label: "custom pitch and tag prefix", tag: "demo-scroll-field", attrs: { values: "1,2,3,4,5", value: "3", style: "--mtrl-scroll-field-pitch: 56px" }, pitch: 56, prefix: "demo" },
    { label: "custom CSS prefix", tag: "m-scroll-field", attrs: { values: "1,2,3,4,5", value: "3", style: "--m-scroll-field-pitch: 72px" }, pitch: 72, stylePrefix: "m" },
  ] as const;
  const browser = await launchBrowser();
  const failures: string[] = [];
  try {
    for (const { label, tag, attrs, pitch, ...variant } of cases) {
      const page = await browser.newPage({ reducedMotion: "reduce" });
      try {
        const prefix = "prefix" in variant ? variant.prefix : undefined;
        const dialog = "dialog" in variant;
        const stylePrefix = "stylePrefix" in variant ? variant.stylePrefix : undefined;
        const rowPrefix = stylePrefix ?? "mtrl";
        const renderOptions = { prefix };
        // The global CSS prefix locks on first component creation. Render the
        // alternative in a fresh process, like an app opting in at startup.
        const html = stylePrefix ? (() => {
          const result = Bun.spawnSync(["bun", "-e", `
            import { setPrefix } from "./src/core/config";
            import { registerStyles } from "./src/elements";
            import { renderElement } from "./src/ssr";
            setPrefix(${JSON.stringify(stylePrefix)});
            registerStyles(${JSON.stringify(elementSheets)});
            process.stdout.write(renderElement(${JSON.stringify(tag)}, ${JSON.stringify(attrs)}, "", ${JSON.stringify(renderOptions)}));
          `], { stdout: "pipe", stderr: "pipe" });
          assert.equal(result.exitCode, 0, result.stderr.toString());
          return result.stdout.toString();
        })() : renderElement(tag, attrs, "", renderOptions);
        assert(html.includes('shadowrootmode="open"'), `${label}: no declarative shadow root in ${html.slice(0, 400)}`);
        await page.setContent(`<!doctype html><html data-theme="baseline" data-style-prefix="${stylePrefix ?? ""}"><body>${html}</body></html>`);
        await page.addStyleTag({ content: base });
        const host = page.locator(tag);
        // Only a closed picker has server rows. Reveal its native dialog so
        // their geometry can be measured, then open the upgraded picker.
        if (dialog) await host.evaluate(element => element.shadowRoot!.querySelector("dialog")!.show());
        const snapshot = () => host.evaluate((element, prefix) => {
          if (!element.shadowRoot) throw new Error("Missing declarative shadow root");
          return Array.from(element.shadowRoot.querySelectorAll(`.${prefix}-scroll-field__list`), list => {
            const { top, height } = list.getBoundingClientRect();
            if (!height) throw new Error("Scroll field is hidden");
            return Array.from(list.children, row => {
              const box = row.getBoundingClientRect();
              return {
                value: row.textContent,
                selected: row.hasAttribute("data-selected"),
                center: Math.round((box.top + box.height / 2 - top - height / 2) * 100) / 100,
              };
            });
          });
        }, rowPrefix);
        const before = await snapshot();
        assert(before.length > 0 && before.every(rows => rows.length > 1), `${label}: rows missing in ${JSON.stringify(before)}`);
        await page.addScriptTag({ content: code });
        if (tag.endsWith("scroll-field")) await page.evaluate(prefix => {
          (window as unknown as { defineScrollField: (options: { prefix?: string }) => void }).defineScrollField({ prefix });
        }, prefix);
        if (dialog) await host.evaluate(element => (element as HTMLElement & { show(): void }).show());
        await host.evaluate(element => customElements.whenDefined(element.localName).then(() => new Promise<void>(
          resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
        )));
        const after = await snapshot();
        assert.deepEqual(before, after, label);
        assert(before.every(rows => rows.some(row => row.selected && row.center === 0)
          && rows.some(row => Math.abs(row.center) === pitch)), `${label}: expected ${pitch}px, got ${JSON.stringify(before)}`);
        assert(html.includes(`calc(var(--${rowPrefix}-scroll-field-pitch, 100%) * `), `${label}: CSS pitch survives serialization`);
        assert(await host.evaluate((element, prefix) =>
          Array.from(element.shadowRoot!.querySelectorAll<HTMLElement>(`.${prefix}-scroll-field__item`))
            .every(row => /^translate3d\(0px, -?\d+(?:\.\d+)?px, 0px\)$/.test(row.style.transform)),
        rowPrefix), `${label}: client rows retain pixel transforms`);
      } catch (error) {
        failures.push(`${label}: ${(error as Error).message}`);
      } finally {
        await page.close();
      }
    }
  } finally {
    await browser.close();
  }
  assert.equal(failures.length, 0, failures.join("\n"));
});


test("a scroll field adopted into a live document uses its measured pitch", async ({ launchBrowser }) => {
  const browser = await launchBrowser();
  try {
    const page = await browser.newPage({ reducedMotion: "reduce" });
    await page.setContent('<!doctype html><html data-theme="baseline"><body></body></html>');
    await page.addStyleTag({ content: base + elementSheets["scroll-field"] });
    const result = await page.evaluate(script => {
      const inert = document.implementation.createHTMLDocument();
      const create = new Function("document", script + "\nreturn window.createFixtureScrollField;")(inert) as
        typeof import("../src/components/scroll-field").createScrollField;
      const field = create({ values: [1, 2, 3, 4, 5], value: 3 });
      const createdWithoutView = field.element.ownerDocument === inert && !inert.defaultView;
      field.element.style.setProperty("--mtrl-scroll-field-item-height", "64px");
      document.body.append(document.adoptNode(field.element));
      field.setIndex(2, { force: true });
      const positions = Array.from(field.element.querySelectorAll<HTMLElement>(".mtrl-scroll-field__item"), row =>
        Number(/^translate3d\(0px, (-?\d+(?:\.\d+)?)px, 0px\)$/.exec(row.style.transform)?.[1]),
      ).sort((a, b) => a - b);
      field.destroy();
      return { createdWithoutView, positions };
    }, code);
    assert.deepEqual(result, { createdWithoutView: true, positions: [-160, -80, 0, 80, 160] });
  } finally {
    await browser.close();
  }
});
