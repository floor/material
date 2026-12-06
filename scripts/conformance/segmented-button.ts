#!/usr/bin/env bun
// scripts/conformance/segmented-button.ts
/**
 * The "ours" column of the segmented-button conformance table: the harness
 * runs these cases on the built package and prints the JSON the table is
 * written from.
 *
 *   bun run scripts/conformance/segmented-button.ts            # every case
 *   bun run scripts/conformance/segmented-button.ts density    # rows whose id matches
 *
 * Compose is the other column, read at androidx-main 08ec699d (tokens 41.1.19):
 * OutlinedSegmentedButtonTokens.kt gives the 40 dp height (98), the 1 dp outline
 * (107), the full corner (70), the 18 dp icon and checkmark (104) and the
 * colours; SegmentedButton.kt gives the 12 dp start and end padding
 * (ContentPadding, 617-623), the 8 dp icon-to-label space (IconSpacing, 853),
 * the checkmark (ActiveIcon, 627-631) and the full outer ends with square inner
 * segments (itemShape, 597-611). The released 1.5.0 pin the matrix cites has
 * the same SegmentedButton.kt and the same token values.
 *
 * M3's column: m3.material.io/components/segmented-buttons/specs (Measurements:
 * height 40 dp, outline 1 dp, padding min 12 dp, 8 dp between elements, 48 dp
 * target; Density: -4 dp of height per step).
 */
import { createConformanceHarness, fixtureEngine, selectFixtureCases, type Part } from "./measure";
import { cases as sharedCases, optInStyles } from "./segmented-button-cases";

const cases = [...sharedCases];
// The shared fixture supplies real icons and starts with its first segment selected.
const icons = sharedCases.find(row => row.id === "single/icons")!;
for (const selection of ["selected", "unselected"] as const) {
  const selector = `.mtrl-segmented-button__segment:nth-child(${selection === "selected" ? 1 : 2})`;
  const parts: Part[] = [
    { name: "segment", selector },
    { name: "label", selector: `${selector} .mtrl-segmented-button__text` },
    { name: "icon", selector: `${selector} .mtrl-segmented-button__icon` },
    { name: "paint", selector, pseudo: "::before" },
    { name: "state layer", selector, pseudo: "::after" },
  ];
  for (const state of ["rest", "hover", "focus", "pressed"] as const) {
    const layer = state === "pressed" ? "ripple wave" : "state layer";
    const ripple = `${selector} .mtrl-ripple-wave`;
    cases.push({
      id: `single/${state} (${selection})`,
      mount: icons.mount,
      config: icons.config,
      state,
      stateProbe: {
        target: { selector },
        selection,
        ...(state === "pressed" ? { marker: { selector: ripple } } : {}),
        ...(state !== "rest" ? { layer: { part: layer } } : {}),
      },
      parts: [
        ...parts,
        ...(state === "pressed" ? [{ name: "ripple wave", selector: ripple }] : []),
      ],
    });
  }
  cases.push({
    id: `single/disabled (${selection})`,
    mount: icons.mount,
    config: { icons: true, disabled: true },
    state: "disabled",
    stateProbe: { target: { selector }, selection },
    parts,
  });
}

const chosen = selectFixtureCases(cases);
const engine = fixtureEngine();

// An opt-in entry: the default sheet leaves its styles out. The matrix reads
// it over the all-in-one sheet; check-segmented-button-loadings.ts holds the
// selective loading to the same values.
const harness = await createConformanceHarness({ component: "segmented-button", engine, optInStyles });
try {
  const rows = await harness.measure(chosen);
  console.log(JSON.stringify({ component: "segmented-button", source: harness.source, engine, rows }, null, 2));
} finally {
  await harness.close();
}
