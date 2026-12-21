import assert from "node:assert/strict";
import { resolve } from "node:path";
import { chromium, firefox, webkit } from "playwright";
import * as sass from "sass";

const root = resolve(import.meta.dir, "..");
const css = sass.compileString('@use "components/chips";', {
  loadPaths: [resolve(root, "src/styles")],
  style: "compressed",
  logger: sass.Logger.silent,
}).css;

const build = await Bun.build({
  entrypoints: ["chip-icon-swap-fixture.ts"],
  target: "browser",
  format: "iife",
  plugins: [{
    name: "chip-icon-swap-fixture",
    setup(plugin) {
      plugin.onResolve({ filter: /^chip-icon-swap-fixture\.ts$/ }, () => ({
        path: resolve(root, "chip-icon-swap-fixture.ts"),
      }));
      plugin.onLoad({ filter: /chip-icon-swap-fixture\.ts$/ }, () => ({
        contents: `
import { createChips, createFilterChip, createInputChip, createAssistChip } from "./src/components/chips";
import { defineChips } from "./src/elements/chips";
import { registerStyles } from "./src/elements/styles";
registerStyles({ chips: ${JSON.stringify(css)} });
defineChips();
Object.assign(window, { createChips, createFilterChip, createInputChip, createAssistChip });
`,
        loader: "ts",
      }));
    },
  }],
});
assert(build.success, String(build.logs));
const js = await build.outputs[0]!.text();

const LOGOS = {
  factory: '<svg aria-hidden="true" focusable="false" width="18" height="18" viewBox="1 1 14 14" fill="none" xmlns="http://www.w3.org/2000/svg"><rect x="2.5" y="2.5" width="11" height="11" rx="1.5" fill="#1d1d1b"/><path d="M4 2a2 2 0 00-2 2v8a2 2 0 002 2h8a2 2 0 002-2V4a2 2 0 00-2-2H4Z" fill="#f7df1e"/></svg>',
  html: '<svg aria-hidden="true" focusable="false" width="161" height="132" viewBox="0 0 161 132" xmlns="http://www.w3.org/2000/svg"><path fill="#166DA5" d="M160.6 65.9l-17.4 29.3-24.4-29.7 24.4-28.9z"/><path fill="#8FDB69" d="M141.3 100.2l-26.5-31.7-15.9 26.6 24.7 36.1z"/></svg>',
  react: '<svg aria-hidden="true" focusable="false" width="569px" height="512px" viewBox="0 0 569 512" xmlns="http://www.w3.org/2000/svg"><circle cx="285" cy="256" r="55" fill="#087EA4"/><ellipse cx="285" cy="256" rx="240" ry="92" fill="none" stroke="#087EA4" stroke-width="24"/></svg>',
  vue: '<svg aria-hidden="true" focusable="false" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 196.32 170.02"><path fill="#42b883" d="M120.83 0L98.16 39.26 75.49 0H0l98.16 170.02L196.32 0h-75.49z"/><path fill="#35495e" d="M120.83 0L98.16 39.26 75.49 0H39.26l58.9 102.01L157.06 0h-36.23z"/></svg>',
  svelte: '<svg aria-hidden="true" focusable="false" xmlns="http://www.w3.org/2000/svg" width="107" height="128" viewBox="0 0 107 128"><path fill="#ff3e00" d="M94.16 22.82C83.76 7.93 63.22 3.52 48.37 12.98L22.28 29.61A30 30 0 008.76 49.65a31.5 31.5 0 003.11 20.23A30 30 0 007.4 81.07a31.9 31.9 0 005.45 24.12c10.4 14.89 30.94 19.3 45.79 9.83l26.08-16.62a30 30 0 0013.52-20.04 31.5 31.5 0 00-3.11-20.23 30 30 0 004.47-11.18 31.9 31.9 0 00-5.45-24.12z"/></svg>',
  solid: '<svg aria-hidden="true" focusable="false" xmlns="http://www.w3.org/2000/svg" width="200.97" height="187.15" viewBox="0 0 200.97 187.15"><path d="M200.97 39.43S133.98-9.62 82.16 1.7l-3.79 1.26c-7.58 2.52-13.9 6.29-17.7 11.32l-2.52 3.77-18.96 32.7 32.86 6.29c13.9 8.81 31.6 12.58 48.03 8.81l58.14 11.32 22.75-37.74z" fill="#008EDC"/></svg>',
};

const IMG_LOGO_36 = `data:image/svg+xml;utf8,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="36" height="36" viewBox="0 0 36 36"><rect width="36" height="36" rx="8" fill="#42b883"/></svg>')}`;

interface CaseSummary {
  engine: string;
  caseName: string;
  restChipW: number;
  worstChipW: number;
  maxDeltaChipW: number;
  restLabelOffset: number;
  worstLabelOffset: number;
  maxDeltaLabel: number;
  maxDeltaNextLeft: number;
  minMaxIconW: string;
  minMaxCheckW: string;
  paddingStart: string;
  pass: boolean;
}

const allSummaries: CaseSummary[] = [];
const failures: string[] = [];

// 1. Optional read-only probe of http://localhost:4300/docs/getting-started/ if running
try {
  const res = await fetch("http://localhost:4300/docs/getting-started/");
  if (res.ok) {
    const browser = await chromium.launch();
    try {
      const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
      await page.emulateMedia({ reducedMotion: "no-preference" });
      await page.goto("http://localhost:4300/docs/getting-started/", { waitUntil: "networkidle" });
      await page.waitForFunction(() => customElements.get("m-chips") !== undefined);
      const live = await page.evaluate(async () => {
        const host = document.querySelector("m-chips.framework-chips");
        const sr = host?.shadowRoot;
        if (!sr) return null;
        const cells = Array.from(sr.querySelectorAll<HTMLElement>(".mtrl-chip"));
        const vue = cells.find(c => c.dataset.value === "vue");
        const svelte = cells.find(c => c.dataset.value === "svelte");
        if (!vue || !svelte) return null;
        const label = vue.querySelector<HTMLElement>(".mtrl-chip__label")!;
        const icon = vue.querySelector<HTMLElement>(".mtrl-chip__leading-icon")!;
        const check = vue.querySelector<HTMLElement>(".mtrl-chip__checkmark")!;
        const sample = () => {
          const cRect = vue.getBoundingClientRect();
          const lRect = label.getBoundingClientRect();
          const nRect = svelte.getBoundingClientRect();
          return {
            chipW: cRect.width,
            labelOffset: lRect.left - cRect.left,
            nextLeft: nRect.left,
            iconW: icon.getBoundingClientRect().width,
            checkW: check.getBoundingClientRect().width,
          };
        };
        const rest = sample();
        vue.querySelector<HTMLElement>(".mtrl-chip__action")!.click();
        const frames = [sample()];
        const t0 = performance.now();
        while (performance.now() - t0 < 500) {
          await new Promise(requestAnimationFrame);
          frames.push(sample());
        }
        return { rest, frames };
      });
      if (live) {
        let maxDeltaChipW = 0;
        let worstChipW = live.rest.chipW;
        let maxDeltaLabel = 0;
        let maxDeltaNext = 0;
        for (const f of live.frames) {
          const dW = Math.abs(f.chipW - live.rest.chipW);
          if (dW > maxDeltaChipW) { maxDeltaChipW = dW; worstChipW = f.chipW; }
          const dL = Math.abs(f.labelOffset - live.rest.labelOffset);
          if (dL > maxDeltaLabel) maxDeltaLabel = dL;
          const dN = Math.abs(f.nextLeft - live.rest.nextLeft);
          if (dN > maxDeltaNext) maxDeltaNext = dN;
        }
        console.log(
          `[md3.io read-only probe http://localhost:4300/docs/getting-started/] Vue chip restW=${live.rest.chipW.toFixed(2)}px worstW=${worstChipW.toFixed(2)}px maxDeltaChipW=${maxDeltaChipW.toFixed(2)}px maxDeltaLabel=${maxDeltaLabel.toFixed(2)}px maxDeltaNext(Svelte)=${maxDeltaNext.toFixed(2)}px`,
        );
      }
    } finally {
      await browser.close();
    }
  }
} catch {
  // Read-only probe is optional if localhost:4300 is not running.
}

for (const engine of [chromium, firefox, webkit]) {
  const browser = await engine.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 1200, height: 800 } });
    await page.emulateMedia({ reducedMotion: "no-preference" });
    const pageErrors: string[] = [];
    page.on("pageerror", err => pageErrors.push(`${engine.name()}: ${err.message}`));
    await page.setContent(`<!doctype html><html><head><style>
      ${css}
      body { font-family: sans-serif; margin: 24px; }
      .font-logo { display: inline-block; width: 18px; height: 18px; font-size: 18px; line-height: 18px; text-align: center; }
    </style></head><body><div id="stage"></div></body></html>`);
    await page.addScriptTag({ content: js });

    const { summaries, extraChecks } = await page.evaluate(async ({ LOGOS, IMG_LOGO_36, engineName }) => {
      const stage = document.getElementById("stage")!;
      const win = window as unknown as {
        createChips: typeof import("../src/components/chips").createChips;
        createFilterChip: typeof import("../src/components/chips").createFilterChip;
        createInputChip: typeof import("../src/components/chips").createInputChip;
      };

      const round2 = (n: number) => Math.round(n * 100) / 100;

      // WebKit 27.2 now and then reports, in the last millisecond of a
      // transition, the opacity of its first frame: a plain box without our
      // styles does it too. There, read the value the transition ends on.
      function opacityOf(part: HTMLElement): number {
        const fade = engineName === "webkit"
          ? part.getAnimations().find((one) => (one as CSSTransition).transitionProperty === "opacity")
          : undefined;
        const effect = fade?.effect as KeyframeEffect | undefined;
        const left = effect ? Number(effect.getComputedTiming().endTime) - Number(fade!.currentTime) : Infinity;
        return Number(left <= 2 ? effect!.getKeyframes().at(-1)!.opacity : getComputedStyle(part).opacity);
      }

      async function sampleTransition(
        chipEl: HTMLElement,
        nextEl: HTMLElement | null,
        dir: "ltr" | "rtl",
        trigger: () => void,
        durationMs = 500,
      ) {
        const action = chipEl.querySelector<HTMLElement>(".mtrl-chip__action")!;
        const label = chipEl.querySelector<HTMLElement>(".mtrl-chip__label")!;
        const icon = chipEl.querySelector<HTMLElement>(".mtrl-chip__leading-icon")!;
        const check = chipEl.querySelector<HTMLElement>(".mtrl-chip__checkmark")!;

        const readFrame = () => {
          const cRect = chipEl.getBoundingClientRect();
          const lRect = label.getBoundingClientRect();
          const nRect = nextEl ? nextEl.getBoundingClientRect() : null;
          const iRect = icon.getBoundingClientRect();
          const kRect = check.getBoundingClientRect();
          const labelOffset = dir === "rtl" ? cRect.right - lRect.right : lRect.left - cRect.left;
          const nextEdge = nRect ? (dir === "rtl" ? nRect.right : nRect.left) : 0;
          return {
            chipW: cRect.width,
            labelOffset,
            nextEdge,
            iconW: iRect.width,
            checkW: kRect.width,
            iconOpacity: opacityOf(icon),
            checkOpacity: opacityOf(check),
            padStart: getComputedStyle(action).paddingInlineStart,
          };
        };

        const rest = readFrame();
        trigger();
        const frames = [readFrame()];
        // A busy page can skip the few frames where both icons show. Read them
        // once at 33 ms into their transitions, then let the transitions run.
        const fades = [icon, check].flatMap((part) => part.getAnimations());
        const times = fades.map((fade) => fade.currentTime);
        for (const fade of fades) fade.currentTime = 33;
        if (fades.length) frames.push(readFrame());
        fades.forEach((fade, index) => { fade.currentTime = times[index]!; });
        const t0 = performance.now();
        while (performance.now() - t0 < durationMs) {
          await new Promise(requestAnimationFrame);
          frames.push(readFrame());
        }
        return { rest, frames };
      }

      function summarize(
        caseName: string,
        runs: Array<{ rest: { chipW: number; labelOffset: number; nextEdge: number; padStart: string }; frames: Array<{ chipW: number; labelOffset: number; nextEdge: number; iconW: number; checkW: number; iconOpacity: number; checkOpacity: number; padStart: string }> }>,
      ) {
        const rest = runs[0]!.rest;
        let maxDeltaChipW = 0;
        let worstChipW = rest.chipW;
        let maxDeltaLabel = 0;
        let worstLabelOffset = rest.labelOffset;
        let maxDeltaNextLeft = 0;
        let minIconW = Infinity, maxIconW = 0;
        let minCheckW = Infinity, maxCheckW = 0;
        let minCombinedAlpha = Infinity;
        let allRunsCrossFade = true;
        const pads = new Set<string>();

        for (const run of runs) {
          let runHasOverlap = false;
          for (const f of run.frames) {
            const dW = Math.abs(f.chipW - run.rest.chipW);
            if (dW > maxDeltaChipW) { maxDeltaChipW = dW; worstChipW = f.chipW; }
            const dL = Math.abs(f.labelOffset - run.rest.labelOffset);
            if (dL > maxDeltaLabel) { maxDeltaLabel = dL; worstLabelOffset = f.labelOffset; }
            const dN = Math.abs(f.nextEdge - run.rest.nextEdge);
            if (dN > maxDeltaNextLeft) maxDeltaNextLeft = dN;
            if (f.iconW > 0) { minIconW = Math.min(minIconW, f.iconW); maxIconW = Math.max(maxIconW, f.iconW); }
            if (f.checkW > 0) { minCheckW = Math.min(minCheckW, f.checkW); maxCheckW = Math.max(maxCheckW, f.checkW); }
            minCombinedAlpha = Math.min(minCombinedAlpha, f.iconOpacity + f.checkOpacity);
            if (f.iconOpacity > 0.05 && f.checkOpacity > 0.05) runHasOverlap = true;
            pads.add(f.padStart);
          }
          if (!runHasOverlap) allRunsCrossFade = false;
        }

        const pass = maxDeltaChipW <= 0.5 && maxDeltaLabel <= 0.5 && maxDeltaNextLeft <= 0.5 &&
          minIconW >= 17.5 && maxIconW <= 18.5 && minCheckW >= 17.5 && maxCheckW <= 18.5 &&
          minCombinedAlpha > 0.2 && allRunsCrossFade &&
          pads.size === 1 && pads.has("8px");

        return {
          engine: engineName,
          caseName,
          restChipW: round2(rest.chipW),
          worstChipW: round2(worstChipW),
          maxDeltaChipW: round2(maxDeltaChipW),
          restLabelOffset: round2(rest.labelOffset),
          worstLabelOffset: round2(worstLabelOffset),
          maxDeltaLabel: round2(maxDeltaLabel),
          maxDeltaNextLeft: round2(maxDeltaNextLeft),
          minMaxIconW: `${ minIconW === Infinity ? 0 : round2(minIconW) }..${ round2(maxIconW) }`,
          minMaxCheckW: `${ minCheckW === Infinity ? 0 : round2(minCheckW) }..${ round2(maxCheckW) }`,
          paddingStart: Array.from(pads).join(","),
          pass,
        };
      }

      const items = [
        { label: "Factory", value: "vanilla", leadingIcon: LOGOS.factory, selected: true },
        { label: "Web Components", value: "html", leadingIcon: LOGOS.html },
        { label: "React", value: "react", leadingIcon: LOGOS.react },
        { label: "Vue", value: "vue", leadingIcon: LOGOS.vue },
        { label: "Svelte", value: "svelte", leadingIcon: LOGOS.svelte },
        { label: "Solid", value: "solid", leadingIcon: LOGOS.solid },
      ];

      const out: CaseSummary[] = [];

      // Case 1 & 2: Factory single-select set (LTR and RTL), selecting Vue (Factory deselects) then selecting Factory (Vue deselects)
      for (const dir of ["ltr", "rtl"] as const) {
        stage.dir = dir;
        const set = win.createChips({
          multiSelect: false,
          selectionRequired: true,
          scrollable: true,
          chips: items.map(item => ({ ...item })),
        });
        stage.append(set.element);
        await new Promise(requestAnimationFrame);
        const chips = set.getChips();
        const vueChip = chips[3]!.element;
        const svelteChip = chips[4]!.element;

        const selectVue = await sampleTransition(vueChip, svelteChip, dir, () => chips[3]!.action.click());
        const deselectVue = await sampleTransition(vueChip, svelteChip, dir, () => chips[0]!.action.click());
        out.push(summarize(`factory-set-single-${dir}`, [selectVue, deselectVue]));
        set.destroy();
        stage.replaceChildren();
      }

      // Case 3 & 4: Element <m-chips selection="single" selection-required> (LTR and RTL)
      for (const dir of ["ltr", "rtl"] as const) {
        stage.dir = dir;
        const host = document.createElement("m-chips");
        host.setAttribute("selection", "single");
        host.setAttribute("selection-required", "");
        host.setAttribute("scrollable", "");
        for (const item of items) {
          const child = document.createElement("m-chip");
          child.setAttribute("value", item.value);
          child.setAttribute("icon", item.leadingIcon);
          if (item.selected) child.setAttribute("selected", "");
          child.textContent = item.label;
          host.append(child);
        }
        stage.append(host);
        await new Promise(requestAnimationFrame);
        const sr = host.shadowRoot!;
        const cells = Array.from(sr.querySelectorAll<HTMLElement>(".mtrl-chip"));
        const factoryCell = cells[0]!;
        const vueCell = cells[3]!;
        const svelteCell = cells[4]!;

        const selectVue = await sampleTransition(vueCell, svelteCell, dir, () => {
          vueCell.querySelector<HTMLElement>(".mtrl-chip__action")!.click();
        });
        const deselectVue = await sampleTransition(vueCell, svelteCell, dir, () => {
          factoryCell.querySelector<HTMLElement>(".mtrl-chip__action")!.click();
        });
        out.push(summarize(`element-set-single-${dir}`, [selectVue, deselectVue]));
        host.remove();
        stage.replaceChildren();
      }

      // Case 5, 6, 7: Standalone filter chip (SVG filled LTR, SVG elevated LTR, SVG filled RTL)
      for (const [name, dir, elevated] of [
        ["standalone-svg-filled-ltr", "ltr", false],
        ["standalone-svg-elevated-ltr", "ltr", true],
        ["standalone-svg-filled-rtl", "rtl", false],
      ] as const) {
        stage.dir = dir;
        const row = document.createElement("div");
        row.style.cssText = "display:inline-flex;gap:8px";
        const chip = win.createFilterChip({ label: "Vue", leadingIcon: LOGOS.vue, elevated });
        const neighbor = win.createFilterChip({ label: "Svelte", leadingIcon: LOGOS.svelte });
        row.append(chip.element, neighbor.element);
        stage.append(row);
        await new Promise(requestAnimationFrame);
        const sel = await sampleTransition(chip.element, neighbor.element, dir, () => chip.action.click());
        const desel = await sampleTransition(chip.element, neighbor.element, dir, () => chip.action.click());
        out.push(summarize(name, [sel, desel]));
        chip.destroy();
        neighbor.destroy();
        stage.replaceChildren();
      }

      // Case 8: Logo as <img> (with intrinsic 36x36 > 18px)
      {
        stage.dir = "ltr";
        const row = document.createElement("div");
        row.style.cssText = "display:inline-flex;gap:8px";
        const chip = win.createFilterChip({
          label: "Image logo",
          leadingIcon: `<img src="${IMG_LOGO_36}" width="36" height="36" alt="">`,
        });
        const neighbor = win.createFilterChip({ label: "Next" });
        row.append(chip.element, neighbor.element);
        stage.append(row);
        await new Promise(requestAnimationFrame);
        const sel = await sampleTransition(chip.element, neighbor.element, "ltr", () => chip.action.click());
        const desel = await sampleTransition(chip.element, neighbor.element, "ltr", () => chip.action.click());
        out.push(summarize("standalone-img-36px-ltr", [sel, desel]));
        chip.destroy();
        neighbor.destroy();
        stage.replaceChildren();
      }

      // Case 9: Logo as 18px font icon
      {
        stage.dir = "ltr";
        const row = document.createElement("div");
        row.style.cssText = "display:inline-flex;gap:8px";
        const chip = win.createFilterChip({
          label: "Font icon",
          leadingIcon: '<span class="font-logo">★</span>',
        });
        const neighbor = win.createFilterChip({ label: "Next" });
        row.append(chip.element, neighbor.element);
        stage.append(row);
        await new Promise(requestAnimationFrame);
        const sel = await sampleTransition(chip.element, neighbor.element, "ltr", () => chip.action.click());
        const desel = await sampleTransition(chip.element, neighbor.element, "ltr", () => chip.action.click());
        out.push(summarize("standalone-font-18px-ltr", [sel, desel]));
        chip.destroy();
        neighbor.destroy();
        stage.replaceChildren();
      }

      // Case 10: Selectable input chip with leading icon
      {
        stage.dir = "ltr";
        const row = document.createElement("div");
        row.style.cssText = "display:inline-flex;gap:8px";
        const chip = win.createInputChip({
          label: "React",
          leadingIcon: LOGOS.react,
        });
        const neighbor = win.createFilterChip({ label: "Next" });
        row.append(chip.element, neighbor.element);
        stage.append(row);
        await new Promise(requestAnimationFrame);
        const sel = await sampleTransition(chip.element, neighbor.element, "ltr", () => chip.action.click());
        const desel = await sampleTransition(chip.element, neighbor.element, "ltr", () => chip.action.click());
        out.push(summarize("input-chip-icon-ltr", [sel, desel]));
        chip.destroy();
        neighbor.destroy();
        stage.replaceChildren();
      }

      // Case 11: Interrupted mid-fade (click to select, then click again ~80ms later mid-fade)
      let interruptedFinalOk = false;
      {
        stage.dir = "ltr";
        const row = document.createElement("div");
        row.style.cssText = "display:inline-flex;gap:8px";
        const chip = win.createFilterChip({ label: "Vue", leadingIcon: LOGOS.vue });
        const neighbor = win.createFilterChip({ label: "Svelte", leadingIcon: LOGOS.svelte });
        row.append(chip.element, neighbor.element);
        stage.append(row);
        await new Promise(requestAnimationFrame);
        const interrupted = await sampleTransition(chip.element, neighbor.element, "ltr", () => {
          chip.action.click();
          setTimeout(() => chip.action.click(), 70);
        }, 550);
        const iconEl = chip.element.querySelector<HTMLElement>(".mtrl-chip__leading-icon")!;
        const checkEl = chip.element.querySelector<HTMLElement>(".mtrl-chip__checkmark")!;
        interruptedFinalOk = !chip.isSelected() && !iconEl.hidden && checkEl.hidden &&
          getComputedStyle(iconEl).opacity === "1" && getComputedStyle(checkEl).opacity === "0" &&
          getComputedStyle(checkEl).visibility === "hidden";
        const summary = summarize("interrupted-mid-fade-ltr", [interrupted]);
        summary.pass = summary.pass && interruptedFinalOk;
        out.push(summary);
        chip.destroy();
        neighbor.destroy();
        stage.replaceChildren();
      }

      // Case 12: setLeadingIcon after creation (starts without icon, gains icon via setLeadingIcon, then swaps on select/deselect, then drops --swap on setLeadingIcon(""))
      let setLeadingIconOk = false;
      {
        stage.dir = "ltr";
        const row = document.createElement("div");
        row.style.cssText = "display:inline-flex;gap:8px";
        const chip = win.createFilterChip({ label: "Vue" });
        const neighbor = win.createFilterChip({ label: "Svelte", leadingIcon: LOGOS.svelte });
        row.append(chip.element, neighbor.element);
        stage.append(row);
        await new Promise(requestAnimationFrame);
        const hadSwapBefore = chip.element.classList.contains("mtrl-chip--swap");
        chip.setLeadingIcon(LOGOS.vue);
        const hasSwapWithIcon = chip.element.classList.contains("mtrl-chip--swap");
        await new Promise(requestAnimationFrame);
        const sel = await sampleTransition(chip.element, neighbor.element, "ltr", () => chip.action.click());
        const desel = await sampleTransition(chip.element, neighbor.element, "ltr", () => chip.action.click());
        const summary = summarize("set-leading-icon-after-create-ltr", [sel, desel]);
        chip.setLeadingIcon("");
        const droppedSwapAfterClear = !chip.element.classList.contains("mtrl-chip--swap");
        setLeadingIconOk = !hadSwapBefore && hasSwapWithIcon && droppedSwapAfterClear;
        summary.pass = summary.pass && setLeadingIconOk;
        out.push(summary);
        chip.destroy();
        neighbor.destroy();
        stage.replaceChildren();
      }

      // Extra checks:
      // A) A filter chip WITHOUT a leading icon still grows/collapses its checkmark on fast-spatial
      let noIconGrows = false;
      {
        const chip = win.createFilterChip({ label: "Plain filter" });
        stage.append(chip.element);
        await new Promise(requestAnimationFrame);
        const w0 = chip.element.getBoundingClientRect().width;
        chip.action.click();
        const widths: number[] = [];
        const t0 = performance.now();
        while (performance.now() - t0 < 460) {
          await new Promise(requestAnimationFrame);
          widths.push(chip.element.getBoundingClientRect().width);
        }
        const w1 = chip.element.getBoundingClientRect().width;
        const hasIntermediate = widths.some(w => w > w0 + 1 && w < w1 - 1);
        // 18 checkmark + 4 gap (Expressive) - 8 start padding (16 to 8).
        noIconGrows = Math.abs(w1 - w0 - 14) <= 1 && hasIntermediate;
        chip.destroy();
        stage.replaceChildren();
      }

      // B) First render does not animate
      let firstRenderStatic = false;
      {
        const c1 = win.createFilterChip({ label: "Selected", leadingIcon: LOGOS.vue, selected: true });
        const c2 = win.createFilterChip({ label: "Unselected", leadingIcon: LOGOS.vue, selected: false });
        stage.append(c1.element, c2.element);
        const kW = c1.element.querySelector(".mtrl-chip__checkmark")!.getBoundingClientRect().width;
        const iW = c2.element.querySelector(".mtrl-chip__leading-icon")!.getBoundingClientRect().width;
        firstRenderStatic = !c1.element.classList.contains("mtrl-chip--motion") &&
          !c2.element.classList.contains("mtrl-chip--motion") &&
          Math.abs(kW - 18) <= 0.5 && Math.abs(iW - 18) <= 0.5;
        c1.destroy();
        c2.destroy();
        stage.replaceChildren();
      }

      return {
        summaries: out,
        extraChecks: { interruptedFinalOk, setLeadingIconOk, noIconGrows, firstRenderStatic },
      };
    }, { LOGOS, IMG_LOGO_36, engineName: engine.name() });

    // Case 13: prefers-reduced-motion (no width or margin motion during swap)
    await page.emulateMedia({ reducedMotion: "reduce" });
    const reducedSummary = await page.evaluate(async ({ LOGOS, engineName }) => {
      const stage = document.getElementById("stage")!;
      const win = window as unknown as {
        createFilterChip: typeof import("../src/components/chips").createFilterChip;
      };
      const row = document.createElement("div");
      row.style.cssText = "display:inline-flex;gap:8px";
      const chip = win.createFilterChip({ label: "Vue", leadingIcon: LOGOS.vue });
      const neighbor = win.createFilterChip({ label: "Svelte", leadingIcon: LOGOS.svelte });
      row.append(chip.element, neighbor.element);
      stage.append(row);
      await new Promise(requestAnimationFrame);
      const action = chip.element.querySelector<HTMLElement>(".mtrl-chip__action")!;
      const label = chip.element.querySelector<HTMLElement>(".mtrl-chip__label")!;
      const icon = chip.element.querySelector<HTMLElement>(".mtrl-chip__leading-icon")!;
      const check = chip.element.querySelector<HTMLElement>(".mtrl-chip__checkmark")!;
      const read = () => {
        const cRect = chip.element.getBoundingClientRect();
        const lRect = label.getBoundingClientRect();
        const nRect = neighbor.element.getBoundingClientRect();
        return {
          chipW: cRect.width,
          labelOffset: lRect.left - cRect.left,
          nextEdge: nRect.left,
          iconW: icon.getBoundingClientRect().width,
          checkW: check.getBoundingClientRect().width,
          padStart: getComputedStyle(action).paddingInlineStart,
        };
      };
      const rest = read();
      chip.action.click();
      const frames = [read()];
      const t0 = performance.now();
      while (performance.now() - t0 < 400) {
        await new Promise(requestAnimationFrame);
        frames.push(read());
      }
      chip.action.click();
      const t1 = performance.now();
      while (performance.now() - t1 < 400) {
        await new Promise(requestAnimationFrame);
        frames.push(read());
      }
      let maxDW = 0, worstW = rest.chipW, maxDL = 0, worstL = rest.labelOffset, maxDN = 0;
      let minIW = Infinity, maxIW = 0, minKW = Infinity, maxKW = 0;
      for (const f of frames) {
        const dW = Math.abs(f.chipW - rest.chipW);
        if (dW > maxDW) { maxDW = dW; worstW = f.chipW; }
        const dL = Math.abs(f.labelOffset - rest.labelOffset);
        if (dL > maxDL) { maxDL = dL; worstL = f.labelOffset; }
        const dN = Math.abs(f.nextEdge - rest.nextEdge);
        if (dN > maxDN) maxDN = dN;
        minIW = Math.min(minIW, f.iconW); maxIW = Math.max(maxIW, f.iconW);
        minKW = Math.min(minKW, f.checkW); maxKW = Math.max(maxKW, f.checkW);
      }
      const round2 = (n: number) => Math.round(n * 100) / 100;
      chip.destroy();
      neighbor.destroy();
      stage.replaceChildren();
      return {
        engine: engineName,
        caseName: "reduced-motion-swap-ltr",
        restChipW: round2(rest.chipW),
        worstChipW: round2(worstW),
        maxDeltaChipW: round2(maxDW),
        restLabelOffset: round2(rest.labelOffset),
        worstLabelOffset: round2(worstL),
        maxDeltaLabel: round2(maxDL),
        maxDeltaNextLeft: round2(maxDN),
        minMaxIconW: `${round2(minIW)}..${round2(maxIW)}`,
        minMaxCheckW: `${round2(minKW)}..${round2(maxKW)}`,
        paddingStart: rest.padStart,
        pass: maxDW <= 0.5 && maxDL <= 0.5 && maxDN <= 0.5 && minIW >= 17.5 && maxIW <= 18.5 && minKW >= 17.5 && maxKW <= 18.5 && rest.padStart === "8px",
      };
    }, { LOGOS, engineName: engine.name() });
    summaries.push(reducedSummary);

    // Case 14: forced-colors: active (geometry 0 px drift and checkmark/icon inherit forced color)
    await page.emulateMedia({ reducedMotion: "no-preference", forcedColors: "active" });
    const forcedSummary = await page.evaluate(async ({ LOGOS, engineName }) => {
      const stage = document.getElementById("stage")!;
      const win = window as unknown as {
        createFilterChip: typeof import("../src/components/chips").createFilterChip;
      };
      const row = document.createElement("div");
      row.style.cssText = "display:inline-flex;gap:8px";
      const chip = win.createFilterChip({ label: "Vue", leadingIcon: LOGOS.vue });
      const neighbor = win.createFilterChip({ label: "Svelte", leadingIcon: LOGOS.svelte });
      row.append(chip.element, neighbor.element);
      stage.append(row);
      await new Promise(requestAnimationFrame);
      const action = chip.element.querySelector<HTMLElement>(".mtrl-chip__action")!;
      const label = chip.element.querySelector<HTMLElement>(".mtrl-chip__label")!;
      const icon = chip.element.querySelector<HTMLElement>(".mtrl-chip__leading-icon")!;
      const check = chip.element.querySelector<HTMLElement>(".mtrl-chip__checkmark")!;
      const read = () => {
        const cRect = chip.element.getBoundingClientRect();
        const lRect = label.getBoundingClientRect();
        const nRect = neighbor.element.getBoundingClientRect();
        return {
          chipW: cRect.width,
          labelOffset: lRect.left - cRect.left,
          nextEdge: nRect.left,
          iconW: icon.getBoundingClientRect().width,
          checkW: check.getBoundingClientRect().width,
          padStart: getComputedStyle(action).paddingInlineStart,
        };
      };
      const rest = read();
      chip.action.click();
      const frames = [read()];
      const t0 = performance.now();
      while (performance.now() - t0 < 400) {
        await new Promise(requestAnimationFrame);
        frames.push(read());
      }
      const selectedChipColor = getComputedStyle(chip.element).color;
      const selectedCheckColor = getComputedStyle(check).color;
      const colorOk = selectedChipColor.length > 0 && selectedCheckColor === selectedChipColor;
      let maxDW = 0, worstW = rest.chipW, maxDL = 0, worstL = rest.labelOffset, maxDN = 0;
      let minIW = Infinity, maxIW = 0, minKW = Infinity, maxKW = 0;
      for (const f of frames) {
        const dW = Math.abs(f.chipW - rest.chipW);
        if (dW > maxDW) { maxDW = dW; worstW = f.chipW; }
        const dL = Math.abs(f.labelOffset - rest.labelOffset);
        if (dL > maxDL) { maxDL = dL; worstL = f.labelOffset; }
        const dN = Math.abs(f.nextEdge - rest.nextEdge);
        if (dN > maxDN) maxDN = dN;
        minIW = Math.min(minIW, f.iconW); maxIW = Math.max(maxIW, f.iconW);
        minKW = Math.min(minKW, f.checkW); maxKW = Math.max(maxKW, f.checkW);
      }
      const round2 = (n: number) => Math.round(n * 100) / 100;
      chip.destroy();
      neighbor.destroy();
      stage.replaceChildren();
      return {
        engine: engineName,
        caseName: "forced-colors-swap-ltr",
        restChipW: round2(rest.chipW),
        worstChipW: round2(worstW),
        maxDeltaChipW: round2(maxDW),
        restLabelOffset: round2(rest.labelOffset),
        worstLabelOffset: round2(worstL),
        maxDeltaLabel: round2(maxDL),
        maxDeltaNextLeft: round2(maxDN),
        minMaxIconW: `${round2(minIW)}..${round2(maxIW)}`,
        minMaxCheckW: `${round2(minKW)}..${round2(maxKW)}`,
        paddingStart: rest.padStart,
        pass: colorOk && maxDW <= 0.5 && maxDL <= 0.5 && maxDN <= 0.5 && minIW >= 17.5 && maxIW <= 18.5 && minKW >= 17.5 && maxKW <= 18.5 && rest.padStart === "8px",
      };
    }, { LOGOS, engineName: engine.name() });
    summaries.push(forcedSummary);
    await page.emulateMedia({ forcedColors: "none" });

    for (const s of summaries) {
      allSummaries.push(s);
      if (!s.pass) {
        failures.push(
          `${s.engine} ${s.caseName}: restW=${s.restChipW} worstW=${s.worstChipW} (dW=${s.maxDeltaChipW}px), dLabel=${s.maxDeltaLabel}px, dNext=${s.maxDeltaNextLeft}px, iconW=${s.minMaxIconW}, checkW=${s.minMaxCheckW}, pad=${s.paddingStart}`,
        );
      }
    }
    if (!extraChecks.interruptedFinalOk) failures.push(`${engine.name()}: interrupted final state invalid`);
    if (!extraChecks.setLeadingIconOk) failures.push(`${engine.name()}: setLeadingIcon after creation swap state invalid`);
    if (!extraChecks.noIconGrows) failures.push(`${engine.name()}: chip without leading icon did not animate checkmark width growth`);
    if (!extraChecks.firstRenderStatic) failures.push(`${engine.name()}: first render animated unexpectedly`);
    if (pageErrors.length > 0) failures.push(...pageErrors);
  } finally {
    await browser.close();
  }
}

console.table(allSummaries);
if (failures.length > 0) {
  console.error(`FAILURES (${failures.length}):\n` + failures.join("\n"));
  process.exit(1);
}
console.log(`All ${allSummaries.length} chip icon swap checks passed across Chromium, Firefox, and WebKit.`);
