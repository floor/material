import type { ComponentRules } from "../reference-resolver";

export const rules: ComponentRules = {
  acceptedDeviations: [
    {
      pattern: /^md\.comp\.navigation-drawer\.scrim\.color$/,
      key: "navigation-drawer/scrim-catalogue-conflict",
      issue: 1981,
      reason: "Accepted deviation (conflicts with the catalogue): the M3 Navigation drawer specs Color legend names Scrim for the modal scrim (https://m3.material.io/components/navigation-drawer/specs, read 2026-12-20), which the library paints, whereas the pinned catalogue token names palette leaf md.ref.palette.neutral-variant20. Recorded in #1981.",
    },
  ],
};
