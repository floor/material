// src/components/text-field/features/clear-button.ts

import { BaseComponent } from '../../../core/compose/component';
import { setHTML } from "../../../core/dom/html";
import { getIcon } from '../../../core/icons/registry';
import { fieldOf } from './field';
import { PREFIX as DEFAULT_PREFIX } from "../../../core/config";

/** The built-in 24 px cancel (circled ×) glyph, drawn while the field is active. */
export const CANCEL_ICON =
  '<svg width="24" height="24" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M12 2C6.47 2 2 6.47 2 12s4.47 10 10 10 10-4.47 10-10S17.53 2 12 2zm5 13.59L15.59 17 12 13.41 8.41 17 7 15.59 10.59 12 7 8.41 8.41 7 12 10.59 15.59 7 17 8.41 13.41 12 17 15.59z"/></svg>';

interface InputElementComponent {
  element: HTMLElement;
  input?: HTMLInputElement | HTMLTextAreaElement;
  lifecycle?: {
    destroy: () => void;
  };
  destroy?: () => void;
  setValue?: (value: string) => unknown;
}

/**
 * Configuration for the clear (cancel) button feature
 */
export interface ClearButtonConfig {
  /**
   * Show a cancel (clear) icon button while the field is active (focused) and
   * has a value. Activating it clears the value, keeps focus in the input and
   * fires the same `input` event typing would. Default off: M3 shows the
   * cancel icon as part of the active state, but an app may keep the
   * trailing slot for its own icon.
   */
  clearButton?: boolean;

  /** Whether the field starts disabled; the button is disabled with it */
  disabled?: boolean;

  /** CSS class prefix */
  prefix?: string;

  /** Component name */
  componentName?: string;
}

export interface ClearButtonFeature {
  /** The cancel icon button element, when the option is on */
  clearButton: HTMLButtonElement | null;
  /** Turns the cancel icon button on or off after creation */
  setClearButton: (enabled: boolean) => unknown;
}

/** Component with clear-button capabilities */
export interface ClearButtonComponent extends BaseComponent, ClearButtonFeature {}

const clearButtonUpdates = new WeakMap<InputElementComponent, () => void>();

/** Refreshes an attached clear button after the control's availability changes. */
export const syncClearButton = (component: InputElementComponent): void => {
  clearButtonUpdates.get(component)?.();
};

/**
 * Adds the cancel (clear) icon button to a text field (#2067). The button sits
 * inline-end of the input, before any app trailing icon: an app's own
 * `trailingIcon` keeps its slot, and the two share the inline-end side with the
 * clear button nearest the text.
 */
const attachClearButton = <C extends InputElementComponent>(
  component: C,
  PREFIX: string,
  NAME: string,
  initialDisabled: boolean,
): C & ClearButtonFeature => {
  let button: HTMLButtonElement | null = null;
  // Lazy attachment starts from the finished field. Its class carries both
  // the prefix and the component name used by the existing trailing slot.
  const fieldClass = Array.from(fieldOf(component).classList).find(name => name.endsWith("__field"));
  const baseClass = fieldClass?.slice(0, -"__field".length) ?? `${PREFIX}-${NAME}`;

  // The M3 active state: cursor (focus) in the field and a value present.
  // The button's own focus — and a blur transitioning focus between the input
  // and the button (HTML focus update steps fire blur before focus lands) —
  // keeps the button rendered so Tab from the input can land on it.
  const update = (event?: Event): void => {
    if (!button) return;
    const root = button.getRootNode() as ShadowRoot | Document;
    const related = event && 'relatedTarget' in event ? (event as FocusEvent).relatedTarget : null;
    const movingWithin = related === button || related === component.input;
    const active = component.element.classList.contains(`${baseClass}--focused`)
      || root.activeElement === button
      || document.activeElement === button
      || movingWithin;
    button.disabled = Boolean(component.input?.disabled ?? initialDisabled);
    button.hidden = button.disabled || Boolean(component.input?.readOnly) || !(active && component.input?.value);
  };

  const clear = (): void => {
    const input = component.input;
    if (!input || input.disabled || input.readOnly) return;
    // Clearing fires the same `input` event typing would; setValue() is silent.
    input.value = "";
    input.dispatchEvent(new (input.ownerDocument.defaultView ?? window).Event("input", { bubbles: true, composed: true }));
    update();
    input.focus();
  };

  const ensure = (): HTMLButtonElement => {
    if (button?.parentNode) return button;
    const element = document.createElement('button');
    element.type = 'button';
    element.className = `${baseClass}__clear-button`;
    // Icon button labels explain the action (m3.material.io text fields,
    // accessibility): "Clear text", not "Cancel".
    element.setAttribute('aria-label', 'Clear text');
    setHTML(element, getIcon('close', CANCEL_ICON));
    // A real pointer press would blur the input first, and the blur hides the
    // button before the click lands. Preventing the default keeps focus (and
    // the active state) where it is; the click still fires.
    element.addEventListener('pointerdown', (event) => event.preventDefault());
    element.addEventListener('click', clear);
    element.addEventListener('focus', update);
    element.addEventListener('blur', update);
    // Before any trailing icon, so an app's own icon keeps the outer slot.
    const field = fieldOf(component);
    const trailing = field.querySelector(`.${baseClass}__trailing-icon`);
    field.insertBefore(element, trailing ?? null);
    component.element.classList.add(`${baseClass}--with-clear-button`);
    button = element;
    update();
    return element;
  };

  const detach = (): void => {
    button?.remove();
    button = null;
    component.element.classList.remove(`${baseClass}--with-clear-button`);
  };

  const input = component.input;
  if (input) {
    input.addEventListener('focus', update);
    input.addEventListener('blur', update);
    input.addEventListener('input', update);
  }

  const cleanup = (): void => {
    clearButtonUpdates.delete(component);
    detach();
    if (input) {
      input.removeEventListener('focus', update);
      input.removeEventListener('blur', update);
      input.removeEventListener('input', update);
    }
  };

  // setValue() is silent (no input event), so the button's visibility follows
  // it through the wrapped setter, the same way the counter wraps it.
  const innerSetValue = component.setValue;
  const wrappedSetValue = innerSetValue
    ? function (this: unknown, value: string) {
        const result = innerSetValue.call(this, value);
        update();
        return result;
      }
    : undefined;

  ensure();
  clearButtonUpdates.set(component, update);

  if ('lifecycle' in component && component.lifecycle?.destroy) {
    const originalDestroy = component.lifecycle.destroy as () => void;
    component.lifecycle.destroy = () => {
      cleanup();
      originalDestroy.call(component.lifecycle);
    };
  } else if (typeof component.destroy === 'function') {
    const originalDestroy = component.destroy;
    component.destroy = function (this: unknown) {
      cleanup();
      return originalDestroy.call(this);
    };
  }

  // Define on the same object, not a spread: the API step defines accessors
  // (leadingIcon, trailingIcon, …) that a spread would flatten into stale
  // snapshots. This feature runs after the pipe, so mutating keeps them live.
  const target = component as C & ClearButtonFeature;
  Object.defineProperty(target, 'clearButton', {
    get: () => button,
    configurable: true,
    enumerable: true,
  });
  if (wrappedSetValue) {
    Object.defineProperty(target, 'setValue', {
      value: wrappedSetValue,
      writable: true,
      configurable: true,
      enumerable: true,
    });
  }
  target.setClearButton = function (this: C & ClearButtonFeature, enabled: boolean) {
    if (enabled) ensure();
    else detach();
    return this;
  };
  return target;
};

export const withClearButton = <T extends ClearButtonConfig & object>(config: T) =>
  <C extends InputElementComponent>(component: C): C & ClearButtonFeature => {
    const PREFIX = config.prefix || DEFAULT_PREFIX;
    const NAME = config.componentName || 'text-field';
    const initialDisabled = Boolean(config.disabled);

    if (config.clearButton) {
      return attachClearButton(component, PREFIX, NAME, initialDisabled);
    }

    // Idle text fields without clearButton pay zero listeners and zero wrapped
    // setters; the feature attaches lazily on the first setClearButton(true).
    const target = component as C & ClearButtonFeature;
    target.clearButton = null;
    target.setClearButton = function (this: C & ClearButtonFeature, enabled: boolean) {
      if (!enabled) return this;
      return attachClearButton(this, PREFIX, NAME, initialDisabled);
    };
    return target;
  };
