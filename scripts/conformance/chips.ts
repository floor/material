#!/usr/bin/env bun
// scripts/conformance/chips.ts
/**
 * The "ours" column of the chips conformance table: the harness runs these
 * cases on main and prints the JSON the table is written from. The four
 * creators each mount a single chip of their kind.
 *
 *   bun run scripts/conformance/chips.ts            # every case
 *   bun run scripts/conformance/chips.ts filter     # rows whose id matches
 *
 * Compose is the other column:
 *   COMPOSE_TOKENS_DIR=<pin> bun run scripts/conformance/compose-tokens.ts --only=AssistChipTokens,FilterChipTokens,InputChipTokens,SuggestionChipTokens
 */
import type createChipsFactory from "../../src/components/chips/chips";
import { chipBaselineCase, chipBaselineRows, chipExtraCases } from "./chips-coverage-bindings";
import { createConformanceHarness, fixtureEngine, selectFixtureCases, type Case } from "./measure";

// The chip element is first: the harness aims hover/press at parts[0].
const parts = [
  { name: "chip", selector: ".mtrl-chip" },
  { name: "container", selector: ".mtrl-chip" },
  { name: "action", selector: ".mtrl-chip__action" },
  { name: "label", selector: ".mtrl-chip__label" },
  { name: "leading icon", selector: ".mtrl-chip__leading-icon" },
  { name: "icon", selector: ".mtrl-chip__leading-icon" },
  { name: "leading glyph", selector: ".mtrl-chip__leading-icon:not([hidden]) svg" },
  { name: "checkmark", selector: ".mtrl-chip__checkmark" },
  { name: "trailing icon", selector: ".mtrl-chip__remove svg, .mtrl-chip__trailing-icon:not([hidden]) svg" },
  { name: "avatar", selector: ".mtrl-chip--avatar .mtrl-chip__leading-icon" },
  { name: "chip ::after", selector: ".mtrl-chip", pseudo: "::after" as const },
  { name: "state-layer", selector: ".mtrl-chip", pseudo: "::after" as const },
  { name: "action ::before", selector: ".mtrl-chip__action", pseudo: "::before" as const },
  { name: "ripple", selector: ".mtrl-ripple-wave" },
  { name: "trailing target", selector: ".mtrl-chip__remove, .mtrl-chip__trailing-action", centredHitHeight: true },
];

type MountOptions = {
  kind?: string; selected?: boolean; disabled?: boolean; icon?: boolean; trailing?: boolean;
  avatar?: boolean; compat?: boolean; compatCss?: string; grid?: boolean; elevated?: boolean; dragged?: boolean;
  variant?: string; group?: string; scope?: string; toggle?: boolean; set?: boolean;
};

const compatFile = Bun.file(new URL("../../dist/compat/3.16.css", import.meta.url));
const compatCss = await compatFile.exists() ? await compatFile.text() : undefined;

const mount: Case["mount"] = (mtrl, host, config) => {
  const { kind = "assist", selected, disabled, icon, trailing, avatar, compat, compatCss, grid, elevated, dragged, set } = (config ?? {}) as MountOptions;
  host.removeAttribute("data-material-compat");
  if (compat) {
    if (!compatCss) throw new Error("Build the 3.16 compatibility stylesheet before measuring chips");
    const sheet = document.createElement("style");
    sheet.textContent = compatCss;
    host.dataset.materialCompat = "3.16";
    host.append(sheet);
  }
  if (grid || set) {
    const createChips = mtrl.createChips as typeof createChipsFactory;
    host.append(createChips({
      chips: set
        ? [{ type: "assist", label: "One" }, { type: "assist", label: "Two" }]
        : [{ type: "filter", label: "Filter", selected: true }],
    }).element);
    return;
  }
  const iconSvg = '<svg viewBox="0 0 24 24"><path d="M4 4h16v16H4z"/></svg>';
  const creators: Record<string, string> = {
    assist: "createAssistChip",
    filter: "createFilterChip",
    input: "createInputChip",
    suggestion: "createSuggestionChip",
  };
  const create = mtrl[creators[kind] ?? creators.assist!] as unknown as (settings: Record<string, unknown>) => { element: HTMLElement };
  const chip = create({
    label: kind === "input" ? "Input" : kind.charAt(0).toUpperCase() + kind.slice(1),
    ariaLabel: kind,
    ...(selected ? { selected: true } : {}),
    ...(disabled ? { disabled: true } : {}),
    ...(icon ? { icon: iconSvg } : {}),
    ...(trailing ? { trailingIcon: iconSvg, removeLabel: "Remove" } : {}),
    ...(avatar ? { avatar: iconSvg } : {}),
    ...(elevated ? { elevated: true } : {}),
  });
  host.append(chip.element);
  // The chip paints its dragged elevation when a drag starts. The fixture
  // dispatches that event; it does not move the chip.
  if (dragged) {
    chip.element.draggable = true;
    chip.element.dispatchEvent(new Event("dragstart", { bubbles: true }));
  }
};

const cases: Case[] = [];

for (const kind of ["assist", "filter", "input", "suggestion"] as const) {
  cases.push({ id: `${kind}/rest`, mount, config: { kind }, parts });
  for (const state of ["hover", "focus", "pressed"] as const) {
    cases.push({ id: `${kind}/${state}`, state, mount, config: { kind }, parts });
  }
  cases.push({ id: `${kind}/disabled`, state: "disabled", mount, config: { kind, disabled: true }, parts });
  cases.push({ id: `${kind}/rest/dark`, scheme: "dark", mount, config: { kind }, parts });
}
// Selected applies to filter and input chips.
for (const kind of ["filter", "input"] as const) {
  cases.push({ id: `${kind}/selected/rest`, mount, config: { kind, selected: true }, parts });
  cases.push({ id: `${kind}/selected/disabled`, state: "disabled", mount, config: { kind, selected: true, disabled: true }, parts });
  cases.push({ id: `${kind}/selected/rest/dark`, scheme: "dark", mount, config: { kind, selected: true }, parts });
  cases.push({ id: `${kind}/selected/compat-3.16`, mount, config: { kind, selected: true, compat: true, compatCss }, parts });
}
for (const compat of [false, true]) {
  const focusTarget = ".mtrl-chip[role=gridcell]";
  cases.push({
    id: compat ? "filter/selected/focus/compat-3.16" : "filter/selected/focus",
    state: "focus", focusTarget, mount,
    config: { grid: true, compat, ...(compat ? { compatCss } : {}) },
    parts: [...parts, { name: "focus ring", selector: `${focusTarget}:focus-visible`, pseudo: "::before" }],
  });
}

// The icon rows: leading icon, trailing icon/remove (input), avatar (input).
cases.push({ id: "assist/icon/rest", mount, config: { kind: "assist", icon: true }, parts });
cases.push({ id: "filter/icon/selected/rest", mount, config: { kind: "filter", icon: true, selected: true }, parts });
cases.push({ id: "filter/icon/rest", mount, config: { kind: "filter", icon: true }, parts });
cases.push({ id: "filter/icons/rest", mount, config: { kind: "filter", icon: true, trailing: true }, parts });
cases.push({ id: "input/avatar/rest", mount, config: { kind: "input", avatar: true }, parts });
cases.push({ id: "input/icon/rest", mount, config: { kind: "input", icon: true }, parts });
cases.push({ id: "input/trailing/rest", mount, config: { kind: "input", trailing: true }, parts });
cases.push({ id: "suggestion/icon/rest", mount, config: { kind: "suggestion", icon: true }, parts });

// #1790 browser regression coverage for the opt-in baseline pixels.
for (const state of ["rest", "hover", "disabled"] as const) {
  const compatConfig = { kind: "filter", icon: true, compat: true, compatCss, disabled: state === "disabled" };
  cases.push({ id: `filter/icon/${state}/compat-3.16`, state, mount, config: compatConfig, parts });
}
cases.push({
  id: "filter/selected/disabled/compat-3.16", state: "disabled", mount,
  config: { kind: "filter", selected: true, disabled: true, compat: true, compatCss }, parts,
});

// Probe-context cases for shared md.comp.chips.*, filter-chip with-icon disabled,
// and input-chip dragged tokens (preserving every existing case's id and state).
cases.push({ id: "filter/with-icon/disabled", state: "disabled", mount, config: { kind: "filter", icon: true, disabled: true, variant: "flat", group: "filter-chip", scope: "with-icon" }, parts });
cases.push({ id: "chips/shared/rest", mount, config: { kind: "assist", variant: "flat", group: "chips" }, parts });
cases.push({ id: "chips/shared/trailing/disabled", state: "disabled", mount, config: { kind: "input", trailing: true, disabled: true, variant: "flat", group: "chips", scope: "with-trailing-icon" }, parts });
cases.push({ id: "chips/shared/unselected/rest", mount, config: { kind: "filter", toggle: true, selected: false, variant: "flat", group: "chips" }, parts });
cases.push({ id: "chips/shared/selected/rest", mount, config: { kind: "filter", toggle: true, selected: true, variant: "flat", group: "chips" }, parts });
cases.push({ id: "chips/shared/avatar/rest", mount, config: { kind: "input", avatar: true, variant: "flat", group: "chips", scope: "with-avatar" }, parts });
cases.push({ id: "input/probe/dragged", state: "dragged", stateProbe: { target: { selector: ".mtrl-chip" }, marker: { selector: ".mtrl-chip.mtrl-chip--dragged" }, drag: { x: 0, y: 0, steps: 1 } }, mount, config: { kind: "input", dragged: true, variant: "flat", group: "input-chip" }, parts });
cases.push({ id: "input/trailing/probe/dragged", state: "dragged", stateProbe: { target: { selector: ".mtrl-chip" }, marker: { selector: ".mtrl-chip.mtrl-chip--dragged" }, drag: { x: 0, y: 0, steps: 1 } }, mount, config: { kind: "input", trailing: true, dragged: true, variant: "flat", group: "input-chip", scope: "with-trailing-icon" }, parts });
cases.push({
  id: "chips/set/rest", mount,
  config: { set: true, variant: "flat", group: "chips" },
  parts: [...parts, { name: "set", selector: ".mtrl-chips__container" }],
});

for (const extra of chipExtraCases) {
  cases.push({
    id: extra.id,
    ...(extra.state ? { state: extra.state } : {}),
    mount,
    config: { ...extra.config },
    parts,
  });
}

// Target the real interactive element for every non-rest state so every
// hover/focus/pressed/disabled/dragged case carries a verifiedState witness,
// and attach the probe context (variant/group/scope) so every chip family
// matches its M3 token context.
// Probe targets require group and variant "flat". Scope and toggle are
// strict, so only the cases that serve a scoped or toggled token carry them.
// Existing case ids stay as they are. Rest state layers are not painted.
const stateLayerGap: Case["declaredGaps"] = [{
  part: "state-layer",
  reason: "At rest the state layer is transparent; the fixture only paints its token role during interaction.",
  disposition: "literal",
}];
const draggedParts = [...parts, { name: "verifiedState", selector: ".mtrl-chip--dragged" }];
// The catalogue calls the chip outline a container border and the filter icon
// "icon". The painted outline is on the chip, the focus ring is on the action,
// and the icon is the leading glyph. These aliases name that paint; a later
// entry of the same name wins, so a focus case reads the ring on the action.
const chipContainer = [{ name: "container", selector: ".mtrl-chip" }];
const containerAlias = [
  ...chipContainer,
  { name: "container", selector: ".mtrl-chip__action" },
];
const iconAlias = [
  { name: "icon", selector: ".mtrl-chip__leading-icon" },
  { name: "icon", selector: ".mtrl-chip__leading-icon:not([hidden]) svg" },
];
const probe = (
  id: string,
  config: MountOptions,
  state?: Case["state"],
  declaredGaps?: Case["declaredGaps"],
  aliases: Case["parts"] = [],
): Case => ({
  id,
  ...(state ? { state } : {}),
  mount,
  config,
  parts: [...(state === "dragged" ? draggedParts : parts), ...aliases],
  ...(declaredGaps ? { declaredGaps } : {}),
});
cases.push(
  probe("probe/chips/rest", { kind: "assist", group: "chips", variant: "flat" }),
  probe("probe/chips/trailing/disabled", { kind: "input", trailing: true, disabled: true, group: "chips", variant: "flat", scope: "with-trailing-icon" }, "disabled"),
  probe("probe/chips/unselected/rest", { kind: "filter", selected: false, group: "chips", variant: "flat", toggle: true }, undefined, stateLayerGap),
  probe("probe/chips/selected/rest", { kind: "filter", selected: true, group: "chips", variant: "flat", toggle: true }, undefined, stateLayerGap),
  probe("probe/chips/avatar/rest", { kind: "input", avatar: true, group: "chips", variant: "flat", scope: "with-avatar" }),
  probe("probe/filter/icon/disabled", { kind: "filter", icon: true, disabled: true, group: "filter-chip", variant: "flat", scope: "with-icon" }, "disabled", undefined, iconAlias),
  probe("probe/input/trailing/dragged", { kind: "input", trailing: true, dragged: true, group: "input-chip", variant: "flat", scope: "with-trailing-icon" }, "dragged"),
  probe("probe/input/dragged", { kind: "input", dragged: true, group: "input-chip", variant: "flat" }, "dragged"),
  probe("probe/input/icon/pressed", { kind: "input", icon: true, group: "input-chip", variant: "flat", scope: "with-leading-icon" }, "pressed"),
  probe("probe/input/pressed", { kind: "input", group: "input-chip", variant: "flat" }, "pressed"),
  probe("probe/input/icon/focus", { kind: "input", icon: true, group: "input-chip", variant: "flat", scope: "with-leading-icon" }, "focus"),
  probe("probe/input/focus", { kind: "input", group: "input-chip", variant: "flat" }, "focus", undefined, containerAlias),
  probe("probe/input/icon/hover", { kind: "input", icon: true, group: "input-chip", variant: "flat", scope: "with-leading-icon" }, "hover"),
  probe("probe/input/hover", { kind: "input", group: "input-chip", variant: "flat" }, "hover"),
  probe("probe/input/rest", { kind: "input", group: "input-chip", variant: "flat" }, undefined, undefined, chipContainer),
  probe("probe/input/disabled", { kind: "input", disabled: true, group: "input-chip", variant: "flat" }, "disabled", undefined, chipContainer),
  probe("probe/filter/focus", { kind: "filter", group: "filter-chip", variant: "flat" }, "focus", undefined, containerAlias),
  probe("probe/filter/rest", { kind: "filter", group: "filter-chip", variant: "flat" }),
  probe("probe/suggestion/rest", { kind: "suggestion", group: "suggestion-chip", variant: "flat" }),
  probe("probe/assist/rest", { kind: "assist", group: "assist-chip", variant: "flat" }),
);

for (const entry of cases) {
  const hasVerified = entry.parts.some(part => part.name === "verifiedState");
  const cfg = (entry.config ?? {}) as MountOptions;
  const isDragged = Boolean(cfg.dragged);
  if (!cfg.compat && !cfg.grid && cfg.kind) {
    if (!cfg.variant) cfg.variant = cfg.elevated ? "elevated" : "flat";
    if (!cfg.group) cfg.group = `${cfg.kind}-chip`;
    if (!cfg.scope) {
      if (cfg.avatar) cfg.scope = "with-avatar";
      else if (cfg.trailing && !cfg.icon) cfg.scope = "with-trailing-icon";
      else if (cfg.icon && !cfg.trailing) cfg.scope = cfg.kind === "assist" ? "with-icon" : "with-leading-icon";
    }
    entry.config = cfg;
  }
  if (entry.state === "focus") {
    const focusSel = entry.focusTarget ?? ".mtrl-chip__action";
    entry.focusTarget = focusSel;
    if (!hasVerified) entry.parts = [...entry.parts, { name: "verifiedState", selector: `${focusSel}:focus-visible` }];
  } else if (entry.state === "disabled" && !hasVerified) {
    entry.parts = [...entry.parts, { name: "verifiedState", selector: ".mtrl-chip__action:disabled" }];
  } else if (entry.state === "hover" && !hasVerified) {
    entry.parts = [...entry.parts, { name: "verifiedState", selector: ".mtrl-chip:hover" }];
  } else if (entry.state === "pressed" && !hasVerified) {
    entry.parts = [...entry.parts, { name: "verifiedState", selector: ".mtrl-chip:active" }];
  } else if (isDragged && !hasVerified) {
    entry.parts = [...entry.parts, { name: "verifiedState", selector: ".mtrl-chip.mtrl-chip--dragged" }];
  }
  if (!entry.state && !isDragged && !entry.declaredGaps) {
    entry.declaredGaps = [{
      part: "surface-tint-layer",
      reason: "The chip paints its tonal surface directly without a separate surface-tint layer.",
      disposition: "literal",
    }];
  }
}

for (const id of new Set(Object.values(chipBaselineRows))) {
  const basis = cases.find(entry => entry.id === id);
  if (!basis) throw new Error(`Missing Baseline chip case: ${id}`);
  const config = basis.config as MountOptions | undefined;
  cases.push({ ...basis, id: chipBaselineCase(id), config: { ...config, compat: true, compatCss } });
}

const chosen = selectFixtureCases(cases);
const engine = fixtureEngine();

const harness = await createConformanceHarness({ component: "chips", engine });
try {
  const rows = await harness.measure(chosen);
  for (const row of rows) {
    if (row.id === "input/trailing/rest" && !row.parts["trailing icon"]?.rect.width) {
      throw new Error("Input chip remove glyph is missing");
    }
  }
  // The fixture asserts itself: the four creators mounted, and a selected
  // filter chip carries its selected marker.
  const verify = await harness.page.evaluate(`
    (() => {
      const host = document.querySelector("#mount") ?? document.body;
      const results = [];
      const w = window;
      for (const [kind, creator] of [["assist", "createAssistChip"], ["filter", "createFilterChip"], ["input", "createInputChip"], ["suggestion", "createSuggestionChip"]]) {
        host.replaceChildren();
        const chip = w.mtrl[creator]({ label: "V", ariaLabel: "verify", ...(kind === "filter" ? { selected: true } : {}) });
        host.append(chip.element);
        const element = document.querySelector(".mtrl-chip");
        results.push({ kind, mounted: !!element, selectedClass: element?.className.includes("selected") ?? null });
      }
      host.replaceChildren();
      return results;
    })()
  `) as Array<{ kind: string; mounted: boolean; selectedClass: boolean | null }>;
  for (const entry of verify) {
    if (!entry.mounted) throw new Error(`fixture: the ${entry.kind} chip did not mount`);
    if (entry.kind === "filter" && entry.selectedClass !== true) throw new Error("fixture: the selected filter chip carries no selected marker");
  }
  console.log(JSON.stringify({ component: "chips", source: harness.source, engine, rows }, null, 2));
} finally {
  await harness.close();
}
