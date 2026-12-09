#!/usr/bin/env bun
// scripts/conformance/switch.ts
/**
 * The "ours" column of the switch conformance table: the harness runs these
 * cases on main and prints the JSON the table is written from.
 *
 *   bun run scripts/conformance/switch.ts            # every case
 *   bun run scripts/conformance/switch.ts selected   # rows whose id matches
 *
 * Compose is the other column:
 *   COMPOSE_TOKENS_DIR=<pin> bun run scripts/conformance/compose-tokens.ts switch
 */
import { createConformanceHarness, fixtureEngine, selectFixtureCases, type Case } from "./measure";

const input = ".mtrl-switch__input";

// The wrapper covers the track and thumb for pointer cases. The native
// input owns keyboard focus, checked state, and the disabled state.
const parts = [
  { name: "root", selector: ".mtrl-switch" },
  { name: "track", selector: ".mtrl-switch__track" },
  { name: "layer", selector: ".mtrl-switch__track", pseudo: "::after" as const },
  { name: "thumb", selector: ".mtrl-switch__thumb" },
  // The grammar part the handle tokens name; the same node as thumb.
  { name: "handle", selector: ".mtrl-switch__thumb" },
  { name: "icon", selector: ".mtrl-switch__thumb-icon" },
  { name: "icon svg", selector: ".mtrl-switch__thumb-icon svg" },
  { name: "input", selector: input },
];

type MountOptions = { checked?: boolean; disabled?: boolean; unselectedIcon?: boolean };

const mount = (mtrl: Record<string, (...args: never[]) => unknown>, host: HTMLElement, config?: unknown) => {
  const { checked, disabled, unselectedIcon } = (config ?? {}) as MountOptions;
  const create = mtrl.createSwitch as unknown as (settings: Record<string, unknown>) => { element: HTMLElement };
  const sw = create({
    ariaLabel: "Sync",
    checked: checked ?? false,
    ...(disabled ? { disabled: true } : {}),
    ...(unselectedIcon ? {
      unselectedIcon: '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M5 11h14v2H5z"/></svg>',
    } : {}),
  });
  host.append(sw.element);
};

const cases: Case[] = [];

for (const checked of [false, true]) {
  const name = checked ? "selected" : "unselected";
  cases.push({ id: `${name}/rest`, mount, config: { checked }, parts });
  const inputProbe: NonNullable<Case["stateProbe"]> = { target: { selector: input }, selection: name };
  for (const state of ["hover", "focus", "pressed"] as const) {
    cases.push({
      id: `${name}/${state}`, state, mount, config: { checked }, parts,
      ...(state === "focus" && { stateProbe: inputProbe }),
    });
  }
  cases.push({
    id: `${name}/disabled`, state: "disabled", mount, config: { checked, disabled: true }, parts,
    stateProbe: inputProbe,
  });
  cases.push({ id: `${name}/rest/dark`, scheme: "dark", mount, config: { checked }, parts });
}

for (const density of [0, -1, -2, -3]) {
  cases.push({ id: `unselected/rest/density ${density}`, density, mount, config: {}, parts });
}

// Exercise the opt-in unselected glyph separately from the compact default handle.
const unselectedIconParts = parts.map(part =>
  part.name === "icon" ? { name: "icon", selector: ".mtrl-switch__thumb-icon--unselected" }
    : part.name === "icon svg" ? { name: "icon svg", selector: ".mtrl-switch__thumb-icon--unselected svg" }
      : part,
);
for (const state of ["rest", "hover", "focus", "pressed", "disabled"] as const) {
  cases.push({
    id: `with-unselected-icon/${state}`,
    state, mount, parts: unselectedIconParts,
    config: { checked: false, disabled: state === "disabled", unselectedIcon: true, toggle: true, selected: false },
    stateProbe: { target: { selector: ".mtrl-switch__input" }, selection: "unselected" },
  });
}
cases.push({
  id: "state-layer/rest",
  mount,
  config: { checked: false },
  parts: [...parts, { name: "state-layer", selector: ".mtrl-switch__track", pseudo: "::after" }],
  stateProbe: { target: { selector: ".mtrl-switch__input" }, selection: "unselected" },
});

const chosen = selectFixtureCases(cases);
const engine = fixtureEngine();

const harness = await createConformanceHarness({ component: "switch", engine });
try {
  const rows = await harness.measure(chosen);
  // The fixture asserts itself: the measured switch carries the state the
  // case named — its input is checked exactly in selected cases.
  const verify = await harness.page.evaluate(`
    (() => {
      const results = [];
      const host = document.querySelector("#mount") ?? document.body;
      for (const checked of [true, false]) {
        host.replaceChildren();
        const w = window;
        const sw = w.mtrl.createSwitch({ ariaLabel: "verify", checked });
        host.append(sw.element);
        const input = document.querySelector(".mtrl-switch__input");
        results.push({ checked, inputIsChecked: input?.checked ?? null });
      }
      host.replaceChildren();
      return results;
    })()
  `) as Array<{ checked: boolean; inputIsChecked: boolean | null }>;
  for (const entry of verify) {
    if (entry.inputIsChecked !== entry.checked) {
      throw new Error(`fixture: the measured switch reads checked=${entry.inputIsChecked} in a ${entry.checked ? "selected" : "unselected"} case`);
    }
  }
  console.log(JSON.stringify({ component: "switch", source: harness.source, engine, rows }, null, 2));
} finally {
  await harness.close();
}
