// Browser check for scaffold split-pane layout (#986):
//   - Widths: 599 (compact), 600, 839, 840, 1200, 1600 px
//   - Rails: none (0 px), collapsed (80 px), expanded (280 px), plus trailing rail
//   - Modes: factory (createScaffold), element (<m-scaffold> shadow DOM),
//     declarative SSR (renderScaffold), and hand-written pre-upgrade CSS
//   - Directions: LTR, dir="rtl", and CSS-inherited direction: rtl
//   - Engines: Chromium, Firefox, WebKit
//
//   bun run scripts/check-scaffold-split-pane.ts
//   bun run scripts/check-scaffold-split-pane.ts --engine=firefox
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { chromium, firefox, webkit, type Page } from "playwright";
import * as sass from "sass";
import { registerStyles } from "../src/elements/styles";
import { renderScaffold } from "../src/components/scaffold/server";

const root = resolve(import.meta.dir, "..");
const engines = { chromium, firefox, webkit };
const named = process.argv.find((arg) => arg.startsWith("--engine="))?.split("=")[1];
if (!named) {
  for (const engine of Object.keys(engines)) {
    const run = Bun.spawnSync(["bun", "run", "scripts/check-scaffold-split-pane.ts", `--engine=${engine}`], {
      cwd: root,
      stdio: ["ignore", "inherit", "inherit"],
    });
    if (run.exitCode !== 0) process.exit(run.exitCode ?? 1);
  }
  console.log("Scaffold split-pane check passed in all three engines.");
  process.exit(0);
}
assert(named in engines, `Unknown engine: ${named}`);
const engineName = named as keyof typeof engines;

const css = sass.compileString('@use "components/scaffold";', {
  loadPaths: [resolve(root, "src/styles")],
  style: "compressed",
  logger: sass.Logger.silent,
}).css;
registerStyles({ scaffold: css });

const bundle = await Bun.build({
  entrypoints: ["split-pane-entry.ts"],
  target: "browser",
  format: "iife",
  plugins: [{
    name: "split-pane-check",
    setup(plugin) {
      plugin.onResolve({ filter: /^split-pane-entry\.ts$/ }, () => ({ path: "split-pane-entry.ts", namespace: "virtual" }));
      plugin.onLoad({ filter: /^split-pane-entry\.ts$/, namespace: "virtual" }, () => ({
        contents: `
          import createScaffold from ${JSON.stringify(resolve(root, "src/core/layout/scaffold/scaffold.ts"))};
          import { defineScaffold } from ${JSON.stringify(resolve(root, "src/components/scaffold/element.ts"))};
          import { registerStyles } from ${JSON.stringify(resolve(root, "src/elements/styles.ts"))};
          window.__scaffoldTest = { createScaffold, defineScaffold, registerStyles };
        `,
        loader: "ts",
      }));
    },
  }],
});
assert(bundle.success, bundle.logs.map(String).join("\n"));
const scriptText = await bundle.outputs[0]!.text();

type Direction = "ltr" | "dir-rtl" | "css-rtl";
type RailMode = "none" | "collapsed" | "expanded";
type Measurement = {
  frame: { left: number; right: number; width: number };
  primary: { left: number; right: number; width: number; height: number } | null;
  secondary: { left: number; right: number; width: number; height: number } | null;
  rail: { left: number; right: number; width: number } | null;
  trailing: { left: number; right: number; width: number } | null;
  visible: string[];
  size: string;
};

const RAIL_WIDTH: Record<RailMode, number> = { none: 0, collapsed: 80, expanded: 280 };
const WIDTHS = [600, 839, 840, 1200, 1600] as const;
const DIRECTIONS: readonly Direction[] = ["ltr", "dir-rtl", "css-rtl"];
const RAILS: readonly RailMode[] = ["none", "collapsed", "expanded"];

const wrapHtml = (direction: Direction, body: string, includeScript = true): string => {
  const htmlDir = direction === "dir-rtl" ? ' dir="rtl"' : "";
  const wrapStyle = direction === "css-rtl" ? "direction:rtl;" : "";
  return `<!doctype html><html${htmlDir}><head><meta charset="utf-8"><style>
    *{box-sizing:border-box}
    html,body{margin:0;padding:0;height:100%}
    #host{${wrapStyle}height:480px}
    .test-rail{height:100%}
  </style><style id="scaffold-css">${css}</style></head><body><div id="host">${body}</div>${includeScript ? `<script src="/bundle.js"></script>` : ""}</body></html>`;
};

const server = Bun.serve({
  hostname: "127.0.0.1",
  port: 0,
  fetch(request) {
    const url = new URL(request.url);
    if (url.pathname === "/bundle.js") {
      return new Response(scriptText, { headers: { "content-type": "text/javascript" } });
    }
    const direction = (url.searchParams.get("dir") ?? "ltr") as Direction;
    const width = Number(url.searchParams.get("w") ?? "1200");
    const rail = (url.searchParams.get("rail") ?? "none") as RailMode;
    const mode = url.searchParams.get("mode") ?? "blank";
    if (mode === "blank") {
      return new Response(wrapHtml(direction, ""), { headers: { "content-type": "text/html" } });
    }
    const railHtml = rail === "none" ? "" : `<div slot="leading" class="test-rail" style="width:${RAIL_WIDTH[rail]}px">Rail</div>`;
    const children = `${railHtml}<div slot="primary">Primary</div><div slot="secondary">Secondary</div>`;
    if (mode === "ssr") {
      const markup = renderScaffold({ layout: "split-pane", id: "sc" }, children);
      const html = wrapHtml(direction, `<div style="width:${width}px;height:480px">${markup}</div>`, true);
      return new Response(html, { headers: { "content-type": "text/html" } });
    }
    if (mode === "preupgrade") {
      const html = wrapHtml(
        direction,
        `<div style="width:${width}px;height:480px"><m-scaffold id="sc" layout="split-pane">${children}</m-scaffold></div>`,
        true,
      );
      return new Response(html, { headers: { "content-type": "text/html" } });
    }
    return new Response(null, { status: 404 });
  },
});

const near = (actual: number, expected: number, tolerance: number, label: string): void => {
  assert(
    Math.abs(actual - expected) <= tolerance,
    `${label}: expected ${expected.toFixed(2)} ±${tolerance}, got ${actual.toFixed(2)} (delta ${(actual - expected).toFixed(2)})`,
  );
};

async function measureFactoryOrElement(
  page: Page,
  kind: "factory" | "element",
  width: number,
  rail: RailMode,
  direction: Direction,
  opts: { trailing?: number; twoPaneMinWidth?: number } = {},
): Promise<Measurement> {
  await page.setViewportSize({ width: Math.max(width + 40, 800), height: 600 });
  await page.goto(`${server.url.href}?mode=blank&dir=${direction}`);
  return await page.evaluate(
    async ({ kind, width, railWidth, trailingWidth, twoPaneMinWidth, cssText }) => {
      const { createScaffold, defineScaffold, registerStyles } = (window as unknown as {
        __scaffoldTest: {
          createScaffold: (cfg: Record<string, unknown>) => { element: HTMLElement; getVisible: () => string[]; getSize: () => string };
          defineScaffold: () => void;
          registerStyles: (s: Record<string, string>) => void;
        };
      }).__scaffoldTest;
      registerStyles({ scaffold: cssText });
      defineScaffold();

      const host = document.getElementById("host")!;
      host.style.width = `${width}px`;
      host.innerHTML = "";

      const makeRail = (w: number, slot?: string): HTMLElement => {
        const el = document.createElement("div");
        el.className = "test-rail";
        el.style.width = `${w}px`;
        el.textContent = "Rail";
        if (slot) el.setAttribute("slot", slot);
        return el;
      };

      let frameEl: HTMLElement;
      let primaryEl: HTMLElement | null;
      let secondaryEl: HTMLElement | null;
      let railEl: HTMLElement | null = null;
      let trailingEl: HTMLElement | null = null;
      let visible: string[];
      let size: string;

      if (kind === "factory") {
        const p1 = document.createElement("div");
        p1.textContent = "Primary";
        const p2 = document.createElement("div");
        p2.textContent = "Secondary";
        const leading = railWidth > 0 ? makeRail(railWidth) : undefined;
        const trailing = trailingWidth > 0 ? makeRail(trailingWidth) : undefined;
        const sc = createScaffold({
          layout: "split-pane",
          panes: { primary: p1, secondary: p2 },
          leading,
          trailing,
          ...(twoPaneMinWidth !== undefined ? { twoPaneMinWidth } : {}),
          container: host,
        });
        await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
        frameEl = sc.element;
        primaryEl = sc.element.querySelector(".mtrl-scaffold__pane--primary");
        secondaryEl = sc.element.querySelector(".mtrl-scaffold__pane--secondary");
        railEl = sc.element.querySelector(".mtrl-scaffold__leading");
        trailingEl = sc.element.querySelector(".mtrl-scaffold__trailing");
        visible = sc.getVisible();
        size = sc.getSize();
      } else {
        const sc = document.createElement("m-scaffold") as HTMLElement & { visible: string[]; size: string };
        sc.setAttribute("layout", "split-pane");
        if (twoPaneMinWidth !== undefined) sc.setAttribute("two-pane-min-width", String(twoPaneMinWidth));
        if (railWidth > 0) sc.append(makeRail(railWidth, "leading"));
        if (trailingWidth > 0) sc.append(makeRail(trailingWidth, "trailing"));
        const p1 = document.createElement("div");
        p1.setAttribute("slot", "primary");
        p1.textContent = "Primary";
        const p2 = document.createElement("div");
        p2.setAttribute("slot", "secondary");
        p2.textContent = "Secondary";
        sc.append(p1, p2);
        host.append(sc);
        await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
        const sr = sc.shadowRoot!;
        frameEl = sr.querySelector(".mtrl-scaffold")!;
        primaryEl = sr.querySelector(".mtrl-scaffold__pane--primary");
        secondaryEl = sr.querySelector(".mtrl-scaffold__pane--secondary");
        railEl = sr.querySelector(".mtrl-scaffold__leading");
        trailingEl = sr.querySelector(".mtrl-scaffold__trailing");
        visible = sc.visible;
        size = sc.size;
      }

      const rectOf = (el: HTMLElement | null) => {
        if (!el) return null;
        const r = el.getBoundingClientRect();
        return r.width > 0 || r.height > 0 ? { left: r.left, right: r.right, width: r.width, height: r.height } : null;
      };
      const fr = frameEl.getBoundingClientRect();
      return {
        frame: { left: fr.left, right: fr.right, width: fr.width },
        primary: rectOf(primaryEl),
        secondary: rectOf(secondaryEl),
        rail: rectOf(railEl),
        trailing: rectOf(trailingEl),
        visible,
        size,
      };
    },
    { kind, width, railWidth: RAIL_WIDTH[rail], trailingWidth: opts.trailing ?? 0, twoPaneMinWidth: opts.twoPaneMinWidth, cssText: css },
  );
}

const browser = await engines[engineName].launch();
let rowsChecked = 0;
let pane1At840Expanded: number | null = null;
try {
  const context = await browser.newContext();
  const page = await context.newPage();

  // 1. Core matrix: 5 widths x 3 rail modes x 3 directions x 2 modes (factory & element) = 90 rows
  for (const kind of ["factory", "element"] as const) {
    for (const direction of DIRECTIONS) {
      const isRtl = direction !== "ltr";
      for (const width of WIDTHS) {
        for (const rail of RAILS) {
          const m = await measureFactoryOrElement(page, kind, width, rail, direction);
          rowsChecked++;
          const tag = `${engineName} ${kind} ${direction} ${width}px rail=${rail}`;
          const railW = RAIL_WIDTH[rail];
          const expectedTwoPanes = width - railW - 48 >= 440;

          if (!expectedTwoPanes) {
            // 600px + 280px expanded rail: __panes = 272px < 440px fit floor -> 1 pane
            assert.deepEqual(m.visible, ["primary"], `${tag}: expected 1 pane fallback`);
            assert.notEqual(m.primary, null, `${tag}: primary should be visible`);
            assert.equal(m.secondary, null, `${tag}: secondary should be hidden`);
            continue;
          }

          assert.deepEqual(m.visible, ["primary", "secondary"], `${tag}: expected 2 panes`);
          assert(m.primary && m.secondary, `${tag}: both panes must have non-zero boxes`);

          const spacerLeft = isRtl ? m.secondary.right : m.primary.right;
          const spacerRight = isRtl ? m.primary.left : m.secondary.left;
          const spacerWidth = spacerRight - spacerLeft;
          const spacerCenter = (spacerLeft + spacerRight) / 2;
          const frameCenter = m.frame.left + m.frame.width / 2;

          near(spacerWidth, 24, 1, `${tag} spacer width`);
          near(spacerCenter, frameCenter, 1, `${tag} spacer center`);
          near(m.secondary.width, width / 2 - 36, 1, `${tag} secondary width`);
          near(m.primary.width, width / 2 - 36 - railW, 1, `${tag} primary width`);
          if (rail === "none" && width < 840) {
            near(m.primary.width, m.secondary.width, 1, `${tag} medium 50/50`);
          }
          if (railW > 0) {
            assert(m.rail, `${tag}: rail should be visible`);
            near(m.rail.width, railW, 1, `${tag} rail width`);
          }
          if (kind === "element" && direction === "ltr" && width === 840 && rail === "expanded") {
            pane1At840Expanded = m.primary.width;
          }
        }
      }
    }
  }

  // 2. Compact (< 600px) single-pane + show/dismiss/events + twoPaneMinWidth override
  {
    const m599 = await measureFactoryOrElement(page, "element", 599, "none", "ltr");
    assert.deepEqual(m599.visible, ["primary"], `${engineName} 599px compact should show 1 pane`);
    assert.equal(m599.size, "compact");
    rowsChecked++;

    const m839Min840 = await measureFactoryOrElement(page, "element", 839, "none", "ltr", { twoPaneMinWidth: 840 });
    assert.deepEqual(m839Min840.visible, ["primary"], `${engineName} twoPaneMinWidth=840 at 839px`);
    const m840Min840 = await measureFactoryOrElement(page, "element", 840, "none", "ltr", { twoPaneMinWidth: 840 });
    assert.deepEqual(m840Min840.visible, ["primary", "secondary"], `${engineName} twoPaneMinWidth=840 at 840px`);
    rowsChecked += 2;

    // Interaction: panerequest (cancelable), show('secondary'), dismiss()
    await page.setViewportSize({ width: 500, height: 600 });
    await page.goto(`${server.url.href}?mode=blank&dir=ltr`);
    const interaction = await page.evaluate(async () => {
      type TestScaffold = {
        on: (event: string, fn: (e: { from?: string; pane: string; visible?: string[]; preventDefault?: () => void }) => void) => void;
        show: (pane: string) => boolean;
        dismiss: () => boolean;
        getPane: () => string;
      };
      const { createScaffold } = (window as unknown as {
        __scaffoldTest: { createScaffold: (cfg: Record<string, unknown>) => TestScaffold };
      }).__scaffoldTest;
      const host = document.getElementById("host")!;
      host.style.width = "480px";
      const p1 = document.createElement("div"); p1.textContent = "P1";
      const p2 = document.createElement("div"); p2.textContent = "P2";
      const sc = createScaffold({ layout: "split-pane", panes: { primary: p1, secondary: p2 }, container: host });
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      const events: string[] = [];
      let block = true;
      sc.on("panerequest", (e) => { events.push(`req:${e.from}->${e.pane}`); if (block) e.preventDefault?.(); });
      sc.on("panechange", (e) => { events.push(`chg:${e.pane}:${(e.visible ?? []).join(",")}`); });
      const blocked = sc.show("secondary");
      block = false;
      const shown = sc.show("secondary");
      const afterShow = sc.getPane();
      const dismissed = sc.dismiss();
      const afterDismiss = sc.getPane();
      return { blocked, shown, afterShow, dismissed, afterDismiss, events };
    });
    assert.equal(interaction.blocked, false);
    assert.equal(interaction.shown, true);
    assert.equal(interaction.afterShow, "secondary");
    assert.equal(interaction.dismissed, true);
    assert.equal(interaction.afterDismiss, "primary");
    assert.deepEqual(interaction.events, [
      "req:primary->secondary",
      "req:primary->secondary",
      "chg:secondary:secondary",
      "req:secondary->primary",
      "chg:primary:primary",
    ]);
    rowsChecked++;
  }

  // 3. Trailing region present with split-pane (must not break or overflow)
  for (const kind of ["factory", "element"] as const) {
    for (const direction of ["ltr", "dir-rtl"] as const) {
      for (const width of [840, 1200] as const) {
        const m = await measureFactoryOrElement(page, kind, width, "none", direction, { trailing: 80 });
        rowsChecked++;
        const tag = `${engineName} ${kind} ${direction} ${width}px trailing=80`;
        assert.deepEqual(m.visible, ["primary", "secondary"], `${tag}: expected 2 panes`);
        assert(m.primary && m.secondary && m.trailing, `${tag}: panes and trailing must render`);
        assert(m.primary.left >= m.frame.left - 0.5 && m.primary.right <= m.frame.right + 0.5, `${tag}: primary within frame`);
        assert(m.secondary.left >= m.frame.left - 0.5 && m.secondary.right <= m.frame.right + 0.5, `${tag}: secondary within frame`);
        const spacer = direction === "ltr" ? m.secondary.left - m.primary.right : m.primary.left - m.secondary.right;
        near(spacer, 24, 1, `${tag} spacer width`);
      }
    }
  }
  // Both 80px leading + 80px trailing at 600px (__panes=392 < 440 -> 1 pane) and 840px (__panes=632 >= 440 -> 2 panes)
  {
    const m600Both = await measureFactoryOrElement(page, "element", 600, "collapsed", "ltr", { trailing: 80 });
    assert.deepEqual(m600Both.visible, ["primary"], `${engineName} 600px both rails falls back to 1 pane`);
    const m840Both = await measureFactoryOrElement(page, "element", 840, "collapsed", "ltr", { trailing: 80 });
    assert.deepEqual(m840Both.visible, ["primary", "secondary"], `${engineName} 840px both rails shows 2 panes`);
    rowsChecked += 2;
  }

  // 4. Declarative SSR (renderScaffold) and hand-written pre-upgrade CSS: <= 0.5px shift on upgrade
  for (const mode of ["ssr", "preupgrade"] as const) {
    for (const direction of DIRECTIONS) {
      for (const { width, rail } of [
        { width: 600, rail: "none" as const },
        { width: 600, rail: "collapsed" as const },
        { width: 1200, rail: "expanded" as const },
      ]) {
        await page.setViewportSize({ width: width + 40, height: 600 });
        await page.goto(`${server.url.href}?mode=${mode}&dir=${direction}&w=${width}&rail=${rail}`);
        const readBoxes = () => page.evaluate(() => {
          const sc = document.getElementById("sc")!;
          const p1 = sc.querySelector('[slot="primary"]')!.getBoundingClientRect();
          const p2 = sc.querySelector('[slot="secondary"]')!.getBoundingClientRect();
          return {
            p1: [p1.left, p1.top, p1.width, p1.height],
            p2: [p2.left, p2.top, p2.width, p2.height],
          };
        });
        const before = await readBoxes();
        await page.evaluate((cssText) => {
          const { defineScaffold, registerStyles } = (window as unknown as {
            __scaffoldTest: { defineScaffold: () => void; registerStyles: (s: Record<string, string>) => void };
          }).__scaffoldTest;
          registerStyles({ scaffold: cssText });
          defineScaffold();
        }, css);
        await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
        const after = await readBoxes();
        const delta1 = Math.max(...before.p1.map((v, i) => Math.abs(v - after.p1[i]!)));
        const delta2 = Math.max(...before.p2.map((v, i) => Math.abs(v - after.p2[i]!)));
        const tag = `${engineName} ${mode} ${direction} ${width}px rail=${rail}`;
        assert(delta1 <= 0.5, `${tag} primary shifted ${delta1.toFixed(2)}px (${before.p1} -> ${after.p1})`);
        assert(delta2 <= 0.5, `${tag} secondary shifted ${delta2.toFixed(2)}px (${before.p2} -> ${after.p2})`);
        rowsChecked++;
      }
    }
  }

  console.log(`${engineName}: ${rowsChecked} split-pane checks passed (840px + 280px expanded rail pane 1 = ${pane1At840Expanded?.toFixed(2)}px).`);
} finally {
  await browser.close();
  server.stop(true);
}
