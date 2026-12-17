// src/core/dom/live.ts

/** Visually hidden but read by assistive technology. */
const SR_ONLY_STYLE =
  "position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap";

export interface LiveRegionOptions {
  /** ARIA live politeness level (default `"polite"`). */
  politeness?: "polite" | "assertive";
  /** Whether to set `aria-atomic="true"` (default `true`). */
  atomic?: boolean;
  /** Optional live-region landmark role (`"status"` or `"alert"`). */
  role?: "status" | "alert";
  /**
   * CSS class name for the region. When provided, styling is delegated to the
   * class instead of applying inline sr-only styles.
   */
  className?: string;
}

export interface LiveRegion {
  readonly element: HTMLElement;
  /** Announces `message` if it differs from the current text. */
  announce(message: string): void;
  /** Appends the region into `container` (moving it if already mounted). */
  mount(container: Element): void;
  /** Clears the current announcement text. */
  clear(): void;
  /** Removes the region from the DOM. */
  destroy(): void;
}

/**
 * Creates a visually hidden ARIA live region for screen-reader announcements.
 *
 * When `container` is given, the element is appended immediately. Components
 * that move their live region into a modal `<dialog>` (e.g. fullscreen search)
 * or rebuild their container (e.g. date picker) can call `mount(target)` or
 * append `region.element` directly.
 */
export const createLiveRegion = (
  container?: Element,
  options: LiveRegionOptions = {},
): LiveRegion => {
  const doc = container?.ownerDocument ?? document;
  const element = doc.createElement("div");
  if (options.className) {
    element.className = options.className;
  } else {
    element.style.cssText = SR_ONLY_STYLE;
  }
  if (options.role) {
    element.setAttribute("role", options.role);
  }
  element.setAttribute("aria-live", options.politeness ?? "polite");
  if (options.atomic !== false) {
    element.setAttribute("aria-atomic", "true");
  }
  if (container) {
    container.append(element);
  }
  return {
    element,
    announce(message: string): void {
      if (element.textContent !== message) element.textContent = message;
    },
    mount(target: Element): void {
      if (element.parentElement !== target) target.append(element);
    },
    clear(): void {
      if (element.textContent) element.textContent = "";
    },
    destroy(): void {
      element.remove();
    },
  };
};
