// src/components/text-field/text-field.ts
import { bindSuggestions } from "./features/suggestions";
import { applyTextFieldRows } from "./features/rows";
import { withCounter } from "./features/counter";
import { withLeadingIcon } from "./features/leading-icon";
import { withPrefixText } from "./features/prefix-text";
import { withSuffixText } from "./features/suffix-text";
import { composeTextField } from "./compose";
import { TextFieldConfig, TextFieldComponent } from "./types";
import { createBaseConfig } from "./config";

/**
 * Creates a new TextField component
 *
 * Text fields allow users to enter text into a UI. They typically appear in forms and dialogs.
 * This implementation follows Material Design 3 guidelines for accessible, customizable text fields.
 *
 * @param {TextFieldConfig} config - TextField configuration options
 * @returns {TextFieldComponent} A fully configured text field component instance
 * @throws {Error} Throws an error if text field creation fails
 *
 * @example
 * // Create a basic text field
 * const textField = createTextField({
 *   label: 'Username',
 *   name: 'username'
 * });
 *
 * document.querySelector('.form').appendChild(textField.element);
 *
 * @example
 * // Create a text field with prefix and suffix
 * const currencyField = createTextField({
 *   label: 'Amount',
 *   type: 'number',
 *   prefixText: '$',
 *   suffixText: 'USD'
 * });
 *
 * // Add event listener
 * currencyField.on('input', ({ value }) => {
 *   console.log('Amount entered:', value);
 * });
 */
const createTextField = (config: TextFieldConfig = {}): TextFieldComponent => {
  const baseConfig = createBaseConfig(config);
  // Build text field through functional composition
  // Each function in the pipe adds specific capabilities
  const textField = composeTextField(baseConfig, {
    leadingIcon: withLeadingIcon,
    prefixText: withPrefixText,
    suffixText: withSuffixText,
    counter: withCounter,
  });

  try {
    // Multiline rows/maxRows: fixed visible rows or a growth cap. Applied to
    // the finished component (the compose pipe's overloads stop at 20 steps)
    // with no per-instance closure; the shared element host calls the same
    // function on attribute changes.
    applyTextFieldRows(textField.element, textField.input, baseConfig.rows, baseConfig.maxRows);

    // A config option is the listener registered at creation, ahead of any
    // listener the caller adds afterwards.
    if (baseConfig.onTrailingClick) textField.on("trailing", baseConfig.onTrailingClick);

    if (baseConfig.suggestions) bindSuggestions(textField, baseConfig);
    return textField;
  } catch (error) {
    console.error(
      "TextField creation error:",
      error instanceof Error ? error.message : String(error)
    );
    throw new Error(
      `Failed to create text field: ${
        error instanceof Error ? error.message : String(error)
      }`
    );
  }
};

export default createTextField;
