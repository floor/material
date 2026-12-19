// src/components/switch/features.ts
import { BaseComponent, ElementComponent } from "../../core/compose/component";
import { addIdRef, removeIdRef } from "../../core/dom/attributes";
import { withTrack as withTrackCore, type TrackComponent } from "../../core/compose/features/track";
import type { SupportingTextView, SwitchConfig } from "./types";
import { PREFIX as DEFAULT_PREFIX } from "../../core/config";

/** Container/content wrapper skeletons per document and class prefix. */
const structureTemplates = new WeakMap<Document, Map<string, HTMLElement>>();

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

  [key: string]: unknown;
}

/**
 * Component with supporting text capabilities
 */
export interface SupportingTextComponent extends BaseComponent {
  /**
   * Supporting text element
   */
  supportingTextElement: HTMLElement | null;

  /**
   * Sets supporting text content
   * @param text - Text content
   * @param isError - Whether text represents an error
   * @returns Component instance for chaining
   */
  setSupportingText: (
    text: string,
    isError?: boolean,
    view?: SupportingTextView
  ) => SupportingTextComponent;

  /**
   * Removes supporting text
   * @returns Component instance for chaining
   */
  removeSupportingText: (view?: SupportingTextView) => SupportingTextComponent;

  /** Puts the switch in or out of the error state */
  setError: (error: boolean) => SupportingTextComponent;

  /** Whether the switch is in the error state */
  isError: () => boolean;
}

/**
 * Helper to ensure the switch has the proper container/content structure
 * @param component - The component to enhance
 * @param prefix - CSS class prefix
 * @param componentName - Component name
 * @returns The container and content elements
 */
const ensureSwitchStructure = (
  component: ElementComponent,
  prefix: string,
  componentName: string
): { container: HTMLElement; contentWrapper: HTMLElement } => {
  const PREFIX = prefix || DEFAULT_PREFIX;
  const COMPONENT = componentName || "switch";

  // Create or find container
  const existingContainer = component.element.querySelector<HTMLElement>(
    `.${PREFIX}-${COMPONENT}__container`
  );
  if (!existingContainer) {
    let templates = structureTemplates.get(document);
    if (!templates) {
      templates = new Map();
      structureTemplates.set(document, templates);
    }
    const templateKey = `${PREFIX}-${COMPONENT}`;
    let template = templates.get(templateKey);
    if (!template) {
      template = document.createElement("div");
      template.className = `${PREFIX}-${COMPONENT}__container`;
      const templateContent = document.createElement("div");
      templateContent.className = `${PREFIX}-${COMPONENT}__content`;
      template.appendChild(templateContent);
      templates.set(templateKey, template);
    }
    const container = template.cloneNode(true) as HTMLElement;

    // Find input and track to move them to container; the features before this
    // one already hold them, so the selectors are only a fallback for custom
    // components.
    const input = (component as { input?: HTMLElement }).input
      ?? component.element.querySelector(`.${PREFIX}-${COMPONENT}__input`);
    const track = (component as { track?: HTMLElement }).track
      ?? component.element.querySelector(`.${PREFIX}-${COMPONENT}__track`);

    // Create content wrapper
    const contentWrapper = container.firstChild as HTMLElement;

    // Find label and move to content
    const label = component.element.querySelector(
      `.${PREFIX}-${COMPONENT}__label`
    );
    if (label) {
      contentWrapper.appendChild(label);
    }

    // Add other elements to container
    if (input) container.appendChild(input);
    if (track) container.appendChild(track);

    // Add container to component
    component.element.appendChild(container);

    return { container, contentWrapper };
  }

  // Container exists, find or create content wrapper
  let contentWrapper = component.element.querySelector<HTMLElement>(
    `.${PREFIX}-${COMPONENT}__content`
  );
  if (!contentWrapper) {
    contentWrapper = document.createElement("div");
    contentWrapper.className = `${PREFIX}-${COMPONENT}__content`;

    // Find label to move to content
    const label = component.element.querySelector(
      `.${PREFIX}-${COMPONENT}__label`
    );
    if (label) {
      contentWrapper.appendChild(label);
    }

    // Insert content wrapper at beginning of container
    existingContainer.insertBefore(contentWrapper, existingContainer.firstChild);
  }

  return { container: existingContainer, contentWrapper };
};

/**
 * Creates and manages supporting text for a component
 * @param config - Configuration object with supporting text settings
 * @returns Function that enhances a component with supporting text functionality
 */
export const withSupportingText =
  <T extends SupportingTextConfig>(config: T) =>
  <C extends ElementComponent>(component: C): C & SupportingTextComponent => {
    const PREFIX = config.prefix || DEFAULT_PREFIX;
    const COMPONENT = config.componentName || "switch";

    // Ensure we have the proper container/content structure
    const { contentWrapper } = ensureSwitchStructure(
      component,
      PREFIX,
      COMPONENT
    );

    const input = (component as { input?: HTMLElement }).input;
    // The error state shows on the track and reaches assistive tech through
    // aria-invalid, with or without supporting text; `error` alone was ignored.
    // The supporting text describes the input.
    // The error state has one owner, setError, as the text field's
    // error state does: replacing or removing the supporting text used to end it.
    let errorState = !!config.error;
    let helperElement: HTMLElement | null = null;
    const setError = (isError: boolean): void => {
      errorState = isError;
      component.element.classList.toggle(`${PREFIX}-${COMPONENT}--error`, isError);
      // A helper on screen takes the error colour with the switch
      helperElement?.classList.toggle(`${PREFIX}-${COMPONENT}__helper--error`, isError);
      if (isError) input?.setAttribute("aria-invalid", "true");
      else input?.removeAttribute("aria-invalid");
    };
    let describedId: string | null = null;
    const describe = (element: HTMLElement | null): void => {
      if (!input) return;
      if (describedId && describedId !== element?.id) {
        removeIdRef(input, "aria-describedby", describedId);
        describedId = null;
      }
      if (!element) return;
      if (!element.id) element.id = `${PREFIX}-${COMPONENT}-helper-${Math.random().toString(36).slice(2, 9)}`;
      describedId = element.id;
      addIdRef(input, "aria-describedby", describedId);
    };

    // Create supporting text element if needed
    let supportingElement: HTMLElement | null = null;
    if (config.supportingText) {
      supportingElement = document.createElement("div");
      supportingElement.className = `${PREFIX}-${COMPONENT}__helper`;
      supportingElement.textContent = config.supportingText;

      if (config.error) {
        supportingElement.classList.add(`${PREFIX}-${COMPONENT}__helper--error`);
      }

      // Add supporting text to the content wrapper
      contentWrapper.appendChild(supportingElement);
      helperElement = supportingElement;
      describe(supportingElement);
    }
    setError(!!config.error);

    // Add lifecycle integration if available
    if (
      "lifecycle" in component &&
      component.lifecycle &&
      typeof component.lifecycle === "object" &&
      "destroy" in component.lifecycle &&
      supportingElement
    ) {
      const originalDestroy = component.lifecycle.destroy as Function;
      component.lifecycle.destroy = () => {
        if (supportingElement) {
          supportingElement.remove();
          helperElement = null;
        }
        originalDestroy.call(component.lifecycle);
      };
    }

    return {
      ...component,
      supportingTextElement: supportingElement,

      setSupportingText(
        this: SupportingTextComponent,
        text: string,
        isError = false,
        view: SupportingTextView = this
      ) {
        const { contentWrapper } = ensureSwitchStructure(
          component,
          PREFIX,
          COMPONENT
        );
        let supportingElement = this.supportingTextElement;

        if (!supportingElement) {
          // Create if it doesn't exist
          supportingElement = document.createElement("div");
          supportingElement.className = `${PREFIX}-${COMPONENT}__helper`;
          contentWrapper.appendChild(supportingElement);
          view.supportingTextElement = this.supportingTextElement = supportingElement;
          describe(supportingElement);
        }
        helperElement = supportingElement;

        supportingElement.textContent = text;

        // The text's own colour; the switch's error state is setError's
        supportingElement.classList.toggle(
          `${PREFIX}-${COMPONENT}__helper--error`,
          isError
        );

        return this;
      },

      removeSupportingText(this: SupportingTextComponent, view: SupportingTextView = this) {
        if (
          this.supportingTextElement &&
          this.supportingTextElement.parentNode
        ) {
          this.supportingTextElement.remove();
          view.supportingTextElement = this.supportingTextElement = null;
          helperElement = null;
          describe(null);
        }
        return this;
      },

      setError(error: boolean) {
        setError(error);
        return this;
      },

      isError: () => errorState,
    };
  };

/**
 * Wrapper for the core withTrack function that works with SwitchConfig
 *
 * @param config - Switch configuration
 * @returns Function that enhances a component with track and thumb elements
 */
export const withTrack =
  (config: SwitchConfig) =>
  <C extends ElementComponent>(component: C): C & TrackComponent => {
    // Ensure prefix and componentName are set
    const trackConfig = {
      ...config,
      prefix: config.prefix || DEFAULT_PREFIX,
      componentName: config.componentName || "switch",
    };

    return withTrackCore(trackConfig)(component);
  };
