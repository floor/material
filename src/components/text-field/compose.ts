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
import type { withCounter } from "./features/counter";
import type { withLeadingIcon } from "./features/leading-icon";
import type { withPrefixText } from "./features/prefix-text";
import type { withSuffixText } from "./features/suffix-text";
import { TextFieldConfig, TextFieldComponent } from "./types";
import { getElementConfig, getApiConfig } from "./config";

/**
 * The optional features a caller can add to the shared text-field pipe.
 * Select leaves them out so their modules stay out of its graph.
 */
export interface TextFieldSteps {
  leadingIcon?: typeof withLeadingIcon;
  prefixText?: typeof withPrefixText;
  suffixText?: typeof withSuffixText;
  counter?: typeof withCounter;
}

const identity = <C>(component: C): C => component;

/**
 * Builds a text field from an already resolved config. The common pipe ends at
 * the API; callers that need rows or suggestions apply them to the result.
 */
export const composeTextField = (
  baseConfig: TextFieldConfig,
  steps: TextFieldSteps = {},
): TextFieldComponent => {
  try {
    return pipe(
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
      steps.leadingIcon ? steps.leadingIcon(baseConfig) : identity,
      withTrailingIcon(baseConfig), // Add trailing icon (if specified)
      steps.prefixText ? steps.prefixText(baseConfig) : identity,
      steps.suffixText ? steps.suffixText(baseConfig) : identity,
      withSupportingText(baseConfig), // Add supporting/helper text (if specified)
      withError(baseConfig), // Add error state management
      steps.counter ? steps.counter(baseConfig) : identity,
      withDisabled(baseConfig), // Add disabled state management
      withPlacement(), // Add dynamic positioning for elements
      (comp) => withAPI(getApiConfig(comp))(comp) // Add public API
    )(baseConfig) as TextFieldComponent;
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

export default composeTextField;
