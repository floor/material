// src/components/text-field/compose.ts
import { pipe } from "../../core/compose/pipe";
import { createBase, withElement } from "../../core/compose/component";
import { withEvents } from "../../core/compose/features/events";
import { withDisabled } from "../../core/compose/features/disabled";
import { withLifecycle } from "../../core/compose/features/lifecycle";
import { withVariant } from "../../core/compose/features/variant";
import { withTextInput } from "../../core/compose/features/textinput";
import { withTextLabel } from "../../core/compose/features/textlabel";
import { withAPI } from "./api";
import {
  withDensity,
  withError,
  withField,
  withPlacement,
  withRequired,
  withSupportingText,
  withTrailingIcon,
} from "./features";
import { TextFieldConfig, TextFieldComponent } from "./types";
import { createBaseConfig, getElementConfig, getApiConfig } from "./config";

/** An enhancer the shared pipe can splice in; identity where a caller skips it. */
export type TextFieldStep = <C>(component: C) => C;
export type TextFieldFeature = (config: TextFieldConfig) => TextFieldStep;

const identity: TextFieldStep = (component) => component;
const noFeature = (): TextFieldStep => identity;

/**
 * Builds a text field from config. The common pipe ends at the API; callers
 * that need rows or suggestions pass them in `after`.
 */
export const composeTextField = (
  config: TextFieldConfig = {},
  leadingIcon: TextFieldFeature = noFeature,
  prefixText: TextFieldFeature = noFeature,
  suffixText: TextFieldFeature = noFeature,
  counter: TextFieldFeature = noFeature,
  after: (textField: TextFieldComponent, baseConfig: TextFieldConfig) => TextFieldComponent = identity,
): TextFieldComponent => {
  const baseConfig = createBaseConfig(config);
  try {
    const textField = pipe(
      createBase, // Base component structure
      withEvents(), // Event handling system
      withElement(getElementConfig(baseConfig)), // Create DOM element
      withLifecycle(), // Features register cleanup on the shared lifecycle
      withVariant(baseConfig), // Apply variant styling (filled/outlined/baseline)
      withField(baseConfig), // The container the features below draw into
      (component) => {
        const field = withTextInput(baseConfig)(component);
        const insets = field.input.ownerDocument.createElement("div");
        insets.className = `${field.getClass("text-field")}__input-insets`;
        field.input.replaceWith(insets);
        insets.appendChild(field.input);
        return field;
      },
      withDensity(baseConfig), // Apply density level, to the input too: it has to exist first
      withTextLabel(baseConfig), // Add text label
      withRequired(baseConfig), // The required asterisk on the label
      leadingIcon(baseConfig),
      withTrailingIcon(baseConfig), // Add trailing icon (if specified)
      prefixText(baseConfig),
      suffixText(baseConfig),
      withSupportingText(baseConfig), // Add supporting/helper text (if specified)
      withError(baseConfig), // Add error state management
      counter(baseConfig),
      withDisabled(baseConfig), // Add disabled state management
      withPlacement(), // Add dynamic positioning for elements
      (comp) => withAPI(getApiConfig(comp))(comp) // Add public API
    )(baseConfig) as TextFieldComponent;
    return after(textField, baseConfig);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error("TextField creation error:", message);
    throw new Error(`Failed to create text field: ${message}`);
  }
};
