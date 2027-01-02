#!/usr/bin/env bun
/**
 * Ripple wave origin under CSS zoom, nested zoom, RTL, CSS transform scale,
 * and open shadow roots across Chromium, Firefox, and WebKit. Also checks
 * which state layers paint while a hovered button is pressed.
 */
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { chromium, firefox, webkit, type Page } from "playwright";
import * as sass from "sass";
import { directionArmsPrelude, sassOptions } from "./build-styles";

const css = sass.compileString(
  directionArmsPrelude() + (await Bun.file("src/styles/main.scss").text()),
  sassOptions(),
).css;

const bundle = await Bun.build({
  entrypoints: ["ripple-zoom-entry.ts"],
  target: "browser",
  format: "iife",
  plugins: [
    {
      name: "ripple-zoom-entry",
      setup(builder) {
        builder.onResolve({ filter: /^ripple-zoom-entry\.ts$/ }, () => ({
          path: resolve("ripple-zoom-entry.ts"),
        }));
        builder.onLoad({ filter: /ripple-zoom-entry\.ts$/ }, () => ({
          loader: "ts",
          contents: `
            import {
              createButton,
              createCard,
              createFilterChip,
              createList,
              createFab,
              createIconButton,
              createButtonGroup,
              createNavigationBar,
              createNavigationRail,
            } from "./src/index";
            import { createRipple } from "./src/core/compose/features/ripple";
            Object.assign(window, {
              mtrl: {
                createButton,
                createCard,
                createFilterChip,
                createList,
                createFab,
                createIconButton,
                createButtonGroup,
                createNavigationBar,
                createNavigationRail,
                createRipple,
              },
            });
          `,
        }));
      },
    },
  ],
});
assert(bundle.success, String(bundle.logs));
const js = await bundle.outputs[0]!.text();

type CaseSpec = {
  id: string;
  label: string;
  outer: string;
  inner: string;
  dir?: "rtl";
  shadow?: boolean;
};

const cases: CaseSpec[] = [
  { id: "z1", label: "zoom 1", outer: "", inner: "" },
  { id: "z55", label: "zoom 0.55", outer: "zoom:0.55", inner: "" },
  { id: "z200", label: "zoom 2", outer: "zoom:2", inner: "" },
  { id: "z64", label: "nested 0.8x0.8", outer: "zoom:0.8", inner: "zoom:0.8" },
  { id: "rtl55", label: "rtl zoom 0.55", outer: "zoom:0.55", inner: "", dir: "rtl" },
  {
    id: "scale15",
    label: "transform scale(1.5)",
    outer: "transform:scale(1.5);transform-origin:top left",
    inner: "",
  },
  {
    id: "z125s15",
    label: "zoom 1.25 scale(1.5)",
    outer: "transform:scale(1.5);transform-origin:top left",
    inner: "zoom:1.25",
  },
  {
    id: "z80s05",
    label: "zoom 0.8 scale(0.5)",
    outer: "transform:scale(0.5);transform-origin:top left",
    inner: "zoom:0.8",
  },
  { id: "shadow55", label: "open shadow zoom 0.55", outer: "zoom:0.55", inner: "", shadow: true },
];

const names = [
  "button",
  "card",
  "chip",
  "list-item",
  "fab",
  "icon-button",
  "button-group-item",
  "navigation-bar",
  "navigation-rail",
] as const;

type RippleZoomAPI = {
  createButton: (config: { text: string; size: string; variant?: string }) => { element: HTMLElement };
  createCard: (config: {
    clickable: boolean;
    headline: string;
    subhead: string;
  }) => { element: HTMLElement };
  createFilterChip: (config: { label: string }) => {
    element: HTMLElement;
    action: HTMLElement;
  };
  createList: (config: {
    items: { id: string; headline: string }[];
  }) => { element: HTMLElement };
  createFab: (config: { icon: string; ariaLabel: string }) => { element: HTMLElement };
  createIconButton: (config: { icon: string; ariaLabel: string }) => { element: HTMLElement };
  createButtonGroup: (config: {
    size: string;
    variant: string;
    buttons: { value: string; text: string }[];
  }) => { element: HTMLElement };
  createNavigationBar: (config: {
    items: { id: string; label: string; icon: string }[];
  }) => { element: HTMLElement };
  createNavigationRail: (config: {
    items: { id: string; label: string; icon: string }[];
  }) => { element: HTMLElement };
  createRipple: () => { mount: (element: HTMLElement) => void };
};

async function checkButtonPressLayers(page: Page, engine: string): Promise<string[]> {
  const failures: string[] = [];
  const button = page.locator("#stage > button");
  const layer = () => button.evaluate((element) => Number(getComputedStyle(element, "::before").opacity));

  for (const variant of ["filled", "tonal"]) {
    await page.mouse.move(0, 0);
    await page.evaluate((variant) => {
      const { mtrl } = window as unknown as { mtrl: RippleZoomAPI };
      const { element } = mtrl.createButton({ text: "Press", size: "s", variant });
      document.getElementById("stage")!.replaceChildren(element);
    }, variant);
    const rest = await layer();
    await button.hover();
    await page.waitForFunction(() =>
      getComputedStyle(document.querySelector("#stage > button")!, "::before").opacity === "0.08",
    );
    const hovered = await layer();
    await page.mouse.down();

    let held: { layer: number; wave: number };
    try {
      held = await button.evaluate(async (element) => {
        const wave = element.querySelector(".mtrl-ripple-wave.active:not(.fade-out)")!;
        await Promise.all(wave.getAnimations().map((animation) => animation.finished));
        return {
          layer: Number(getComputedStyle(element, "::before").opacity),
          wave: Number(getComputedStyle(wave).opacity),
        };
      });
    } finally {
      await page.mouse.up();
    }

    await page.waitForFunction(() => {
      const button = document.querySelector("#stage > button")!;
      return !button.querySelector(".mtrl-ripple-wave") &&
        getComputedStyle(button, "::before").opacity === "0.08";
    });
    const released = await layer();
    const result = `${engine} ${variant}: rest=${rest}, hover=${hovered}, held=${held.layer}+${held.wave}, released=${released}`;
    console.log(result);
    if (rest !== 0 || hovered !== 0.08 || held.layer !== hovered || held.wave !== 0.1 || released !== hovered) {
      failures.push(result);
    }
  }
  return failures;
}

const engines = { chromium, firefox, webkit } as const;
const requested = process.argv.find((arg) => arg.startsWith("--engine="))?.split("=")[1];
if (requested) assert(requested in engines, `Unknown engine: ${requested}`);

const pressLayerFailures: string[] = [];
for (const [engineName, launcher] of Object.entries(engines)) {
  if (requested && requested !== engineName) continue;
  const browser = await launcher.launch({ headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1400, height: 1800 } });
    await page.setContent(
      `<!doctype html><html data-theme="baseline"><head><style>${css}</style><style>body{margin:0;padding:16px}</style></head><body><div id="stage"></div></body></html>`,
    );
    await page.addScriptTag({ content: js });

    pressLayerFailures.push(...await checkButtonPressLayers(page, engineName));

    let maxDist = 0;
    let count = 0;

    for (const c of cases) {
      await page.evaluate(
        ({ c, cssText }) => {
          const m = (window as unknown as { mtrl: RippleZoomAPI }).mtrl;
          const stage = document.getElementById("stage")!;
          stage.replaceChildren();
          const outer = document.createElement("div");
          outer.style.cssText = `max-width:520px;padding:12px;${c.outer}`;
          if (c.dir) outer.dir = c.dir;
          let host: HTMLElement | ShadowRoot = outer;
          if (c.inner) {
            const inner = document.createElement("div");
            inner.style.cssText = c.inner;
            outer.append(inner);
            host = inner;
          }
          if (c.shadow) {
            const shost = document.createElement("div");
            outer.append(shost);
            const sr = shost.attachShadow({ mode: "open" });
            const st = document.createElement("style");
            st.textContent = cssText;
            sr.append(st);
            host = sr;
          }

          const btn = m.createButton({ text: "A rather long button label", size: "l" });
          btn.element.dataset.probe = "button";

          const card = m.createCard({ clickable: true, headline: "Card", subhead: "Subtitle" });
          card.element.style.cssText = "width:220px;height:72px";
          card.element.dataset.probe = "card";

          const chip = m.createFilterChip({ label: "Filter chip item" });
          chip.action.dataset.probe = "chip";

          const list = m.createList({ items: [{ id: "a", headline: "First list item" }] });
          list.element.style.cssText = "width:220px";
          const listItem = list.element.querySelector<HTMLElement>(".mtrl-list__item")!;
          m.createRipple().mount(listItem);
          listItem.dataset.probe = "list-item";

          const fab = m.createFab({
            icon: "<svg viewBox='0 0 24 24'><path d='M19 13h-6v6h-2v-6H5v-2h6V5h2v6h6v2z'/></svg>",
            ariaLabel: "Add",
          });
          fab.element.dataset.probe = "fab";

          const iconBtn = m.createIconButton({
            icon: "<svg viewBox='0 0 24 24'><path d='M12 2L2 22h20L12 2z'/></svg>",
            ariaLabel: "Star",
          });
          iconBtn.element.dataset.probe = "icon-button";

          const group = m.createButtonGroup({
            size: "m",
            variant: "filled",
            buttons: [
              { value: "one", text: "First group item" },
              { value: "two", text: "Second" },
            ],
          });
          const groupBtn = group.element.querySelector<HTMLElement>("button")!;
          groupBtn.dataset.probe = "button-group-item";

          const navBar = m.createNavigationBar({
            items: [
              {
                id: "home",
                label: "Home",
                icon: "<svg viewBox='0 0 24 24'><path d='M10 20v-6h4v6h5v-8h3L12 3 2 12h3v8z'/></svg>",
              },
              {
                id: "search",
                label: "Search",
                icon: "<svg viewBox='0 0 24 24'><circle cx='11' cy='11' r='8'/></svg>",
              },
            ],
          });
          navBar.element.style.cssText = "width:260px";
          const navBarTarget = navBar.element.querySelector<HTMLElement>(
            ".mtrl-navigation-bar__indicator",
          )!;
          navBarTarget.dataset.probe = "navigation-bar";

          const navRail = m.createNavigationRail({
            items: [
              {
                id: "home",
                label: "Home",
                icon: "<svg viewBox='0 0 24 24'><path d='M10 20v-6h4v6h5v-8h3L12 3 2 12h3v8z'/></svg>",
              },
            ],
          });
          const navRailTarget = navRail.element.querySelector<HTMLElement>(
            ".mtrl-navigation-rail__indicator",
          )!;
          navRailTarget.dataset.probe = "navigation-rail";

          const grid = document.createElement("div");
          grid.style.cssText =
            "display:grid;grid-template-columns:1fr;justify-items:start;gap:12px;align-items:start";
          grid.append(
            btn.element,
            card.element,
            chip.element,
            list.element,
            fab.element,
            iconBtn.element,
            group.element,
            navBar.element,
            navRail.element,
          );
          host.append(grid);
          stage.append(outer);
          (window as unknown as { probeRoot: ParentNode }).probeRoot = host;
        },
        { c, cssText: css },
      );

      await page.waitForTimeout(50);

      for (const kind of names) {
        const targetRect = await page.evaluate((k) => {
          const root = (window as unknown as { probeRoot: ParentNode }).probeRoot;
          const el = root.querySelector<HTMLElement>(`[data-probe="${k}"]`)!;
          const r = el.getBoundingClientRect();
          return {
            x: Math.round(r.left + r.width * 0.75),
            y: Math.round(r.top + r.height * 0.5),
            width: r.width,
            height: r.height,
            offsetWidth: el.offsetWidth,
          };
        }, kind);
        await page.mouse.move(targetRect.x, targetRect.y);
        await page.mouse.down();
        const waveDelta = await page.evaluate(
          ({ k, pt }) => {
            const root = (window as unknown as { probeRoot: ParentNode }).probeRoot;
            const el = root.querySelector<HTMLElement>(`[data-probe="${k}"]`)!;
            const waves = el.querySelectorAll<HTMLElement>(
              ".mtrl-ripple-wave, .mtrl-navigation-bar__ripple, .mtrl-navigation-rail__ripple",
            );
            const wave = waves[waves.length - 1];
            if (!wave) return null;
            const er = el.getBoundingClientRect();
            const r = wave.getBoundingClientRect();
            const cx = r.left + r.width / 2;
            const cy = r.top + r.height / 2;
            const localW = parseFloat(wave.style.width);
            const localCx = parseFloat(wave.style.left) + localW / 2;
            const localCy = parseFloat(wave.style.top) + parseFloat(wave.style.height) / 2;
            const ratio = pt.offsetWidth ? pt.width / pt.offsetWidth : 1;
            const expectedSize = Math.max(pt.width, pt.height) * 2;
            return {
              dx: cx - pt.x,
              dy: cy - pt.y,
              dist: Math.hypot(cx - pt.x, cy - pt.y),
              sizeDelta: Math.abs(localW * ratio - expectedSize),
              unscaledDelta: Math.hypot(localCx - (pt.x - er.left), localCy - (pt.y - er.top)),
            };
          },
          { k: kind, pt: targetRect },
        );
        await page.mouse.up();
        assert(waveDelta, `${engineName} ${c.label} ${kind}: missing ripple wave`);
        maxDist = Math.max(maxDist, Math.abs(waveDelta.dx), Math.abs(waveDelta.dy));
        count++;
        assert(
          Math.abs(waveDelta.dx) <= 2 && Math.abs(waveDelta.dy) <= 2,
          `${engineName} ${c.label} ${kind}: wave centre off by (${waveDelta.dx.toFixed(2)}, ${waveDelta.dy.toFixed(2)}) px`,
        );
        assert(
          waveDelta.sizeDelta <= 4,
          `${engineName} ${c.label} ${kind}: wave diameter off by ${waveDelta.sizeDelta.toFixed(2)} px`,
        );
        if (c.id === "z1") {
          assert(
            waveDelta.unscaledDelta < 0.5,
            `${engineName} zoom 1 ${kind}: local wave centre drifted ${waveDelta.unscaledDelta} px from unscaled zoom 1`,
          );
        }

        if (kind === "navigation-bar" || kind === "navigation-rail") {
          const keyDelta = await page.evaluate((k) => {
            const root = (window as unknown as { probeRoot: ParentNode }).probeRoot;
            const el = root.querySelector<HTMLElement>(`[data-probe="${k}"]`)!;
            const item = el.closest<HTMLElement>(
              ".mtrl-navigation-bar__item, .mtrl-navigation-rail__item",
            )!;
            item.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
            const waves = el.querySelectorAll<HTMLElement>(
              ".mtrl-navigation-bar__ripple, .mtrl-navigation-rail__ripple",
            );
            const wave = waves[waves.length - 1];
            if (!wave) return null;
            const er = el.getBoundingClientRect();
            const r = wave.getBoundingClientRect();
            const cx = r.left + r.width / 2;
            const cy = r.top + r.height / 2;
            const localW = parseFloat(wave.style.width);
            const ratio = el.offsetWidth ? er.width / el.offsetWidth : 1;
            const expectedSize = Math.max(er.width, er.height) * 2;
            return {
              dx: cx - (er.left + er.width / 2),
              dy: cy - (er.top + er.height / 2),
              sizeDelta: Math.abs(localW * ratio - expectedSize),
            };
          }, kind);
          assert(keyDelta, `${engineName} ${c.label} ${kind} keyboard: missing ripple wave`);
          maxDist = Math.max(maxDist, Math.abs(keyDelta.dx), Math.abs(keyDelta.dy));
          count++;
          assert(
            Math.abs(keyDelta.dx) <= 2 && Math.abs(keyDelta.dy) <= 2,
            `${engineName} ${c.label} ${kind} keyboard: wave centre off by (${keyDelta.dx.toFixed(2)}, ${keyDelta.dy.toFixed(2)}) px`,
          );
          assert(
            keyDelta.sizeDelta <= 4,
            `${engineName} ${c.label} ${kind} keyboard: wave diameter off by ${keyDelta.sizeDelta.toFixed(2)} px`,
          );
        }
      }
    }

    console.log(
      `${engineName}: ${count} ripple zoom readings passed (max dist ${maxDist.toFixed(2)} px)`,
    );
  } finally {
    await browser.close();
  }
}

assert.deepEqual(pressLayerFailures, [], "A held button must keep hover beneath the pressed ripple.");
