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
import { createConformanceHarness, fixtureEngine, selectFixtureCases } from "./measure";
import { cases, optInStyles } from "./segmented-button-cases";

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
