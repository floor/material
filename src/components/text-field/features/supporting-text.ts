// src/components/text-field/features/supporting-text.ts

import {
  BaseComponent,
  ElementComponent,
} from "../../../core/compose/component";

/**
 * Extended element component with lifecycle
 */
interface LifecycleElementComponent extends ElementComponent {
  input?: HTMLInputElement | HTMLTextAreaElement;
  lifecycle?: {
    destroy: () => void;
  };
}

import { addIdRef, ensureSupportingRow, releaseSupportingRow, removeIdRef } from "./field";
import { PREFIX as DEFAULT_PREFIX } from "../../../core/config";

/**
 * Configuration for supporting text feature
 */
export interface SupportingTextConfig {
  /**
   * Supporting text content
   */
  supportingText?: string;

  /**
   * Whether supporting text indicates an error
   */
  error?: boolean;

  /**
   * CSS class prefix
   */
  prefix?: string;

  /**
   * Component name
   */
  componentName?: string;
}

/**
 * Component with supporting text capabilities
 */
export interface SupportingTextComponent extends BaseComponent {
  /**
   * Reads the current helper owned by this feature.
   */
  getSupportingTextElement: () => HTMLElement | null;

  /**
   * Sets supporting text content
   * @param text - Text content
   * @param isError - Whether text represents an error
   * @returns Component instance for chaining
   */
  setSupportingText: (
    text: string,
    isError?: boolean
  ) => SupportingTextComponent;

  /**
   * Removes supporting text
   * @returns Component instance for chaining
   */
  removeSupportingText: () => SupportingTextComponent;
}

const createSupportingElement = (prefix: string, name: string, id: string): HTMLElement => {
  const element = document.createElement("div");
  element.className = `${prefix}-${name}__helper`;
  element.id = id;
  element.setAttribute("aria-live", "polite");
  return element;
};

const updateSupportingElement = (
  element: HTMLElement, prefix: string, name: string, text: string, isError: boolean,
): void => {
  element.textContent = text;
  // The field's error state belongs to withError.
  element.classList.toggle(`${prefix}-${name}__helper--error`, isError);
  if (isError) element.setAttribute("role", "alert");
  else element.removeAttribute("role");
};

/**
 * Adds supporting text to a text field component
 * @param config - Configuration with supporting text settings
 * @returns Function that enhances a component with supporting text
 */
export const withSupportingText =
  // `& object` lets a component config that shares no key with SupportingTextConfig through.
  <T extends SupportingTextConfig & object>(config: T) =>
  <C extends LifecycleElementComponent>(
    component: C
  ): C & SupportingTextComponent => {
    const PREFIX = config.prefix || DEFAULT_PREFIX;
    const COMPONENT = config.componentName || "text-field";
    let supportingElement: HTMLElement | null = null;
    let rowRoot: HTMLElement | undefined;
    let rowClass = "";
    // Reserve the draw in construction order and format the stable ID on first use.
    let supportingId: number | string = Math.random();

    // The element is a polite live region, so an error is read when it appears,
    // not only when the input is next focused. A region announces
    // changes to its text, so the element stays and its text changes in place.
    // One inserted already holding its text is often not announced, so when an
    // update at run time creates it, the text is written again on the next
    // frame: the same text, a new text node, which the region announces. The
    // text itself is there at once, as before. Created from the config, nothing
    // is announced at load, and construction schedules nothing.
    let pendingFrame = 0;
    const show = (text: string, isError: boolean, announce: boolean): void => {
      if (supportingElement) {
        updateSupportingElement(supportingElement, PREFIX, COMPONENT, text, isError);
        return;
      }
      if (typeof supportingId === "number") {
        supportingId = `${PREFIX}-${COMPONENT}-supporting-${supportingId.toString(36).slice(2, 9)}`;
      }
      const element = createSupportingElement(PREFIX, COMPONENT, supportingId);
      supportingElement = element;
      updateSupportingElement(element, PREFIX, COMPONENT, text, isError);
      if (!rowRoot) {
        rowRoot = component.element;
        rowClass = `${PREFIX}-${COMPONENT}__supporting`;
      }
      ensureSupportingRow(rowRoot, rowClass).prepend(element);
      if (component.input) addIdRef(component.input, "aria-describedby", supportingId);
      if (announce) {
        pendingFrame = requestAnimationFrame(() => {
          pendingFrame = 0;
          element.replaceChildren(document.createTextNode(element.textContent ?? ""));
        });
      }
    };

    const detach = (): void => {
      if (pendingFrame) cancelAnimationFrame(pendingFrame);
      pendingFrame = 0;
      if (!supportingElement) return;
      supportingElement.remove();
      supportingElement = null;
      if (rowRoot) releaseSupportingRow(rowRoot, rowClass);
      // Remove the token we added even if the helper's DOM ID has changed.
      if (component.input && typeof supportingId === "string") {
        removeIdRef(component.input, "aria-describedby", supportingId);
      }
    };

    if (config.supportingText) {
      show(config.supportingText, Boolean(config.error), false);
    }

    // Add lifecycle integration if available
    if ("lifecycle" in component && component.lifecycle?.destroy) {
      const originalDestroy = component.lifecycle.destroy as Function;
      component.lifecycle.destroy = () => {
        detach();
        originalDestroy.call(component.lifecycle);
      };
    }

    return {
      ...component,
      // The method keeps reading the current helper after the stage is spread.
      getSupportingTextElement(): HTMLElement | null {
        return supportingElement;
      },

      setSupportingText(text: string, isError = false) {
        if (text) show(text, isError, true);
        else detach();
        return this;
      },

      removeSupportingText() {
        detach();
        return this;
      },
    };
  };
