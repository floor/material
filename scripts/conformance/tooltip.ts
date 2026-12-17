import assert from "node:assert/strict";
import type { TooltipComponent, TooltipConfig } from "../../src/components/tooltip/types";
import { createConformanceHarness, fixtureEngine, type Case } from "./measure";
import { fieldProperties, interaction, part, runFieldFixture, type ReadState } from "./field-fixture";

type Config = {
  variant: "plain" | "rich";
  position: "top" | "bottom";
  direction: "ltr" | "rtl";
  state: ReadState;
  text?: string;
  top?: boolean;
  customCaret?: boolean;
  persistent?: boolean;
};

const mount: Case["mount"] = (mtrl, host, data) => {
  const config = data as Config;
  const page = window as Window & { measuredTooltip?: TooltipComponent };
  page.measuredTooltip?.destroy();
  document.documentElement.dir = config.direction;
  const target = document.createElement("button");
  target.id = "tooltip-target";
  target.style.cssText = "position:fixed;top:260px;left:360px";
  target.textContent = "Item";
  host.append(target);
  const create = mtrl.createTooltip as unknown as (settings: TooltipConfig) => TooltipComponent;
  const tooltip = create({
    target, variant: config.variant, position: config.position, text: config.text ?? "Additional context",
    layer: config.top ? "top" : undefined,
    ...(config.customCaret ? { caretShape: "circle" } : {}),
    ...(config.persistent ? { persistent: true, trigger: "click" } : {}),
  });
  page.measuredTooltip = tooltip;
  if (config.persistent) {
    target.click();
    host.dataset.clicked = "true";
  }
  else if (config.state === "rest" || config.state === "pressed") tooltip.show(true);
};

const target = "#tooltip-target";
const tooltip = ".mtrl-tooltip--visible";
const properties = [...fieldProperties,
  "maxHeight", "textAlign", "position", "pointerEvents", "transitionDuration", "transitionTimingFunction", "borderTopWidth",
];
const parts = [
  part("target", target), part("surface", tooltip), part("container", tooltip),
  // Tooltip text is a text node. The visible surface owns its typography and paint.
  part("supporting-text", tooltip), part("arrow", `${tooltip} .mtrl-tooltip__arrow`),
  part("customCaret", `${tooltip} .mtrl-tooltip__arrow[data-shape="circle"]`),
  part("subhead", `${tooltip} h1,${tooltip} h2,${tooltip} h3,${tooltip} [role='heading']`),
  part("action", `${tooltip} button,${tooltip} a[href]`),
  part("action-label-text", `${tooltip} button,${tooltip} a[href]`),
];
const cases: Case[] = [];
for (const variant of ["plain","rich"] as const) {
  const config: Config = { variant, position: "bottom", direction: "ltr", state: "rest" };
  const add = (id: string, options: Config, scheme: "light" | "dark" = "light", density = 0) => {
    // The trigger reaches hover or focus before the tooltip's show timer fires.
    // For pressed, press the visible tooltip surface itself so mousedown on the
    // trigger does not dismiss it.
    const visibleState = options.state === "pressed"
      ? [part("verifiedState", `${tooltip}:active`)]
      : interaction("verifiedState", target, options.state).map(witness => ({
        ...witness, selector: `:root:has(${witness.selector}) ${tooltip}`,
      }));
    cases.push({
      id: `${variant}/${id}`, mount, config: options, scheme, density, properties,
      state: options.state, focusTarget: options.state === "focus" ? target : undefined,
      ...(options.state === "pressed" ? { stateProbe: { target: { selector: tooltip, document: true } } } : {}),
      parts: [...parts, ...visibleState],
      ...(variant === "rich" ? {
        declaredGaps: [
          {
            part: "surface-tint-layer",
            reason: "The rich tooltip paints surface-container directly without a separate surface tint layer (#1160).",
            disposition: "literal" as const,
          },
          {
            part: "subhead",
            reason: "Rich tooltip structured subhead slot is an untracked API gap (#1158).",
            disposition: "literal" as const,
          },
          {
            part: "action",
            reason: "Rich tooltip structured action slot is an untracked API gap (#1159).",
            disposition: "literal" as const,
          },
          {
            part: "action.state-layer",
            reason: "Rich tooltip structured action state layer depends on the action slot API gap (#1159).",
            disposition: "literal" as const,
          },
        ],
      } : {}),
    });
  };
  for (const scheme of ["light","dark"] as const) {
    add(`short/${scheme}`, config, scheme);
    add(`top-layer/${scheme}`, { ...config, position: "top", top: true }, scheme);
  }
  add("caret", { ...config, position: "top" });
  add("empty", { ...config, text: "" });
  add("long", { ...config, text: "Extra help about how this option affects your choices. ".repeat(6) });
  add("rtl", { ...config, direction: "rtl" });
  for (const state of ["hover","focus","pressed"] as const) add(state, { ...config, state });
  for (const density of [-1,-2,-3]) add(`density/${density}`, config, "light", density);
  if (variant === "rich") {
    add("html-looking-text", { ...config, text: "<h3>Hint</h3><button>Learn more</button>" });
    add("custom-caret", { ...config, position: "top", customCaret: true });
    add("persistent", { ...config, persistent: true });
  }
}

// The rich tooltip writes its text as a text node on the surface. It mounts no
// subhead and no action, and a press on the anchor dismisses the surface, so
// the pressed reading is the anchor alone.
const subheadGap = {
  part: "subhead",
  reason: "The rich tooltip paints its text on the surface and mounts no subhead.",
  disposition: "literal" as const,
};
const actionGap = {
  part: "action",
  reason: "The rich tooltip mounts no action.",
  disposition: "literal" as const,
};
const actionLayerGap = {
  part: "action.state-layer",
  reason: "The rich tooltip mounts no action, so it paints no action state layer.",
  disposition: "literal" as const,
};
const richProbe: Config = { variant: "rich", position: "bottom", direction: "ltr", state: "rest" };
const probe = (id: string, state: ReadState, declaredGaps: Case["declaredGaps"]) => {
  const options = { ...richProbe, state };
  const witness = interaction("verifiedState", target, state).map(entry => (
    state === "pressed" ? entry : { ...entry, selector: `:root:has(${entry.selector}) ${tooltip}` }
  ));
  cases.push({
    id, mount, config: options, scheme: "light", properties,
    state, focusTarget: state === "focus" ? target : undefined,
    parts: [...parts, ...witness],
    declaredGaps,
  });
};
probe("probe/rich/rest", "rest", [subheadGap, actionGap]);
probe("probe/rich/hover", "hover", [actionGap, actionLayerGap]);
probe("probe/rich/focus", "focus", [actionGap, actionLayerGap]);
probe("probe/rich/pressed", "pressed", [actionGap, actionLayerGap]);

async function measureTooltipBehavior() {
  const engine = fixtureEngine();
  const harness = await createConformanceHarness({ component: "tooltip", engine });
  const { page } = harness;
  page.setDefaultTimeout(6500);
  const errors: string[] = [];
  page.on("pageerror", error => errors.push(error.message));
  try {
    const mounted = await page.evaluate(() => {
      const create = (window as unknown as {
        mtrl: { createTooltip: (config: TooltipConfig) => TooltipComponent };
      }).mtrl.createTooltip;
      const host = document.querySelector("#mount")!;
      const mountAnchor = (id: string, left: number) => {
        const anchor = document.createElement("button");
        anchor.id = id;
        anchor.textContent = id;
        anchor.style.cssText = `position:fixed;top:260px;left:${left}px`;
        host.append(anchor);
        return anchor;
      };
      const first = mountAnchor("first-anchor", 360);
      const second = mountAnchor("second-anchor", 600);
      const plain = create({ target: first, text: "Plain", variant: "plain" });
      const rich = create({ target: second, text: "Rich", variant: "rich" });
      plain.element.id ||= "first-tooltip";
      plain.element.classList.add("first-tooltip");
      rich.element.classList.add("second-tooltip");
      return {
        plainRole: plain.element.getAttribute("role"),
        richRole: rich.element.getAttribute("role"),
        referenced: first.getAttribute("aria-describedby") === plain.element.id,
      };
    });
    const selector = ".first-tooltip.mtrl-tooltip--visible";
    await page.locator("#first-anchor").hover();
    await page.waitForSelector(selector);
    await page.waitForFunction(() => getComputedStyle(document.querySelector(".first-tooltip")!).opacity === "1");
    const placement = await page.evaluate(() => {
      const a = document.querySelector("#first-anchor")!.getBoundingClientRect();
      const t = document.querySelector(".first-tooltip")!.getBoundingClientRect();
      return t.top >= a.bottom ? { side: "below", gap: t.top - a.bottom } : { side: "above", gap: a.top - t.bottom };
    });
    // Return the promise inside a handle so setup finishes before the mouse moves.
    // The hide delay is the timer the tooltip schedules on pointer exit. Its
    // firing time also contains the browser's timer scheduling lag (WebKit can
    // fire a 1500 ms timeout one 25 ms bucket late under load), so read the
    // delay from the timer whose callback removes the visible class and fall
    // back to the elapsed state-change time only when no timer did it.
    const hide = await page.evaluateHandle(() => ({ delay: new Promise<number>((resolve, reject) => {
      const tip = document.querySelector(".first-tooltip")!;
      const anchor = document.querySelector("#first-anchor")!;
      const nativeSetTimeout = window.setTimeout.bind(window);
      const originalSetTimeout = window.setTimeout;
      let observer: MutationObserver | undefined;
      let bound = 0;
      let start = 0;
      let settled = false;
      let hideDelayValue: number | undefined;
      function restore() {
        window.setTimeout = originalSetTimeout;
        window.clearTimeout(bound);
        observer?.disconnect();
        anchor.removeEventListener("mouseleave", onLeave);
      }
      function settle(value: number | Error) {
        if (settled) return;
        settled = true;
        restore();
        if (value instanceof Error) reject(value);
        else resolve(value);
      }
      function onLeave() {
        start = performance.now();
        observer = new MutationObserver(() => {
          if (tip.classList.contains("mtrl-tooltip--visible")) return;
          settle(hideDelayValue ?? performance.now() - start);
        });
        observer.observe(tip, { attributes: true, attributeFilter: ["class"] });
      }
      window.setTimeout = (function (handler: TimerHandler, delay?: number, ...args: unknown[]) {
        if (typeof handler !== "function") return nativeSetTimeout(handler, delay, ...args);
        const scheduledAt = performance.now();
        const scheduledDelay = Number(delay) || 0;
        const wrapped = function (this: unknown, ...callbackArgs: unknown[]) {
          const wasVisible = tip.classList.contains("mtrl-tooltip--visible");
          try {
            return handler.apply(this, callbackArgs);
          } finally {
            if (wasVisible && !tip.classList.contains("mtrl-tooltip--visible")) {
              hideDelayValue = Math.max(0, scheduledAt - start) + scheduledDelay;
            }
          }
        };
        return nativeSetTimeout(wrapped, delay, ...args);
      }) as unknown as typeof window.setTimeout;
      bound = nativeSetTimeout(() => {
        settle(new Error("Timed out waiting for tooltip to hide after mouseleave"));
      }, 5000);
      anchor.addEventListener("mouseleave", onLeave, { once: true });
    }) }));
    const [hideDelay] = await Promise.all([
      hide.evaluate(({ delay }) => delay),
      page.mouse.move(0, 0),
    ]).finally(() => hide.dispose());
    await page.keyboard.press(engine === "webkit" ? "Alt+Tab" : "Tab");
    await page.waitForSelector(selector);
    await page.locator("#second-anchor").hover();
    await page.waitForSelector(".second-tooltip.mtrl-tooltip--visible");
    const visibleAfterOtherHover = await page.locator(".mtrl-tooltip--visible").count();
    await page.keyboard.press("Escape");
    await page.waitForSelector(".mtrl-tooltip--visible", { state: "detached" });
    const focusAfterEscape = await page.evaluate(() => document.activeElement?.id);
    assert.ok(Number.isFinite(hideDelay));
    assert.deepEqual(errors, []);
    const behavior = { mounted, placement, hideDelay, visibleAfterOtherHover, focusAfterEscape };
    if (process.argv.includes("--matrix-behavior")) {
      // The scheduled delay is quantised to the nearest 25 ms.
      const style = { hideDelay: `${Math.round(hideDelay / 25) * 25}ms`, visibleAfterOtherHover: String(visibleAfterOtherHover) };
      const rect = { x: 0, y: 0, width: 0, height: 0 };
      const rows = [{ id: "behavior", state: "rest", density: 0, zoom: 1, parts: { behavior: { rect, style } } }];
      console.log(JSON.stringify({ source: harness.source, engine, rows }));
    } else {
      console.log(JSON.stringify({ source: harness.source, engine, ...behavior }));
    }
  } finally {
    await harness.close();
  }
}

if (process.argv.includes("--behavior") || process.argv.includes("--matrix-behavior")) await measureTooltipBehavior();
else await runFieldFixture("tooltip", cases, id => id === "rich/persistent" || id === "probe/rich/pressed" ? ["target"] : ["target", "surface", "supporting-text"]);
