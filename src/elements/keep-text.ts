// src/elements/keep-text.ts
import { reflectTextFieldDirection } from "../components/text-field/features/placement";
import { getComponentClass } from "../core/config";
import { shadowHost } from "../core/dom/shadow-host";
import { keepingFocus, type Keeping } from "./keep";
import { RENDERED_HOST_ATTRIBUTE } from "./styles";

type TextControl = HTMLInputElement | HTMLTextAreaElement;
type CanKeep = (host: HTMLElement, field: TextControl) => boolean;

export const TEXT_ORIGIN = "data-mtrl-text-origin";

/** Set the live label pivot before the deferred placement pass on SSR upgrade. */
export const syncUpgradedTextFieldDirection = (host: HTMLElement, field: HTMLElement): void => {
  if (!host.hasAttribute(RENDERED_HOST_ATTRIBUTE)) return;
  const direction = host.ownerDocument.defaultView?.getComputedStyle(field).direction;
  if (direction) reflectTextFieldDirection(field, getComponentClass("text-field"), direction === "rtl");
};

const ownedControl = (root: ShadowRoot): TextControl | undefined => {
  const [control, extra] = root.querySelectorAll<TextControl>("input[part~=input],textarea[part~=input]");
  return extra ? undefined : control;
};

const editable = (node: Element): boolean => !node.matches("[readonly],[disabled],:disabled");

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
