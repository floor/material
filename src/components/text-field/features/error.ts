import { PREFIX as DEFAULT_PREFIX } from "../../../core/config";
import {
  BaseComponent,
  ElementComponent,
} from "../../../core/compose/component";

/**
 * Configuration for error feature
 */
export interface ErrorConfig {
  /**
   * Initial error state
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
 * Component with supporting text capabilities (if available)
 */
interface ComponentWithSupportingText extends ElementComponent {
  input?: HTMLInputElement | HTMLTextAreaElement;
  lifecycle?: {
    destroy: () => void;
  };
  setSupportingText?: (text: string, isError?: boolean) => void;
  removeSupportingText?: () => void;
  getSupportingTextElement?: () => HTMLElement | null;
}

/**
 * Component with error state capabilities
 */
export interface ErrorComponent extends BaseComponent {
  /**
   * Current error state
   */
  errorState: boolean;

  /**
   * Sets error state
   * @param error - Whether to show error state
   * @param message - Optional error message to display
   * @returns Component instance for chaining
   */
  setError: (error: boolean, message?: string) => ErrorComponent;

  /**
   * Gets current error state
   * @returns Whether component is in error state
   */
  isError: () => boolean;
}

/**
 * Adds error state management to a component
 * @param config - Configuration with error settings
 * @returns Function that enhances a component with error state
 */
export const withError =
  // `& object` lets a component config that shares no key with ErrorConfig through.
  <T extends ErrorConfig & object>(config: T) =>
  <C extends ComponentWithSupportingText>(component: C): C & ErrorComponent => {
    const PREFIX = config.prefix || DEFAULT_PREFIX;
    const COMPONENT = config.componentName || "text-field";

    // Track error state
    let errorState = config.error || false;
    // The supporting text an error message displaced, so ending the error can put
    // it back. Without this, setError(false) re-applied whatever was showing --
    // the error message itself -- as ordinary helper text.
    let displacedText: string | null = null;

    // The error class is only seen; aria-invalid is what a screen reader
    // announces with the field, together with the message it describes
    const markInvalid = (invalid: boolean): void => {
      if (!component.input) return;
      if (invalid) component.input.setAttribute("aria-invalid", "true");
      else component.input.removeAttribute("aria-invalid");
    };

    // Apply initial error state if configured
    if (errorState) {
      component.element.classList.add(`${PREFIX}-${COMPONENT}--error`);
    }
    markInvalid(errorState);

    const applyError = (error: boolean, message?: string): void => {
      errorState = error;

      // Toggle error class on the component
      component.element.classList.toggle(
        `${PREFIX}-${COMPONENT}--error`,
        error
      );
      markInvalid(error);

      // If message is provided and component has supporting text capability
      if (message !== undefined && component.setSupportingText) {
        if (message) {
          if (error && displacedText === null) {
            displacedText = component.getSupportingTextElement?.()?.textContent ?? "";
          }
          component.setSupportingText(message, error);
        } else if (!error) {
          // Clear supporting text if removing error with empty message
          component.setSupportingText("", false);
          displacedText = null;
        }
      } else if (!error && displacedText !== null && component.setSupportingText) {
        // Ending an error that replaced the helper text: restore what was there.
        if (displacedText) component.setSupportingText(displacedText, false);
        else component.removeSupportingText?.();
        displacedText = null;
      } else if (component.setSupportingText) {
        // If no message but component has existing supporting text, update its error state
        const currentText = component.getSupportingTextElement?.()?.textContent;
        if (currentText) {
          component.setSupportingText(currentText, error);
        }
      }
    };

    // A blocked native form submission fires `invalid` on the input; reflect it
    // with the error class and aria-invalid until a valid submit or reset clears it.
    let validationError = false;
    let watchedForm: HTMLFormElement | null = null;
    const onFormClear = (): void => {
      if (!validationError) return;
      validationError = false;
      detachForm();
      applyError(false);
    };
    const detachForm = (): void => {
      watchedForm?.removeEventListener("submit", onFormClear);
      watchedForm?.removeEventListener("reset", onFormClear);
      watchedForm = null;
    };
    const onInvalid = (): void => {
      if (errorState) return;
      validationError = true;
      applyError(true);
      const form = component.input?.form ?? null;
      if (form !== watchedForm) {
        detachForm();
        watchedForm = form;
        form?.addEventListener("submit", onFormClear);
        form?.addEventListener("reset", onFormClear);
      }
    };
    component.input?.addEventListener("invalid", onInvalid);
    if (component.lifecycle?.destroy) {
      const originalDestroy = component.lifecycle.destroy;
      component.lifecycle.destroy = () => {
        component.input?.removeEventListener("invalid", onInvalid);
        detachForm();
        originalDestroy.call(component.lifecycle);
      };
    }

    return {
      ...component,
      errorState,

      setError(error: boolean, message?: string) {
        validationError = false;
        detachForm();
        applyError(error, message);
        return this;
      },

      isError() {
        return errorState;
      },
    };
  };
