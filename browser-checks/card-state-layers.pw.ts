/**
 * A card's focus, hover and dragged states follow the Material 3 tokens.
 *
 * Measured 2026-11-26 on main 44d7a29f, Chromium and WebKit, light and dark:
 * a focused filled or outlined card rose to elevation Level 1, where
 * FilledCardTokens.kt and OutlinedCardTokens.kt give FocusContainerElevation
 * Level 0 (ElevatedCardTokens.kt keeps Level 1); a hovered elevated card
 * painted no state layer, where md.sys.state.hover is 0.08; and a dragged card
 * of every variant painted no layer, where md.sys.state.dragged is 0.16.
 *
 * The page mounts one card per variant and reads, per state:
 *
 * 1. focus (a real Tab stop, so `:focus-visible` matches): filled and outlined
 *    keep Level 0 — no box-shadow — and elevated keeps Level 1; the 3px
 *    Secondary ring at +2 stays in every variant;
 * 2. hover on the elevated card: the `::before` layer is on-surface at 0.08;
 * 3. dragged on all three: the `::before` layer is on-surface at 0.16, with the
 *    variant's DraggedContainerElevation (4 elevated, 3 filled and outlined).
 *
 * On main the focus elevation, the hover layer and the dragged layer are wrong,
 * so this fails there. Run on main and on the branch:
 *
 *   bun run scripts/check-card-state-layers.ts
 *
 * A launch that fails is a failure: CI installs the engines, and the run that
 * cannot start one must go red. `--skip-missing-webkit` is the explicit local
 * skip.
 *
 * Converted from scripts/check-card-state-layers.ts: one test per engine. Its
 * `--skip-missing-webkit` flag is on no package.json line, so the spec runs
 * the bare command, where a WebKit that does not start fails the run. The
 * script launched Chromium with `chromium.launch()` and each engine opens two
 * pages, so the test keeps the script's own code and takes `launchBrowser`.
 */
import assert from "node:assert/strict";
import { resolve } from "node:path";

import * as sass from "sass";

import { settle } from "../scripts/browser-settle";
import { directionArmsPrelude, sassOptions } from "../scripts/build-styles";
import { parseColour } from "../scripts/conformance/matrix-colours";
import { engines, test, type Browser, type Page } from "./fixtures";

let js: string;
let css: string;
let elementsJs: string;
let server: ReturnType<typeof Bun.serve>;

test.beforeAll(async () => {
const bundle = await Bun.build({
  entrypoints: [resolve("scripts/card-state-layers-entry.ts")],
  target: "browser",
  format: "esm",
  minify: true,
});
assert(bundle.success, String(bundle.logs));
js = (await bundle.outputs[0]!.text()).replaceAll("\u0000", "\\u0000");
css = sass.compileString(
  directionArmsPrelude() + (await Bun.file("src/styles/main.scss").text()),
  sassOptions(),
).css;

// The elements as the package ships them, for the element's part of step 4.
const elementsBundle = await Bun.build({ entrypoints: [resolve("scripts/fixtures/elements.ts")], target: "browser", minify: false });
assert(elementsBundle.success, String(elementsBundle.logs));
elementsJs = await elementsBundle.outputs[0]!.text();
});

const variants = ["elevated", "filled", "outlined"] as const;

test.beforeAll(() => {
server = Bun.serve({
  hostname: "127.0.0.1",
  port: 0,
  fetch(request) {
    const path = new URL(request.url).pathname;
    if (path === "/card.js") return new Response(js, { headers: { "Content-Type": "text/javascript" } });
    if (path === "/styles.css") return new Response(css, { headers: { "Content-Type": "text/css" } });
    if (path === "/elements.js") return new Response(elementsJs, { headers: { "Content-Type": "text/javascript" } });
    if (path === "/elements") {
      return new Response(
        `<!doctype html><html data-theme="baseline"><head><link rel="stylesheet" href="/styles.css">
<style>body{margin:0;font-family:sans-serif;padding:24px}</style></head>
<body><div id="mount"></div><script type="module" src="/elements.js"></script></body></html>`,
        { headers: { "Content-Type": "text/html" } },
      );
    }
    return new Response(
      `<!doctype html><html data-theme="baseline"><head><link rel="stylesheet" href="/styles.css">
<style>body{margin:0;font-family:sans-serif;padding:24px;display:grid;gap:24px;justify-items:start}
.card{width:220px}</style></head>
<body><div id="mount"></div>
<script type="module">
import "/card.js";
window.mount = (variant, draggable, options = {}) => {
  document.querySelector("#mount").replaceChildren();
  document.documentElement.dir = options.dir || "ltr";
  const card = window.createCard({ variant, clickable: true, draggable, ...(options.ripple === false ? { ripple: false } : {}), ...(options.promote ? { promoteChildActions: true } : {}) });
  // What <m-card disabled> puts on the card.
  if (options.disabled) {
    card.element.classList.add("mtrl-card--state-disabled");
    card.element.setAttribute("aria-disabled", "true");
  }
  window.clicks = 0;
  card.element.addEventListener("click", () => { window.clicks += 1; });
  const content = document.createElement("div");
  content.className = "mtrl-card__content";
  content.textContent = "Card content";
  card.addContent(content);
  // A native child action, and a descendant that takes the pointer whatever the card says.
  if (options.child) {
    const child = document.createElement("button");
    child.id = "child";
    child.textContent = "Share";
    child.style.pointerEvents = "auto";
    window.childClicks = 0;
    child.addEventListener("click", () => { window.childClicks += 1; });
    card.element.append(child);
  }
  card.element.style.width = "220px";
  document.querySelector("#mount").append(card.element);
  if (draggable) card.element.dispatchEvent(new DragEvent("dragstart", { bubbles: true, dataTransfer: new DataTransfer() }));
  return card.element.className;
};
window.ready = true;
</script></body></html>`,
      { headers: { "Content-Type": "text/html" } },
    );
  },
});
});

test.afterAll(() => {
  server?.stop(true);
});

type Reading = {
  shadow: string;
  opacity: number;
  color: string;
  backgroundColor: string;
  borderTopColor: string;
  layer: { opacity: number; content: string; color: string };
  outline: { style: string; width: string; color: string; offset: string };
};

const OPACITY = (value: string): number => Number.parseFloat(value);

const alphaOf = (cssColor: string): number => {
  const slash = cssColor.match(/\/\s*([\d.]+)\s*\)/);
  if (slash) return Number.parseFloat(slash[1]!);
  const rgba = cssColor.match(/^rgba\(\s*[\d.]+\s*,\s*[\d.]+\s*,\s*[\d.]+\s*,\s*([\d.]+)\s*\)$/);
  if (rgba) return Number.parseFloat(rgba[1]!);
  return 1;
};

const read = async (page: Page): Promise<Reading> =>
  page.evaluate(() => {
    const el = document.querySelector(".mtrl-card") as HTMLElement;
    const style = getComputedStyle(el);
    const layer = getComputedStyle(el, "::before");
    return {
      shadow: style.boxShadow,
      opacity: Number.parseFloat(style.opacity),
      color: style.color,
      backgroundColor: style.backgroundColor,
      borderTopColor: style.borderTopColor,
      layer: { opacity: Number.parseFloat(layer.opacity), content: layer.content, color: layer.backgroundColor },
      outline: { style: style.outlineStyle, width: style.outlineWidth, color: style.outlineColor, offset: style.outlineOffset },
    };
  });

/** The settled reading: the shared helper, with this check's reading. */
// A reading is always returned when one is asked for: the helper throws instead.
const settled = async (page: Page): Promise<Reading> =>
  (await settle(page, { target: ".mtrl-card", read: () => read(page) })) as Reading;

type MountOptions = { ripple?: boolean; disabled?: boolean; dir?: "ltr" | "rtl"; promote?: boolean; child?: boolean };

const mount = async (page: Page, variant: string, draggable = false, options: MountOptions = {}): Promise<void> => {
  await page.mouse.move(0, 0);
  await page.evaluate(
    ({ variant, draggable, options }) => (window as unknown as { mount: (v: string, d: boolean, o: MountOptions) => string }).mount(variant, draggable, options),
    { variant, draggable, options },
  );
  await page.waitForSelector(".mtrl-card");
  await settled(page);
};

type Wave = { opacity: number; color: string; covers: boolean } | null;

/** The wave of a held press, once it has stopped moving: its paint, and whether it covers the card. */
const readWave = async (page: Page): Promise<Wave> => {
  await page.waitForFunction(() => {
    const wave = document.querySelector(".mtrl-card .mtrl-ripple-wave");
    return !wave || wave.getAnimations().every((animation) => animation.playState !== "running");
  });
  return page.evaluate(() => {
    const card = document.querySelector(".mtrl-card") as HTMLElement;
    const wave = card.querySelector<HTMLElement>(".mtrl-ripple-wave");
    if (!wave) return null;
    const style = getComputedStyle(wave);
    const outer = card.getBoundingClientRect();
    const inner = wave.getBoundingClientRect();
    return {
      opacity: Number.parseFloat(style.opacity),
      color: style.backgroundColor,
      covers: inner.left <= outer.left + 1 && inner.right >= outer.right - 1 && inner.top <= outer.top + 1 && inner.bottom >= outer.bottom - 1,
    };
  });
};

const focusByKey = async (page: Page): Promise<void> => {
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur?.());
  for (let attempt = 0; attempt < 12; attempt += 1) {
    await page.keyboard.press("Tab");
    const inside = await page.evaluate(() => document.querySelector(".mtrl-card")?.contains(document.activeElement) ?? false);
    if (inside) break;
  }
  const focused = await page.evaluate(() => document.querySelector(".mtrl-card")?.matches(":focus-visible") ?? false);
  assert.ok(focused, "the card takes keyboard focus and matches :focus-visible");
};

const run = async (browser: Browser, engine: string): Promise<string[]> => {
  const page = await browser.newPage();
  await page.setViewportSize({ width: 800, height: 650 });
  await page.goto(`http://127.0.0.1:${server.port}/`);
  await page.waitForFunction(() => (window as unknown as { ready?: boolean }).ready === true);
  const rows: string[] = [];

  const restOf = new Map<string, Reading>();

  // 1. Focus, in every variant, before anything hovers: filled and outlined
  // keep Level 0, elevated keeps Level 1, and the ring stays in all three.
  for (const variant of variants) {
    await mount(page, variant);
    const rest = await settled(page);
    restOf.set(variant, rest);
    await focusByKey(page);
    const focus = await settled(page);
    if (variant === "elevated") {
      assert.notEqual(focus.shadow, "none", `${engine} ${variant}: a focused elevated card keeps its Level 1 shadow (${focus.shadow})`);
      assert.equal(focus.shadow, rest.shadow, `${engine} ${variant}: focus does not change the elevated elevation`);
    } else {
      assert.equal(focus.shadow, "none", `${engine} ${variant}: a focused ${variant} card stays at Level 0 (shadow ${focus.shadow})`);
    }
    assert.deepEqual(
      { width: focus.outline.width, offset: focus.outline.offset },
      { width: "3px", offset: "2px" },
      `${engine} ${variant}: the focus ring stays 3px at +2 (${JSON.stringify(focus.outline)})`,
    );
    assert.equal(focus.layer.content, '""', `${engine} ${variant}: keyboard focus paints a state layer (${focus.layer.content})`);
    assert.equal(focus.layer.opacity, 0.1, `${engine} ${variant}: the focus state layer is 0.10 (${focus.layer.opacity})`);
    assert.equal(focus.layer.color, rest.color, `${engine} ${variant}: the focus state layer is on-surface (${focus.layer.color} vs ${rest.color})`);

    // A pointer click focuses the card but is not :focus-visible, so it paints
    // no ring and no focus state layer; the factory's --focused class alone
    // must not draw either.
    await mount(page, variant);
    await page.click(".mtrl-card");
    await page.mouse.move(0, 0);
    const clicked = await settled(page);
    const clickedVisible = await page.evaluate(() => document.querySelector(".mtrl-card")?.matches(":focus-visible") ?? false);
    assert.equal(clickedVisible, false, `${engine} ${variant}: a click leaves :focus-visible false`);
    assert.equal(clicked.outline.style, "none", `${engine} ${variant}: a click paints no focus ring (${clicked.outline.style} ${clicked.outline.width})`);
    assert.equal(clicked.layer.content, "none", `${engine} ${variant}: a click paints no focus state layer (${clicked.layer.content})`);
    rows.push(`${engine} ${variant}: focus shadow ${focus.shadow === "none" ? "Level 0" : "Level 1"}, ring ${focus.outline.width}/${focus.outline.offset}, layer ${focus.layer.opacity}, click ring ${clicked.outline.style}`);
  }

  // 2. Hover: the elevated card paints the 0.08 layer.
  await mount(page, "elevated");
  await page.hover(".mtrl-card");
  const hover = await settled(page);
  assert.equal(hover.layer.content, '""', `${engine} elevated: the hovered card has a state layer (${hover.layer.content})`);
  assert.equal(hover.layer.opacity, 0.08, `${engine} elevated: the hover layer is 0.08 (${hover.layer.opacity})`);
  rows.push(`${engine} elevated hover: layer ${hover.layer.opacity}`);

  // 3. Dragged: every variant paints the 0.16 layer, with its pointer still on
  // the card, as a real drag has it, so the dragged state wins over hover.
  const draggedOf = new Map<string, Reading>();
  for (const variant of variants) {
    await mount(page, variant, true);
    await page.hover(".mtrl-card");
    const dragged = await settled(page);
    draggedOf.set(variant, dragged);
    assert.equal(dragged.layer.content, '""', `${engine} ${variant}: the dragged card has a state layer (${dragged.layer.content})`);
    assert.equal(dragged.layer.opacity, OPACITY("0.16"), `${engine} ${variant}: the dragged layer is 0.16 (${dragged.layer.opacity})`);
    assert.notEqual(dragged.shadow, restOf.get(variant)!.shadow, `${engine} ${variant}: the dragged elevation differs from rest`);
    if (variant === "outlined") {
      // OutlinedCardTokens.DraggedOutlineColor is OutlineVariant even when focused.
      await page.evaluate(() => document.querySelector(".mtrl-card")?.classList.add("mtrl-card--focused"));
      const draggedFocused = await settled(page);
      assert.equal(
        draggedFocused.borderTopColor,
        restOf.get("outlined")!.borderTopColor,
        `${engine} outlined dragged: outline stays OutlineVariant (${draggedFocused.borderTopColor} vs ${restOf.get("outlined")!.borderTopColor})`,
      );
    }
    rows.push(`${engine} ${variant} dragged: layer ${dragged.layer.opacity}`);
  }

  // 3b. Disabled container / outline tokens: outlined disabled outline stays at
  // 0.12 effective opacity (not double-multiplied by 0.38 -> 0.05), and filled
  // disabled container paints on-surface at 0.38 effective opacity.
  await mount(page, "outlined", false, { disabled: true });
  const outlinedDisabled = await settled(page);
  const outlinedBorderAlpha = outlinedDisabled.opacity * alphaOf(outlinedDisabled.borderTopColor);
  assert.ok(
    Math.abs(outlinedBorderAlpha - 0.12) <= 0.01,
    `${engine} outlined disabled: effective outline opacity is 0.12 (got ${outlinedBorderAlpha.toFixed(3)} from opacity=${outlinedDisabled.opacity} border=${outlinedDisabled.borderTopColor})`,
  );
  await mount(page, "filled", false, { disabled: true });
  const filledDisabled = await settled(page);
  const filledBg = parseColour(filledDisabled.backgroundColor);
  const onSurfaceHex = parseColour(restOf.get("filled")!.color).hex;
  const filledBgAlpha = filledDisabled.opacity * alphaOf(filledDisabled.backgroundColor);
  assert.equal(
    filledBg.hex,
    onSurfaceHex,
    `${engine} filled disabled: container colour is on-surface (${filledBg.hex} vs ${onSurfaceHex}, raw=${filledDisabled.backgroundColor})`,
  );
  assert.ok(
    Math.abs(filledBgAlpha - 0.38) <= 0.01,
    `${engine} filled disabled: effective container opacity is 0.38 (got ${filledBgAlpha.toFixed(3)} from opacity=${filledDisabled.opacity} bg=${filledDisabled.backgroundColor})`,
  );
  rows.push(`${engine} disabled tokens: outlined border alpha ${outlinedBorderAlpha.toFixed(2)}, filled bg ${filledBg.hex} alpha ${filledBgAlpha.toFixed(2)}`);

  // 4. Pressed. The ripple is the press: a clickable card carries one, and a
  // pointer down starts a wave in the card's content colour at 0.10
  // (md.sys.state.pressed), covering the card, while the state layer stays at
  // the hover it sat in and does not add a second 0.10. The elevation returns
  // to the pressed one (Level 1 elevated, Level 0 filled and outlined).
  // `ripple: false` keeps the press this check measured before: the 0.10
  // state layer and no wave.
  const pressedOf = new Map<string, Reading>();
  for (const variant of variants) {
    const expected = variant === "elevated" ? restOf.get(variant)!.shadow : "none";

    await mount(page, variant);
    await page.hover(".mtrl-card");
    const hovered = await settled(page);
    await page.mouse.down();
    const pressed = await settled(page);
    const wave = await readWave(page);
    pressedOf.set(variant, pressed);
    assert.equal(pressed.shadow, expected, `${engine} ${variant}: pressed returns to its pressed elevation (${pressed.shadow})`);
    assert.ok(wave, `${engine} ${variant}: a pressed clickable card shows a wave`);
    assert.equal(wave.opacity, 0.1, `${engine} ${variant}: the wave is at 0.10 (${wave.opacity})`);
    assert.equal(wave.color, pressed.layer.color, `${engine} ${variant}: the wave is in the state layer's colour (${wave.color} against ${pressed.layer.color})`);
    assert.ok(wave.covers, `${engine} ${variant}: the held wave covers the card`);
    assert.equal(pressed.layer.opacity, hovered.layer.opacity, `${engine} ${variant}: the state layer stays at its hover value under the wave (${pressed.layer.opacity})`);
    await page.mouse.up();
    rows.push(`${engine} ${variant} pressed: wave ${wave.opacity}, layer ${pressed.layer.opacity}`);

    await mount(page, variant, false, { ripple: false });
    await page.hover(".mtrl-card");
    await settled(page);
    await page.mouse.down();
    const still = await settled(page);
    assert.equal(still.shadow, expected, `${engine} ${variant}, ripple: false: pressed returns to its pressed elevation (${still.shadow})`);
    assert.equal(still.layer.opacity, 0.1, `${engine} ${variant}, ripple: false: the pressed layer is 0.10 (${still.layer.opacity})`);
    assert.equal(await readWave(page), null, `${engine} ${variant}, ripple: false: no wave`);
    await page.mouse.up();
    rows.push(`${engine} ${variant} pressed, ripple: false: layer ${still.layer.opacity}`);
  }

  // 4b. Around the press. Enter and Space activate a focused clickable card
  // and start no wave: the ripple answers the pointer.
  await mount(page, "filled");
  await focusByKey(page);
  await page.keyboard.press("Enter");
  await page.keyboard.press("Space");
  const keyed = await page.evaluate(() => ({
    clicks: (window as unknown as { clicks: number }).clicks,
    waves: document.querySelectorAll(".mtrl-card .mtrl-ripple-wave").length,
  }));
  assert.deepEqual(keyed, { clicks: 2, waves: 0 }, `${engine}: Enter and Space click a clickable card, with no wave`);
  rows.push(`${engine} keyboard: ${keyed.clicks} clicks, ${keyed.waves} waves`);

  // A disabled card takes no pointer, so a press starts nothing.
  await mount(page, "filled", false, { disabled: true });
  const disabledBox = (await page.locator(".mtrl-card").boundingBox())!;
  await page.mouse.move(disabledBox.x + disabledBox.width / 2, disabledBox.y + disabledBox.height / 2);
  await page.mouse.down();
  const disabledWaves = await page.evaluate(() => document.querySelectorAll(".mtrl-card .mtrl-ripple-wave").length);
  await page.mouse.up();
  // A click only exists once the pointer is up: read it after.
  const disabledClicks = await page.evaluate(() => (window as unknown as { clicks: number }).clicks);
  assert.deepEqual({ clicks: disabledClicks, waves: disabledWaves }, { clicks: 0, waves: 0 }, `${engine}: a disabled card starts no wave and takes no click`);
  rows.push(`${engine} disabled: ${disabledWaves} waves, ${disabledClicks} clicks`);

  // A press that is not the card's own. On a child action of a card that
  // promotes its child actions, the child owns the click: no card wave, where
  // a press on the card's content draws one. Inside a disabled card, a
  // descendant that takes pointer events still sends the press up: no wave.
  const pressOn = async (selector: string): Promise<{ waves: number; clicks: number; childClicks: number }> => {
    const box = (await page.locator(selector).boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    const waves = await page.evaluate(() => document.querySelectorAll(".mtrl-card .mtrl-ripple-wave").length);
    await page.mouse.up();
    const counts = await page.evaluate(() => {
      const w = window as unknown as { clicks: number; childClicks: number };
      return { clicks: w.clicks, childClicks: w.childClicks };
    });
    return { waves, ...counts };
  };
  await mount(page, "filled", false, { promote: true, child: true });
  const onChild = await pressOn("#child");
  assert.deepEqual(onChild, { waves: 0, clicks: 1, childClicks: 1 }, `${engine}: a press on a promoted child action drew a card wave, or lost its click (${JSON.stringify(onChild)})`);
  await mount(page, "filled", false, { promote: true, child: true });
  const onContent = await pressOn(".mtrl-card__content");
  assert.equal(onContent.waves, 1, `${engine}: a press on the content of a card with a child action drew no wave`);
  await mount(page, "filled", false, { disabled: true, child: true });
  const inDisabled = await pressOn("#child");
  assert.equal(inDisabled.waves, 0, `${engine}: a press on a descendant of a disabled card drew a card wave`);
  rows.push(`${engine} not the card's press: child action ${onChild.waves} waves, content ${onContent.waves}, inside a disabled card ${inDisabled.waves}`);

  // Right to left: the wave still starts under the pointer and covers the card.
  await mount(page, "filled", false, { dir: "rtl" });
  await page.hover(".mtrl-card");
  await settled(page);
  await page.mouse.down();
  const rtlWave = await readWave(page);
  await page.mouse.up();
  assert.ok(rtlWave?.covers && rtlWave.opacity === 0.1, `${engine} rtl: the held wave covers the card at 0.10 (${JSON.stringify(rtlWave)})`);
  rows.push(`${engine} rtl: wave ${rtlWave.opacity}`);
  await mount(page, "filled");

  // Reduced motion: the press is still shown, at the same 0.10, over the whole card.
  await page.emulateMedia({ reducedMotion: "reduce" });
  await mount(page, "filled");
  await page.hover(".mtrl-card");
  await settled(page);
  await page.mouse.down();
  const calmWave = await readWave(page);
  await page.mouse.up();
  await page.emulateMedia({ reducedMotion: "no-preference" });
  assert.ok(calmWave?.covers && calmWave.opacity === 0.1, `${engine} reduced motion: the held wave covers the card at 0.10 (${JSON.stringify(calmWave)})`);
  rows.push(`${engine} reduced motion: wave ${calmWave.opacity}`);

  // 4c. The element. `<m-card clickable>` ripples as the factory's card does,
  // and `no-ripple` keeps the static pressed layer with no ripple mounted.
  const elementPage = await browser.newPage();
  await elementPage.setViewportSize({ width: 800, height: 650 });
  await elementPage.goto(`http://127.0.0.1:${server.port}/elements`);
  await elementPage.waitForFunction(() => (window as unknown as { ready?: boolean }).ready === true);
  type ElementReading = { mounted: boolean; wave: number | null; layer: number };
  const readElement = (): Promise<ElementReading> =>
    elementPage.evaluate(async () => {
      const root = document.querySelector("m-card")!.shadowRoot!;
      const card = root.querySelector(".mtrl-card") as HTMLElement;
      const frame = (): Promise<void> => new Promise((done) => requestAnimationFrame(() => done()));
      // Until nothing moves any more: the layer's transition and the wave's animation.
      let last = "";
      for (let same = 0, turn = 0; same < 3 && turn < 240; turn++) {
        await frame();
        const wave = root.querySelector(".mtrl-ripple-wave");
        const now = `${getComputedStyle(card, "::before").opacity}|${wave ? getComputedStyle(wave).opacity : ""}|${wave ? wave.getBoundingClientRect().width : ""}`;
        same = now === last ? same + 1 : 0;
        last = now;
      }
      const wave = root.querySelector(".mtrl-ripple-wave");
      return {
        mounted: !!root.querySelector(".mtrl-card > .mtrl-ripple"),
        wave: wave ? Number.parseFloat(getComputedStyle(wave).opacity) : null,
        layer: Number.parseFloat(getComputedStyle(card, "::before").opacity),
      };
    });
  for (const attributes of ["clickable", "clickable no-ripple"]) {
    await elementPage.mouse.move(0, 0);
    await elementPage.evaluate((attributes) => {
      document.querySelector("#mount")!.innerHTML = `<m-card ${attributes} variant="filled" style="width:220px"><div style="height:80px">Card content</div></m-card>`;
    }, attributes);
    await elementPage.waitForFunction(() => !!document.querySelector("m-card")?.shadowRoot?.querySelector(".mtrl-card"));
    await elementPage.hover("m-card");
    const hovered = await readElement();
    await elementPage.mouse.down();
    const held = await readElement();
    await elementPage.mouse.up();
    if (attributes === "clickable") {
      assert.deepEqual({ mounted: held.mounted, wave: held.wave, layer: held.layer }, { mounted: true, wave: 0.1, layer: hovered.layer },
        `${engine} <m-card clickable>: a held press shows a wave at 0.10 over the layer left at hover (${JSON.stringify(held)})`);
    } else {
      assert.deepEqual(held, { mounted: false, wave: null, layer: 0.1 },
        `${engine} <m-card clickable no-ripple>: a held press shows the 0.10 layer and no wave (${JSON.stringify(held)})`);
    }
    rows.push(`${engine} <m-card ${attributes}> pressed: wave ${held.wave}, layer ${held.layer}, ripple mounted ${held.mounted}`);
  }
  // The element, and a press that is not the card's own. The children are
  // light DOM, slotted into the card's shadow tree: a press on a child action
  // of a card that promotes them draws no card wave, where a press on its
  // content does; and inside a disabled card, a descendant that takes pointer
  // events still sends the press up, and draws none.
  await elementPage.mouse.move(0, 0);
  await elementPage.evaluate(() => {
    document.querySelector("#mount")!.innerHTML = `<m-card id="promoted" clickable promote-child-actions variant="filled" style="width:300px"><p style="margin:0;height:60px">Body</p><button style="width:80px;height:32px">Share</button></m-card>
<m-card id="off" clickable disabled variant="filled" style="width:300px"><p style="margin:0;height:60px;pointer-events:auto">Body</p></m-card>`;
  });
  await elementPage.waitForFunction(() => ["promoted", "off"].every((id) => !!document.getElementById(id)?.shadowRoot?.querySelector(".mtrl-card > .mtrl-ripple")));
  const heldWaves = async (card: string, target: string): Promise<number> => {
    const box = (await elementPage.locator(`#${card} ${target}`).boundingBox())!;
    await elementPage.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await elementPage.mouse.down();
    const waves = await elementPage.evaluate((id) => document.getElementById(id)!.shadowRoot!.querySelectorAll(".mtrl-ripple-wave").length, card);
    await elementPage.mouse.up();
    return waves;
  };
  const refused = { childAction: await heldWaves("promoted", "button"), content: await heldWaves("promoted", "p"), disabled: await heldWaves("off", "p") };
  assert.deepEqual(refused, { childAction: 0, content: 1, disabled: 0 },
    `${engine} <m-card>: a wave for a press that is not the card's own, or none for one that is (${JSON.stringify(refused)})`);
  rows.push(`${engine} <m-card> not the card's press: child action ${refused.childAction} waves, content ${refused.content}, inside a disabled card ${refused.disabled}`);
  await elementPage.close();

  // 5. Dragging while pressed: the drag replaces the press too, keeping the
  // dragged elevation and the 0.16 layer.
  for (const variant of variants) {
    await mount(page, variant, true);
    await page.hover(".mtrl-card");
    await page.mouse.down();
    const dragPressed = await settled(page);
    assert.equal(dragPressed.shadow, draggedOf.get(variant)!.shadow, `${engine} ${variant}: a drag under the pointer keeps the dragged elevation (${dragPressed.shadow})`);
    assert.equal(dragPressed.layer.opacity, OPACITY("0.16"), `${engine} ${variant}: the pressed drag layer stays 0.16 (${dragPressed.layer.opacity})`);
    await page.mouse.up();
    rows.push(`${engine} ${variant} drag+pressed: layer ${dragPressed.layer.opacity}`);
  }

  await page.close();
  return rows;
};

// The script ran Chromium, then WebKit.
engines("chromium", "webkit");

test("card state layers", async ({ launchBrowser, browserName }) => {
  const results: string[] = [];
  const browser = await launchBrowser();
  try { results.push(...await run(browser, browserName)); } finally { await browser.close(); }
  for (const row of results) console.log(row);
  console.log("Card state layers check passed.");
});
