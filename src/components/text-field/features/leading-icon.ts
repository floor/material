// src/components/text-field/features/leading-icon.ts

import { BaseComponent, ElementComponent } from '../../../core/compose/component';
import { setHTML } from '../../../core/dom/html';
import { fieldOf } from './field';
import { PREFIX as DEFAULT_PREFIX } from '../../../core/config';
/**
 * Extended element component with input field
 */
interface InputElementComponent extends ElementComponent {
  input?: HTMLInputElement | HTMLTextAreaElement;
  emit?: (event: string, data?: unknown) => void;
  lifecycle?: {
    destroy: () => void;
  };
}

/** What an interactive leading icon's `leading` event carries */
export interface TextFieldLeadingPayload {
  /** The field's value when the icon was activated */
  value: string;
  /** The click (Enter and Space reach a button as one) */
  event: MouseEvent;
}

/**
 * Configuration for leading icon feature
 */
export interface LeadingIconConfig {
  /**
   * Leading icon HTML content
   */
  leadingIcon?: string;
  /**
   * Mirror `leadingIcon` horizontally in RTL (`.mtrl-icon--directional`).
   * @default false
   */
  leadingIconDirectional?: boolean;

  /**
   * Makes the leading icon a button with this accessible name (open a menu,
   * pick a date, microphone input). M3 draws an interactive leading icon as an
   * icon button, as Compose's leading slot holds an `IconButton`: a 40dp state
   * layer and a 48dp target, and Tab lands on it before the text field. Without
   * a label the icon is decorative.
   */
  leadingIconLabel?: string;

  /** `leading` listener. Registered on the text field at creation, not called from here. */
  onLeadingClick?: (event: TextFieldLeadingPayload) => void;

  /** Whether the field starts disabled; the leading button is disabled with it */
  disabled?: boolean;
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
 * Component with leading icon capabilities
 */
/**
 * What this feature installs.
 *
 * Declared apart from LeadingIconComponent because the enhancer returns
 * `C & LeadingIconFeature`: C already carries the base half, and naming the whole
 * interface made the return `C & Partial<LeadingIconComponent>`, which widened
 * `leadingIcon` to include undefined and put the setters' `this` at odds with
 * the property they assign.
 */
export interface LeadingIconFeature {
  /**
   * Leading icon element
   */
  leadingIcon: HTMLElement | null;

  /**
   * Sets leading icon content
   * @param html - HTML content for the icon
   * @param label - The button's accessible name, making the icon a button; an empty
   *   string makes it decorative again; left out, the icon keeps what it is
   * @returns Component instance for chaining
   */
  setLeadingIcon: (html: string, label?: string) => LeadingIconComponent;

  /**
   * Removes leading icon
   * @returns Component instance for chaining
   */
  removeLeadingIcon: () => LeadingIconComponent;
}

/**
 * Component with leadingicon capabilities
 */
export interface LeadingIconComponent extends BaseComponent, LeadingIconFeature {}

/**
 * Adds leading icon to a text field component
 * @param config - Configuration with leading icon settings
 * @returns Function that enhances a component with leading icon
 */
// `& object` lets a component config that shares no key with LeadingIconConfig through.
export const withLeadingIcon = <T extends LeadingIconConfig & object>(config: T) =>
  <C extends InputElementComponent>(component: C): C & LeadingIconFeature => {
    const PREFIX = config.prefix || DEFAULT_PREFIX;
    const NAME = config.componentName || 'text-field';

    // The slot is created when it is first needed, not only when the option was
    // set at creation.
    let slot: HTMLElement | null = null;
    // The button's accessible name; empty, the icon is decorative
    let label = config.leadingIconLabel ?? '';

    const activate = (event: MouseEvent): void => {
      if (component.input?.disabled) return;
      const detail: TextFieldLeadingPayload = { value: component.input?.value ?? '', event };
      component.emit?.('leading', detail);
    };

    const create = (): HTMLElement => {
      const className = `${PREFIX}-${NAME}__leading-icon`;
      if (!label) {
        const element = document.createElement('span');
        element.className = className;
        // Decorative without a label: hidden from screen readers, and it takes
        // no pointer events, as the slot's rule sets
        element.setAttribute('aria-hidden', 'true');
        return element;
      }
      const button = document.createElement('button');
      button.type = 'button';
      button.className = `${className} ${className}--button`;
      button.setAttribute('aria-label', label);
      button.disabled = Boolean(component.input?.disabled ?? config.disabled);
      button.addEventListener('click', activate);
      return button;
    };

    const inputAnchor = (field: HTMLElement): Node | null => {
      let node: Node | null = component.input ?? null;
      while (node && node.parentNode !== field) node = node.parentNode;
      return node;
    };

    const place = (element: HTMLElement): void => {
      const field = fieldOf(component);
      // An interactive leading icon sits before the input in the DOM, so Tab
      // lands on it first, then the field (M3 text field accessibility). The
      // decorative span takes the slot's usual place at the end.
      const anchor = label ? inputAnchor(field) : null;
      if (anchor) field.insertBefore(element, anchor);
      else field.appendChild(element);
    };

    const ensureSlot = (): HTMLElement => {
      const wanted = label ? 'BUTTON' : 'SPAN';
      if (slot && slot.parentNode && slot.tagName === wanted) {
        if (label) slot.setAttribute('aria-label', label);
        return slot;
      }
      const element = create();
      // A change of kind keeps the icon and the slot's place
      if (slot?.parentNode) {
        element.append(...Array.from(slot.childNodes));
        slot.replaceWith(element);
        const field = fieldOf(component);
        const anchor = label ? inputAnchor(field) : null;
        if (anchor && element.nextSibling !== anchor) {
          field.insertBefore(element, anchor);
        } else if (!label) {
          // A decorative span takes the slot's usual place at the end, where a
          // fresh one would go.
          field.appendChild(element);
        }
      } else {
        place(element);
      }
      component.element.classList.add(`${PREFIX}-${NAME}--with-leading-icon`);
      if (component.input) {
        component.input.classList.add(`${PREFIX}-${NAME}__input--with-leading-icon`);
      }
      slot = element;
      return element;
    };

    const detachSlot = (): void => {
      slot?.remove();
      // Clearing the closure reference is the point: it used to keep pointing
      // at the detached node, so a later `setLeadingIcon()` wrote into an element
      // that was no longer in the document and nothing appeared.
      slot = null;
      component.element.classList.remove(`${PREFIX}-${NAME}--with-leading-icon`);
      if (component.input) {
        component.input.classList.remove(`${PREFIX}-${NAME}__input--with-leading-icon`);
      }
    };

    const directionalClass = component.getClass("icon--directional");
    const write = (element: HTMLElement, value: string): void => {
      if (element.tagName === 'BUTTON' && config.leadingIconDirectional) {
        const glyph = document.createElement('span');
        glyph.className = directionalClass;
        setHTML(glyph, value);
        element.replaceChildren(glyph);
        return;
      }
      setHTML(element, value);
      element.classList.toggle(directionalClass, Boolean(config.leadingIconDirectional));
    };

    if (config.leadingIcon) {
      write(ensureSlot(), config.leadingIcon);
    }

    if ('lifecycle' in component && component.lifecycle?.destroy) {
      const originalDestroy = component.lifecycle.destroy as () => void;
      component.lifecycle.destroy = () => {
        slot?.remove();
        slot = null;
        originalDestroy.call(component.lifecycle);
      };
    }

    return {
      ...component,
      // A plain property, not an accessor, for the reason the trailing icon
      // documents: the pipe spreads each feature's return, and a spread
      // flattens a getter. The setters keep this in step through `this`.
      leadingIcon: slot,

      setLeadingIcon(html: string, nextLabel?: string) {
        if (nextLabel !== undefined) label = nextLabel;
        this.leadingIcon = ensureSlot();
        write(this.leadingIcon, html);
        return this;
      },

      removeLeadingIcon() {
        if (slot) {
          detachSlot();
          this.leadingIcon = null;
        }
        return this;
      }
    };
  };
