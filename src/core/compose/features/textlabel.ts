// src/core/compose/features/textlabel.ts

import { BaseComponent, ElementComponent } from "../component";
import { isServerDocument } from "../../dom/server-document";

/** Label skeletons per document and class/position key, cloned per instance. */
const labelTemplates = new WeakMap<Document, Map<string, HTMLLabelElement>>();

/**
 * Configuration for text label feature
 */
export interface TextLabelConfig {
  /**
   * Label text
   */
  /**
   * The label: text, or a node placed inside the label element (the
   * web components pass a `<slot>` so the page's content is the label).
   */
  label?: string | Node;

  /**
   * Label position ('start' or 'end')
   */
  labelPosition?: "start" | "end";

  /**
   * CSS class prefix
   */
  prefix?: string;

  /**
   * Component name for class generation
   */
  componentName?: string;
}

/**
 * Label manager interface
 */
export interface LabelManager {
  /**
   * Sets the label text
   * @param text - Text to set
   * @returns LabelManager instance for chaining
   */
  setText: (text: string) => LabelManager;

  /**
   * Gets the current label text
   * @returns Current text
   */
  getText: () => string;

  /**
   * Gets the label element
   * @returns Label element
   */
  getElement: () => HTMLElement;
}

/**
 * Component with label capabilities
 */
export interface LabelComponent extends BaseComponent {
  label: LabelManager;
}

/**
 * Adds a text label to a component
 *
 * @param config - Configuration object containing label information
 * @returns Function that enhances a component with a label
 */
export const withTextLabel =
  // `& object` lets a component config that shares no key with TextLabelConfig through.
  <T extends TextLabelConfig & object>(config: T = {} as T) =>
  <C extends ElementComponent>(component: C): C & LabelComponent => {
    if (!config.label && component.componentName !== "checkbox" && component.componentName !== "switch") {
      return component as C & LabelComponent;
    }

    let labelElement: HTMLLabelElement | null = null;
    let sizerElement: HTMLElement | null = null;
    let placed = false;
    const position = config.labelPosition || "start";
    const createLabel = (): HTMLLabelElement => {
      if (labelElement) return labelElement;
      if (isServerDocument(document)) {
        labelElement = document.createElement("label");
        labelElement.className = `${config.prefix}-${config.componentName}__label ${config.prefix}-${config.componentName}__label--${position}`;
      } else {
        let templates = labelTemplates.get(document);
        if (!templates) {
          templates = new Map();
          labelTemplates.set(document, templates);
        }
        const key = `${config.prefix}\u0000${config.componentName}\u0000${position}`;
        let template = templates.get(key);
        if (!template) {
          template = document.createElement("label");
          template.className = `${config.prefix}-${config.componentName}__label ${config.prefix}-${config.componentName}__label--${position}`;
          templates.set(key, template);
        }
        labelElement = template.cloneNode(false) as HTMLLabelElement;
      }
      // the label names the input: without the link a screen reader has no
      // name for the field and a click on the label focuses nothing
      const input = (component as { input?: HTMLElement }).input;
      if (input instanceof HTMLElement) {
        if (!input.id) input.id = `${config.prefix}-${config.componentName}-${Math.random().toString(36).slice(2, 9)}`;
        labelElement.htmlFor = input.id;
      }
      return labelElement;
    };

    const insertLabel = (content: string | Node): HTMLLabelElement => {
      const el = createLabel();
      if (placed) return el;
      placed = true;
      const input = (component as { input?: HTMLElement }).input;
      if (input instanceof HTMLElement && input.getAttribute("aria-label") === content) {
        // An aria-label copied from the same text would outrank the label and
        // go stale when the label changes; a different one was chosen, so it stays
        input.removeAttribute("aria-label");
      }

      // Into the component's content/field wrapper where it has one (switch
      // with supporting text, or text field's container), else the root.
      // Match the literal class token so prefixes containing CSS syntax
      // characters (e.g. colons) never throw in querySelector.
      const contentHost = component.element.getElementsByClassName(
        `${config.prefix}-${config.componentName}__content`,
      )[0] as HTMLElement | undefined;
      const host = contentHost ?? (component as { field?: HTMLElement }).field ?? component.element;
      if (position === "start" || contentHost) {
        // Insert label as the first child
        if (host.firstChild) host.insertBefore(el, host.firstChild);
        else host.appendChild(el);
      } else {
        // Insert label at the end (default behavior)
        host.appendChild(el);
      }
      // The floated label's inset reads this copy's width. Text fields only:
      // checkbox, switch and slider labels do not scale.
      if (config.componentName === "text-field" && !sizerElement) {
        sizerElement = document.createElement("span");
        sizerElement.className = `${config.prefix}-${config.componentName}__sizer`;
        sizerElement.setAttribute("aria-hidden", "true");
        host.insertBefore(sizerElement, el);
      }

      if (position && component.componentName !== "slider") {
        component.element.classList.add(
          `${config.prefix}-${config.componentName}--label-${position}`
        );
      }
      return el;
    };

    const setContent = (content: string | Node): void => {
      if (!placed && !content) return;
      const el = insertLabel(content);
      if (typeof content === "string") el.textContent = content;
      else el.replaceChildren(content);
      if (sizerElement) sizerElement.textContent = el.textContent ?? "";
    };

    if (config.label) setContent(config.label);

    const label: LabelManager = {
      setText(text: string) {
        setContent(text);
        return this;
      },
      getText() {
        return labelElement?.textContent || "";
      },
      getElement() {
        return createLabel();
      },
    };

    return {
      ...component,
      label,
    };
  };
