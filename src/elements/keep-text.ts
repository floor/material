// src/elements/keep-text.ts
import { shadowHost } from "../core/dom/shadow-host";
import { keepingFocus, type Keeping } from "./keep";

type TextControl = HTMLInputElement | HTMLTextAreaElement;
type CanKeep = (host: HTMLElement, field: TextControl) => boolean;

export const TEXT_ORIGIN = "data-mtrl-text-origin";

const ownedControl = (root: ShadowRoot): TextControl | undefined => {
  const [control, extra] = root.querySelectorAll<TextControl>("input[part~=input],textarea[part~=input]");
  return extra ? undefined : control;
};

const editable = (node: Element): boolean => !node.matches("[readonly],[disabled],:disabled");

const floatedLabelHosts = new WeakSet<HTMLElement>();

/** Remember an already floated label before the declarative shadow root is cleared. */
export const keepingFloatedLabel = (keep: Keeping): Keeping => ({
  capture(root, expire) {
    const host = shadowHost(root);
    // Use the preview's CSS state without reading a protected input's value.
    const control = ownedControl(root);
    if (host && control?.matches(":is(:not(:placeholder-shown), :autofill, :-webkit-autofill)") &&
        root.querySelector('[part~="label"]')) {
      floatedLabelHosts.add(host as HTMLElement);
    }
    return keep.capture(root, expire);
  },
});

/** Preserve the preview pivot and inset when the new label first paints. */
export const retainFloatedLabel = (host: HTMLElement, field: HTMLElement): void => {
  if (floatedLabelHosts.delete(host)) field.setAttribute("data-mtrl-floated-label-preview", "");
};

/** Hand off only an edit in a control the current server renderer marked as editable. */
export const keepingText = (
  canKeep: CanKeep, suppressHistory: (host: HTMLElement) => void,
): Keeping => keepingFocus({
  capture(root, expire) {
    const field = ownedControl(root);
    const host = shadowHost(root) as HTMLElement | null;
    if (!field || !host || !canKeep(host, field) || field.getAttribute(TEXT_ORIGIN) !== "editable" ||
        !editable(host) || !editable(field)) return null;
    const value = field.value;
    const edited = value !== field.defaultValue;
    if (!edited && root.activeElement !== field) return null;
    const { selectionStart, selectionEnd, selectionDirection, scrollTop, scrollLeft, localName } = field;
    queueMicrotask(expire);
    return target => {
      const control = ownedControl(target);
      if (!control || control.localName !== localName || !editable(host) || !editable(control) || !canKeep(host, control)) {
        return false;
      }
      // All form writes from now on use explicit null for browser history.
      // Set the policy before applying the live value and syncing submission.
      if (edited) {
        suppressHistory(host);
        (host as HTMLElement & { value: string }).value = value;
      }
      if (selectionStart !== null && selectionEnd !== null && control.selectionStart !== null && control.value === value) {
        control.setSelectionRange(selectionStart, selectionEnd, selectionDirection ?? "none");
      }
      if (edited && localName === "textarea") {
        control.scrollTop = scrollTop;
        control.scrollLeft = scrollLeft;
      }
      return edited;
    };
  },
}, node => {
  if (node.matches("textarea[part~=input]")) return "textarea";
  return node.matches("input[part~=input]") ? (node as HTMLInputElement).type : null;
});
