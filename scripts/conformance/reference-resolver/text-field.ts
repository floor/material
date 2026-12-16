import type { ComponentRules } from "../reference-resolver";

export const rules: ComponentRules = {
  missingVariants: [
    {
      pattern: /^(?:md\.comp\.(?:filled|outlined)-autocomplete\.menu\.(?:cascading-menu-indicator|divider)\.|md\.comp\.filled-autocomplete\.text-field\.(?:leading-icon\.size|focus\.active-indicator\.height)$|md\.comp\.outlined-autocomplete\.text-field\.(?:container\.color|hover\.label-text\.color|focus\.outline\.width|(?:error\.)?hover\.state-layer\.(?:color|opacity))$)/,
      key: "text-field/autocomplete-menu",
      issue: 1306,
    },
  ],
};
