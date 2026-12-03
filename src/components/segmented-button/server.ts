// src/components/segmented-button/server.ts
/**
 * The segmented button's server entry. Import it once in a server bundle that
 * renders the element through an adapter with its framework's renderer
 * (`material/ssr/react`, `vue`, `solid` or `svelte`): the host and its light
 * DOM (`<m-segment>` children) are written as they are, with no shadow DOM,
 * and the element upgrades on the client. Its opt-in sheet,
 * `material/styles/segmented-button`, gives the server markup its final box
 * before upgrade.
 *
 * The default renderer knows only the elements in `material/elements`; this
 * entry answers for the segmented button tag (with the page's prefix) in each framework's
 * renderer, installed before or after it, and passes every other tag through
 * unchanged. It imports no renderer itself.
 *
 * @deprecated Use the connected button group (`<m-button-group kind="connected">`)
 * instead; segmented buttons are no longer recommended in M3 Expressive.
 *
 * @module components/segmented-button/server
 */

type Render = (tag: string, ...args: unknown[]) => unknown;
type Framework = "react" | "vue" | "solid" | "svelte";

const KEY = Symbol.for("mtrl.ssr");
const frameworks: readonly Framework[] = ["react", "vue", "solid", "svelte"];
const answered = new WeakSet<object>();

/** What each renderer returns for a host with no shadow root. */
const noShadow = (framework: Framework, args: unknown[]): unknown =>
  framework === "vue" || framework === "svelte" ? "" : framework === "solid" ? args[1] : undefined;

const answer = (framework: Framework, render: Render): Render => {
  // Every renderer takes the page's tag prefix last.
  const wrapped: Render = (tag, ...args) =>
    tag === `${String(args[args.length - 1])}-segmented-button` ? noShadow(framework, args) : render(tag, ...args);
  answered.add(wrapped);
  return wrapped;
};

/** Wraps a framework's renderer on the bridge, now and whenever one is set later. */
function install(bridge: Record<string, unknown>): void {
  if (answered.has(bridge)) return;
  answered.add(bridge);
  for (const framework of frameworks) {
    let current = bridge[framework] as Render | undefined;
    if (current && !answered.has(current)) current = answer(framework, current);
    Object.defineProperty(bridge, framework, {
      configurable: true,
      enumerable: true,
      get: () => current,
      set: (next: Render | undefined) => {
        current = next && !answered.has(next) ? answer(framework, next) : next;
      },
    });
  }
}

const globals = globalThis as unknown as Record<symbol, unknown>;
const existing = globals[KEY];
if (existing && typeof existing === "object") {
  install(existing as Record<string, unknown>);
} else {
  // The renderer installs its bridge later: answer for it when it does.
  let bridge: unknown;
  Object.defineProperty(globals, KEY, {
    configurable: true,
    enumerable: true,
    get: () => bridge,
    set: (next: unknown) => {
      bridge = next;
      if (next && typeof next === "object") install(next as Record<string, unknown>);
    },
  });
}

export {};
