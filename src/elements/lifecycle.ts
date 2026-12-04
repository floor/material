// src/elements/lifecycle.ts
// Internal only: detached server hosts reuse the browser's complete lifecycle.
export const MOUNT = Symbol();
export const DISPOSE = Symbol();

type LifecycleHost = HTMLElement & {
  [MOUNT]?: () => void;
  [DISPOSE]?: () => void;
};

/** Specs that build static markup on the server can skip their live host wiring. */
const staticServerSpecs = new WeakSet<object>();
export const markStaticServerMount = (spec: object): void => { staticServerSpecs.add(spec); };
export const hasStaticServerMount = (spec: object): boolean => staticServerSpecs.has(spec);

const mountingOnServer = new WeakSet<HTMLElement>();
export const isServerMount = (host: HTMLElement): boolean => mountingOnServer.has(host);

export const mountElement = (host: HTMLElement): void => {
  const element = host as LifecycleHost;
  if (typeof element[MOUNT] !== "function") throw new TypeError("Not a renderable mtrl element");
  mountingOnServer.add(host);
  try {
    element[MOUNT]();
  } finally {
    mountingOnServer.delete(host);
  }
};

export const disposeElement = (host: HTMLElement): void => {
  const element = host as LifecycleHost;
  if (typeof element[DISPOSE] !== "function") throw new TypeError("Not a renderable mtrl element");
  element[DISPOSE]();
};
