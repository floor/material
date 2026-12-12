// scripts/measure-switch-tokens.ts
import assert from "node:assert/strict";
import type { SwitchComponent, SwitchConfig } from "../src/components/switch/types";
import { colourThemes } from "./conformance/matrix-colours";
import { createConformanceHarness, fixtureEngine, selectFixtureCases, type Case, type Part } from "./conformance/measure";

const track = ".mtrl-switch__track";
const input = ".mtrl-switch__input";
const configurations = ["without-icons", "selected-icon", "both-icons"] as const;
type Configuration = (typeof configurations)[number];
type MountOptions = { configuration: Configuration; checked: boolean; disabled: boolean };

// The harness serializes this function into the browser.
const mount: Case["mount"] = (mtrl, host, config) => {
  const { configuration, checked, disabled } = config as MountOptions;
  const create = mtrl.createSwitch as unknown as (options: SwitchConfig) => SwitchComponent;
  const element = create({
    ariaLabel: "Sync",
    checked,
    disabled,
    icon: configuration === "without-icons" ? "none" : undefined,
    unselectedIcon: configuration === "both-icons"
      ? '<svg viewBox="0 0 16 16" aria-hidden="true"><path fill="currentColor" d="M4 7h8v2H4z"/></svg>'
      : undefined,
  }).element;
  host.append(element);
};

const baseParts: Part[] = [
  { name: "root", selector: ".mtrl-switch" },
  { name: "track", selector: track },
  { name: "handle", selector: ".mtrl-switch__thumb" },
  // The layer moves with the handle. Read its computed size and paint on
  // the pseudo-element, with the track as the owning element.
  { name: "layer", selector: track, pseudo: "::after" },
  { name: "input", selector: input },
];
const cases: Case[] = [];
for (const configuration of configurations) {
  for (const checked of [false, true]) {
    const selection = checked ? "selected" : "unselected";
    const hasVisibleIcon = configuration === "both-icons" || (checked && configuration === "selected-icon");
    const icon = checked
      ? ".mtrl-switch__thumb-icon:not(.mtrl-switch__thumb-icon--unselected)"
      : ".mtrl-switch__thumb-icon--unselected";
    const parts = hasVisibleIcon
      ? [...baseParts, { name: "icon", selector: icon }, { name: "glyph", selector: `${icon} svg` }]
      : baseParts;
    for (const state of ["rest", "hover", "focus", "pressed", "disabled"] as const) {
      cases.push({
        id: `${configuration}/${selection}/${state}`,
        state,
        mount,
        config: { configuration, checked, disabled: state === "disabled" } satisfies MountOptions,
        parts,
        stateProbe: { target: { selector: input }, selection, layer: { part: "layer" } },
      });
    }
  }
}

const chosen = selectFixtureCases(cases);
process.argv.push(`--theme-cases=${JSON.stringify(chosen.map(testCase => testCase.id))}`);
const engine = fixtureEngine();
const harness = await createConformanceHarness({ component: "switch", engine });
try {
  assert.equal(harness.source, "dist", "Build the package before measuring switches");
  const rows = await harness.measure(chosen);
  assert.deepEqual(rows.map(row => row.id), chosen.map(testCase => testCase.id));
  for (const [index, row] of rows.entries()) {
    assert.ok(row.themes, `${row.id}: no light, dark and seed theme readings`);
    for (const theme of colourThemes) {
      for (const { name } of chosen[index]!.parts) {
        const part = row.themes[theme][name];
        assert.ok(part && part.rect.width > 0 && part.rect.height > 0, `${row.id}/${theme}: missing ${name}`);
        if (name === "layer") {
          assert.ok(parseFloat(part.style.width!) > 0 && parseFloat(part.style.height!) > 0,
            `${row.id}/${theme}: missing state-layer size`);
        }
      }
    }
  }
  console.log(JSON.stringify({ component: "switch", source: harness.source, engine, rows }, null, 2));
} finally {
  await harness.close();
}
