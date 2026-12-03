import { setHTML } from "./html";

/** The standard Material button content for a picker-owned native button. */
export function stylePickerButton(
  button: HTMLButtonElement,
  prefix: string,
  content: { text?: string; icon?: string },
): void {
  const block = `${prefix}-${content.text === undefined ? "icon-button" : "button"}`;
  button.classList.add(block, `${block}--round`, `${block}--${content.text === undefined ? "standard" : "text"}`);
  const doc = button.ownerDocument;
  if (content.text !== undefined) {
    const label = doc.createElement("span");
    label.className = `${block}__text`;
    label.textContent = content.text;
    button.append(label);
  }
  if (content.icon !== undefined) {
    const icon = doc.createElement("span");
    icon.classList.add(`${prefix}-icon`, `${block}__icon`);
    if (content.text !== undefined) icon.classList.add(`${block}__icon--end`);
    icon.setAttribute("aria-hidden", "true");
    setHTML(icon, content.icon);
    button.append(icon);
  }
}
