// src/elements/keep.ts
//
// What a person did in server-rendered markup before the element was defined,
// kept across the upgrade. Defining an element empties its declarative shadow
// root and builds the component again, so the focused control and a scrolled
// area are new nodes. The element notes them just before, and puts them back on
// the new nodes just after, in the same task.
//
// Only what a component can name is kept: a control with a stable, unique key
// of the component's own (a destination's id), and the component's own
// scrollers. Nothing is matched by position, nothing is guessed, and a value is
// never read: text, checked state and the caret are not this module's.

import { shadowHost } from "../core/dom/shadow-host";

/** What an element's spec lets it keep across an upgrade over server markup. */
export interface KeepSpec {
  /**
   * The key of a control of this element: stable across the server's markup
   * and the client's build, and unique in the element. Null for any other node.
   */
  focus?: (node: Element) => string | null;
  /** The element's own scrollers, each under a stable name. */
  scroll?: (root: ShadowRoot) => Record<string, Element | null>;
}

/** A snapshot of one element's upgrade. It lives from the constructor to the end of the first build. */
export interface Kept {
  focus: { key: string; tag: string; role: string | null } | null;
  scroll: Map<string, [top: number, left: number]>;
  /** Something took focus after the capture: the restore is dropped. */
  stale: boolean;
  /** Stops listening and forgets what was captured. */
  release: () => void;
}

const withKey = (root: ShadowRoot, keep: KeepSpec, key: string): Element[] =>
  Array.from(root.querySelectorAll("*")).filter((node) => keep.focus?.(node) === key);
const unique = (root: ShadowRoot, keep: KeepSpec, key: string): boolean => withKey(root, keep, key).length === 1;

/**
 * Notes the focused keyed control and the scrolled offsets of a declarative
 * root that is about to be emptied. Null when there is nothing to keep.
 */
export const capture = (root: ShadowRoot, keep: KeepSpec, expire?: () => void): Kept | null => {
  const active = root.activeElement;
  const named = active ? (keep.focus?.(active) ?? null) : null;
  // A key two controls share names neither: it is unique here, or it is not a key.
  const key = named !== null && unique(root, keep, named) ? named : null;
  const scroll = new Map<string, [number, number]>();
  for (const [name, node] of Object.entries(keep.scroll?.(root) ?? {})) {
    if (node && (node.scrollTop || node.scrollLeft)) scroll.set(name, [node.scrollTop, node.scrollLeft]);
  }
  if (key === null && !scroll.size) return null;

  const kept: Kept = {
    focus: active && key !== null ? { key, tag: active.localName, role: active.getAttribute("role") } : null,
    scroll,
    stale: false,
    release: () => {},
  };
  // Any focus between here and the restore is someone else's choice, even one
  // that is gone again by then: a handler that focused a field and removed it
  // leaves the body active, which alone would look like nothing happened.
  // Heard on the window, in capture, so a listener on the document cannot stop
  // it first; and only a focus the browser reports, not an event a script made
  // up. The bound: a listener added to the window before this one, in capture,
  // that stops the event at once hides that focus from everyone after it.
  const view = root.ownerDocument.defaultView;
  const seen = (event: Event): void => {
    if (event.isTrusted) kept.stale = true;
  };
  if (kept.focus) view?.addEventListener("focusin", seen, true);
  kept.release = (): void => {
    view?.removeEventListener("focusin", seen, true);
    kept.release = () => {};
  };
  // An upgrade builds in the task that constructs. Whatever happens, nothing
  // captured outlives that task.
  queueMicrotask(() => {
    kept.release();
    kept.focus = null;
    kept.scroll.clear();
    expire?.();
  });
  return kept;
};


/**
 * What the element layer calls: the capture and the restore of one spec. The
 * layer imports nothing from this module, so an element whose spec keeps
 * nothing does not carry it.
 */
export interface Keeping {
  capture: (root: ShadowRoot, expire: () => void) => Upgrade | null;
}

/** Returns true when the handoff has already synced the form. */
export type Upgrade = (root: ShadowRoot) => boolean | void;

/** A spec's `keep`: what it can name, bound to the capture and the restore. */
export const keeping = (keep: KeepSpec): Keeping => ({
  capture(root, expire) {
    const kept = capture(root, keep, expire);
    return kept && (target => restore(target, keep, kept));
  },
});

/** Puts a snapshot back on the tree the component has just built. */
export const restore = (root: ShadowRoot, keep: KeepSpec, kept: Kept): void => {
  kept.release();

  const scrollers = kept.scroll.size ? (keep.scroll?.(root) ?? {}) : {};
  for (const [name, [top, left]] of kept.scroll) {
    const node = scrollers[name];
    // The same scroller, built, and able to scroll that far.
    if (!node || node.scrollHeight - node.clientHeight < top || node.scrollWidth - node.clientWidth < left) continue;
    node.scrollTop = top;
    node.scrollLeft = left;
  }

  const wanted = kept.focus;
  if (!wanted || kept.stale) return;
  // Focus is where the removal left it (the page, or this host), and the build
  // focused nothing of its own.
  const now = root.ownerDocument.activeElement;
  if ((now && now !== root.ownerDocument.body && now !== shadowHost(root)) || root.activeElement) return;
  const found = withKey(root, keep, wanted.key);
  const target = found.length === 1 ? found[0] : null;
  // The same control: one key, the same tag and the same role, and not
  // disabled for assistive technology. That last one is the state focus()
  // does not refuse by itself: a disabled link destination is built with
  // tabindex -1, and it has the tag and the role of a server link that carried
  // the role already. A natively disabled, inert or unrendered control cannot
  // take focus, so nothing is checked for those.
  if (!target || target.localName !== wanted.tag || target.getAttribute("role") !== wanted.role || target.getAttribute("aria-disabled") === "true") return;
  (target as HTMLElement).focus({ preventScroll: true });
};
