import type { ButtonComponent, ButtonEvents } from "./types";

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
  progressView?: Pick<ButtonComponent, "progress">;
  showProgress?: () => Promise<ComponentWithElements>;
  hideProgress?: () => Promise<ComponentWithElements>;
  setProgress?: (value: number) => Promise<ComponentWithElements>;
  setIndeterminate?: (indeterminate: boolean) => Promise<ComponentWithElements>;
  setLoading?: (loading: boolean, text?: string) => Promise<ComponentWithElements>;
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
    progress: undefined,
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
      if (label) element.setAttribute("aria-label", label);
      else element.removeAttribute("aria-label");
      return buttonComponent;
    },
    destroy() {
      lifecycle.destroy();
    },
  };

  // withProgress installs all five async methods or none. The public ten names
  // stay, in this order. Each Sync wrapper calls the same method and does not
  // wait, which is what the ten wrappers did one by one.
  if (component.showProgress) {
    component.progressView = buttonComponent;
    const installed = buttonComponent as unknown as Record<
      string,
      (...args: unknown[]) => ButtonComponent | Promise<ButtonComponent>
    >;
    const bind = (
      name: "showProgress" | "hideProgress" | "setProgress" | "setIndeterminate" | "setLoading",
      sync: "showProgressSync" | "hideProgressSync" | "setProgressSync" | "setIndeterminateSync" | "setLoadingSync",
    ): void => {
      const run = (...args: unknown[]) =>
        (component[name] as (...inner: unknown[]) => Promise<ComponentWithElements>).apply(component, args);
      installed[name] = async (...args: unknown[]) => {
        await run(...args);
        return buttonComponent;
      };
      installed[sync] = (...args: unknown[]) => {
        void run(...args);
        return buttonComponent;
      };
    };
    bind("showProgress", "showProgressSync");
    bind("hideProgress", "hideProgressSync");
    bind("setProgress", "setProgressSync");
    bind("setIndeterminate", "setIndeterminateSync");
    bind("setLoading", "setLoadingSync");
  }

  return buttonComponent;
};
