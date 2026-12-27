/** Hold menu navigation and activation until the first item has focus. */
export const createPendingMenuKeys = (
  opener: HTMLElement,
  close: (event: Event) => void,
  { cancelOnPointerDown = true, getPopup, openingEvent, swallow = () => true }: {
    cancelOnPointerDown?: boolean;
    getPopup?: () => HTMLElement | undefined;
    openingEvent?: Event;
    /** Whether the opener's menu is loaded enough to claim the key. */
    swallow?: () => boolean;
  } = {},
) => {
  let keys: KeyboardEvent[] | undefined;
  const cancel = (event: Event): void => {
    take();
    close(event);
  };
  const pointerdown = (event: PointerEvent): void => {
    const path = event.composedPath();
    const popup = getPopup?.();
    // Submenus can live beside their root. Their owner identifies which
    // popup they belong to even when a top-layer event crosses a shadow root.
    if (popup && path.some(node => node === popup || (popup.id && node instanceof Element &&
        node.getAttribute("role") === "menu" && node.getAttribute("data-owner") === popup.id))) {
      take();
    } else if (cancelOnPointerDown && !path.includes(opener)) {
      cancel(event);
    }
  };
  const keydown = (event: KeyboardEvent): void => {
    if (event === openingEvent) return;
    if (event.key === "Tab") {
      cancel(event);
      return;
    }
    if (event.key === "Escape") {
      if (swallow()) {
        event.preventDefault();
        event.stopPropagation();
      }
      cancel(event);
      return;
    }
    const activation = event.key === "Enter" || event.key === " ";
    const typeahead = event.key.length === 1 && event.key !== " " &&
      !event.ctrlKey && !event.metaKey && !event.altKey;
    if (!activation && !typeahead && !/^(Arrow(Down|Up)|Down|Up|Home|End)$/.test(event.key)) return;
    if (swallow()) {
      event.preventDefault();
      event.stopPropagation();
    }
    // The opening gesture may be repeated before focus moves. Only arm
    // activation after a navigation or type-ahead key enters the queue.
    if (activation && (event.repeat || !keys?.length)) return;
    if (keys && keys.length < 32) keys.push(event);
  };
  function take(): readonly KeyboardEvent[] | undefined {
    if (!keys) return;
    opener.removeEventListener("keydown", keydown);
    opener.removeEventListener("blur", cancel);
    opener.ownerDocument.removeEventListener("pointerdown", pointerdown, true);
    const opening = keys;
    keys = undefined;
    return opening;
  }

  return {
    start(): void {
      if (keys) return;
      keys = [];
      opener.addEventListener("keydown", keydown);
      opener.addEventListener("blur", cancel);
      if (getPopup || cancelOnPointerDown) opener.ownerDocument.addEventListener("pointerdown", pointerdown, true);
    },
    take,
  };
};
