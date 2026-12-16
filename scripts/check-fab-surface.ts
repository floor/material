#!/usr/bin/env bun
// scripts/check-fab-surface.ts
/**
 * #1154: the baseline Surface color style for FAB and Extended FAB.
 *
 * The M3 FAB specs read 2026-12-15 keep Surface under Baseline color styles
 * and tie the state-layer color to the icon color. Surface fills with
 * surface-container-high, lowered with surface-container-low, and paints its
 * icon, Extended FAB label and interactive state layers with primary, with the
 * existing elevation ladder (3 rest/focus/press, 4 hover; lowered 1/2/1).
 *
 * The check drives the factories and the custom elements in Chromium and
 * WebKit, in both baseline themes, at rest, hover, keyboard focus and press,
 * and at the lowered equivalents. The default configuration is compared with a
 * base checkout when --base names one, across those states and the entrance
 * animation frames.
 *
 *   bun run scripts/check-fab-surface.ts
 *   bun run scripts/check-fab-surface.ts --repo <base checkout> [--base <base checkout>]
 *   bun run scripts/check-fab-surface.ts --base <next checkout>
 *   bun run scripts/check-fab-surface.ts --repo <base checkout> --frames-control
 *
 * The normal check bakes each entrance frame's computed transform and opacity
 * onto the root before capturing the frame's pixels, because a paused
 * compositor animation can otherwise paint a stale frame at intermediate
 * times. It compares the live computed animation values first and the frozen
 * frame pixels alongside them. --frames-control captures the same tree twice
 * with raw paused frames, to show that intermediate raw pixel hashes vary
 * while the computed animation values do not.
 */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { resolve } from "node:path";
import { compileString, Logger } from "sass";
import { webkit, type Browser, type BrowserContext } from "playwright";
import { launchChromium } from "./browser-profile";
import { settle } from "./browser-settle";

const args = process.argv.slice(2);
const valueOf = (flag: string): string | undefined => {
  const index = args.indexOf(flag);
  return index >= 0 ? args[index + 1] : undefined;
};
const repoRoot = resolve(valueOf("--repo") ?? resolve(import.meta.dir, ".."));
const baseArg = valueOf("--base");
const baseRoot = baseArg === undefined ? undefined : resolve(baseArg);
const skipMissingWebkit = args.includes("--skip-missing-webkit");
const framesControl = args.includes("--frames-control");

type Tree = { root: string; css: string; sheets: { fab: string; "extended-fab": string; ripple: string }; js: string };

const compileStyles = (root: string): Pick<Tree, "css" | "sheets"> => {
  const options = { loadPaths: [resolve(root, "src/styles")], style: "expanded" as const, logger: Logger.silent };
  const compile = (source: string): string => compileString(source, options).css;
  const theme = compile('@use "themes/baseline";');
  const fab = compile('@use "components/fab";');
  const extendedFab = compile('@use "components/extended-fab";');
  const ripple = compile('@use "utilities/ripple";');
  const elevation = compile('@use "abstract/mixins" as m; @for $level from 0 through 4 { .check-elevation-#{$level} { @include m.elevation(#{$level}); } }');
  return {
    css: [theme, fab, extendedFab, ripple, elevation].join("\n"),
    sheets: { fab, "extended-fab": extendedFab, ripple },
  };
};

const bundleTree = async (root: string): Promise<string> => {
  const entry = "fab-surface-check-entry.ts";
  const result = await Bun.build({
    entrypoints: [entry],
    target: "browser",
    format: "iife",
    plugins: [{
      name: "virtual-entry",
      setup(build) {
        build.onResolve({ filter: /fab-surface-check-entry\.ts$/ }, () => ({ path: resolve(root, entry) }));
        build.onLoad({ filter: /fab-surface-check-entry\.ts$/ }, () => ({
          contents: `
import { createFab } from ${JSON.stringify(resolve(root, "src/components/fab/index.ts"))};
import { createExtendedFab } from ${JSON.stringify(resolve(root, "src/components/extended-fab/index.ts"))};
import { defineFab } from ${JSON.stringify(resolve(root, "src/elements/fab.ts"))};
import { defineExtendedFab } from ${JSON.stringify(resolve(root, "src/elements/extended-fab.ts"))};
import { registerStyles } from ${JSON.stringify(resolve(root, "src/elements/styles.ts"))};
const w = window as unknown as Record<string, unknown>;
w.createFab = createFab;
w.createExtendedFab = createExtendedFab;
w.defineFab = defineFab;
w.defineExtendedFab = defineExtendedFab;
w.registerStyles = registerStyles;
`,
          loader: "ts",
        }));
      },
    }],
  });
  assert(result.success, String(result.logs));
  return result.outputs[0]!.text();
};

const treeFor = async (root: string): Promise<Tree> => ({
  root,
  ...compileStyles(root),
  js: await bundleTree(root),
});

const HELPER = `
(() => {
  const S = {};
  const icon = '<svg viewBox="0 0 24 24" width="100%" height="100%" aria-hidden="true"><path fill="currentColor" d="M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm5 11h-4v4h-2v-4H7v-2h4V7h2v4h4v2z"/></svg>';
  const ROLE_NAMES = ["primary", "primary-container", "on-primary-container", "surface-container-high", "surface-container-low", "secondary", "on-surface", "shadow"];
  let current = null;
  const roleColor = (role) => {
    const probe = document.createElement("span");
    probe.style.cssText = "position:absolute;visibility:hidden;color:var(--mtrl-sys-color-" + role + ")";
    document.body.append(probe);
    const value = getComputedStyle(probe).color;
    probe.remove();
    return value;
  };
  const elevationShadow = (level) => {
    const probe = document.createElement("div");
    probe.className = "check-elevation-" + level;
    probe.style.cssText = "position:absolute;visibility:hidden";
    document.body.append(probe);
    const value = getComputedStyle(probe).boxShadow;
    probe.remove();
    return value;
  };
  let currentAnimation = null;
  const clear = () => {
    if (current) { try { if (typeof current.destroy === "function") current.destroy(); } catch (error) {} }
    document.body.replaceChildren();
    current = null;
    currentAnimation = null;
  };
  S.mount = (spec) => {
    clear();
    const opts = spec.config || {};
    let root = null;
    let host = null;
    if (spec.kind === "factory-fab") {
      const config = { icon, ariaLabel: "Create" };
      if (opts.variant !== undefined) config.variant = opts.variant;
      if (opts.size !== undefined) config.size = opts.size;
      if (opts.animate) config.animate = true;
      const comp = window.createFab(config);
      document.body.append(comp.element);
      if (opts.lowered) comp.lower();
      current = comp;
      root = comp.element;
    } else if (spec.kind === "factory-efab") {
      const config = { icon, text: "Create", ariaLabel: "Create" };
      if (opts.variant !== undefined) config.variant = opts.variant;
      if (opts.size !== undefined) config.size = opts.size;
      if (opts.animate) config.animate = true;
      const comp = window.createExtendedFab(config);
      document.body.append(comp.element);
      if (opts.lowered) comp.lower();
      current = comp;
      root = comp.element;
    } else if (spec.kind === "element-fab") {
      const el = document.createElement("m-fab");
      el.setAttribute("icon", icon);
      el.setAttribute("aria-label", "Create");
      if (opts.variant !== undefined) el.setAttribute("variant", opts.variant);
      if (opts.size !== undefined) el.setAttribute("size", opts.size);
      el.id = "target-host";
      document.body.append(el);
      if (opts.lowered) el.lower();
      current = el;
      host = el;
      root = el.shadowRoot.querySelector(".mtrl-fab");
    } else if (spec.kind === "element-efab") {
      const el = document.createElement("m-extended-fab");
      el.setAttribute("icon", icon);
      el.setAttribute("aria-label", "Create");
      el.textContent = "Create";
      if (opts.variant !== undefined) el.setAttribute("variant", opts.variant);
      if (opts.size !== undefined) el.setAttribute("size", opts.size);
      el.id = "target-host";
      document.body.append(el);
      if (opts.lowered) el.lower();
      current = el;
      host = el;
      root = el.shadowRoot.querySelector(".mtrl-extended-fab");
    }
    return { root: !!root, host: !!host };
  };
  S.target = () => {
    const host = document.getElementById("target-host");
    if (host) return host.shadowRoot ? host.shadowRoot.querySelector(".mtrl-fab, .mtrl-extended-fab") : null;
    return document.querySelector(".mtrl-fab, .mtrl-extended-fab");
  };
  S.box = () => {
    const root = S.target();
    if (!root) return null;
    const r = root.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2, width: r.width, height: r.height };
  };
  S.blur = () => { const active = document.activeElement; if (active && typeof active.blur === "function") active.blur(); };
  S.focus = () => { const root = S.target(); if (root && typeof root.focus === "function") root.focus(); };
  S.focused = () => { const root = S.target(); return !!root && root.matches(":focus-visible"); };
  S.pressed = () => {
    const root = S.target();
    return !!root && root.matches(":active") && !!root.querySelector(".mtrl-ripple-wave");
  };
  S.read = () => {
    const root = S.target();
    if (!root) throw new Error("no target mounted");
    const s = getComputedStyle(root);
    const iconEl = root.querySelector(".mtrl-fab__icon, .mtrl-extended-fab__icon");
    const textEl = root.querySelector(".mtrl-extended-fab__text");
    const layer = getComputedStyle(root, "::before");
    const wave = root.querySelector(".mtrl-ripple-wave");
    const roles = {};
    for (const role of ROLE_NAMES) roles[role] = roleColor(role);
    const elevations = {};
    for (let level = 0; level <= 4; level += 1) elevations[String(level)] = elevationShadow(level);
    return {
      className: root.className,
      background: s.backgroundColor,
      color: s.color,
      iconColor: iconEl ? getComputedStyle(iconEl).color : null,
      labelColor: textEl ? getComputedStyle(textEl).color : null,
      boxShadow: s.boxShadow,
      elevations,
      outline: { style: s.outlineStyle, width: s.outlineWidth, color: s.outlineColor, offset: s.outlineOffset },
      layer: { background: layer.backgroundColor, opacity: layer.opacity, content: layer.content },
      ripple: wave ? { background: getComputedStyle(wave).backgroundColor, opacity: getComputedStyle(wave).opacity } : null,
      transition: { property: s.transitionProperty, duration: s.transitionDuration, timing: s.transitionTimingFunction },
      animation: { name: s.animationName, duration: s.animationDuration, timing: s.animationTimingFunction },
      geometry: {
        width: s.width,
        height: s.height,
        radius: s.borderTopLeftRadius,
        fontSize: textEl ? getComputedStyle(textEl).fontSize : null,
        lineHeight: textEl ? getComputedStyle(textEl).lineHeight : null,
        fontWeight: textEl ? getComputedStyle(textEl).fontWeight : null,
        letterSpacing: textEl ? getComputedStyle(textEl).letterSpacing : null,
      },
      roles,
    };
  };
  S.pauseAnimation = () => {
    const root = S.target();
    if (!root) return null;
    const animations = root.getAnimations ? root.getAnimations() : [];
    const enter = animations.find((animation) => typeof animation.animationName === "string" && animation.animationName.indexOf("enter") >= 0) || animations[0];
    if (!enter) return null;
    currentAnimation = enter;
    enter.pause();
    enter.currentTime = 0;
    const s = getComputedStyle(root);
    return { name: s.animationName, duration: s.animationDuration, timing: s.animationTimingFunction };
  };
  S.seekAnimation = (time) => {
    if (!currentAnimation) return false;
    currentAnimation.currentTime = time;
    return true;
  };
  S.animationReading = () => {
    const root = S.target();
    if (!root) return null;
    const s = getComputedStyle(root);
    return { transform: s.transform, opacity: s.opacity };
  };
  S.freezeAnimationStyle = () => {
    const root = S.target();
    if (!root) return;
    const s = getComputedStyle(root);
    root.style.setProperty("transform", s.transform, "important");
    root.style.setProperty("opacity", s.opacity, "important");
  };
  S.clearFrozenStyle = () => {
    const root = S.target();
    if (!root) return;
    root.style.removeProperty("transform");
    root.style.removeProperty("opacity");
  };
  window.__fabSurface = S;
})();
`;

type Config = { variant?: string; size?: string; lowered?: boolean; animate?: boolean };
type Kind = "factory-fab" | "factory-efab" | "element-fab" | "element-efab";
type Expected = "default" | "surface" | "surface-lowered";
interface Target { name: string; kind: Kind; config: Config; expected: Expected; baseline?: boolean; mediumFab?: boolean; smallEfab?: boolean }

const TARGETS: Target[] = [
  { name: "factory FAB default", kind: "factory-fab", config: {}, expected: "default" },
  { name: "factory FAB default lowered", kind: "factory-fab", config: { lowered: true }, expected: "default" },
  { name: "factory FAB surface", kind: "factory-fab", config: { variant: "surface" }, expected: "surface" },
  { name: "factory FAB surface lowered", kind: "factory-fab", config: { variant: "surface", lowered: true }, expected: "surface-lowered" },
  { name: "factory FAB surface medium", kind: "factory-fab", config: { variant: "surface", size: "medium" }, expected: "surface", mediumFab: true },
  { name: "element FAB default", kind: "element-fab", config: {}, expected: "default" },
  { name: "element FAB default lowered", kind: "element-fab", config: { lowered: true }, expected: "default" },
  { name: "element FAB surface", kind: "element-fab", config: { variant: "surface" }, expected: "surface" },
  { name: "element FAB surface lowered", kind: "element-fab", config: { variant: "surface", lowered: true }, expected: "surface-lowered" },
  { name: "element FAB surface medium", kind: "element-fab", config: { variant: "surface", size: "medium" }, expected: "surface", mediumFab: true },
  { name: "factory Extended FAB default", kind: "factory-efab", config: {}, expected: "default" },
  { name: "factory Extended FAB baseline", kind: "factory-efab", config: { size: "baseline" }, expected: "default", baseline: true },
  { name: "factory Extended FAB baseline lowered", kind: "factory-efab", config: { size: "baseline", lowered: true }, expected: "default", baseline: true },
  { name: "factory Extended FAB surface", kind: "factory-efab", config: { variant: "surface", size: "baseline" }, expected: "surface", baseline: true },
  { name: "factory Extended FAB surface lowered", kind: "factory-efab", config: { variant: "surface", size: "baseline", lowered: true }, expected: "surface-lowered", baseline: true },
  { name: "factory Extended FAB surface small", kind: "factory-efab", config: { variant: "surface", size: "small" }, expected: "surface", smallEfab: true },
  { name: "element Extended FAB default", kind: "element-efab", config: {}, expected: "default" },
  { name: "element Extended FAB baseline", kind: "element-efab", config: { size: "baseline" }, expected: "default", baseline: true },
  { name: "element Extended FAB baseline lowered", kind: "element-efab", config: { size: "baseline", lowered: true }, expected: "default", baseline: true },
  { name: "element Extended FAB surface", kind: "element-efab", config: { variant: "surface", size: "baseline" }, expected: "surface", baseline: true },
  { name: "element Extended FAB surface lowered", kind: "element-efab", config: { variant: "surface", size: "baseline", lowered: true }, expected: "surface-lowered", baseline: true },
  { name: "element Extended FAB surface small", kind: "element-efab", config: { variant: "surface", size: "small" }, expected: "surface", smallEfab: true },
];

const STATES = ["rest", "hover", "focus", "pressed"] as const;
type StateName = typeof STATES[number];
const THEMES = ["light", "dark"] as const;
type ThemeName = typeof THEMES[number];

interface Reading {
  className: string;
  background: string;
  color: string;
  iconColor: string | null;
  labelColor: string | null;
  boxShadow: string;
  elevations: Record<string, string>;
  outline: { style: string; width: string; color: string; offset: string };
  layer: { background: string; opacity: string; content: string };
  ripple: { background: string; opacity: string } | null;
  transition: { property: string; duration: string; timing: string };
  animation: { name: string; duration: string; timing: string };
  geometry: { width: string; height: string; radius: string; fontSize: string | null; lineHeight: string | null; fontWeight: string | null; letterSpacing: string | null };
  roles: Record<string, string>;
}
interface FrameSample { time: number; transform: string; opacity: string; image: string }
interface FrameReading { animation: { name: string; duration: string; timing: string }; frames: FrameSample[] }
const FRAME_TIMES = [0, 50, 100, 150, 200, 250, 300];
type PageHandle = Awaited<ReturnType<BrowserContext["newPage"]>>;
interface SurfaceApi {
  mount: (spec: { kind: Kind; config: Config }) => { root: boolean; host: boolean };
  box: () => { x: number; y: number; width: number; height: number } | null;
  blur: () => void;
  focus: () => void;
  focused: () => boolean;
  pressed: () => boolean;
  read: () => Reading;
  pauseAnimation: () => { name: string; duration: string; timing: string } | null;
  seekAnimation: (time: number) => boolean;
  animationReading: () => { transform: string; opacity: string } | null;
  freezeAnimationStyle: () => void;
  clearFrozenStyle: () => void;
}
declare global {
  interface Window { __fabSurface: SurfaceApi }
}

const openPage = async (target: Browser | BrowserContext, tree: Tree, theme: ThemeName): Promise<PageHandle> => {
  const page = await target.newPage({ viewport: { width: 900, height: 700 } });
  await page.setContent(`<!doctype html><html lang="en" data-theme="baseline" data-theme-mode="${theme}"><head><meta charset="utf-8"><style>body{margin:0;padding:24px;display:flex;gap:24px;flex-wrap:wrap}</style></head><body></body></html>`);
  await page.addStyleTag({ content: tree.css });
  await page.addScriptTag({ content: tree.js });
  await page.addScriptTag({ content: HELPER });
  await page.evaluate(sheets => {
    const w = window as unknown as { registerStyles: (sheets: Record<string, string>) => void; defineFab: () => void; defineExtendedFab: () => void };
    w.registerStyles(sheets);
    w.defineFab();
    w.defineExtendedFab();
  }, tree.sheets);
  return page;
};

const screenshotHash = async (page: PageHandle): Promise<string> =>
  createHash("sha256").update(await page.screenshot({ type: "png" })).digest("hex");

const drive = async (
  page: PageHandle, target: Target, state: StateName, engine: string, captureImage: boolean,
): Promise<{ reading: Reading; image?: string }> => {
  await page.evaluate(spec => window.__fabSurface.mount(spec), { kind: target.kind, config: target.config });
  await page.evaluate(() => window.__fabSurface.blur());
  await page.mouse.move(0, 0);
  const settleTarget = target.kind.startsWith("element") ? "#target-host" : ".mtrl-fab, .mtrl-extended-fab";
  if (state === "hover") {
    const box = await page.evaluate(() => window.__fabSurface.box());
    assert.ok(box, `${engine} ${target.name}: no box to hover`);
    await page.mouse.move(box.x, box.y);
  } else if (state === "focus") {
    let focused = false;
    for (let attempt = 0; attempt < 12; attempt += 1) {
      await page.keyboard.press(attempt % 2 === 0 ? "Tab" : "Shift+Tab");
      if (await page.evaluate(() => window.__fabSurface.focused())) { focused = true; break; }
    }
    if (!focused) {
      // A key press first, so the browser treats the focus as keyboard focus.
      await page.keyboard.press("Shift");
      await page.evaluate(() => window.__fabSurface.focus());
      focused = await page.evaluate(() => window.__fabSurface.focused());
    }
    assert.ok(focused, `${engine} ${target.name}: keyboard focus did not reach the control`);
  } else if (state === "pressed") {
    const box = await page.evaluate(() => window.__fabSurface.box());
    assert.ok(box, `${engine} ${target.name}: no box to press`);
    await page.mouse.move(box.x, box.y);
    await page.mouse.down();
    await page.waitForFunction(() => window.__fabSurface.pressed(), undefined, { timeout: 2_000 });
  }
  await settle(page, { target: settleTarget });
  const reading = await page.evaluate(() => window.__fabSurface.read()) as Reading;
  const image = captureImage ? await screenshotHash(page) : undefined;
  if (state === "pressed") await page.mouse.up();
  await page.evaluate(() => window.__fabSurface.blur());
  await page.mouse.move(0, 0);
  return { reading, image };
};

const measureTree = async (
  target: Browser | BrowserContext, engine: string, tree: Tree, specs: Target[], includeFrames: boolean,
): Promise<{
  readings: Record<string, Partial<Record<ThemeName, Partial<Record<StateName, Reading>>>>>;
  images: Record<string, Partial<Record<ThemeName, Partial<Record<StateName, string>>>>>;
  frames: Record<string, Partial<Record<ThemeName, FrameReading>>>;
}> => {
  const readings: Record<string, Partial<Record<ThemeName, Partial<Record<StateName, Reading>>>>> = {};
  const images: Record<string, Partial<Record<ThemeName, Partial<Record<StateName, string>>>>> = {};
  const frames: Record<string, Partial<Record<ThemeName, FrameReading>>> = {};
  for (const theme of THEMES) {
    const page = await openPage(target, tree, theme);
    try {
      for (const spec of specs) {
        const byState: Partial<Record<StateName, Reading>> = {};
        const captureImage = includeFrames && spec.expected === "default";
        for (const state of STATES) {
          const driven = await drive(page, spec, state, engine, captureImage);
          byState[state] = driven.reading;
          if (driven.image) ((images[spec.name] ??= {})[theme] ??= {})[state] = driven.image;
        }
        (readings[spec.name] ??= {})[theme] = byState;
      }
      if (includeFrames) {
        for (const spec of specs.filter(candidate => candidate.expected === "default" && candidate.kind.startsWith("factory"))) {
          await page.evaluate(s => window.__fabSurface.mount({ kind: s.kind, config: { ...s.config, animate: true, variant: undefined, size: s.config.size } }), spec);
          await page.evaluate(() => new Promise(done => requestAnimationFrame(() => done(null))));
          const animation = await page.evaluate(() => window.__fabSurface.pauseAnimation());
          assert.ok(animation, `${engine} ${spec.name}: no entrance animation sampled`);
          const samples: FrameSample[] = [];
          for (const time of FRAME_TIMES) {
            const seeked = await page.evaluate(value => window.__fabSurface.seekAnimation(value), time);
            assert.ok(seeked, `${engine} ${spec.name}: animation could not seek to ${time}ms`);
            const sample = await page.evaluate(() => new Promise<{ transform: string; opacity: string }>(done => requestAnimationFrame(() => {
              const reading = window.__fabSurface.animationReading();
              window.__fabSurface.freezeAnimationStyle();
              done(reading ? { transform: reading.transform, opacity: reading.opacity } : { transform: "", opacity: "" });
            })));
            await page.evaluate(() => new Promise(done => requestAnimationFrame(() => done(null))));
            const image = await screenshotHash(page);
            await page.evaluate(() => window.__fabSurface.clearFrozenStyle());
            samples.push({ time, ...sample, image });
          }
          (frames[spec.name] ??= {})[theme] = { animation, frames: samples };
        }
      }
    } finally {
      await page.close();
    }
  }
  return { readings, images, frames };
};

const failures: string[] = [];
const check = (ok: boolean, message: string): void => {
  if (ok) console.log(`  ok ${message}`);
  else failures.push(message);
};
const eq = (actual: unknown, expected: unknown, message: string): void => {
  try {
    assert.deepEqual(actual, expected);
    console.log(`  ok ${message}`);
  } catch {
    failures.push(`${message}: got ${JSON.stringify(actual)}, expected ${JSON.stringify(expected)}`);
  }
};

const verifyReading = (engine: string, theme: ThemeName, target: Target, state: StateName, r: Reading): void => {
  const at = `${engine} ${theme} ${target.name} ${state}`;
  const surface = target.expected === "surface" || target.expected === "surface-lowered";
  const lowered = target.expected === "surface-lowered" || (target.expected === "default" && target.config.lowered === true);
  const fillRole = surface ? (lowered ? "surface-container-low" : "surface-container-high") : "primary-container";
  const fgRole = surface ? "primary" : "on-primary-container";
  eq(r.background, r.roles[fillRole], `${at}: background is ${fillRole}`);
  eq(r.color, r.roles[fgRole], `${at}: foreground is ${fgRole}`);
  if (r.iconColor !== null) eq(r.iconColor, r.roles[fgRole], `${at}: icon is ${fgRole}`);
  if (r.labelColor !== null) eq(r.labelColor, r.roles[fgRole], `${at}: label is ${fgRole}`);
  const level = lowered
    ? (state === "hover" ? 2 : 1)
    : (state === "hover" ? 4 : 3);
  eq(r.boxShadow, r.elevations[String(level)], `${at}: elevation is level ${level}`);
  if (state === "rest") {
    check(r.layer.content === "none" || r.layer.content === "normal", `${at}: no state layer at rest`);
  } else if (state === "hover") {
    eq(r.layer.background, r.roles[fgRole], `${at}: hover layer is ${fgRole}`);
    eq(r.layer.opacity, "0.08", `${at}: hover layer opacity is 0.08`);
  } else if (state === "focus") {
    eq(r.layer.background, r.roles[fgRole], `${at}: focus layer is ${fgRole}`);
    eq(r.layer.opacity, "0.1", `${at}: focus layer opacity is 0.1`);
    eq(r.outline, { style: "solid", width: "3px", color: r.roles.secondary, offset: "2px" }, `${at}: focus indicator is the 3px secondary ring at 2px`);
  } else {
    assert.ok(r.ripple, `${at}: no ripple wave while pressed`);
    eq(r.ripple.background, r.roles[fgRole], `${at}: pressed ripple is ${fgRole}`);
    eq(r.ripple.opacity, "0.1", `${at}: pressed ripple opacity is 0.1`);
  }
  if (target.baseline) {
    eq([r.geometry.height, r.geometry.radius, r.geometry.fontSize, r.geometry.lineHeight, r.geometry.fontWeight, r.geometry.letterSpacing],
      ["56px", "16px", "14px", "20px", "500", "0.1px"], `${at}: baseline 56px / CornerLarge / LabelLarge`);
  }
  if (target.mediumFab) eq([r.geometry.width, r.geometry.height], ["80px", "80px"], `${at}: medium FAB keeps its 80px box`);
  if (target.smallEfab) eq([r.geometry.height, r.geometry.fontSize, r.geometry.lineHeight], ["56px", "16px", "24px"], `${at}: small Extended FAB keeps TitleMedium`);
  if (target.kind === "factory-fab" && !target.mediumFab) eq([r.geometry.width, r.geometry.height, r.geometry.radius], ["56px", "56px", "16px"], `${at}: default FAB geometry is 56px CornerLarge`);
  if (surface) {
    const expectedClass = target.kind === "factory-fab" || target.kind === "element-fab" ? "mtrl-fab--surface" : "mtrl-extended-fab--surface";
    check(r.className.split(/\s+/).includes(expectedClass), `${at}: carries ${expectedClass}`);
  }
};

const runEngine = async (target: Browser | BrowserContext, engine: string): Promise<void> => {
  console.log(`${engine}: measuring ${repoRoot}`);
  const tested = await treeFor(repoRoot);
  const testedResult = await measureTree(target, engine, tested, TARGETS, baseRoot !== undefined);
  for (const spec of TARGETS) {
    for (const theme of THEMES) {
      for (const state of STATES) {
        const reading = testedResult.readings[spec.name]?.[theme]?.[state];
        if (!reading) { failures.push(`${engine} ${theme} ${spec.name} ${state}: no reading`); continue; }
        verifyReading(engine, theme, spec, state, reading);
      }
    }
  }
  // The element and factory paths render the same control.
  const pairs: [string, string][] = [
    ["factory FAB surface", "element FAB surface"],
    ["factory FAB surface lowered", "element FAB surface lowered"],
    ["factory FAB surface medium", "element FAB surface medium"],
    ["factory FAB default", "element FAB default"],
    ["factory FAB default lowered", "element FAB default lowered"],
    ["factory Extended FAB default", "element Extended FAB default"],
    ["factory Extended FAB baseline", "element Extended FAB baseline"],
    ["factory Extended FAB baseline lowered", "element Extended FAB baseline lowered"],
    ["factory Extended FAB surface", "element Extended FAB surface"],
    ["factory Extended FAB surface lowered", "element Extended FAB surface lowered"],
    ["factory Extended FAB surface small", "element Extended FAB surface small"],
  ];
  for (const [factory, element] of pairs) {
    for (const theme of THEMES) for (const state of STATES) {
      const a = testedResult.readings[factory]?.[theme]?.[state];
      const b = testedResult.readings[element]?.[theme]?.[state];
      if (!a || !b) continue;
      const pick = (r: Reading) => ({ background: r.background, color: r.color, iconColor: r.iconColor, boxShadow: r.boxShadow, outline: r.outline, layer: r.layer, ripple: r.ripple, geometry: r.geometry });
      eq(pick(b), pick(a), `${engine} ${theme} ${state}: ${element} matches ${factory}`);
    }
  }
  if (baseRoot === undefined) return;
  console.log(`${engine}: comparing the default configuration with ${baseRoot}`);
  const base = await treeFor(baseRoot);
  const defaults = TARGETS.filter(spec => spec.expected === "default");
  const baseResult = await measureTree(target, engine, base, defaults, true);
  for (const spec of defaults) {
    for (const theme of THEMES) {
      for (const state of STATES) {
        const current = testedResult.readings[spec.name]?.[theme]?.[state];
        const previous = baseResult.readings[spec.name]?.[theme]?.[state];
        if (!current || !previous) { failures.push(`${engine} ${theme} ${spec.name} ${state}: base reading missing`); continue; }
        const pick = (r: Reading) => ({
          className: r.className, background: r.background, color: r.color, iconColor: r.iconColor, labelColor: r.labelColor,
          boxShadow: r.boxShadow, outline: r.outline, layer: r.layer, ripple: r.ripple,
          transition: r.transition, animation: r.animation, geometry: r.geometry,
        });
        eq(pick(current), pick(previous), `${engine} ${theme} ${spec.name} ${state}: default matches base`);
        const currentImage = testedResult.images[spec.name]?.[theme]?.[state];
        const baseImage = baseResult.images[spec.name]?.[theme]?.[state];
        if (!currentImage || !baseImage) failures.push(`${engine} ${theme} ${spec.name} ${state}: default pixel capture missing`);
        else eq(currentImage, baseImage, `${engine} ${theme} ${spec.name} ${state}: default pixels match base`);
      }
      if (!spec.kind.startsWith("factory")) continue;
      const currentFrames = testedResult.frames[spec.name]?.[theme];
      const baseFrames = baseResult.frames[spec.name]?.[theme];
      if (!currentFrames || !baseFrames) { failures.push(`${engine} ${theme} ${spec.name}: entrance frames missing`); continue; }
      eq(currentFrames, baseFrames, `${engine} ${theme} ${spec.name}: entrance animation frames match base`);
    }
  }
};

const controlTargets = TARGETS.filter(spec => spec.expected === "default" && spec.kind.startsWith("factory"));

const measureRawFrames = async (
  target: Browser | BrowserContext, engine: string, tree: Tree,
): Promise<Record<string, Partial<Record<ThemeName, FrameReading>>>> => {
  const frames: Record<string, Partial<Record<ThemeName, FrameReading>>> = {};
  for (const theme of THEMES) {
    const page = await openPage(target, tree, theme);
    try {
      for (const spec of controlTargets) {
        await page.evaluate(s => window.__fabSurface.mount({ kind: s.kind, config: { ...s.config, animate: true, variant: undefined, size: s.config.size } }), spec);
        await page.evaluate(() => new Promise(done => requestAnimationFrame(() => done(null))));
        const animation = await page.evaluate(() => window.__fabSurface.pauseAnimation());
        assert.ok(animation, `${engine} ${spec.name}: no entrance animation sampled`);
        const samples: FrameSample[] = [];
        for (const time of FRAME_TIMES) {
          const seeked = await page.evaluate(value => window.__fabSurface.seekAnimation(value), time);
          assert.ok(seeked, `${engine} ${spec.name}: animation could not seek to ${time}ms`);
          const sample = await page.evaluate(() => new Promise<{ transform: string; opacity: string }>(done => requestAnimationFrame(() => {
            const reading = window.__fabSurface.animationReading();
            done(reading ? { transform: reading.transform, opacity: reading.opacity } : { transform: "", opacity: "" });
          })));
          samples.push({ time, ...sample, image: await screenshotHash(page) });
        }
        (frames[spec.name] ??= {})[theme] = { animation, frames: samples };
      }
    } finally {
      await page.close();
    }
  }
  return frames;
};

const runFramesControl = async (target: Browser | BrowserContext, engine: string): Promise<void> => {
  const tree = await treeFor(repoRoot);
  console.log(`${engine}: raw paused-frame control on ${repoRoot} twice`);
  const first = await measureRawFrames(target, engine, tree);
  const second = await measureRawFrames(target, engine, tree);
  let sequences = 0;
  let stylesMatch = 0;
  let imagesMatch = 0;
  let imageCount = 0;
  let finalImagesMatch = 0;
  let animationMetaMatch = 0;
  const differing: string[] = [];
  for (const spec of controlTargets) {
    for (const theme of THEMES) {
      const a = first[spec.name]?.[theme];
      const b = second[spec.name]?.[theme];
      if (!a || !b) { failures.push(`${engine} ${theme} ${spec.name}: control frames missing`); continue; }
      sequences += 1;
      if (JSON.stringify(a.animation) === JSON.stringify(b.animation)) animationMetaMatch += 1;
      else failures.push(`${engine} ${theme} ${spec.name}: control animation metadata differs`);
      const styles = (frames: FrameReading) => frames.frames.map(({ time, transform, opacity }) => ({ time, transform, opacity }));
      if (JSON.stringify(styles(a)) === JSON.stringify(styles(b))) stylesMatch += 1;
      else failures.push(`${engine} ${theme} ${spec.name}: live computed animation styles differ between control runs`);
      for (let index = 0; index < a.frames.length; index += 1) {
        imageCount += 1;
        if (a.frames[index]!.image === b.frames[index]!.image) imagesMatch += 1;
        else differing.push(`${theme} ${spec.name} ${a.frames[index]!.time}ms`);
      }
      if (a.frames.at(-1)?.image === b.frames.at(-1)?.image) finalImagesMatch += 1;
    }
  }
  console.log(`frames-control ${engine}: ${sequences} sequences; animation metadata ${animationMetaMatch}/${sequences} match; live computed styles ${stylesMatch}/${sequences} match; raw paused-frame pixel hashes ${imagesMatch}/${imageCount} match; final-frame pixels ${finalImagesMatch}/${sequences} match`);
  if (differing.length) console.log(`frames-control ${engine}: raw intermediate noise at ${differing.join(", ")}`);
};

const chromiumContext = await launchChromium({ headless: true });
try {
  if (framesControl) await runFramesControl(chromiumContext, "chromium");
  else await runEngine(chromiumContext, "chromium");
} finally {
  await chromiumContext.close();
}

let webkitBrowser: Browser | null = null;
try {
  webkitBrowser = await webkit.launch({ headless: true });
} catch (error) {
  if (!skipMissingWebkit) throw error;
  console.log("fab-surface: WebKit not installed here, skipped by --skip-missing-webkit");
}
if (webkitBrowser) {
  try {
    if (framesControl) await runFramesControl(webkitBrowser, "webkit");
    else await runEngine(webkitBrowser, "webkit");
  } finally {
    await webkitBrowser.close();
  }
}

assert.deepEqual(failures, [], `fab surface ${framesControl ? "frames control" : "check"} failed:\n${failures.join("\n")}`);
console.log(framesControl ? "FAB surface frames control passed." : "FAB surface check passed.");
