import type { ComponentRules } from "../reference-resolver";

export const rules: ComponentRules = {
  acceptedDeviations: [
    {
      pattern: /^md\.comp\.app-bar\.on-scroll\.container\.elevation$/,
      key: "app-bar/scroll-elevation",
      reason: "Accepted deviation: the app bar's on-scroll separation is a color fill, not a drop shadow. M3's overview says \"On scroll: No drop shadow, instead a color fill creates separation from content\" (https://m3.material.io/components/app-bars/overview, Differences from M2, read 2026-12-25), and the specs say \"On scroll, the container changes color to surface container\" (https://m3.material.io/components/app-bars/specs, read 2026-12-25), while the catalogue token md.comp.app-bar.on-scroll.container.elevation reads Level2. Compose TopAppBar draws only the container color and leaves OnScrollContainerElevation unused; MDC-Android sets the Level2 elevation on scroll but makes the ambient and spot shadow colors transparent on API 28+ (Widget.Material3.AppBarLayout, styles.xml). This library follows the color fill and draws no shadow.",
    },
  ],
};
