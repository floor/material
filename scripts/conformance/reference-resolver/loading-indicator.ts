import type { ComponentRules } from "../reference-resolver";

export const rules: ComponentRules = {
  acceptedDeviations: [
    {
      pattern: /^md\.comp\.loading-indicator\.container\.color$/,
      key: "loading-indicator/default-container-paint",
      issue: 1150,
      reason: "Accepted deviation (conflicts with the catalogue): the M3 Loading indicator guidelines make the container optional and unnecessary on a surface (https://m3.material.io/components/loading-indicator/guidelines, read 2026-12-20), and the specs Color legend lists only Primary for Default and On primary container / Primary container for Contained (https://m3.material.io/components/loading-indicator/specs, read 2026-12-20), which the library matches via md.comp.loading-indicator.contained.container.color. Recorded in #1150.",
    },
  ],
};
