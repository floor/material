/** Hold menu navigation and activation until the first item has focus. */
export const createPendingMenuKeys = (
  opener: HTMLElement,
  close: (event: Event) => void,
  { cancelOnPointerDown = true, openingEvent }: {
    cancelOnPointerDown?: boolean;
    openingEvent?: Event;
  } = {},
) => {
  let keys: KeyboardEvent[] | undefined;
  const cancel = (event: Event): void => {
    take();
    close(event);
  };
  const outside = (event: PointerEvent): void => {
    if (!event.composedPath().includes(opener)) cancel(event);
  };
  const keydown = (event: KeyboardEvent): void => {
    if (event === openingEvent) return;
    if (event.key === "Tab") {
      cancel(event);
      return;
    }
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      cancel(event);
      return;
    }
    const activation = event.key === "Enter" || event.key === " ";
    const typeahead = event.key.length === 1 && event.key !== " " &&
      !event.ctrlKey && !event.metaKey && !event.altKey;
    if (!activation && !typeahead && !/^(Arrow(Down|Up)|Down|Up|Home|End)$/.test(event.key)) return;
    event.preventDefault();
    event.stopPropagation();
    // The opening gesture may be repeated before focus moves. Only arm
    // activation after a navigation or type-ahead key enters the queue.
    if (activation && (event.repeat || !keys?.length)) return;
    if (keys && keys.length < 32) keys.push(event);
  };
  function take(): readonly KeyboardEvent[] | undefined {
    if (!keys) return;
    opener.removeEventListener("keydown", keydown);
    opener.removeEventListener("blur", cancel);
    opener.ownerDocument.removeEventListener("pointerdown", outside, true);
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
      if (cancelOnPointerDown) opener.ownerDocument.addEventListener("pointerdown", outside, true);
    },
    take,
  };
};
