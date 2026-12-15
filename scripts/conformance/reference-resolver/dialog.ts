import type { ComponentRules } from "../reference-resolver";

export const rules: ComponentRules = {
  missingVariants: [
    {
      pattern: /^md\.comp\.full-screen-dialog\.header\.action\./,
      key: "dialog/fullscreen-header-action",
      issue: 981,
    },
    {
      pattern: /^md\.comp\.dialog\.with-icon\.icon\.(?:color|size)$/,
      key: "dialog/with-icon",
      issue: 1238,
    },
    {
      pattern: /^md\.comp\.full-screen-dialog\.(?:header\.on-scroll\.container\.(?:color|elevation)|action-bar\.on-scroll\.container\.elevation)$/,
      key: "full-screen-dialog/on-scroll",
      issue: 1238,
    },
  ],
};
