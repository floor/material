import type { ComponentRules } from "../reference-resolver";

export const rules: ComponentRules = {
  notApplicableByPage: [
    {
      cataloguePage: "date-pickers",
      pattern: /^md\.comp\.date-(?:picker|input)\..+\.type$/,
      reason: "noValue (composite-typography ruling, 2026-12-09): the composite .type token's M3 value does not resolve (pinned null in the catalogue, https://m3.material.io/components/date-pickers/specs, read 2026-12-06); its individual metrics — size, weight, line-height, tracking, color — are measured as distinct tokens. Outside the total.",
    },
  ],
  specSpellingTypos: [
    {
      pattern: /^md\.comp\.date-picker\.modal\.range-selection\.date\.in-range\.(?:hover|focus|pressed)\.state-layer\.opcaity$/,
      replacementFor: (token) => token.replace("opcaity", "opacity"),
      reason: "M3 spec spelling typo duplicating the correctly spelled .state-layer.opacity token (https://m3.material.io/components/date-pickers/specs, read 2026-12-06); counted once.",
    },
  ],
  acceptedDeviations: [
    {
      pattern: /^md\.comp\.date-picker\.modal\.container\.height$/,
      key: "datepicker/modal-height",
      issue: 1069,
      reason: "Accepted deviation: M3's modal container height reads 524dp, but M3 accessibility asks for 48dp day targets and six weeks do not fit in 524; Compose uses 568dp. The library keeps 568dp (#1069, closed not planned 2026-12-09).",
    },
    {
      pattern: /^md\.comp\.date-picker\.modal\.range-selection\.active-indicator\.container\.shape$/,
      key: "datepicker/range-band",
      issue: 1074,
      reason: "Accepted deviation: M3's range diagrams draw a continuous band and Compose draws a rect, which leaves the corner-full token unused; the library keeps the square band (#1074, closed not planned 2026-12-09).",
    },
    {
      pattern: /^md\.comp\.date-picker\.docked\.container\.height$/,
      key: "datepicker/docked-height",
      reason: "Accepted deviation: M3's docked container height reads 456dp, and the website illustration includes the confirmation footer; Compose sizes the picker body to its content. The library's docked day picker is 400dp tall without a footer (https://m3.material.io/components/date-pickers/specs, read 2026-12-19).",
    },
  ],
};
