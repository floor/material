import type { ElementComponent, ElementHost } from "./define";

type Navigation = ElementComponent & {
  getActive(): string | null;
  setActive(id: string | null): unknown;
};

export type SelectionChanged<C extends ElementComponent> = (host: ElementHost<C>, component: C) => void;

/** Silent component writes count only when the destination was accepted. */
export function trackSelection<C extends Navigation>(
  host: ElementHost<C>, component: C, changed?: SelectionChanged<C>, clear: string | null = null,
): () => void {
  const original = component.setActive;
  component.setActive = id => {
    const result = original.call(component, id);
    // The drawer clears with an empty string, the bar and rail with null.
    if (component.getActive() === (id === clear ? null : id)) changed?.(host, component);
    return result;
  };
  return () => { component.setActive = original; };
}
