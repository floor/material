import { holdContains, holdSurface, isHoldSurface, registerHold } from "../../../core/dom/hold";

/** Context actions share the same opener and leave primary activation alone. */
export function bindContextOpener(
  opener: HTMLElement,
  openAt: (x: number, y: number, event: Event) => void,
  usable: () => boolean,
): () => void {
  let keyOpened = -Infinity;
  const keyboardPoint = (event: Event): void => {
    const target = event.composedPath()[0] as HTMLElement | undefined;
    const surface = target?.getBoundingClientRect ? target : opener;
    const rect = surface.getBoundingClientRect();
    const rtl = opener.ownerDocument.defaultView?.getComputedStyle(surface).direction === "rtl";
    openAt(rtl ? rect.right : rect.left, rect.bottom, event);
  };
  const keydown = (event: KeyboardEvent): void => {
    if (event.defaultPrevented || (event.key !== "ContextMenu" && !(event.key === "F10" && event.shiftKey)) ||
      !usable() || !isHoldSurface(opener, event.composedPath())) return;
    event.preventDefault();
    if (!event.repeat) {
      keyOpened = event.timeStamp;
      keyboardPoint(event);
    }
  };
  const context = (event: MouseEvent): void => {
    if (event.defaultPrevented || (event as PointerEvent).pointerType === "touch" ||
      !usable() || !isHoldSurface(opener, event.composedPath())) return;
    event.preventDefault();
    if (event.timeStamp - keyOpened <= 700) { keyOpened = -Infinity; return; }
    if (event.button !== 2 && !event.clientX && !event.clientY) keyboardPoint(event);
    else openAt(event.clientX, event.clientY, event);
  };
  const down = (): void => { keyOpened = -Infinity; };
  opener.addEventListener("pointerdown", down);
  opener.addEventListener("keydown", keydown);
  opener.addEventListener("contextmenu", context);
  const dispose = registerHold(opener, {
    kind: "menu",
    resolve(_event, path) {
      if (!usable() || !isHoldSurface(opener, path)) return null;
      const pressed = path.find(node => (node as Element | undefined)?.nodeType === 1) as Element;
      const id = opener.id;
      const surface = holdSurface(opener);
      const rowId = surface.getAttribute("data-id");
      return { target: opener, valid: () => usable() && opener.id === id && holdSurface(opener) === surface &&
          surface.getAttribute("data-id") === rowId &&
          holdContains(opener, pressed) && isHoldSurface(opener, path),
        commit: point => openAt(point.clientX, point.clientY, point.originalEvent), cancel() {} };
    },
  });
  return () => {
    dispose();
    opener.removeEventListener("pointerdown", down);
    opener.removeEventListener("keydown", keydown);
    opener.removeEventListener("contextmenu", context);
  };
}
