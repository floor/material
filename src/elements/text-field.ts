// src/elements/text-field.ts
/**
 * `<m-text-field>`: the text field as a form-associated custom element.
 *
 * The `value` attribute is the default value and the `value` property the
 * live one, as on a native input: the attribute moves the value until the
 * user or script changes it. The `label` attribute is the floating
 * label, which the factory renders; there is no slot. The `trailing-icon`
 * attribute is the trailing icon's markup, `trailing-icon-label` its
 * button's accessible name, and `trailing-icon-status` a non-button status
 * label (such as `"Error"`, exposed as `role="img"`): without either, the
 * icon is decorative.
 *
 * Changing `label` recreates the field and keeps the value. Changing `type`
 * between single-line types updates the input in place, keeping focus,
 * selection and the value; `type="multiline"` (or changing back from it)
 * swaps the input for a textarea or back, returning focus to the new field.
 * Changing `trailing-icon-label` or `trailing-icon-status` updates the
 * existing icon in place, so the button, the input and focus stay. A field
 * created without a label has no label element to update.
 *
 * A click, Enter or Space on the trailing icon button dispatches `trailing`
 * from the host, with the factory's `{ value, event }`, bubbling and composed.
 *
 * Parts: `text-field`, `field`, `label`, `input`, `leading-icon`, `trailing-icon`, `prefix`,
 * `suffix`, `supporting`, `helper`, `counter`, `outline`, `outline-leading`, `outline-notch`,
 * `outline-trailing`.
 *
 * @module elements
 */

import { stampRaisedDirection } from "../components/text-field/features/placement";
import { bindSuggestions } from "../components/text-field/features/suggestions";
import { applyTextFieldRows } from "../components/text-field/features/rows";
import createTextField from "../components/text-field";
import { checkTrailingLabel } from "../components/text-field/api";
import { resolveInputDir } from "../components/text-field/config";
import type { TextFieldComponent, TextFieldConfig, TextFieldTrailingPayload } from "../components/text-field/types";
import { shadowHost } from "../core/dom/shadow-host";
import { defineElement, type AttributeValue, type DefineOptions, type ElementHost, type ElementInstance, type ElementSpec } from "./define";
import { keepingText, TEXT_ORIGIN } from "./keep-text";

/** The text field, with the methods the element adds to it. */
export type TextFieldElementComponent = TextFieldComponent & {
  /** Selects the field's text. */
  select: () => void;
};

const passwordFields = new WeakSet<HTMLElement>();
const upgradedText = new WeakSet<HTMLElement>();
const passwordType = (type: unknown): boolean =>
  typeof type === "string" && type.trim().toLowerCase() === "password";

const acceptsState = (host: HTMLElement, component: TextFieldElementComponent | null): boolean => {
  // A revealed password remains outside browser form-restoration state.
  // The host carries that decision across rebuilds of its native input.
  if (component?.input.type === "password" || passwordType(host.getAttribute("type")) ||
      (!component && passwordType(Object.getOwnPropertyDescriptor(host, "type")?.value))) {
    passwordFields.add(host);
  }
  return !passwordFields.has(host);
};

const acceptsBrowserState = (host: HTMLElement, component: TextFieldElementComponent | null): boolean =>
  acceptsState(host, component) && host.getAttribute("autocomplete")?.trim().toLowerCase() !== "off";

const canKeepText = (host: HTMLElement, input: HTMLInputElement | HTMLTextAreaElement): boolean => {
  if (input.getAttribute(TEXT_ORIGIN) === "protected" || passwordType(input.type) || passwordType(input.getAttribute("type"))) {
    passwordFields.add(host);
  }
  const descriptor = Object.getOwnPropertyDescriptor(host, "type");
  return (!descriptor || typeof descriptor.value === "string") && acceptsState(host, null);
};

const create = (config: TextFieldConfig): TextFieldElementComponent => {
  const field = createTextField(config);
  const input = field.input;
  // Preserve an explicit host name even when it matches the visible label.
  if (config.ariaLabel) input.setAttribute("aria-label", config.ariaLabel);
  return Object.assign(field, { select: () => input.select() });
};

/** Mirrors an attribute onto the inner input. */
const inputAttribute =
  (name: string) =>
  (c: TextFieldElementComponent, v: AttributeValue): void => {
    if (v === null || v === false) c.removeAttribute(name);
    else c.setAttribute(name, v === true ? "" : String(v));
  };

type TextSelection = readonly [number, number, "forward" | "backward" | "none"];

const readSelection = (input: HTMLInputElement | HTMLTextAreaElement): TextSelection | null => {
  try {
    if (input.selectionStart === null || input.selectionEnd === null) return null;
    return [input.selectionStart, input.selectionEnd, input.selectionDirection ?? "none"];
  } catch {
    return null;
  }
};

const restoreSelection = (input: HTMLInputElement | HTMLTextAreaElement, selection: TextSelection | null): void => {
  if (!selection) return;
  try {
    input.setSelectionRange(selection[0], selection[1], selection[2]);
  } catch {
    // Some input types (email, number) have no selection range.
  }
};

// HTML counts these input types for implicit submission without a button.
const blockingType = /^(text|search|tel|url|email|password|date|month|week|time|datetime-local|number)$/;

const submitOnEnter = (form: HTMLFormElement): void => {
  const root = form.getRootNode() as Document | ShadowRoot;
  type SubmitButton = (HTMLButtonElement | HTMLInputElement) & ElementHost<TextFieldElementComponent>;
  for (const button of root.querySelectorAll<SubmitButton>("button,input,[type=submit]")) {
    const owner = button.form ?? (button.component?.element.localName === "button" && button.internals?.form);
    if (owner !== form || (button.type !== "submit" && button.type !== "image")) continue;
    if (!button.matches(":disabled")) button.click();
    return;
  }
  // Named controls can shadow form.elements. The collection still includes
  // associated controls outside the form and fields with no name.
  const controls = Object.getOwnPropertyDescriptor(HTMLFormElement.prototype, "elements")!.get!.call(form) as HTMLFormControlsCollection;
  let blockers = 0;
  for (const control of controls) {
    const input = control.localName.endsWith("-text-field")
      ? (control as ElementHost<TextFieldElementComponent>).component?.input : control;
    if (input?.matches("input") && blockingType.test((input as HTMLInputElement).type) && ++blockers > 1) return;
  }
  HTMLFormElement.prototype.requestSubmit.call(form);
};

// Suggestions are configuration, so reset and reconnection must retain them.
const choices = new WeakMap<Element, TextFieldConfig["suggestions"]>();
const owner = (c: TextFieldComponent) => shadowHost(c.input.getRootNode())!;

const textFieldSpec = {
  name: "text-field",
  create: (config) => create(config as TextFieldConfig),
  styles: ["text-field"],
  // The field fills a host given a width, as a native input does. A hidden
  // field is not rendered at all, as a `hidden` host is not: it takes no space
  // before upgrade (the pre-upgrade rule) and none after, and its value still
  // submits with the form.
  hostStyles: ":host>*{width:100%}:host([type='multiline' i])>*{height:100%}:host([type='hidden' i]){display:none}",
  attributes: {
    variant: {
      type: "string",
      config: "variant",
      update: (c, v) => void c.setVariant(v === "outlined" ? "outlined" : v === "baseline" ? "baseline" : "filled"),
    },
    density: { type: "string", config: "density", update: (c, v) => void c.setDensity(String(v ?? "default")) },
    label: { type: "string", config: "label" },
    type: {
      type: "string",
      config: "type",
      update: (c, v, host) => {
        const raw = v === null ? "" : String(v);
        const multiline = raw === "multiline";
        const input = c.input;
        if ((input.localName === "textarea") !== multiline) return "recreate";
        // Read the protection decision before changing the input's type.
        const accepts = acceptsState(host, c);
        const root = input.getRootNode() as ShadowRoot | Document;
        const focused = root.activeElement === input;
        // An unfocused input has no caret to keep; touching its selection in
        // WebKit can pull focus back from the button that was just pressed.
        const selection = focused ? readSelection(input) : null;
        if (input.localName === "input") input.setAttribute("type", raw || "text");
        if (focused && (input.getRootNode() as ShadowRoot | Document).activeElement !== input) {
          input.focus({ preventScroll: true });
        }
        restoreSelection(input, selection);
        input.setAttribute(TEXT_ORIGIN, accepts ? "editable" : "protected");
        const dir = resolveInputDir(host.getAttribute("type"), host.getAttribute("input-dir"));
        if (dir) c.setAttribute("dir", dir);
        else c.removeAttribute("dir");
        const field = owner(c);
        if (choices.has(field)) bindSuggestions(c, { suggestions: choices.get(field) });
        c.updatePositions();
      },
    },
    // The default value: the inner input's own, which the live value follows
    // until it is edited, as natively. Not called once the element is dirty.
    value: {
      type: "string",
      config: "value",
      update: (c, v) => {
        c.input.defaultValue = String(v ?? "");
        c.updatePositions();
      },
    },
    // The factory marks an empty placeholder with a space, for its CSS.
    placeholder: { type: "string", config: "placeholder", update: (c, v) => void c.setAttribute("placeholder", String(v || " ")) },
    "supporting-text": {
      type: "string",
      config: "supportingText",
      // The field's error state is the factory's own: the text only
      // takes the error colour while the field is in error.
      update: (c, v) => void (v ? c.setSupportingText(String(v), c.isError()) : c.removeSupportingText()),
    },
    "prefix-text": {
      type: "string",
      config: "prefixText",
      update: (c, v) => void (v ? c.setPrefixText(String(v)) : c.removePrefixText()),
    },
    "suffix-text": {
      type: "string",
      config: "suffixText",
      update: (c, v) => void (v ? c.setSuffixText(String(v)) : c.removeSuffixText()),
    },
    /** Markup (HTML). Not sanitized by default: see Markup and sanitizing. */
    "leading-icon": {
      type: "string",
      config: "leadingIcon",
      update: (c, v) => void (v ? c.setLeadingIcon(String(v)) : c.removeLeadingIcon()),
    },
    "leading-icon-directional": { type: "boolean", config: "leadingIconDirectional" },
    /** Markup (HTML). Not sanitized by default: see Markup and sanitizing. */
    "trailing-icon": {
      type: "string",
      config: "trailingIcon",
      update: (c, v, host) => void (v
        ? c.setTrailingIcon(String(v), host.getAttribute("trailing-icon-label") ?? "", {
          status: host.getAttribute("trailing-icon-status") ?? "",
        })
        : c.removeTrailingIcon()),
    },
    "trailing-icon-directional": { type: "boolean", config: "trailingIconDirectional" },
    /**
     * The trailing icon button's accessible name. With it the icon is a button
     * that emits `trailing`; without it, or with an empty value, the icon is
     * non-interactive. A change updates the existing icon through the factory setter.
     */
    "trailing-icon-label": {
      type: "string",
      config: "trailingIconLabel",
      update: (c, v, host) => {
        const icon = host.getAttribute("trailing-icon");
        if (!icon) return;
        c.setTrailingIcon(icon, v === null ? "" : String(v), {
          status: host.getAttribute("trailing-icon-status") ?? "",
        });
      },
    },
    /**
     * Accessible status label for a non-button trailing icon (such as `"Error"`).
     * Exposes the icon span as `role="img"` with `aria-label` instead of `aria-hidden`.
     */
    "trailing-icon-status": {
      type: "string",
      config: "trailingIconStatus",
      update: (c, v, host) => {
        const icon = host.getAttribute("trailing-icon");
        if (!icon) return;
        c.setTrailingIcon(icon, host.getAttribute("trailing-icon-label") ?? "", {
          status: v === null ? "" : String(v),
        });
      },
    },
    maxlength: { type: "number", config: "maxLength", update: inputAttribute("maxlength") },
    // Multiline only: rows fixes the visible line count, max-rows caps
    // auto-grow. Both update live, and rows wins over max-rows.
    rows: {
      type: "number",
      config: "rows",
      update: (c, _v, host) => applyTextFieldRows(c.element, c.input, host.getAttribute("rows"), host.getAttribute("max-rows")),
    },
    "max-rows": {
      type: "number",
      config: "maxRows",
      update: (c, _v, host) => applyTextFieldRows(c.element, c.input, host.getAttribute("rows"), host.getAttribute("max-rows")),
    },
    pattern: { type: "string", config: "pattern", update: inputAttribute("pattern") },
    // The input's required and the label's asterisk together
    required: { type: "boolean", config: "required", update: (c, v) => void c.setRequired(!!v) },
    readonly: { type: "boolean", config: "readonly", update: inputAttribute("readonly") },
    disabled: { type: "boolean", config: "disabled", update: (c, v) => void (v ? c.disable() : c.enable()) },
    error: { type: "boolean", config: "error", update: (c, v) => void c.setError(!!v) },
    autocomplete: { type: "string", config: "autocomplete", update: inputAttribute("autocomplete") },
    inputmode: { type: "string", config: "inputMode", update: inputAttribute("inputmode") },
    enterkeyhint: { type: "string", config: "enterKeyHint", update: inputAttribute("enterkeyhint") },
    "input-dir": {
      type: "string",
      config: "inputDir",
      update: (c, v, host) => {
        const dir = resolveInputDir(host.getAttribute("type"), v === null ? undefined : String(v));
        if (dir) c.setAttribute("dir", dir);
        else c.removeAttribute("dir");
      },
    },
    "aria-label": { type: "string", config: "ariaLabel", update: inputAttribute("aria-label") },
  },
  config: host => {
    const config: Record<string, unknown> = choices.has(host) ? { suggestions: choices.get(host) } : {};
    // read() drops a non-numeric rows/max-rows attribute; keep its raw text so
    // the rows feature still warns that the invalid value is ignored.
    const rows = host.getAttribute("rows");
    if (rows !== null && Number.isNaN(Number(rows))) config.rows = rows;
    const maxRows = host.getAttribute("max-rows");
    if (maxRows !== null && Number.isNaN(Number(maxRows))) config.maxRows = maxRows;
    return config;
  },
  properties: {
    suggestions: {
      get: c => choices.get(owner(c)),
      set: (c, value) => {
        const suggestions = Array.isArray(value) ? value : undefined;
        choices.set(owner(c), suggestions);
        bindSuggestions(c, { suggestions });
      },
    },
    value: { get: (c) => c.getValue(), set: (c, v) => void c.setValue(String(v ?? "")) },
  },
  methods: ["select", "setError"] as const,
  model: "value" as const,
  events: {
    input: { detail: (payload) => ({ value: (payload as { value: string }).value }) },
    change: { detail: (payload) => ({ value: (payload as { value: string }).value }) },
    // Beside the value: activating the icon leaves the default value in force.
    trailing: {
      detail: (payload) => {
        const { value, event } = payload as TextFieldTrailingPayload;
        return { value, event };
      },
      state: true,
    },
  },
  keep: keepingText(canKeepText, host => { upgradedText.add(host); }),
  form: {
    value: (c) => c.getValue(),
    control: (c) => c.input,
    events: ["input", "change"],
    activate: (c) => c.input.focus(),
    state: (c, host) => acceptsBrowserState(host, c) && !upgradedText.has(host) ? c.getValue() : null,
    acceptsState: acceptsBrowserState,
    restore: (c, state) => void c.setValue(state),
    disable: (c, disabled) => void (disabled ? c.disable() : c.enable()),
  },
  setup: (host, c) => {
    // After the field is in the shadow, so a raised server label can read
    // direction in this turn instead of waiting for placement's timeout.
    stampRaisedDirection(c.element, c.input.value);
    // The rendered input records its original type before any script can
    // switch it. The marker also distinguishes older markup at upgrade.
    c.input.setAttribute(TEXT_ORIGIN, acceptsState(host, c) ? "editable" : "protected");
    // The inner input's native `input` event is composed and would reach the
    // page beside the element's own: it stops at the shadow root.
    const stop = (event: Event): void => event.stopPropagation();
    const input = c.input;
    const onEnter: EventListener = (key): void => {
      const event = key as KeyboardEvent;
      if (event.key !== "Enter" || !event.isTrusted || event.isComposing || event.keyCode === 229 ||
          event.ctrlKey || event.altKey || event.metaKey || !blockingType.test(input.type)) return;
      const form = host.internals?.form;
      if (!form) return;
      // The event can still be cancelled outside the shadow root, and the
      // native input commits any change before this task requests submission.
      setTimeout(() => {
        if (!event.defaultPrevented && host.internals?.form === form && input.isConnected && !input.disabled) submitOnEnter(form);
      });
    };
    input.addEventListener("input", stop);
    input.addEventListener("keydown", onEnter);
    // A blocked form submission fires `invalid` on the form-associated host;
    // mirror it into the error state and clear on a subsequent submit or reset
    // unless the host carries an explicit `error` attribute.
    let validationError = false;
    let watchedForm: HTMLFormElement | null = null;
    const detachForm = (): void => {
      watchedForm?.removeEventListener("submit", onFormClear);
      watchedForm?.removeEventListener("reset", onFormClear);
      watchedForm = null;
    };
    const onFormClear = (): void => {
      if (!validationError) return;
      validationError = false;
      detachForm();
      if (!host.hasAttribute("error")) c.setError(false);
    };
    const onInvalid = (): void => {
      if (c.isError()) return;
      validationError = true;
      c.setError(true);
      const form = host.internals?.form ?? null;
      if (form !== watchedForm) {
        detachForm();
        watchedForm = form;
        form?.addEventListener("submit", onFormClear);
        form?.addEventListener("reset", onFormClear);
      }
    };
    host.addEventListener("invalid", onInvalid);
    return () => {
      input.removeEventListener("input", stop);
      input.removeEventListener("keydown", onEnter);
      host.removeEventListener("invalid", onInvalid);
      detachForm();
    };
  },
} satisfies ElementSpec<TextFieldElementComponent>;

if (/*#__PURE__*/ (() => { try { return process.env.NODE_ENV !== "production"; } catch { return false; } })() && process.env.NODE_ENV !== "production") Object.assign(textFieldSpec.events.trailing, {
  listen: (host: HTMLElement): void => {
    if (host.getAttribute("trailing-icon") && !host.getAttribute("trailing-icon-label")) checkTrailingLabel(host);
  },
});

export const textFieldElement = defineElement<TextFieldElementComponent>(textFieldSpec);
export type TextFieldSpec = typeof textFieldSpec;
/** `<m-text-field>` as a ref or a query returns it. */
export type TextFieldElement = ElementInstance<TextFieldSpec, TextFieldElementComponent>;

/** Registers `<m-text-field>` (or `<prefix-text-field>`). */
export const defineTextField = (options?: DefineOptions): string => textFieldElement.define(options);

declare global {
  /** `document.querySelector("m-…")` and `createElement` return the element's type (the default prefix). */
  interface HTMLElementTagNameMap {
    "m-text-field": TextFieldElement;
  }
}
