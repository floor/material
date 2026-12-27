// src/components/text-field/text-field.ts
import { bindSuggestions } from "./features/suggestions";
import { applyTextFieldRows } from "./features/rows";
import { withCounter } from "./features/counter";
import { withLeadingIcon } from "./features/leading-icon";
import { withPrefixText } from "./features/prefix-text";
import { withSuffixText } from "./features/suffix-text";
import { composeTextField, type TextFieldFeature } from "./compose";
import { TextFieldConfig, TextFieldComponent } from "./types";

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
const finishTextField = (
  textField: TextFieldComponent,
  baseConfig: TextFieldConfig,
): TextFieldComponent => {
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
};

const createTextField = (config: TextFieldConfig = {}): TextFieldComponent =>
  composeTextField(
    config,
    withLeadingIcon as unknown as TextFieldFeature,
    withPrefixText as unknown as TextFieldFeature,
    withSuffixText as unknown as TextFieldFeature,
    withCounter as unknown as TextFieldFeature,
    finishTextField,
  );

export default createTextField;
