// Internal notification when a scaffold's resolved breakpoint profile changes.
// Adaptive navigation reads thresholds from the controller registry; this lets
// it re-evaluate after root/sheet replacement without a resize.
const listeners = new WeakMap<HTMLElement, Set<() => void>>();

export const onBreakpointProfileChange = (root: HTMLElement, listener: () => void): (() => void) => {
  let set = listeners.get(root);
  if (!set) {
    set = new Set();
    listeners.set(root, set);
  }
  set.add(listener);
  return () => {
    set?.delete(listener);
    if (set?.size === 0) listeners.delete(root);
  };
};

export const notifyBreakpointProfileChange = (root: HTMLElement): void => {
  for (const listener of [...(listeners.get(root) ?? [])]) listener();
};
