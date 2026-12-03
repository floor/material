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
import { createConformanceHarness, fixtureEngine, selectFixtureCases, type Case } from "./measure";

/** The three-segment row every case mounts, first segment selected. */
const parts = [
  { name: "root", selector: ".mtrl-segmented-button" },
  { name: "first", selector: ".mtrl-segmented-button__segment:nth-child(1)" },
  { name: "middle", selector: ".mtrl-segmented-button__segment:nth-child(2)" },
  { name: "last", selector: ".mtrl-segmented-button__segment:nth-child(3)" },
  { name: "selected label", selector: ".mtrl-segmented-button__segment--selected .mtrl-button__text" },
  { name: "label", selector: ".mtrl-segmented-button__segment:nth-child(2) .mtrl-button__text" },
  { name: "checkmark", selector: ".mtrl-segmented-button__segment--selected .mtrl-segmented-button__checkmark" },
];

const iconParts = [
  { name: "root", selector: ".mtrl-segmented-button" },
  { name: "middle", selector: ".mtrl-segmented-button__segment:nth-child(2)" },
  { name: "icon", selector: ".mtrl-segmented-button__segment:nth-child(2) .mtrl-button__icon" },
  { name: "selected icon", selector: ".mtrl-segmented-button__segment--selected .mtrl-button__icon" },
];

type MountOptions = {
  count?: number;
  icons?: boolean;
  mode?: "single" | "multi";
  disabled?: boolean;
};

/**
 * One mount for every case, taking its options as the case's data: a closure
 * cannot cross into the page.
 */
const mount = (mtrl: Record<string, (...args: never[]) => unknown>, host: HTMLElement, config?: unknown) => {
  const { count, icons, mode, disabled } = (config ?? {}) as MountOptions;
  const icon = `<svg viewBox="0 0 24 24" width="100%" height="100%" aria-hidden="true"><path fill="currentColor" d="M12 17.27 18.18 21l-1.64-7.03L22 9.24l-7.19-.61L12 2 9.19 8.63 2 9.24l5.46 4.73L5.82 21z"/></svg>`;
  const create = mtrl.createSegmentedButton as unknown as (settings: Record<string, unknown>) => { element: HTMLElement };
  const segments = ["Day", "Week", "Month"].slice(0, count ?? 3).map((text, index) => ({
    text, value: text.toLowerCase(), selected: index === 0, ...(icons ? { icon } : {}),
  }));
  const group = create({ mode: mode ?? "single", disabled, segments });
  host.append(group.element);
};

const cases: Case[] = [
  { id: "single/rest", mount, config: {}, parts },
  { id: "multi/rest", mount, config: { mode: "multi" }, parts },
  { id: "single/icons", mount, config: { icons: true }, parts: iconParts },
  // One segment takes the whole shape token at both ends (itemShape with a
  // count of 1): the row that reads the corner role.
  { id: "single/one segment", mount, config: { count: 1 }, parts: parts.slice(0, 2) },
  { id: "single/disabled", state: "disabled", mount, config: { disabled: true }, parts },
  {
    id: "single/target",
    mount,
    config: {},
    parts: [{ name: "middle", selector: ".mtrl-segmented-button__segment:nth-child(2)", centredHitHeight: true }],
    properties: [],
  },
];

// Density on the height only: -4 dp per step (36, 32 and 28 dp).
for (const density of [-1, -2, -3]) {
  cases.push({ id: `single/density ${density}`, density, mount, config: {}, parts });
}

const chosen = selectFixtureCases(cases);
const engine = fixtureEngine();

const harness = await createConformanceHarness({ component: "segmented-button", engine });
try {
  const rows = await harness.measure(chosen);
  console.log(JSON.stringify({ component: "segmented-button", source: harness.source, engine, rows }, null, 2));
} finally {
  await harness.close();
}
