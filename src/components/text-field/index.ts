// src/components/text-field/index.ts
export { default } from "./text-field";
// The canonical name, as the root exports it
export { default as createTextField } from "./text-field";

// Export types
export type {
  TextFieldConfig,
  TextFieldSuggestion,
  TextFieldVariant,
  TextFieldComponent,
  TextFieldDensity,
  TextFieldEvents,
  TextFieldValuePayload,
  TextFieldFocusPayload,
  TextFieldTrailingPayload,
} from "./types";
