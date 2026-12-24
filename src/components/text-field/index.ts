// src/components/text-field/index.ts
export { default } from "./text-field";
// The canonical name, as the root exports it
export { default as createTextField } from "./text-field";
export { createTextFieldGroup } from "./group";

// Export types
export type {
  TextFieldConfig,
  TextFieldInputDir,
  TextFieldSuggestion,
  TextFieldVariant,
  TextFieldComponent,
  TextFieldDensity,
  TextFieldEvents,
  TextFieldValuePayload,
  TextFieldFocusPayload,
  TextFieldLeadingPayload,
  TextFieldTrailingPayload,
  TextFieldGroupOrientation,
  TextFieldGroupField,
  TextFieldGroupConfig,
  TextFieldGroupComponent,
} from "./types";
