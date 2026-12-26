/**
 * Standalone Scroll Field browser check (Chromium and WebKit).
 *
 * Converted from scripts/check-scroll-field.ts: its runEngine() for the two
 * engines is the body of the test, and each project runs it once.
 *
 * Covers:
 *  - Token geometry (container widths small/medium/large, item height, 2px active outline)
 *  - Snap after pointer drag and wheel
 *  - Loop wrap across ends
 *  - Text-input mode (Enter opens current value, typing + Enter commits once and returns to scroll)
 *  - CSS-inherited RTL (dir="rtl")
 *  - Reduced motion (prefers-reduced-motion: reduce)
 *  - SSR declarative shadow DOM + client upgrade (<m-scroll-field>)
 */
import assert from "node:assert/strict";
import { join, resolve } from "node:path";
import { engines, test, type Browser, type BrowserContext, type Page } from "./fixtures";
import { renderElement } from "../dist/ssr/index.js";

const root = resolve(import.meta.dir, "..");
const mime: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
};

// The script ran Chromium, then WebKit.
engines("chromium", "webkit");

let ssrMarkup: string;
let server: ReturnType<typeof Bun.serve>;
let baseUrl: string;

test.beforeAll(async () => {
  ssrMarkup = renderElement("m-scroll-field", {
    label: "Size",
    values: "XS,S,M,L,XL,XXL",
    value: "L",
    size: "medium",
  });

  server = Bun.serve({
    port: 0,
    async fetch(req) {
      const url = new URL(req.url);
      const path = decodeURIComponent(url.pathname);
      if (path === "/favicon.ico") return new Response("", { status: 204 });
      if (path === "/harness.html") {
        const dir = url.searchParams.get("dir") === "rtl" ? "rtl" : "ltr";
        return new Response(
          `<!doctype html><html lang="en" dir="${dir}" data-theme="baseline"><head><meta charset="utf-8">` +
          `<link rel="stylesheet" href="/dist/styles.css"><link rel="stylesheet" href="/dist/styles/scroll-field.css">` +
          `<style>body{margin:24px;display:flex;gap:24px;flex-wrap:wrap;align-items:flex-start}</style>` +
          `</head><body><div id="host"></div>` +
          `<script type="module">
            import { createScrollField } from "/dist/components/scroll-field/index.js";
            import { defineScrollField } from "/dist/components/scroll-field/element.js";
            import { createTimePicker } from "/dist/components/timepicker/index.js";
            import "/dist/elements/css/scroll-field.js";
            window.__m = { createScrollField, defineScrollField, createTimePicker };
          </script></body></html>`,
          { headers: { "content-type": "text/html; charset=utf-8" } },
        );
      }
      if (path === "/ssr.html") {
        return new Response(
          `<!doctype html><html lang="en" data-theme="baseline"><head><meta charset="utf-8">` +
          `<link rel="stylesheet" href="/dist/styles.css"><link rel="stylesheet" href="/dist/styles/scroll-field.css"></head><body>` +
          `<div id="ssr-host">${ssrMarkup}</div>` +
          `<script type="module">
            import { defineScrollField } from "/dist/components/scroll-field/element.js";
            import "/dist/elements/css/scroll-field.js";
            window.__defineScrollField = defineScrollField;
          </script></body></html>`,
          { headers: { "content-type": "text/html; charset=utf-8" } },
        );
      }
      const file = Bun.file(join(root, path));
      if (!(await file.exists())) return new Response("Not found", { status: 404 });
      const ext = path.slice(path.lastIndexOf("."));
      return new Response(file, { headers: { "content-type": mime[ext] ?? "application/octet-stream" } });
    },
  });

  baseUrl = `http://127.0.0.1:${server.port}`;
});

test.afterAll(() => {
  server.stop();
});

const failures: string[] = [];

const check = (cond: boolean, msg: string): void => {
  if (!cond) failures.push(msg);
};

const checkSsr = async (page: Page, engine: "chromium" | "webkit"): Promise<void> => {
  await page.goto(`${baseUrl}/ssr.html`, { waitUntil: "networkidle" });
  await page.waitForFunction(() => typeof (window as unknown as Record<string, unknown>).__defineScrollField === "function");
  const ssrRes = await page.evaluate(async () => {
    const host = document.querySelector("m-scroll-field") as HTMLElement & { value?: string };
    const frame = () => new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
    const rows = () => Array.from(host.shadowRoot!.querySelectorAll(".mtrl-scroll-field__item"), row => {
      const { y, height } = row.getBoundingClientRect();
      const translateY = new DOMMatrixReadOnly(getComputedStyle(row).transform).m42;
      return { label: row.textContent?.trim(), y, height, translateY };
    }).sort((a, b) => a.translateY - b.translateY);
    await frame();
    await frame();
    const before = rows();
    const preShadow = Boolean(host?.shadowRoot);
    const preSelected = host?.shadowRoot?.querySelector(".mtrl-scroll-field__item[data-selected]")?.textContent?.trim() ?? "";
    (window as unknown as { __defineScrollField: () => void }).__defineScrollField();
    await frame();
    await frame();
    const after = rows();
    const postSelected = host?.shadowRoot?.querySelector(".mtrl-scroll-field__item[data-selected]")?.textContent?.trim() ?? "";
    const role = host?.shadowRoot?.querySelector(".mtrl-scroll-field__container")?.getAttribute("role") ?? "";
    return { preShadow, preSelected, postSelected, before, after, value: host?.value, role };
  });
  const translations = (rows: typeof ssrRes.before) => rows.map(row => row.translateY);
  const before = translations(ssrRes.before);
  const after = translations(ssrRes.after);
  const shift = Math.max(...ssrRes.before.map((row, i) => Math.abs(row.y - (ssrRes.after[i]?.y ?? Infinity))));
  console.log(`${engine} SSR scroll-field: [${before}] -> [${after}], max row shift ${shift}px`);
  check(after.join(",") === "-136,-68,0,68,136" && ssrRes.after.every(row => row.height === 68),
    `${engine} SSR: upgraded rows must use the 68px CSS pitch`);
  check(JSON.stringify(ssrRes.before) === JSON.stringify(ssrRes.after),
    `${engine} SSR: expected 0px row shift, got ${shift}px`);
  check(ssrRes.preShadow, `${engine} SSR: declarative shadowRoot missing before upgrade`);
  check(ssrRes.preSelected === "L", `${engine} SSR: pre-upgrade selected=${JSON.stringify(ssrRes.preSelected)}, expected "L"`);
  check(ssrRes.postSelected === "L", `${engine} SSR: post-upgrade selected=${JSON.stringify(ssrRes.postSelected)}, expected "L"`);
  check(ssrRes.value === "L", `${engine} SSR: post-upgrade host.value=${JSON.stringify(ssrRes.value)}, expected "L"`);
  check(ssrRes.role === "spinbutton", `${engine} SSR: post-upgrade role=${JSON.stringify(ssrRes.role)}, expected "spinbutton"`);

};

test("scroll field", async ({ launch, browserName }) => {
  const engine = browserName as "chromium" | "webkit";
  let browser: Browser | undefined;
  const makeContext = async (reducedMotion: "no-preference" | "reduce" = "no-preference"): Promise<BrowserContext> => {
    if (engine === "chromium") {
      return await launch({ viewport: { width: 960, height: 720 }, reducedMotion }) as BrowserContext;
    }
    if (!browser) browser = await launch() as Browser;
    return browser.newContext({ viewport: { width: 960, height: 720 }, reducedMotion });
  };

  const ssrCtx = await makeContext("reduce");
  try {
    await checkSsr(await ssrCtx.newPage(), engine);
  } finally {
    await ssrCtx.close();
  }
  // --ssr-only: no package.json line passes it.
  // eslint-disable-next-line no-constant-condition -- keeps the dormant exit reachable.
  if (false) {
    await (browser as Browser | undefined)?.close();
    return;
  }

  // 1. LTR: geometry, drag snap, wheel snap, loop wrap, text-input mode
  const ctx = await makeContext("no-preference");
  try {
    const page = await ctx.newPage();
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(`${baseUrl}/harness.html?dir=ltr`, { waitUntil: "networkidle" });
    await page.waitForFunction(() => Boolean((window as unknown as Record<string, unknown>).__m));

    // Geometry from tokens
    const geom = await page.evaluate(() => {
      const { createScrollField } = (window as unknown as { __m: { createScrollField: (c: Record<string, unknown>) => { element: HTMLElement; setMode: (m: string) => void; destroy: () => void } } }).__m;
      const host = document.getElementById("host")!;
      const small = createScrollField({ values: [0, 1, 2, 3, 4], value: 2, size: "small" });
      const medium = createScrollField({ values: [0, 1, 2, 3, 4], value: 2, size: "medium" });
      const large = createScrollField({ values: ["Jan", "Feb", "Mar"], value: "Feb", size: "large" });
      host.append(small.element, medium.element, large.element);

      const smallW = Math.round(small.element.querySelector(".mtrl-scroll-field__container")!.getBoundingClientRect().width);
      const medW = Math.round(medium.element.querySelector(".mtrl-scroll-field__container")!.getBoundingClientRect().width);
      const largeW = Math.round(large.element.querySelector(".mtrl-scroll-field__container")!.getBoundingClientRect().width);
      const itemH = Math.round(small.element.querySelector(".mtrl-scroll-field__item")!.getBoundingClientRect().height);

      small.setMode("input");
      const activeShadow = getComputedStyle(small.element.querySelector(".mtrl-scroll-field__container")!, "::after").boxShadow;

      // Claim (1): mode='input' at start renders its formatted value immediately
      const startInput = createScrollField({ values: [0, 9, 15], value: 9, mode: "input", format: (v: unknown) => String(v).padStart(2, "0") });
      host.append(startInput.element);
      const startInputVal = (startInput.element.querySelector(".mtrl-scroll-field__input") as HTMLInputElement).value;
      startInput.destroy();

      // Claim (4): error state colours the active [data-selected] label with error colour (distinct from default on-surface)
      const normalColor = getComputedStyle(medium.element.querySelector("[data-selected] > .mtrl-scroll-field__label")!).color;
      const errField = createScrollField({ values: [0, 1, 2], value: 1, error: "Bad value" });
      host.append(errField.element);
      const errColor = getComputedStyle(errField.element.querySelector("[data-selected] > .mtrl-scroll-field__label")!).color;
      errField.destroy();

      // Claim (5): <m-scroll-field value="15"> matches string "15" in zero-padded string array
      const { defineScrollField } = (window as unknown as { __m: { defineScrollField: () => void } }).__m;
      defineScrollField();
      const strEl = document.createElement("m-scroll-field") as HTMLElement & { value?: unknown };
      strEl.setAttribute("values", '["00","15","30","45"]');
      strEl.setAttribute("value", "15");
      host.append(strEl);
      const strElVal = strEl.value;
      const strElSelected = strEl.shadowRoot?.querySelector("[data-selected]")?.textContent?.trim() ?? "";
      strEl.remove();

      small.destroy();
      medium.destroy();
      large.destroy();
      return { smallW, medW, largeW, itemH, activeShadow, startInputVal, normalColor, errColor, strElVal, strElSelected };
    });
    check(geom.smallW === 100, `${engine} geom: small width ${geom.smallW}, expected 100`);
    check(geom.medW === 120, `${engine} geom: medium width ${geom.medW}, expected 120`);
    check(geom.largeW === 186, `${engine} geom: large width ${geom.largeW}, expected 186`);
    check(geom.itemH === 68, `${engine} geom: item height ${geom.itemH}, expected 68`);
    check(geom.activeShadow.includes("inset") && geom.activeShadow.includes("2px"), `${engine} geom: active outline boxShadow ${JSON.stringify(geom.activeShadow)}, expected inset 2px`);
    check(geom.startInputVal === "09", `${engine} input-start: initial input.value=${JSON.stringify(geom.startInputVal)}, expected "09"`);
    check(geom.errColor !== geom.normalColor, `${engine} error-color: active label color ${geom.errColor} matched normal ${geom.normalColor}`);
    check(geom.strElVal === "15" && geom.strElSelected === "15", `${engine} string-attr: value=${JSON.stringify(geom.strElVal)} selected=${JSON.stringify(geom.strElSelected)}, expected "15"`);

    // Interactive loop field: wheel, drag, loop wrap, text-input mode
    await page.evaluate(() => {
      const { createScrollField } = (window as unknown as { __m: { createScrollField: (c: Record<string, unknown>) => { element: HTMLElement; getValue: () => unknown; getMode: () => string } } }).__m;
      const host = document.getElementById("host")!;
      const sf = createScrollField({
        label: "Hour",
        values: Array.from({ length: 24 }, (_, i) => i),
        value: 9,
        loop: true,
        size: "small",
        format: (v: unknown) => String(v).padStart(2, "0"),
      });
      host.append(sf.element);
      (window as unknown as Record<string, unknown>).__sf = sf;
      (window as unknown as Record<string, unknown>).__changes = 0;
      sf.element.addEventListener("change", () => {
        (window as unknown as Record<string, number>).__changes++;
      });
    });

    const container = page.locator(".mtrl-scroll-field__container").first();
    const box = await container.boundingBox();
    assert.ok(box, `${engine}: container box missing`);

    // Wheel snap
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.wheel(0, 140);
    await page.waitForFunction(() => {
      const sf = (window as unknown as { __sf: { isMoving: () => boolean; getValue: () => number } }).__sf;
      return !sf.isMoving() && sf.getValue() !== 9;
    }, { timeout: 5000 });
    const afterWheel = await page.evaluate(() => (window as unknown as { __sf: { getValue: () => number } }).__sf.getValue());
    check(afterWheel !== 9, `${engine} wheel: value did not move from 9`);

    // Pointer drag snap
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2 - 140, { steps: 8 });
    await page.mouse.up();
    await page.waitForFunction(() => !(window as unknown as { __sf: { isMoving: () => boolean } }).__sf.isMoving(), { timeout: 5000 });
    const afterDrag = await page.evaluate(() => {
      const sf = (window as unknown as { __sf: { getValue: () => number } }).__sf;
      const sel = document.querySelector(".mtrl-scroll-field__item[data-selected]") as HTMLElement | null;
      return { value: sf.getValue(), transform: sel?.style.transform ?? "" };
    });
    check(afterDrag.value !== afterWheel, `${engine} drag: value did not move from ${afterWheel}`);
    check(afterDrag.transform === "translate3d(0, 0.00px, 0)" || afterDrag.transform === "translate3d(0px, 0px, 0px)", `${engine} drag: selected row not settled at 0px (${afterDrag.transform})`);

    // Loop wrap: set to 0 -> ArrowUp -> 23; ArrowDown -> 0
    await page.evaluate(() => {
      const sf = (window as unknown as { __sf: { setIndex: (i: number, o?: Record<string, unknown>) => void } }).__sf;
      sf.setIndex(0, { force: true });
    });
    await container.focus();
    await page.keyboard.press("ArrowUp");
    await page.waitForFunction(() => !(window as unknown as { __sf: { isMoving: () => boolean } }).__sf.isMoving(), { timeout: 5000 });
    const wrappedBack = await page.evaluate(() => (window as unknown as { __sf: { getValue: () => number } }).__sf.getValue());
    check(wrappedBack === 23, `${engine} loop: ArrowUp from 0 gave ${wrappedBack}, expected 23`);

    await page.keyboard.press("ArrowDown");
    await page.waitForFunction(() => !(window as unknown as { __sf: { isMoving: () => boolean } }).__sf.isMoving(), { timeout: 5000 });
    const wrappedFwd = await page.evaluate(() => (window as unknown as { __sf: { getValue: () => number } }).__sf.getValue());
    check(wrappedFwd === 0, `${engine} loop: ArrowDown from 23 gave ${wrappedFwd}, expected 0`);

    // Text-input mode: 9 -> Enter -> "09" -> fill "15" -> Enter -> 15 (scroll), exactly 1 change
    await page.evaluate(() => {
      const sf = (window as unknown as { __sf: { setIndex: (i: number, o?: Record<string, unknown>) => void } }).__sf;
      sf.setIndex(9, { force: true });
      (window as unknown as Record<string, number>).__changes = 0;
    });
    await container.focus();
    await page.keyboard.press("Enter");
    const openVal = await page.locator(".mtrl-scroll-field__input").first().inputValue();
    check(openVal === "09", `${engine} input: Enter on 9 opened ${JSON.stringify(openVal)}, expected "09"`);
    await page.locator(".mtrl-scroll-field__input").first().fill("15");
    await page.keyboard.press("Enter");
    const committed = await page.evaluate(() => {
      const sf = (window as unknown as { __sf: { getValue: () => number; getMode: () => string } }).__sf;
      return { value: sf.getValue(), mode: sf.getMode(), changes: (window as unknown as Record<string, number>).__changes };
    });
    check(committed.value === 15, `${engine} input: committed value ${committed.value}, expected 15`);
    check(committed.mode === "scroll", `${engine} input: mode after Enter ${committed.mode}, expected "scroll"`);
    check(committed.changes === 1, `${engine} input: change count ${committed.changes}, expected 1`);

    // Text-input mode preserves container width in a wide flex row & blur (click outside + Tab) returns to scroll
    await page.evaluate(async () => {
      const { createScrollField, defineScrollField, createTimePicker } = (window as unknown as {
        __m: {
          createScrollField: (c: Record<string, unknown>) => { element: HTMLElement; getValue: () => unknown; getMode: () => string; destroy: () => void };
          defineScrollField: () => void;
          createTimePicker: (c: Record<string, unknown>) => { element: HTMLElement; destroy: () => void };
        };
      }).__m;
      defineScrollField();
      const row = document.createElement("div");
      row.id = "flex-pair";
      row.style.cssText = "display:flex;gap:12px;width:600px";
      const temp = createScrollField({ label: "Temp", values: Array.from({ length: 21 }, (_, i) => 60 + i), value: 72, size: "small" });
      const unit = createScrollField({ label: "Unit", values: ["°F", "°C"], value: "°F", size: "small" });
      const el = document.createElement("m-scroll-field") as HTMLElement & { mode?: string };
      el.id = "el-pair";
      el.setAttribute("values", '["00","15","30","45"]');
      el.setAttribute("value", "15");
      el.setAttribute("size", "small");
      const outBtn = document.createElement("button");
      outBtn.id = "blur-target";
      outBtn.type = "button";
      outBtn.textContent = "Outside";
      const tp = createTimePicker({ type: "scroll", inline: true, value: "07:30" });
      tp.element.id = "tp-check";
      row.append(temp.element, unit.element, el, outBtn);
      document.body.append(row, tp.element);
      for (let attempt = 0; attempt < 500 && !tp.element.querySelector(".mtrl-time-picker__hours [role=spinbutton]"); attempt++) {
        await new Promise(resolve => setTimeout(resolve, 0));
      }
      (window as unknown as Record<string, unknown>).__pair = { temp, unit, el, tp, row };
    });

    const pairBefore = await page.evaluate(() => {
      const p = (window as unknown as { __pair: { temp: { element: HTMLElement }; unit: { element: HTMLElement }; el: HTMLElement; tp: { element: HTMLElement } } }).__pair;
      return {
        tempW: Math.round(p.temp.element.querySelector(".mtrl-scroll-field__container")!.getBoundingClientRect().width),
        unitW: Math.round(p.unit.element.querySelector(".mtrl-scroll-field__container")!.getBoundingClientRect().width),
        elW: Math.round(p.el.shadowRoot!.querySelector(".mtrl-scroll-field__container")!.getBoundingClientRect().width),
        tpHoursW: Math.round(p.tp.element.querySelector(".mtrl-time-picker__hours .mtrl-scroll-field__container")!.getBoundingClientRect().width),
      };
    });
    await page.locator("#flex-pair .mtrl-scroll-field__container").first().focus();
    await page.keyboard.press("Enter");
    const pairInInput = await page.evaluate(() => {
      const p = (window as unknown as { __pair: { temp: { element: HTMLElement; getMode: () => string }; unit: { element: HTMLElement } } }).__pair;
      return {
        tempW: Math.round(p.temp.element.querySelector(".mtrl-scroll-field__container")!.getBoundingClientRect().width),
        unitW: Math.round(p.unit.element.querySelector(".mtrl-scroll-field__container")!.getBoundingClientRect().width),
        mode: p.temp.getMode(),
      };
    });
    await page.locator("#flex-pair .mtrl-scroll-field__input").first().fill("75");
    await page.locator("#blur-target").click();
    const pairAfterClickBlur = await page.evaluate(() => {
      const p = (window as unknown as { __pair: { temp: { element: HTMLElement; getMode: () => string; getValue: () => unknown } } }).__pair;
      return {
        tempW: Math.round(p.temp.element.querySelector(".mtrl-scroll-field__container")!.getBoundingClientRect().width),
        mode: p.temp.getMode(),
        value: p.temp.getValue(),
      };
    });
    await page.locator("#flex-pair .mtrl-scroll-field__container").first().focus();
    await page.keyboard.press("Enter");
    await page.keyboard.press("Tab");
    const pairAfterTabBlur = await page.evaluate(() => {
      const p = (window as unknown as { __pair: { temp: { element: HTMLElement; getMode: () => string } } }).__pair;
      return {
        tempW: Math.round(p.temp.element.querySelector(".mtrl-scroll-field__container")!.getBoundingClientRect().width),
        mode: p.temp.getMode(),
      };
    });
    // Also check <m-scroll-field> input mode keeps exact width and blurs back to scroll
    const elBlur = await page.evaluate(() => {
      const p = (window as unknown as { __pair: { el: HTMLElement & { mode?: string } } }).__pair;
      const c = p.el.shadowRoot!.querySelector(".mtrl-scroll-field__container") as HTMLElement;
      const inp = p.el.shadowRoot!.querySelector(".mtrl-scroll-field__input") as HTMLInputElement;
      p.el.mode = "input";
      const inW = Math.round(c.getBoundingClientRect().width);
      inp.focus();
      inp.blur();
      const outW = Math.round(c.getBoundingClientRect().width);
      return { inW, outW, mode: p.el.mode };
    });
    await page.evaluate(() => {
      const p = (window as unknown as { __pair: { temp: { destroy: () => void }; unit: { destroy: () => void }; tp: { destroy: () => void }; row: HTMLElement } }).__pair;
      p.temp.destroy();
      p.unit.destroy();
      p.tp.destroy();
      p.row.remove();
    });
    check(pairInInput.mode === "input" && pairInInput.tempW === pairBefore.tempW && pairInInput.unitW === pairBefore.unitW,
      `${engine} input-width: before=${pairBefore.tempW}/${pairBefore.unitW} inInput=${pairInInput.tempW}/${pairInInput.unitW}`);
    check(pairAfterClickBlur.mode === "scroll" && pairAfterClickBlur.value === 75 && pairAfterClickBlur.tempW === pairBefore.tempW,
      `${engine} click-blur: ${JSON.stringify(pairAfterClickBlur)} expected scroll/75/${pairBefore.tempW}`);
    check(pairAfterTabBlur.mode === "scroll" && pairAfterTabBlur.tempW === pairBefore.tempW,
      `${engine} tab-blur: ${JSON.stringify(pairAfterTabBlur)} expected scroll/${pairBefore.tempW}`);
    check(elBlur.inW === pairBefore.elW && elBlur.outW === pairBefore.elW && elBlur.mode === "scroll",
      `${engine} element-input-blur: before=${pairBefore.elW} got ${JSON.stringify(elBlur)}`);
    check(pairBefore.tpHoursW > 0 && pairBefore.tpHoursW <= 120,
      `${engine} timepicker-scroll-width: ${pairBefore.tpHoursW}`);

    check(errors.length === 0, `${engine} LTR errors: ${errors.join("; ")}`);

    // Repeated clicks at the same point on the small element, including
    // a scaled, looping two-digit minute field. Keep the viewport clock fixed.
    const demo = await ctx.newPage();
    await demo.clock.install();
    await demo.goto(`${baseUrl}/harness.html`, { waitUntil: "networkidle" });
    await demo.evaluate(() => {
      (window as unknown as { __m: { defineScrollField(): void } }).__m.defineScrollField();
      const host = document.getElementById("host")!;
      host.style.cssText = "display:flex;gap:100px";
      const field = (label: string, values: (string | number)[], value: string) => {
        const el = document.createElement("m-scroll-field");
        el.setAttribute("label", label);
        el.setAttribute("values", JSON.stringify(values));
        el.setAttribute("size", "small");
        el.setAttribute("value", value);
        if (label === "Minute") {
          el.setAttribute("loop", "");
          el.style.cssText = "scale:1.48571;transform-origin:top left";
        }
        // This repeated-click motion case uses a fixed 85% point written
        // against the former 200px default height.
        el.style.setProperty("--mtrl-scroll-field-height", "200px");
        host.append(el);
      };
      field("Minute", Array.from({ length: 60 }, (_, i) => String(i).padStart(2, "0")), "15");
      field("Temp", Array.from({ length: 51 }, (_, i) => i + 50), "72");
      field("Unit", ["°F", "°C"], "°F");
    });
    await demo.clock.pauseAt(await demo.evaluate(() => Date.now() + 1000));
    for (const [label, expected, gap] of [["Minute", "18", 120], ["Temp", "75", 120], ["Unit", "°C", 80]] as const) {
      const field = demo.locator(`m-scroll-field[label="${label}"] [role=spinbutton]`);
      const box = await field.boundingBox();
      assert.ok(box);
      const geometry = await field.evaluate(el => {
        const row = el.querySelector("[data-selected]")!;
        const box = row.getBoundingClientRect();
        return [box.height, row.nextElementSibling!.getBoundingClientRect().top - box.top] as const;
      });
      const count = label === "Unit" ? 2 : 3;
      for (let i = 0; i < count; i++) {
        if (i) await demo.clock.runFor(gap);
        await demo.mouse.click(box.x + box.width / 2, box.y + box.height * 0.85);
      }
      await demo.clock.runFor(1500);
      const value = await field.getAttribute("aria-valuetext");
      console.log(engine, label, "row height and pitch", geometry, "settled on", value);
      check(Math.abs(geometry[0] - geometry[1]) < 0.1, `${engine} ${label}: pitch mismatches row height ${geometry}`);
      check(value === expected, `${engine} ${label}: expected ${expected}, got ${value}`);
    }
    await demo.close();

    // 2. CSS-inherited RTL
    await page.goto(`${baseUrl}/harness.html?dir=rtl`, { waitUntil: "networkidle" });
    await page.waitForFunction(() => Boolean((window as unknown as Record<string, unknown>).__m));
    const rtlRes = await page.evaluate(() => {
      const { createScrollField } = (window as unknown as { __m: { createScrollField: (c: Record<string, unknown>) => { element: HTMLElement; getValue: () => unknown; destroy: () => void } } }).__m;
      const host = document.getElementById("host")!;
      const sf = createScrollField({ values: ["A", "B", "C"], value: "B", size: "medium" });
      host.append(sf.element);
      const containerEl = sf.element.querySelector(".mtrl-scroll-field__container") as HTMLElement;
      const dir = getComputedStyle(containerEl).direction;
      const width = Math.round(containerEl.getBoundingClientRect().width);
      sf.destroy();
      return { dir, width };
    });
    check(rtlRes.dir === "rtl", `${engine} RTL: direction=${rtlRes.dir}, expected "rtl"`);
    check(rtlRes.width === 120, `${engine} RTL: medium width=${rtlRes.width}, expected 120`);

    await page.close();
  } finally {
    await ctx.close();
  }

  // 4. Reduced motion
  const rmCtx = await makeContext("reduce");
  try {
    const page = await rmCtx.newPage();
    await page.goto(`${baseUrl}/harness.html?dir=ltr`, { waitUntil: "networkidle" });
    await page.waitForFunction(() => Boolean((window as unknown as Record<string, unknown>).__m));
    const rmRes = await page.evaluate(() => {
      const { createScrollField } = (window as unknown as { __m: { createScrollField: (c: Record<string, unknown>) => { element: HTMLElement; setIndex: (i: number, o?: Record<string, unknown>) => void; getValue: () => unknown; isMoving: () => boolean; destroy: () => void } } }).__m;
      const host = document.getElementById("host")!;
      const sf = createScrollField({ values: [0, 1, 2, 3, 4], value: 0 });
      host.append(sf.element);
      sf.setIndex(3, { animate: true });
      const res = { value: sf.getValue(), moving: sf.isMoving() };
      sf.destroy();
      return res;
    });
    check(rmRes.value === 3 && !rmRes.moving, `${engine} reduced-motion: expected immediate land at 3, got value=${rmRes.value} moving=${rmRes.moving}`);
    await page.close();
  } finally {
    await rmCtx.close();
  }

  if (browser) await browser.close();
  console.log(`${engine}: scroll-field check complete`);

  for (const f of failures) console.error("FAIL:", f);
  assert.deepEqual(failures, [], `Scroll-field browser check: ${failures.length} failures`);
  console.log("Scroll-field browser check passed in Chromium and WebKit.");
});
