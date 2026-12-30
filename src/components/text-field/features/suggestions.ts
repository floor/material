import { isImeComposing } from "../../../core/dom/ime";
import type { TextFieldComponent, TextFieldConfig } from "../types";

type Options = Pick<TextFieldConfig, "suggestions" | "filter">;
const bindings = new WeakMap<TextFieldComponent, () => void>();

/** The common path for initial configuration and replacement through the element. */
export function bindSuggestions(field: TextFieldComponent, { suggestions, filter }: Options) {
  const { input } = field;
  bindings.get(field)?.();
  if (!suggestions || input.localName !== "input" || !/^(text|search|email|url|tel)$/.test(input.type)) return;

  const control = input as HTMLInputElement;
  const { destroy } = field;
  let dispose: (() => void) | undefined;
  let loading = false;
  let direction: -1 | 0 | 1 = 0;
  let closed = false;
  const load = async () => {
    if (loading || control.disabled || control.readOnly) return;
    loading = true;
    closed = false;
    try {
      const { attach } = await import("./suggestion-menu");
      if (bindings.get(field) !== remove) return;
      unlisten();
      dispose = attach(field, control, suggestions, filter, closed, direction);
    } catch (error) {
      loading = false;
      console.error("Could not load text field suggestions", error);
    }
  };
  const key = (event: KeyboardEvent) => {
    if (event.key === "Escape" || event.key === "Tab") closed = true;
    if (isImeComposing(event) || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey ||
        control.disabled || control.readOnly) return;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      direction = event.key === "ArrowDown" ? 1 : -1;
      void load();
    }
  };
  const unlisten = () => {
    control.removeEventListener("focus", load);
    control.removeEventListener("input", load);
    control.removeEventListener("keydown", key);
  };
  const remove = () => {
    bindings.delete(field);
    unlisten();
    dispose?.();
    for (const attr of ["role", "aria-autocomplete", "aria-expanded"]) control.removeAttribute(attr);
    field.destroy = destroy;
  };
  bindings.set(field, remove);
  field.destroy = () => { remove(); destroy(); };
  control.setAttribute("role", "combobox");
  control.setAttribute("aria-expanded", "false");
  control.setAttribute("aria-autocomplete", "list");
  control.addEventListener("focus", load);
  control.addEventListener("input", load);
  control.addEventListener("keydown", key);
  if (control.matches?.(":focus")) void load();
}
