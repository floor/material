import type { ComponentRules } from "../reference-resolver";

export const rules: ComponentRules = {
  deprecatedTokens: [
    {
      token: "md.comp.list.divider.color",
      replacement: "md.comp.divider.color",
      url: "https://m3.material.io/components/lists/specs",
      read: "2026-11-19",
    },
  ],
  missingVariants: [
    {
      pattern: /^md\.comp\.list\.list-item\.(?:selected\.dragged\.(?:state-layer\.opacity|container\.expressive\.shape|(?:leading-icon|trailing-icon|state-layer|label-text)\.color)|dragged\.(?:state-layer\.opacity|container\.(?:elevation|expressive\.shape)|(?:leading-icon\.icon|trailing-icon\.icon|state-layer|label-text)\.color))$/,
      key: "list/drag",
      issue: 1141,
    },
    {
      pattern: /^md\.comp\.list\.reorder\.list-item\.(?:shape|(?:container|label-text|overline|supporting-text|trailing-supporting-text|leading-icon|trailing-icon|state-layer|drop-zone)\.color|shadow-color|state-layer\.opacity)$/,
      key: "list/reorder",
      issue: 1142,
    },
    {
      pattern: /^md\.comp\.list\.reveal\.list-item\.(?:container\.(?:shape|color)|segmented\.container\.shape|icon-button\.(?:icon\.color|(?:pressed|focused|hovered)\.state-layer\.color|(?:action\.)?container\.shape|container\.color)|action\.icon-button\.(?:icon\.color|container\.color|(?:pressed|focused|hovered)\.state-layer\.color))$/,
      key: "list/reveal",
      issue: 1143,
    },
    {
      pattern: /^md\.comp\.list\.expand\.(?:container\.shape|trailing-icon\.shape|expanded\.list-item\.(?:segmented\.container\.color|container\.color)|(?:expanded|collapsed)\.list-item\.trailing-icon\.(?:container|icon)\.color)$/,
      key: "list/expand",
      issue: 1144,
    },
  ],
};
