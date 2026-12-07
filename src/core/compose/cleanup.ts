/** A resource scope shared by every stage of a component's composition. */
export interface CleanupScope {
  readonly destroyed: boolean;
  add(cleanup: () => void): void;
  destroy(): void;
}

class Cleanup implements CleanupScope {
  #callbacks: (() => void)[] | undefined;
  #destroyed = false;

  get destroyed(): boolean {
    return this.#destroyed;
  }

  add = (cleanup: () => void): void => {
    if (this.#destroyed) cleanup();
    else (this.#callbacks ??= []).push(cleanup);
  };

  destroy = (): void => {
    if (this.#destroyed) return;
    this.#destroyed = true;
    const pending = this.#callbacks;
    this.#callbacks = undefined;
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
