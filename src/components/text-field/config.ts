// src/components/text-field/config.ts
import {
  createComponentConfig,
  createElementConfig,
  type BaseComponentConfig,
} from "../../core/config/component";
import { TextFieldConfig, ApiOptions } from "./types";
import type { DisabledComponent } from "../../core/compose/features/disabled";
import type { LifecycleComponent } from "../../core/compose/features/lifecycle";
import { warnDev } from "../../core/utils/warn";

const LTR_INPUT_TYPES = new Set(["email", "url", "tel"]);

/**
 * Resolves the native `dir` attribute for a text field's input or textarea.
 * Explicit `"auto"`, `"ltr"`, and `"rtl"` win; `"inherit"` omits `dir`;
 * omitted or unrecognized values fall back to `"ltr"` for email/url/tel
 * (independently of `inputMode`) and `"auto"` otherwise.
 */
export const resolveInputDir = (
  type?: string | null,
  inputDir?: string | null,
): "auto" | "ltr" | "rtl" | undefined => {
  const override = typeof inputDir === "string" ? inputDir.trim().toLowerCase() : "";
  if (override === "inherit") return undefined;
  if (override === "auto" || override === "ltr" || override === "rtl") return override;
  const normalizedType = typeof type === "string" ? type.trim().toLowerCase() : "";
  return LTR_INPUT_TYPES.has(normalizedType) ? "ltr" : "auto";
};

/**
 * Default configuration for the TextField component
 */
// Inlined from TEXT_FIELD_DEFAULTS (type "text", variant "filled") so the
// constants table is not in the initial graph. The exported table is unchanged.
export const defaultConfig: TextFieldConfig = {
  type: "text",
  variant: "filled",
};

/**
 * Creates the base configuration for TextField component
 * @param {TextFieldConfig} config - User provided configuration
 * @returns {TextFieldConfig} Complete configuration with defaults applied
 */
export const createBaseConfig = (
  config: TextFieldConfig = {}
): TextFieldConfig => {
  if (/*#__PURE__*/ (() => { try { return process.env.NODE_ENV !== "production"; } catch { return false; } })() && process.env.NODE_ENV !== "production") {
    // Development diagnostic, the pattern of the trailing-label one: a config key
    // nothing reads was silently ignored (`maxlength` where `maxLength` is
    // supported, `inputmode` where `inputMode` is), so it names each unknown
    // key. The accepted keys are one string, cheaper in the bundle than a table
    // of them; the runtime reads it as the checked set, and the compile-time
    // checks below hold it against the interfaces — every accepted key must be
    // listed, and every listed key must be accepted — so the two cannot drift
    // quietly. The literal guard above lets bundlers erase this block, its loop
    // and the list together in production, while warnDev's own runtime guard
    // keeps the un-bundled paths safe. `multiline` is read by the shared
    // text-input feature although the component's interface does not carry it.
    type AcceptedKey = keyof TextFieldConfig | keyof BaseComponentConfig | "multiline";
    type Words<S extends string, Acc extends string = never> =
      S extends `${infer Word} ${infer Rest}` ? Words<Rest, Acc | Word> : Acc | S;
    const KEY_LIST =
      "type variant density name label value placeholder required noAsterisk disabled readonly maxLength rows maxRows pattern suggestions filter autocomplete inputMode enterKeyHint inputDir leadingIcon leadingIconDirectional leadingIconLabel onLeadingClick trailingIcon trailingIconDirectional trailingIconLabel trailingIconStatus onTrailingClick clearButton supportingText error prefixText suffixText class prefix componentName className parent id title tabIndex style data role ariaLabel ariaDescribedBy ariaLabelledBy ariaHidden multiline controlLabelOnly";
    type ListedKey = Words<typeof KEY_LIST>;
    const _complete: Exclude<AcceptedKey, ListedKey> extends never ? true : never = true;
    const _sound: ListedKey extends AcceptedKey ? true : never = true;
    const CONFIG_KEYS = KEY_LIST.split(" ");
    for (const key of Object.keys(config)) {
      if (!CONFIG_KEYS.includes(key)) warnDev("text-field", `unknown config key "${key}"`);
    }
  }
  const merged = createComponentConfig(defaultConfig, config, "text-field") as TextFieldConfig;
  return { ...merged, inputDir: resolveInputDir(merged.type, merged.inputDir) };
};

/**
 * Generates element configuration for the TextField component
 * @param {TextFieldConfig} config - TextField configuration
 * @returns {Object} Element configuration object for withElement
 */
export const getElementConfig = (config: TextFieldConfig) => {
  const wrapper = createElementConfig(config, {
    tag: "div",
    className: config.class,
  });
  if (config.controlLabelOnly) wrapper.ariaLabel = undefined;
  return wrapper;
};

/**
 * Creates API configuration for the TextField component
 * @param comp - Component with the disabled and lifecycle features applied
 * @returns {ApiOptions} API configuration object
 */
export const getApiConfig = (
  comp: DisabledComponent & LifecycleComponent,
): ApiOptions => ({
  disabled: {
    enable: comp.disabled.enable,
    disable: comp.disabled.disable,
    isDisabled: comp.disabled.isDisabled,
  },
  lifecycle: {
    destroy: comp.lifecycle.destroy,
  },
});

export default defaultConfig;
