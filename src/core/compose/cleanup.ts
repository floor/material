/** A resource scope shared by every stage of a component's composition. */
export interface CleanupScope {
  readonly destroyed: boolean;
  add(cleanup: () => void): void;
  destroy(): void;
}

const CALLBACKS = Symbol("callbacks");
const DESTROYED = Symbol("destroyed");

class Cleanup implements CleanupScope {
  [CALLBACKS]: (() => void)[] | undefined;
  [DESTROYED] = false;

  get destroyed(): boolean {
    return this[DESTROYED];
  }

  add = (cleanup: () => void): void => {
    if (this[DESTROYED]) cleanup();
    else (this[CALLBACKS] ??= []).push(cleanup);
  };

  destroy = (): void => {
    if (this[DESTROYED]) return;
    this[DESTROYED] = true;
    const pending = this[CALLBACKS];
    this[CALLBACKS] = undefined;
    let failure: unknown;
    let failed = false;
    for (const cleanup of pending ?? []) {
      try { cleanup(); } catch (error) { if (!failed) failure = error; failed = true; }
    }
    if (failed) throw failure;
  };
}

export const createCleanup = (): CleanupScope => new Cleanup();

/** Also support custom component bases that already provide a lifecycle. */
export const getCleanup = (component: {
  resources?: CleanupScope;
  lifecycle?: { destroy(): void };
}): CleanupScope => {
  if (component.resources) return component.resources;
  const resources = component.resources = createCleanup();
  if (component.lifecycle) {
    const destroy = component.lifecycle.destroy.bind(component.lifecycle);
    component.lifecycle.destroy = () => {
      try { resources.destroy(); } finally { destroy(); }
    };
  }
  return resources;
};
