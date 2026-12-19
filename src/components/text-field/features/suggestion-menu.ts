import { connectCombobox } from "../../../core/combobox";
import type { TextFieldComponent, TextFieldConfig } from "../types";
import { PREFIX } from "../../../core/config";

/** Keep the popup in the input's tree for ARIA, using the top layer to escape clipping. */
export function attach(
  field: TextFieldComponent, input: HTMLInputElement,
  items: NonNullable<TextFieldConfig["suggestions"]>, filter: TextFieldConfig["filter"],
  closed: boolean, direction: -1 | 0 | 1,
) {
  const doc = input.ownerDocument;
  const view = doc.defaultView!;
  const popup = doc.createElement("div");
  popup.className = `${PREFIX}-text-field__suggestions`;
  popup.setAttribute("popover", "manual");
  popup.hidden = true;
  const list = doc.createElement("div");
  const status = doc.createElement("div");
  popup.append(list, status);
  field.element.append(popup);

  function position(event?: Event) {
    if (event?.target === popup) return;
    const rect = field.field.getBoundingClientRect();
    const below = view.innerHeight - rect.bottom;
    const above = below < 240 && rect.top > below;
    Object.assign(popup.style, {
      width: `${rect.width}px`,
      left: `${rect.left}px`,
      top: above ? "auto" : `${rect.bottom}px`,
      bottom: above ? `${view.innerHeight - rect.top}px` : "auto",
      maxHeight: `${Math.max(0, Math.min(256, above ? rect.top : below))}px`,
    });
  }

  const size = new view.ResizeObserver(() => position());
  let picked: string | undefined;
  const combo = connectCombobox({
    input, list, status, items, filter,
    text: row => typeof row === "string" ? row : row.text,
    disabled: row => typeof row !== "string" && !!row.disabled,
    show() {
      position();
      popup.scrollTop = 0;
      popup.hidden = false;
      popup.showPopover?.();
      size.observe(field.field);
      view.addEventListener("resize", position);
      view.addEventListener("scroll", position, true);
    },
    hide() {
      view.removeEventListener("resize", position);
      view.removeEventListener("scroll", position, true);
      size.disconnect();
      popup.hidePopover?.();
      popup.hidden = true;
    },
    commit(row) {
      const value = typeof row === "string" ? row : row.value ?? row.text;
      if (value === input.value) return;
      input.value = picked = value;
      input.dispatchEvent(new view.Event("input", { bubbles: true, composed: true }));
    },
  });
  // Programmatic assignment does not generate a native change on blur.
  const changed = () => { picked = undefined; };
  const blur = () => {
    if (picked !== undefined && picked === input.value) input.dispatchEvent(new view.Event("change", { bubbles: true }));
    changed();
  };
  const reset = () => { changed(); combo.close(); };
  const form = input.form;
  form?.addEventListener("reset", reset);
  input.addEventListener("change", changed);
  input.addEventListener("blur", blur);
  const observer = new MutationObserver(() => {
    if (input.disabled || input.readOnly) combo.close();
  });
  observer.observe(input, { attributes: true, attributeFilter: ["disabled", "readonly"] });
  if (!closed) {
    combo.update();
    if (direction) combo.move(direction);
  }
  return () => {
    form?.removeEventListener("reset", reset);
    input.removeEventListener("blur", blur);
    input.removeEventListener("change", changed);
    observer.disconnect();
    combo.destroy();
    popup.remove();
  };
}
