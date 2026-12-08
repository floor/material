/** Returns the host of a shadow root from any DOM realm. */
export const shadowHost = (root: Node | null | undefined): Element | null =>
  Object.prototype.toString.call(root) === "[object ShadowRoot]" ? (root as ShadowRoot).host : null;
