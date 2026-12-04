import type { ButtonComponent, ButtonEvents } from "./types";
import type { ProgressComponent } from "../progress/types";

interface ComponentWithElements {
  element: HTMLElement;
  text: {
    setText: (content: string) => void;
    getText: () => string;
    getElement: () => HTMLElement | null;
  };
  icon: {
    setIcon: (html: string) => void;
    removeIcon: () => void;
    getIcon: () => string;
    getElement: () => HTMLElement | null;
  };
  disabled: ButtonComponent["disabled"];
  lifecycle: ButtonComponent["lifecycle"];
  getClass: (name: string) => string;
  on: <K extends keyof ButtonEvents>(event: K, handler: ButtonEvents[K]) => unknown;
  off: <K extends keyof ButtonEvents>(event: K, handler: ButtonEvents[K]) => unknown;
  addClass: (...classes: string[]) => unknown;
  toggle?: {
    setSelected: (selected: boolean) => void;
    isSelected: () => boolean;
  };
  progress?: ProgressComponent;
  showProgress?: () => Promise<ComponentWithElements>;
  showProgressSync?: () => ComponentWithElements;
  hideProgress?: () => Promise<ComponentWithElements>;
  hideProgressSync?: () => ComponentWithElements;
  setProgress?: (value: number) => Promise<ComponentWithElements>;
  setProgressSync?: (value: number) => ComponentWithElements;
  setIndeterminate?: (indeterminate: boolean) => Promise<ComponentWithElements>;
  setIndeterminateSync?: (indeterminate: boolean) => ComponentWithElements;
  setLoading?: (loading: boolean, text?: string) => Promise<ComponentWithElements>;
  setLoadingSync?: (loading: boolean, text?: string) => ComponentWithElements;
}

const VARIANTS = ["filled", "tonal", "outlined", "elevated", "text"];
const SIZES = ["xs", "s", "m", "l", "xl"];
const SHAPES = ["round", "square"];

/** Exposes the button API in its established key order. */
export const withAPI = (component: ComponentWithElements): ButtonComponent => {
  const element = component.element as HTMLButtonElement;
  const { classList } = element;
  const buttonClass = component.getClass("button");
  const disabled = {
    enable: () => component.disabled.enable(),
    disable: () => component.disabled.disable(),
    isDisabled: () => component.disabled.isDisabled(),
  };
  const lifecycle = { destroy: () => component.lifecycle.destroy() };

  const syncIconModifier = (): void => {
    const hasTextIcon = buttonComponent.hasIcon() && component.text.getElement();
    classList[hasTextIcon ? "add" : "remove"](`${buttonClass}--icon`);
  };

  const updateText = (content: string): void => {
    component.text.setText(content);
    syncIconModifier();
  };

  const setModifier = (values: string[], value: string): ButtonComponent => {
    for (const previous of values) classList.remove(`${buttonClass}--${previous}`);
    classList.add(`${buttonClass}--${value}`);
    return buttonComponent;
  };

  const getModifier = (values: string[], fallback: string): string =>
    values.find(value => classList.contains(`${buttonClass}--${value}`)) || fallback;

  const getText = () => component.text.getText();

  // These two public objects have their own fluent return identities.
  const text = {
    setText: (content: string) => {
      updateText(content);
      return text;
    },
    getText,
    getElement: () => component.text.getElement(),
  };
  const icon = {
    setIcon: (html: string) => {
      buttonComponent.setIcon(html);
      return icon;
    },
    getIcon: () => component.icon.getIcon(),
    getElement: () => component.icon.getElement(),
  };

  const buttonComponent: ButtonComponent = {
    element,
    text,
    icon,
    disabled,
    lifecycle,
    getClass: component.getClass,
    get progress() { return component.progress; },
    on: <K extends keyof ButtonEvents>(event: K, handler: ButtonEvents[K]) => {
      component.on(event, handler);
      return buttonComponent;
    },
    off: <K extends keyof ButtonEvents>(event: K, handler: ButtonEvents[K]) => {
      component.off(event, handler);
      return buttonComponent;
    },
    addClass: (...classes: string[]) => {
      component.addClass(...classes);
      return buttonComponent;
    },
    getValue: () => element.value,
    setValue(value: string) {
      element.value = value;
      return buttonComponent;
    },
    enable() {
      disabled.enable();
      return buttonComponent;
    },
    isDisabled() {
      return disabled.isDisabled();
    },
    disable() {
      disabled.disable();
      return buttonComponent;
    },
    setText(content: string) {
      updateText(content);
      return buttonComponent;
    },
    getText() {
      return getText();
    },
    hasIcon() {
      const iconElement = component.icon.getElement();
      return !!(iconElement?.innerHTML.trim() && iconElement.parentNode);
    },
    setIcon(html: string) {
      if (html) component.icon.setIcon(html);
      else component.icon.removeIcon();
      syncIconModifier();
      return buttonComponent;
    },
    getIcon() {
      return buttonComponent.hasIcon() ? component.icon.getIcon() : "";
    },
    setVariant(variant: string) {
      return setModifier(VARIANTS, variant);
    },
    getVariant() {
      return getModifier(VARIANTS, "filled");
    },
    getSize() {
      return getModifier(SIZES, "s");
    },
    setSize(size: string) {
      return setModifier(SIZES, size);
    },
    getShape() {
      return getModifier(SHAPES, "round");
    },
    setShape(shape: string) {
      return setModifier(SHAPES, shape);
    },
    setActive(active: boolean) {
      classList[active ? "add" : "remove"](`${buttonClass}--active`);
      return buttonComponent;
    },
    setSelected(selected: boolean) {
      component.toggle?.setSelected(selected);
      return buttonComponent;
    },
    isSelected: () => component.toggle?.isSelected() ?? false,
    setAriaLabel(label: string) {
      element.setAttribute("aria-label", label);
      return buttonComponent;
    },
    destroy() {
      lifecycle.destroy();
    },
  };

  if (component.showProgress) {
    buttonComponent.showProgress = async () => {
      await component.showProgress!();
      return buttonComponent;
    };
  }

  if (component.showProgressSync) {
    buttonComponent.showProgressSync = () => {
      component.showProgressSync!();
      return buttonComponent;
    };
  }

  if (component.hideProgress) {
    buttonComponent.hideProgress = async () => {
      await component.hideProgress!();
      return buttonComponent;
    };
  }

  if (component.hideProgressSync) {
    buttonComponent.hideProgressSync = () => {
      component.hideProgressSync!();
      return buttonComponent;
    };
  }

  if (component.setProgress) {
    buttonComponent.setProgress = async (value: number) => {
      await component.setProgress!(value);
      return buttonComponent;
    };
  }

  if (component.setProgressSync) {
    buttonComponent.setProgressSync = (value: number) => {
      component.setProgressSync!(value);
      return buttonComponent;
    };
  }

  if (component.setIndeterminate) {
    buttonComponent.setIndeterminate = async (indeterminate: boolean) => {
      await component.setIndeterminate!(indeterminate);
      return buttonComponent;
    };
  }

  if (component.setIndeterminateSync) {
    buttonComponent.setIndeterminateSync = (indeterminate: boolean) => {
      component.setIndeterminateSync!(indeterminate);
      return buttonComponent;
    };
  }

  if (component.setLoading) {
    buttonComponent.setLoading = async (loading: boolean, text?: string) => {
      await component.setLoading!(loading, text);
      return buttonComponent;
    };
  }

  if (component.setLoadingSync) {
    buttonComponent.setLoadingSync = (loading: boolean, text?: string) => {
      component.setLoadingSync!(loading, text);
      return buttonComponent;
    };
  }

  return buttonComponent;
};
