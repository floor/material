import type { Locator, Page } from "playwright";
import { settle } from "../browser-settle";
import { parseColour } from "./matrix-colours";
import { elevationRole, type ElevationLevel } from "./matrix-metrics";
import type { CaseResult } from "./measure";

/** A keyboard focus case is a focus-visible reading. */
export type State = "rest" | "hover" | "focus" | "focus-visible" | "pressed" | "disabled" | "dragged";

type Target = { selector: string; document?: boolean };
type Selection = "selected" | "unselected";

/** The fixture names the interaction target separately from the parts it reads. */
export type StateProbe = {
  target: Target;
  /** Optional marker for a component-specific interaction, required for drag. */
  marker?: Target;
  /** The pointer offset in CSS pixels from the centre of the target. */
  drag?: { x: number; y: number; steps?: number };
  selection?: Selection;
  /** An explicit marker for the requested selection if the target has no native or ARIA state. */
  selectionMarker?: Target;
  layer?: { part: string; property?: string };
  elevation?: string;
};

export type StateReading = {
  layer?: { colour: string; opacity: number };
  elevation?: { level: ElevationLevel | null; shadow: string };
};

/**
 * Opt-in deterministic press for targets inside an animating container (such as
 * a dialog entrance): wait for the container to settle, place the pointer via
 * Playwright's actionable locator hover, verify the target is under the
 * pointer, press once without resampling a bounding box, and require the exact
 * `:active` + optional `aria-checked` state before and through the read.
 */
export type SettledPress = {
  /** Container selector whose entrance animations must settle before targeting. */
  container: string;
  /** Target selector (inside `#mount`); defaults to `probe.target` or `firstPart`. */
  target?: string;
  /** Expected `aria-checked` attribute value before and through the settled read. */
  checked?: "true" | "false";
};

type StateRun = {
  id: string;
  state: State;
  firstPart?: string;
  focusTarget?: string;
  probe?: StateProbe;
  settledPress?: SettledPress;
};

function find(page: Page, target: Target): Locator {
  if (target.selector === ":root") return page.locator("#mount");
  let scope: Page | Locator = target.document ? page : page.locator("#mount");
  for (const selector of target.selector.split(">>>")) scope = scope.locator(selector.trim());
  return (scope as Locator).first();
}

async function focus(page: Page, focusTarget: string | undefined, target: Locator | undefined): Promise<void> {
  if (!target && !focusTarget) await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur?.());
  const webkit = page.context().browser()?.browserType().name() === "webkit";
  for (let attempt = 0; attempt < 12; attempt++) {
    // WebKit can skip links and buttons on unmodified Tab. The alternate
    // sequence also lets a fixture's custom focus trap see plain Tab.
    const alternate = target || focusTarget ? attempt >= 6 : attempt < 6;
    await page.keyboard.press(webkit && alternate ? "Alt+Tab" : "Tab");
    const focused = target
      ? await target.evaluate(element => element.matches(":focus-visible"))
      : await page.evaluate(selector => {
        const host = document.querySelector("#mount");
        const active = document.activeElement;
        return !!active && (selector ? active.matches(selector) : !!host && host.contains(active));
      }, focusTarget);
    if (focused) break;
  }
}

async function verify(page: Page, state: State, probe: StateProbe, target: Locator, wait: boolean): Promise<void> {
  for (const marker of [probe.marker, probe.selectionMarker]) {
    if (!marker) continue;
    const locator = find(page, marker);
    if (wait) await locator.waitFor({ state: "attached", timeout: 2_000 });
    if (!await locator.count()) throw new Error(`state marker missing: ${marker.selector}`);
  }
  if (!probe.marker || state === "focus" || state === "focus-visible") {
    const selector = {
      rest: ":not(:hover, :focus-visible, :active)",
      hover: ":hover",
      focus: ":focus-visible",
      "focus-visible": ":focus-visible",
      pressed: ":active",
      dragged: "",
      disabled: ':disabled, [aria-disabled="true"]',
    }[state];
    if (!selector || !await target.evaluate((element, selector) => element.matches(selector), selector)) {
      throw new Error(`target ${probe.target.selector} did not reach ${state}`);
    }
  }
  if (probe.selection && !probe.selectionMarker) {
    const selection = await target.evaluate(element => {
      for (const attribute of ["aria-selected", "aria-pressed", "aria-checked"]) {
        const value = element.getAttribute(attribute);
        if (value !== null) return value === "true" ? "selected" : value === "false" ? "unselected" : null;
      }
      if (element instanceof HTMLInputElement && /^(checkbox|radio)$/.test(element.type) && !element.indeterminate) {
        return element.checked ? "selected" : "unselected";
      }
      if (element instanceof HTMLOptionElement) return element.selected ? "selected" : "unselected";
      return null;
    });
    if (selection !== probe.selection) {
      throw new Error(`target ${probe.target.selector} did not reach ${probe.selection}`);
    }
  }
}

/** Hold real input across the settled read and clean it up even when a read fails. */
export async function driveState<T>(page: Page, run: StateRun, read: () => Promise<T>): Promise<T> {
  const { state, probe, settledPress } = run;
  const target = probe ? find(page, probe.target) : undefined;
  const pressTarget = settledPress
    ? (target ?? find(page, { selector: settledPress.target ?? run.firstPart! }))
    : undefined;
  let held = false;
  const verifySettledPress = async (phase: "before" | "after"): Promise<void> => {
    if (!settledPress || !pressTarget) return;
    const status = await pressTarget.evaluate((el, expectedChecked) => ({
      active: el.matches(":active"),
      checked: el.getAttribute("aria-checked"),
      expectedChecked,
    }), settledPress.checked ?? null);
    if (!status.active) {
      throw new Error(`target ${settledPress.target ?? probe?.target.selector ?? run.firstPart} lost :active (${phase} read)`);
    }
    if (status.expectedChecked !== null && status.checked !== status.expectedChecked) {
      throw new Error(`target ${settledPress.target ?? probe?.target.selector ?? run.firstPart} aria-checked=${status.checked}, expected ${status.expectedChecked} (${phase} read)`);
    }
  };
  try {
    if (probe && target) {
      if (state === "dragged" && (!probe.drag || !probe.marker)) throw new Error("a dragged state requires a pointer offset and a state marker");
      await page.mouse.move(0, 0);
      await target.waitFor({ state: "attached", timeout: 2_000 });
    }
    try {
      const selector = run.firstPart;
      if (state === "hover") {
        if (target) await target.hover({ timeout: 2_000 });
        else if (selector) await page.hover(selector);
      } else if (state === "focus" || state === "focus-visible") {
        await focus(page, run.focusTarget, target);
      } else if (state === "pressed" && settledPress && pressTarget) {
        await page.mouse.move(0, 0);
        await pressTarget.waitFor({ state: "attached", timeout: 2_000 });
        await settle(page, { target: settledPress.container });
        await pressTarget.hover({ timeout: 2_000 });
        const hitOk = await pressTarget.evaluate((el) => {
          const r = el.getBoundingClientRect();
          if (r.width <= 0 || r.height <= 0) return false;
          const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
          return !!hit && (hit === el || el.contains(hit));
        });
        if (!hitOk) {
          throw new Error(`pressed: ${settledPress.target ?? probe?.target.selector ?? run.firstPart} is not under the pointer`);
        }
        await page.mouse.down();
        held = true;
      } else if ((state === "pressed" || state === "dragged") && (target || selector)) {
        const box = await (target ?? page.locator(selector!).first()).boundingBox();
        if (!box) throw new Error(`${state}: ${probe?.target.selector ?? run.firstPart} has no box`);
        const x = box.x + box.width / 2;
        const y = box.y + box.height / 2;
        await page.mouse.move(x, y);
        await page.mouse.down();
        held = true;
        if (state === "dragged") {
          const drag = probe?.drag ?? { x: 40, y: 40 };
          await page.mouse.move(x + drag.x, y + drag.y, { steps: drag.steps ?? 10 });
        }
      }
    } catch (error) {
      // Preserve the original readings for fixtures without a state probe or opt-in settledPress.
      if (probe || settledPress) throw error;
    }
    if (settledPress) await verifySettledPress("before");
    if (probe && target) await verify(page, state, probe, target, true);
    const result = await read();
    if (settledPress) await verifySettledPress("after");
    if (probe && target) await verify(page, state, probe, target, false);
    return result;
  } catch (error) {
    if (!probe && !settledPress) throw error;
    throw new Error(`${run.id}: ${error instanceof Error ? error.message : String(error)}`, { cause: error });
  } finally {
    try {
      if (held || (!probe && !settledPress && (state === "pressed" || state === "dragged"))) await page.mouse.up();
    } finally {
      if (probe || settledPress || state !== "rest") await page.mouse.move(0, 0);
    }
  }
}

export function stateProperties(probe: StateProbe | undefined): string[] {
  return [
    ...(probe?.layer ? [probe.layer.property ?? "backgroundColor", "opacity"] : []),
    ...(probe?.elevation ? ["boxShadow"] : []),
  ];
}

/** The layer's effective opacity is the colour alpha times its computed opacity. */
export function readState(probe: StateProbe, parts: CaseResult["parts"], id: string): StateReading {
  const read = (part: string, property: string): string => {
    const value = parts[part]?.style[property];
    if (!value) throw new Error(`${id}: ${part} has no ${property} state reading`);
    return value;
  };
  const result: StateReading = {};
  if (probe.layer) {
    const { hex, opacity } = parseColour(read(probe.layer.part, probe.layer.property ?? "backgroundColor"));
    const layerOpacity = Number(read(probe.layer.part, "opacity"));
    if (!Number.isFinite(layerOpacity) || layerOpacity < 0 || layerOpacity > 1) throw new Error(`${id}: invalid state layer opacity`);
    result.layer = { colour: hex, opacity: opacity * layerOpacity };
  }
  if (probe.elevation) {
    const shadow = read(probe.elevation, "boxShadow");
    result.elevation = { level: elevationRole(shadow), shadow };
  }
  return result;
}
