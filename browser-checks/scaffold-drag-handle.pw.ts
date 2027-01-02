// Browser check for scaffold drag handle:
//   - Pointer drags & keyboard (ArrowLeft/Right 24px, Shift+Arrow 48px, Home/End, Enter)
//   - Snap anchors (360, 412, "center") and tap / double-tap / long-press toggles
//   - Toggle with no snap anchors in split-pane (cycles centered <-> last custom width)
//   - Fixed-pane collapse (< 180px / Home / toggle) and expand back
//   - paneresize phase: "drag" at most once per animation frame, phase: "commit" on release/key
//   - Runtime changes (resizable, pane-width, snap-anchors set/removed) and breakpoint transitions
//     (persistent keeps width, temporary resets to default, handle hidden below two panes)
//   - Declarative SSR & hand-written pre-upgrade in LTR, dir="rtl", and CSS-inherited direction: rtl (0.00 px)
//   - 96px drags preserve region rulers and keep the extra pane in place
//   - Engines: Chromium, Firefox, WebKit
//
// Converted from scripts/check-scaffold-drag-handle.ts.
import assert from "node:assert/strict";
import { resolve } from "node:path";
import * as sass from "sass";
import { registerStyles } from "../src/elements/styles";
import { renderScaffold } from "../src/components/scaffold/server";
import { test, type Page } from "./fixtures";

const root = resolve(import.meta.dir, "..");

type Direction = "ltr" | "dir-rtl" | "css-rtl";
const DIRECTIONS: readonly Direction[] = ["ltr", "dir-rtl", "css-rtl"];

let css: string;
let scriptText: string;
let server: ReturnType<typeof Bun.serve>;

const wrapHtml = (direction: Direction, body: string): string => {
  const htmlDir = direction === "dir-rtl" ? ' dir="rtl"' : "";
  const wrapStyle = direction === "css-rtl" ? "direction:rtl;" : "";
  return `<!doctype html><html${htmlDir}><head><meta charset="utf-8"><style>
    *{box-sizing:border-box}
    html,body{margin:0;padding:0;height:100%}
    #host{${wrapStyle}height:480px;--mtrl-sys-color-outline:rgb(17,189,231)}
  </style><style id="scaffold-css">${css}</style></head><body><div id="host">${body}</div><script src="/bundle.js"></script></body></html>`;
};

const near = (actual: number, expected: number, tol: number, label: string): void => {
  assert(Math.abs(actual - expected) <= tol, `${label}: expected ${expected} ±${tol}, got ${actual}`);
};

const mountElement = async (
  page: Page,
  direction: Direction,
  width: number,
  attrs: Record<string, string>,
  slots: string[],
): Promise<void> => {
  await page.setViewportSize({ width: Math.max(width + 40, 1280), height: 640 });
  await page.goto(`${server.url.href}?mode=blank&dir=${direction}`);
  await page.evaluate(
    async ({ width, attrs, slots, cssText }) => {
      const { defineScaffold, registerStyles } = (window as unknown as {
        __dragTest: { defineScaffold: () => void; registerStyles: (s: Record<string, string>) => void };
      }).__dragTest;
      registerStyles({ scaffold: cssText });
      defineScaffold();
      const host = document.getElementById("host")!;
      host.style.width = `${width}px`;
      host.innerHTML = "";
      const sc = document.createElement("m-scaffold");
      sc.id = "sc";
      for (const [k, v] of Object.entries(attrs)) sc.setAttribute(k, v);
      for (const s of slots) {
        const d = document.createElement("div");
        d.setAttribute("slot", s);
        d.textContent = s;
        sc.append(d);
      }
      const events: Array<{ width: number; collapsed: boolean; anchor: number | string | null; mode: string; phase: string; frame: number }> = [];
      let frameId = 0;
      const tick = () => { frameId++; requestAnimationFrame(tick); };
      requestAnimationFrame(tick);
      sc.addEventListener("paneresize", (e) => {
        const d = (e as CustomEvent).detail;
        events.push({ ...d, frame: frameId });
      });
      (window as unknown as { __events: typeof events }).__events = events;
      host.append(sc);
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    },
    { width, attrs, slots, cssText: css },
  );
};

const getHandleCenter = (page: Page) => page.evaluate(() => {
  const sc = document.getElementById("sc")!;
  const handle = sc.shadowRoot!.querySelector(".mtrl-scaffold__handle")!;
  const r = handle.getBoundingClientRect();
  return { x: r.left + r.width / 2, y: r.top + r.height / 2, width: r.width, height: r.height };
});

const dragHandleBy = async (page: Page, dx: number, steps = 6): Promise<void> => {
  const c = await getHandleCenter(page);
  await page.mouse.move(c.x, c.y);
  await page.mouse.down();
  for (let i = 1; i <= steps; i++) {
    await page.mouse.move(c.x + (dx * i) / steps, c.y);
  }
  await page.mouse.up();
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
};

const readState = (page: Page) => page.evaluate(() => {
  const sc = document.getElementById("sc") as HTMLElement & { getPaneWidth: () => number | null; visible: string[] };
  const sr = sc.shadowRoot!;
  const rulers = (sc as unknown as { rulers: {
    panes: Record<string, { width: number }>;
    barTop: number;
    barBottom: number;
    railEdge: number;
    titleRuler: number;
  } }).rulers;
  const { panes: rulerPanes, barTop, barBottom, railEdge, titleRuler } = rulers;
  const handle = sr.querySelector(".mtrl-scaffold__handle");
  const pill = sr.querySelector(".mtrl-scaffold__handle-pill");
  const hr = handle?.getBoundingClientRect();
  const pr = pill?.getBoundingClientRect();
  const paneRect = (name: string) => {
    const el = sr.querySelector(`.mtrl-scaffold__pane--${name}`);
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return r.width > 0 || r.height > 0 ? { left: r.left, right: r.right, width: r.width } : null;
  };
  return {
    paneWidth: sc.getPaneWidth(),
    visible: sc.visible,
    handleVisible: !!hr && hr.width > 0 && hr.height > 0,
    handleRect: hr ? { width: hr.width, height: hr.height } : null,
    pillRect: pr ? { width: pr.width, height: pr.height } : null,
    role: handle?.getAttribute("role"),
    valuenow: handle?.getAttribute("aria-valuenow"),
    valuemin: handle?.getAttribute("aria-valuemin"),
    valuemax: handle?.getAttribute("aria-valuemax"),
    valuetext: handle?.getAttribute("aria-valuetext"),
    controls: handle?.getAttribute("aria-controls"),
    list: paneRect("list"),
    detail: paneRect("detail"),
    primary: paneRect("primary"),
    secondary: paneRect("secondary"),
    main: paneRect("main"),
    supporting: paneRect("supporting"),
    extra: paneRect("extra"),
    regionRulers: { barTop, barBottom, railEdge, titleRuler },
    rulerWidths: Object.fromEntries(Object.entries(rulerPanes).map(([name, ruler]) => [name, ruler.width])),
    cssRulerWidths: Object.fromEntries(Object.keys(rulerPanes).map(name => {
      const cell = sr.querySelector(`.mtrl-scaffold__pane--${name}`)!;
      return [name, Number.parseFloat(getComputedStyle(cell).getPropertyValue("--mtrl-scaffold-pane-width"))];
    })),
    barWidth: sr.querySelector(".mtrl-scaffold__pane-bar--top")?.getBoundingClientRect().width,
    events: [...(window as unknown as { __events: Array<{ width: number; collapsed: boolean; anchor: number | string | null; mode: string; phase: string; frame: number }> }).__events],
  };
});

test.beforeAll(async () => {
  css = sass.compileString('@use "components/scaffold";', {
    loadPaths: [resolve(root, "src/styles")],
    style: "compressed",
    logger: sass.Logger.silent,
  }).css;
  registerStyles({ scaffold: css });

  const bundle = await Bun.build({
    entrypoints: ["drag-handle-entry.ts"],
    target: "browser",
    format: "iife",
    plugins: [{
      name: "drag-handle-check",
      setup(plugin) {
        plugin.onResolve({ filter: /^drag-handle-entry\.ts$/ }, () => ({ path: "drag-handle-entry.ts", namespace: "virtual" }));
        plugin.onLoad({ filter: /^drag-handle-entry\.ts$/, namespace: "virtual" }, () => ({
          contents: `
            import createScaffold from ${JSON.stringify(resolve(root, "src/core/layout/scaffold/scaffold.ts"))};
            import { defineScaffold } from ${JSON.stringify(resolve(root, "src/components/scaffold/element.ts"))};
            import { registerStyles } from ${JSON.stringify(resolve(root, "src/elements/styles.ts"))};
            window.__dragTest = { createScaffold, defineScaffold, registerStyles };
          `,
          loader: "ts",
        }));
      },
    }],
  });
  assert(bundle.success, bundle.logs.map(String).join("\n"));
  scriptText = await bundle.outputs[0]!.text();

  server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch(request) {
      const url = new URL(request.url);
      if (url.pathname === "/bundle.js") {
        return new Response(scriptText, { headers: { "content-type": "text/javascript" } });
      }
      const direction = (url.searchParams.get("dir") ?? "ltr") as Direction;
      const width = Number(url.searchParams.get("w") ?? "1200");
      const mode = url.searchParams.get("mode") ?? "blank";
      if (mode === "blank") {
        return new Response(wrapHtml(direction, ""), { headers: { "content-type": "text/html" } });
      }
      const bars = url.searchParams.get("bars");
      const top = bars === "top" || bars === "both" ? '<div slot="top" style="height:64px">Top</div>' : "";
      const bottom = bars === "bottom" || bars === "both" ? '<div slot="bottom" style="height:40px">Bottom</div>' : "";
      const children = `${top}<div slot="primary">Primary</div><div slot="secondary">Secondary</div>${bottom}`;
      if (mode === "ssr") {
        const markup = renderScaffold({ layout: "split-pane", resizable: true, id: "sc" }, children);
        return new Response(wrapHtml(direction, `<div style="width:${width}px;height:480px">${markup}</div>`), { headers: { "content-type": "text/html" } });
      }
      if (mode === "preupgrade") {
        return new Response(wrapHtml(direction, `<div style="width:${width}px;height:480px"><m-scaffold id="sc" layout="split-pane" resizable>${children}</m-scaffold></div>`), { headers: { "content-type": "text/html" } });
      }
      return new Response(null, { status: 404 });
    },
  });
});

test.afterAll(() => {
  server?.stop(true);
});

test.use({ plainChromium: true, contextOptions: { deviceScaleFactor: 1 } });

test("scaffold drag handle", async ({ page, browserName: engineName }) => {
  const regression: string | undefined = undefined;
  assert(!regression || ["--regression=single-pane", "--regression=preview-bars", "--regression=third-pane"].includes(regression), "Unknown regression");
  assert(["chromium", "firefox", "webkit"].includes(engineName), `Unknown engine: ${engineName}`);

  let checks = 0;
  let maxUpgradeDelta = -1;
  let maxUpgradeCase = "";

  const checkSinglePane = async (page: Page) => {
    for (const dir of DIRECTIONS) {
      for (const [layout, selected, slots, options] of [
        ["list-detail", "detail", ["list", "detail"], {}],
        ["list-detail", "list", ["list", "detail"], { "fixed-pane-width": "300", "two-pane-min-width": "900" }],
        ["supporting-pane", "main", ["main", "supporting"], { "supporting-position": "leading" }],
        ["supporting-pane", "supporting", ["main", "supporting"], { "supporting-position": "trailing" }],
        ["split-pane", "secondary", ["primary", "secondary"], { "two-pane-min-width": "900" }],
      ] as const) {
        const attrs = { layout, pane: selected, ...options };
        await mountElement(page, dir, 600, attrs, [...slots]);
        const paneWidth = () => page.locator("#sc").locator(`.mtrl-scaffold__pane--${selected}`)
          .evaluate((pane) => pane.getBoundingClientRect().width);
        const baseline = await paneWidth();
        const tag = `${engineName} ${dir} ${layout} ${selected} single pane`;
        near(baseline, 552, 0.5, `${tag} baseline width`);
        for (const width of [undefined, "360", "0"]) {
          await mountElement(page, dir, 600, { ...attrs, resizable: "", ...(width === undefined ? {} : { "pane-width": width }) }, [...slots]);
          near(await paneWidth(), baseline, 0.5, `${tag} resizable width (pane-width: ${width ?? "unset"})`);
          assert(!(await readState(page)).handleVisible, `${tag} must hide the handle`);
          checks++;
        }
      }
    }
  };

  const checkUpgrade = async (page: Page, mode: "ssr" | "preupgrade", dir: Direction, bars?: "top" | "bottom" | "both") => {
    await page.setViewportSize({ width: 1240, height: 600 });
    await page.goto(`${server.url.href}?mode=${mode}&dir=${dir}&w=1200${bars ? `&bars=${bars}` : ""}`);
    const readBoxes = () => page.evaluate(() => {
      const sc = document.getElementById("sc")!;
      const p1 = sc.querySelector('[slot="primary"]')!.getBoundingClientRect();
      const p2 = sc.querySelector('[slot="secondary"]')!.getBoundingClientRect();
      const sr = sc.shadowRoot;
      const pill = sr?.querySelector(".mtrl-scaffold__handle-pill")?.getBoundingClientRect();
      const h = pill && pill.width > 0 && pill.height > 0 ? [pill.left, pill.top, pill.width, pill.height] : null;
      return {
        p1: [p1.left, p1.top, p1.width, p1.height],
        p2: [p2.left, p2.top, p2.width, p2.height],
        h,
      };
    });
    const before = await readBoxes();
    if (mode === "preupgrade") {
      // Read the painted pill. Computed insets are relative to its containing
      // block, which may be a grid row rather than the whole scaffold.
      const screenshot = await page.screenshot({ scale: "css" });
      before.h = await page.evaluate(async (png) => {
        const bytes = Uint8Array.from(atob(png), (byte) => byte.charCodeAt(0));
        const image = await createImageBitmap(new Blob([bytes], { type: "image/png" }));
        const canvas = new OffscreenCanvas(image.width, image.height);
        const context = canvas.getContext("2d")!;
        context.drawImage(image, 0, 0);
        const pixels = context.getImageData(0, 0, image.width, image.height).data;
        let left = image.width;
        let top = image.height;
        let right = -1;
        let bottom = -1;
        for (let offset = 0; offset < pixels.length; offset += 4) {
          if (pixels[offset] !== 17 || pixels[offset + 1] !== 189 || pixels[offset + 2] !== 231) continue;
          const pixel = offset / 4;
          const x = pixel % image.width;
          const y = Math.floor(pixel / image.width);
          left = Math.min(left, x);
          top = Math.min(top, y);
          right = Math.max(right, x);
          bottom = Math.max(bottom, y);
        }
        image.close();
        if (right < left) return null;
        const style = getComputedStyle(document.getElementById("sc")!, "::after");
        const width = parseFloat(style.width);
        const height = parseFloat(style.height);
        return [(left + right + 1 - width) / 2, (top + bottom + 1 - height) / 2, width, height];
      }, screenshot.toString("base64"));
    }
    assert(before.h !== null, `${engineName} ${mode} ${dir}: handle preview missing before define`);
    await page.evaluate((cssText) => {
      const { defineScaffold, registerStyles } = (window as unknown as {
        __dragTest: { defineScaffold: () => void; registerStyles: (s: Record<string, string>) => void };
      }).__dragTest;
      registerStyles({ scaffold: cssText });
      defineScaffold();
    }, css);
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
    const after = await readBoxes();
    assert(after.h !== null, `${engineName} ${mode} ${dir}: handle missing after define`);
    const d1 = Math.max(...before.p1.map((v, i) => Math.abs(v - after.p1[i]!)));
    const d2 = Math.max(...before.p2.map((v, i) => Math.abs(v - after.p2[i]!)));
    const dh = Math.max(...before.h.map((v, i) => Math.abs(v - after.h![i]!)));
    const d = Math.max(d1, d2, dh);
    const tag = `${engineName} ${mode} ${dir} 1200px${bars ? ` ${bars} bars` : ""}`;
    if (d > maxUpgradeDelta) { maxUpgradeDelta = d; maxUpgradeCase = tag; }
    if (bars) console.log(`${tag}: handle centre y ${before.h[1]! + before.h[3]! / 2} → ${after.h[1]! + after.h[3]! / 2}`);
    assert(d <= 0.5, `${tag} shifted ${d.toFixed(2)}px (p1=${d1.toFixed(2)}, p2=${d2.toFixed(2)}, handle=${dh.toFixed(2)})`);
    checks++;
  };

  const checkPreviewBars = async (page: Page) => {
    for (const dir of DIRECTIONS) {
      for (const bars of ["top", "bottom", "both"] as const) await checkUpgrade(page, "preupgrade", dir, bars);
    }
  };

  const checkDragHandle = async (page: Page) => {
    // 1. Default off: no handle without resizable
    await mountElement(page, "ltr", 1200, { layout: "list-detail" }, ["list", "detail"]);
    {
      const st = await readState(page);
      assert.equal(st.handleVisible, false, `${engineName}: handle must not render by default`);
      assert.equal(st.paneWidth, null);
      checks++;
    }

    // 2. Pointer drag, RTL mirroring, rAF throttling, and pill dimensions across LTR / dir-rtl / css-rtl
    for (const dir of DIRECTIONS) {
      const isRtl = dir !== "ltr";
      await mountElement(page, dir, 1200, { layout: "split-pane", resizable: "" }, ["primary", "secondary"]);
      const initial = await readState(page);
      assert.equal(initial.handleVisible, true, `${engineName} ${dir}: handle visible`);
      assert.equal(initial.role, "separator");
      near(initial.handleRect!.width, 48, 1, `${engineName} ${dir} touch target width`);
      near(initial.handleRect!.height, 48, 1, `${engineName} ${dir} touch target height`);
      near(initial.pillRect!.width, 4, 1, `${engineName} ${dir} rest pill width`);
      near(initial.pillRect!.height, 48, 1, `${engineName} ${dir} rest pill height`);
      assert(initial.controls && initial.controls.length > 0, `${engineName} ${dir}: aria-controls set`);

      // Drag +80px in LTR (grows primary), -80px in RTL (grows primary)
      const startW = initial.primary!.width;
      await dragHandleBy(page, isRtl ? -80 : 80, 10);
      const after = await readState(page);
      near(after.primary!.width, startW + 80, 2, `${engineName} ${dir} pointer drag primary width`);
      near(Number(after.valuenow), startW + 80, 2, `${engineName} ${dir} aria-valuenow`);
      assert.equal(after.valuetext, `${after.valuenow} pixels`);
      const commits = after.events.filter((e) => e.phase === "commit");
      assert(commits.length >= 1, `${engineName} ${dir}: commit event fired`);
      // Verify at most one phase:"drag" emission per animation frame
      const dragEvents = after.events.filter((e) => e.phase === "drag");
      const frames = new Set(dragEvents.map((e) => e.frame));
      assert.equal(frames.size, dragEvents.length, `${engineName} ${dir}: phase:drag fired more than once in the same frame`);

      // Condition 3: toggle with no snapAnchors in split-pane cycles to centered split and back to last width
      const c = await getHandleCenter(page);
      await page.mouse.click(c.x, c.y);
      await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
      const centered = await readState(page);
      near(centered.primary!.width, 564, 2, `${engineName} ${dir} split-pane tap toggles to center`);
      const c2 = await getHandleCenter(page);
      await page.mouse.click(c2.x, c2.y);
      await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
      const back = await readState(page);
      near(back.primary!.width, startW + 80, 2, `${engineName} ${dir} second tap returns to last width`);
      checks += 3;
    }

    // 3. Keyboard model in LTR, dir="rtl", and CSS-inherited direction: rtl
    for (const dir of DIRECTIONS) {
      const isRtl = dir !== "ltr";
      await mountElement(page, dir, 1200, { layout: "list-detail", resizable: "" }, ["list", "detail"]);
      const handle = page.locator("#sc").locator(".mtrl-scaffold__handle");
      await handle.focus();
      // Blocker 5: default accessible name names the controlled pane ("Resize List pane")
      const defaultLabel = await handle.getAttribute("aria-label");
      assert(defaultLabel && /list/i.test(defaultLabel), `${engineName} ${dir}: default handle label must name controlled pane, got ${JSON.stringify(defaultLabel)}`);
      // Grow by 24px (ArrowRight in LTR, ArrowLeft in RTL)
      await page.keyboard.press(isRtl ? "ArrowLeft" : "ArrowRight");
      let st = await readState(page);
      near(st.list!.width, 436, 1, `${engineName} ${dir} Arrow +24px`);
      // Shift+Arrow grows by 48px -> 484
      await page.keyboard.press(isRtl ? "Shift+ArrowLeft" : "Shift+ArrowRight");
      st = await readState(page);
      near(st.list!.width, 484, 1, `${engineName} ${dir} Shift+Arrow +48px`);
      // Home collapses fixed pane to 0
      await page.keyboard.press("Home");
      st = await readState(page);
      assert.equal(st.paneWidth, 0, `${engineName} ${dir} Home collapses fixed pane`);
      assert.equal(st.list, null, `${engineName} ${dir} collapsed list is hidden`);
      assert.equal(st.valuetext, "Collapsed");
      assert.equal(st.handleVisible, true, `${engineName} ${dir} handle remains visible when collapsed`);
      // Enter restores the exact width before collapse (484px)
      await page.keyboard.press("Enter");
      st = await readState(page);
      near(st.paneWidth!, 484, 1, `${engineName} ${dir} Enter restores width before collapse (484px)`);
      assert.notEqual(st.list, null);
      // End jumps to max
      await page.keyboard.press("End");
      st = await readState(page);
      near(st.list!.width, Number(st.valuemax), 1, `${engineName} ${dir} End jumps to valuemax`);
      checks += 5;
    }

    // 4. Snap anchors (360, 412, center), fixed-pane drag collapse, double-tap & long-press
    {
      await mountElement(page, "ltr", 1200, { layout: "list-detail", resizable: "", "snap-anchors": "true" }, ["list", "detail"]);
      // Drag near 360 (start 412, drag -50 -> 362 -> snaps to 360)
      await dragHandleBy(page, -50);
      let st = await readState(page);
      assert.equal(st.paneWidth, 360, `${engineName}: snaps to 360`);
      assert.equal(st.events.at(-1)?.anchor, 360);
      // Tap cycles 360 -> 412 -> center (564) -> 360
      const tap = async () => {
        const c = await getHandleCenter(page);
        await page.mouse.click(c.x, c.y);
        await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
        return readState(page);
      };
      st = await tap();
      assert.equal(st.paneWidth, 412, `${engineName}: tap cycles to 412`);
      st = await tap();
      near(st.paneWidth!, 564, 1, `${engineName}: tap cycles to center`);
      assert.equal(st.events.at(-1)?.anchor, "center");
      // Drag below collapse threshold (< 180px): 564 - 420 = 144 -> collapses to 0
      await dragHandleBy(page, -420);
      st = await readState(page);
      assert.equal(st.paneWidth, 0, `${engineName}: drag below 180 collapses to 0`);
      assert.equal(st.events.at(-1)?.collapsed, true);
      checks += 4;

      // double-tap toggle
      await mountElement(page, "ltr", 1200, { layout: "list-detail", resizable: "", "resize-toggle": "double-tap" }, ["list", "detail"]);
      const dc = await getHandleCenter(page);
      await page.mouse.click(dc.x, dc.y);
      let dst = await readState(page);
      assert.equal(dst.paneWidth, null, `${engineName}: single tap does not toggle in double-tap mode`);
      await page.mouse.click(dc.x, dc.y);
      dst = await readState(page);
      assert.equal(dst.paneWidth, 0, `${engineName}: double-tap toggles collapse`);
      checks++;

      // long-press toggle
      await mountElement(page, "ltr", 1200, { layout: "list-detail", resizable: "", "resize-toggle": "long-press" }, ["list", "detail"]);
      const lc = await getHandleCenter(page);
      await page.mouse.move(lc.x, lc.y);
      await page.mouse.down();
      await page.waitForTimeout(560);
      await page.mouse.up();
      const lst = await readState(page);
      assert.equal(lst.paneWidth, 0, `${engineName}: long-press toggles collapse`);
      checks++;
    }

    // 5. Runtime attribute changes + persistent vs temporary across breakpoint transitions (Condition 4)
    for (const rmode of ["persistent", "temporary"] as const) {
      await mountElement(page, "ltr", 1200, { layout: "list-detail" }, ["list", "detail"]);
      // Enable resizable, pane-width, snap-anchors at runtime
      await page.evaluate((m) => {
        const sc = document.getElementById("sc")!;
        sc.setAttribute("resize-mode", m);
        sc.setAttribute("resizable", "");
        sc.setAttribute("pane-width", "480");
        sc.setAttribute("snap-anchors", "360,412,center");
      }, rmode);
      await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
      let st = await readState(page);
      assert.equal(st.handleVisible, true);
      near(st.list!.width, 480, 1, `${engineName} ${rmode} runtime pane-width=480`);

      // Shrink below two panes (500px compact) -> handle hidden
      await page.evaluate(() => { document.getElementById("host")!.style.width = "500px"; });
      await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
      st = await readState(page);
      assert.equal(st.handleVisible, false, `${engineName} ${rmode} handle hidden at 500px`);

      // Widen back to 1200px
      await page.evaluate(() => { document.getElementById("host")!.style.width = "1200px"; });
      await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
      st = await readState(page);
      assert.equal(st.handleVisible, true, `${engineName} ${rmode} handle visible again at 1200px`);
      if (rmode === "persistent") {
        near(st.list!.width, 480, 1, `${engineName} persistent keeps 480px across breakpoint`);
      } else {
        assert.equal(st.paneWidth, null, `${engineName} temporary resets width across breakpoint`);
        near(st.list!.width, 412, 1, `${engineName} temporary returns to 412px default`);
      }

      // Remove resizable & snap-anchors at runtime
      await page.evaluate(() => {
        const sc = document.getElementById("sc")!;
        sc.removeAttribute("snap-anchors");
        sc.removeAttribute("pane-width");
        sc.removeAttribute("resizable");
      });
      await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
      st = await readState(page);
      assert.equal(st.handleVisible, false, `${engineName} ${rmode} removing resizable hides handle`);
      checks += 3;
    }

    // 6. Declarative SSR and hand-written pre-upgrade in LTR, dir="rtl", and CSS-inherited direction: rtl (Blocker 4)
    for (const mode of ["ssr", "preupgrade"] as const) {
      for (const dir of DIRECTIONS) {
        await checkUpgrade(page, mode, dir);
      }
    }

    // 7. Blocker 1: fixed-pane-width and two-pane-min-width + resizable show the handle and support arrows
    {
      await mountElement(page, "ltr", 1200, { layout: "list-detail", resizable: "", "fixed-pane-width": "400" }, ["list", "detail"]);
      let st = await readState(page);
      assert.equal(st.handleVisible, true, `${engineName}: fixed-pane-width=400 + resizable must show handle`);
      near(st.list!.width, 400, 1, `${engineName}: fixed-pane-width=400 initial width`);
      await page.locator("#sc").locator(".mtrl-scaffold__handle").focus();
      await page.keyboard.press("ArrowRight");
      st = await readState(page);
      near(st.list!.width, 424, 1, `${engineName}: fixed-pane-width=400 + ArrowRight -> 424`);

      await mountElement(page, "ltr", 800, { layout: "list-detail", resizable: "", "two-pane-min-width": "760" }, ["list", "detail"]);
      st = await readState(page);
      assert.equal(st.handleVisible, true, `${engineName}: two-pane-min-width=760 at 800px + resizable must show handle`);
      near(st.list!.width, 360, 1, `${engineName}: two-pane-min-width=760 at 800px initial width`);
      await page.locator("#sc").locator(".mtrl-scaffold__handle").focus();
      await page.keyboard.press("ArrowRight");
      st = await readState(page);
      near(st.list!.width, 384, 1, `${engineName}: two-pane-min-width=760 + ArrowRight -> 384`);
      checks += 2;
    }

    // 8. Blocker 2: runtime handle-label change keeps live width, removal restores default, persistent survives 1200>900>500>1200
    {
      await mountElement(page, "ltr", 1200, { layout: "list-detail", resizable: "", "resize-mode": "persistent" }, ["list", "detail"]);
      await page.evaluate(() => {
        const sc = document.getElementById("sc") as HTMLElement & { setPaneWidth: (w: number) => void };
        sc.setPaneWidth(500);
        sc.setAttribute("handle-label", "Custom splitter");
      });
      await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
      let st = await readState(page);
      near(st.list!.width, 500, 1, `${engineName}: changing handle-label must preserve live width 500px`);
      let hLabel = await page.locator("#sc").locator(".mtrl-scaffold__handle").getAttribute("aria-label");
      assert.equal(hLabel, "Custom splitter");

      await page.evaluate(() => { document.getElementById("sc")!.removeAttribute("handle-label"); });
      await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
      hLabel = await page.locator("#sc").locator(".mtrl-scaffold__handle").getAttribute("aria-label");
      assert(hLabel && hLabel !== "Custom splitter" && /list/i.test(hLabel), `${engineName}: removing handle-label restores default pane label, got ${JSON.stringify(hLabel)}`);

      // 1200 -> set 808 -> 900 -> 500 -> 1200 must restore 808
      await page.evaluate(() => {
        (document.getElementById("sc") as HTMLElement & { setPaneWidth: (w: number) => void }).setPaneWidth(808);
      });
      await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
      for (const w of [900, 500, 1200]) {
        await page.evaluate((px) => { document.getElementById("host")!.style.width = `${px}px`; }, w);
        await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
      }
      st = await readState(page);
      near(st.list!.width, 808, 1, `${engineName}: persistent width 808px survives 1200>900>500>1200 sweep`);
      checks += 3;
    }

    // 9. Blocker 3: collapsing focused pane moves focus to handle; collapsed handle has 48/48 unclipped centerline hits
    {
      await mountElement(page, "ltr", 1200, { layout: "list-detail", resizable: "" }, ["list", "detail"]);
      const focusAndHit = await page.evaluate(async () => {
        const sc = document.getElementById("sc") as HTMLElement & { setPaneWidth: (w: number) => void };
        const btn = document.createElement("button");
        btn.id = "list-btn";
        btn.textContent = "Item";
        sc.querySelector('[slot="list"]')!.append(btn);
        btn.focus();
        sc.setPaneWidth(0);
        await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
        const sr = sc.shadowRoot!;
        const handle = sr.querySelector(".mtrl-scaffold__handle")!;
        const focusedHandle = document.activeElement === sc && sr.activeElement === handle;
        const r = handle.getBoundingClientRect();
        const midY = r.top + r.height / 2;
        let hits = 0;
        for (let i = 0; i < 48; i++) {
          const x = r.left + i + 0.5;
          const el = sr.elementFromPoint(x, midY);
          if (el === handle || (el && handle.contains(el))) hits++;
        }
        return { focusedHandle, hits, width: r.width, height: r.height };
      });
      assert.equal(focusAndHit.focusedHandle, true, `${engineName}: collapsing focused pane must move focus to handle`);
      assert.equal(focusAndHit.hits, 48, `${engineName}: collapsed handle centerline hit count must be 48/48, got ${focusAndHit.hits}/48`);
      checks += 2;
    }

    // 10. Blocker 5: APG Enter collapses and restores exact pre-collapse width even with snap-anchors enabled
    {
      await mountElement(page, "ltr", 1200, { layout: "list-detail", resizable: "", "snap-anchors": "true" }, ["list", "detail"]);
      // Tap to 564 (center), then Enter collapses to 0, then Enter restores 564
      const c = await getHandleCenter(page);
      await page.mouse.click(c.x, c.y);
      await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
      let st = await readState(page);
      near(st.paneWidth!, 564, 1, `${engineName}: pointer tap cycles 412 -> 564`);
      await page.locator("#sc").locator(".mtrl-scaffold__handle").focus();
      await page.keyboard.press("Enter");
      st = await readState(page);
      assert.equal(st.paneWidth, 0, `${engineName}: APG Enter collapses from 564 to 0 even with snap-anchors`);
      await page.keyboard.press("Enter");
      st = await readState(page);
      near(st.paneWidth!, 564, 1, `${engineName}: APG Enter restores 564 (not 360)`);
      checks += 2;
    }
  };

  const checkThirdPane = async (page: Page) => {
    for (const dir of DIRECTIONS) {
      for (const [layout, side, pane, other] of [
        ["list-detail", "leading", "list", "detail"],
        ["split-pane", "leading", "primary", "secondary"],
        ["supporting-pane", "leading", "supporting", "main"],
        ["supporting-pane", "trailing", "supporting", "main"],
      ] as const) {
        const label = `${engineName} ${layout} ${side} ${dir}`;
        const bar = `${pane}-top`;
        await mountElement(page, dir, 1600, {
          layout, resizable: "", "extra-open": "", "measure-rulers": "", "pane-bars": bar,
          ...(layout === "supporting-pane" ? { "supporting-position": side } : {}),
        }, [pane, other, "extra", bar]);
        const before = await readState(page);
        assert(before.handleVisible && before[pane] && before[other] && before.extra, label);
        near(before.extra.width, 400, 0.5, `${label}: extra width`);
        const leading = side === "trailing" ? other : pane;
        const trailing = side === "trailing" ? pane : other;
        const boundary = (reading: typeof before) => dir === "ltr"
          ? (reading[leading]!.right + reading[trailing]!.left) / 2
          : (reading[leading]!.left + reading[trailing]!.right) / 2;
        near((await getHandleCenter(page)).x, boundary(before), 0.5, `${label}: handle before drag`);
        await dragHandleBy(page, 96 * (dir === "ltr" ? 1 : -1) * (side === "trailing" ? -1 : 1));
        const after = await readState(page);
        near(after[pane]!.width, before[pane].width + 96, 0.5, `${label}: controlled pane grows`);
        near(after[other]!.width, before[other].width - 96, 0.5, `${label}: adjacent pane shrinks`);
        assert.deepEqual(after.extra, before.extra, `${label}: extra pane stays put`);
        near((await getHandleCenter(page)).x, boundary(after), 0.5, `${label}: handle after drag`);
        near(after.barWidth!, after[pane]!.width, 0.5, `${label}: pane bar follows controlled pane`);
        for (const name of [pane, other, "extra"] as const) {
          near(after.rulerWidths[name]!, after[name]!.width, 0.5, `${label}: pane ruler ${name}`);
          near(after.cssRulerWidths[name]!, after[name]!.width, 0.5, `${label}: CSS pane ruler ${name}`);
        }
        await page.evaluate(async () => {
          const sc = document.getElementById("sc") as HTMLElement & { setPaneWidth: (width: number) => void };
          sc.setPaneWidth(1400);
          await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        });
        const clamped = await readState(page);
        near(clamped[other]!.width, 320, 0.5, `${label}: clamp keeps 320px for the adjacent pane`);
        assert.deepEqual(clamped.extra, before.extra, `${label}: clamping keeps the extra pane in place`);
        console.log(`${label}: ${pane} ${before[pane].width} → ${after[pane]!.width}px, ${other} ${before[other].width} → ${after[other]!.width}px, extra ${after.extra!.width}px unchanged`);
        checks++;
      }
    }
  };

  const checkRulersAfterDrag = async (page: Page) => {
    for (const dir of DIRECTIONS) {
      for (const [layout, pane, other] of [
        ["list-detail", "list", "detail"], ["split-pane", "primary", "secondary"],
      ] as const) {
        const label = `${engineName} ${layout} ${dir}`;
        await mountElement(page, dir, 1200, { layout, resizable: "", "measure-rulers": "" }, [pane, other, "top", "bottom", "leading"]);
        await page.evaluate(async () => {
          const sc = document.getElementById("sc")!;
          sc.querySelector<HTMLElement>('[slot="top"]')!.style.height = "64px";
          sc.querySelector<HTMLElement>('[slot="bottom"]')!.style.height = "40px";
          sc.querySelector<HTMLElement>('[slot="leading"]')!.style.width = "80px";
          await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        });
        const before = await readState(page);
        assert.deepEqual(before.regionRulers, { barTop: 64, barBottom: 40, railEdge: 80, titleRuler: 104 }, label);
        await dragHandleBy(page, dir === "ltr" ? 96 : -96);
        const after = await readState(page);
        near(after[pane]!.width - before[pane]!.width, 96, 0.5, `${label}: controlled pane grows`);
        near(after[other]!.width - before[other]!.width, -96, 0.5, `${label}: adjacent pane shrinks`);
        assert.deepEqual(after.regionRulers, before.regionRulers, `${label}: region rulers stay constant`);
        for (const name of [pane, other]) {
          near(before.rulerWidths[name]!, before[name]!.width, 0.5, `${label}: pane ruler before drag`);
          near(before.cssRulerWidths[name]!, before[name]!.width, 0.5, `${label}: CSS pane ruler before drag`);
          near(after.rulerWidths[name]!, after[name]!.width, 0.5, `${label}: pane ruler after drag`);
          near(after.cssRulerWidths[name]!, after[name]!.width, 0.5, `${label}: CSS pane ruler after drag`);
        }
        console.log(`${label}: pane rulers follow the 96px drag, region rulers remain 64/40/80/104px`);
        checks++;
      }
    }
  };

  if (!regression || regression === "--regression=single-pane") await checkSinglePane(page);
  if (!regression || regression === "--regression=preview-bars") await checkPreviewBars(page);
  if (!regression) {
    await checkDragHandle(page);
    await checkRulersAfterDrag(page);
  }
  if (!regression || regression === "--regression=third-pane") await checkThirdPane(page);
  if (checks === 0) throw new Error(`${engineName}: no scaffold drag-handle checks ran`);
  console.log(`${engineName}: ${checks} drag-handle checks passed (max upgrade delta = ${Math.max(0, maxUpgradeDelta).toFixed(4)}px, case: ${maxUpgradeCase || "n/a"}).`);
});
