// src/elements/keep.ts
//
// Defining an element empties its declarative root. Specs can name the control
// to refocus and any scrollers to restore after the first build, in the same
// task. The focus handoff reads identity and focus visibility, never form data.

import { shadowHost } from "../core/dom/shadow-host";

type FocusKey = (node: Element) => string | null;
type FocusCheck = (root: ShadowRoot, node: Element, key: string, before: boolean) => boolean;

/** What an element's spec lets it keep across an upgrade over server markup. */
export interface KeepSpec {
  /** A stable, unique key for a control owned by this element. */
  focus?: FocusKey;
  /** The element's own scrollers, each under a stable name. */
  scroll?: (root: ShadowRoot) => Record<string, Element | null>;
}

interface FocusGuard {
  available(root: ShadowRoot): boolean;
  release(): void;
}

interface FocusSnapshot {
  restore(root: ShadowRoot): void;
  release(): void;
}

interface Kept {
  focus: FocusSnapshot | null;
  scroll: Map<string, [top: number, left: number]>;
}

const uniqueMatch = (root: ShadowRoot, selector: string, matches: (node: Element) => boolean): Element | null => {
  let match: Element | null = null;
  for (const node of root.querySelectorAll(selector)) {
    if (!matches(node)) continue;
    if (match) return null;
    match = node;
  }
  return match;
};

// A move between controls in one outer shadow root can be retargeted away
// before it reaches the window. Include both containing and assigned roots.
const containingRoots = (root: ShadowRoot): ShadowRoot[] => {
  const roots = [root];
  for (const scope of roots) {
    const host = shadowHost(scope);
    for (const candidate of [host?.getRootNode(), host?.assignedSlot?.getRootNode()]) {
      if (shadowHost(candidate) && !roots.includes(candidate as ShadowRoot)) roots.push(candidate as ShadowRoot);
    }
  }
  return roots;
};

const watchFocus = (view: Window | null, roots: ShadowRoot[], type: "focus" | "focusin", allowed: FocusGuard["available"]): FocusGuard => {
  let moved = false;
  const seen = (event: Event): void => { if (event.isTrusted) moved = true; };
  for (const scope of roots) scope.addEventListener(type, seen, true);
  view?.addEventListener(type, seen, true);
  return {
    available: root => !moved && allowed(root),
    release: () => {
      for (const scope of roots) scope.removeEventListener(type, seen, true);
      view?.removeEventListener(type, seen, true);
    },
  };
};

const guardFocus = (root: ShadowRoot): FocusGuard => {
  const document = root.ownerDocument;
  const roots = containingRoots(root);
  const hosts = roots.map(shadowHost);
  return watchFocus(document.defaultView, roots, "focus", next => {
    if (next !== root || !hosts[0]?.isConnected || root.ownerDocument !== document || !document.hasFocus()) return false;
    const scopes = containingRoots(root);
    if (scopes.length !== roots.length || scopes.some((scope, i) => scope !== roots[i])) return false;
    const current = document.activeElement;
    if (current && current !== document.body && !hosts.includes(current)) return false;
    return !scopes.some(scope => scope.activeElement && !hosts.includes(scope.activeElement));
  });
};

const guardNavigationFocus = (root: ShadowRoot): FocusGuard =>
  watchFocus(root.ownerDocument.defaultView, [], "focusin", next => {
    const document = next.ownerDocument;
    const current = document.activeElement;
    return !next.activeElement && (!current || current === document.body || current === shadowHost(next));
  });

const snapshotFocus = (
  node: Element,
  guard: FocusGuard,
  find: (root: ShadowRoot) => Element | null,
  visible?: boolean,
): FocusSnapshot => {
  const tag = node.localName;
  const role = node.getAttribute("role");
  return {
    release: guard.release,
    restore(root) {
      guard.release();
      if (!guard.available(root)) return;
      const target = find(root);
      if (target?.localName !== tag || target.getAttribute("role") !== role || target.getAttribute("aria-disabled") === "true") return;
      const options = { preventScroll: true, focusVisible: visible };
      (target as HTMLElement).focus(options);
    },
  };
};

const captureFocus = (root: ShadowRoot, keyOf: FocusKey, guarded = false, check?: FocusCheck): FocusSnapshot | null => {
  const node = root.activeElement;
  const key = node && keyOf(node);
  if (!node || key === null) return null;
  const find = (scope: ShadowRoot) => uniqueMatch(scope, "*", candidate => keyOf(candidate) === key);
  if (find(root) !== node || (check && !check(root, node, key, true))) return null;
  return snapshotFocus(node, guarded ? guardFocus(root) : guardNavigationFocus(root), next => {
    const target = find(next);
    return target && (!check || check(next, target, key, false)) ? target : null;
  }, guarded ? node.matches(":focus-visible") : undefined);
};

const capture = (root: ShadowRoot, keep: KeepSpec, expire: () => void): Kept | null => {
  const focus = keep.focus ? captureFocus(root, keep.focus) : null;
  const scroll = new Map<string, [number, number]>();
  for (const [name, node] of Object.entries(keep.scroll?.(root) ?? {})) {
    if (node && (node.scrollTop || node.scrollLeft)) scroll.set(name, [node.scrollTop, node.scrollLeft]);
  }
  if (!focus && !scroll.size) return null;
  const kept = { focus, scroll };
  queueMicrotask(() => {
    kept.focus?.release();
    kept.focus = null;
    kept.scroll.clear();
    expire();
  });
  return kept;
};

/** The element layer carries the spec's callbacks with no runtime import. */
export interface Keeping {
  capture: (root: ShadowRoot, expire: () => void) => Upgrade | null;
}

/** Returns true when the handoff already synced form data. */
export type Upgrade = ((root: ShadowRoot) => boolean | void) & {
  /** Called after the first build and its form sync. */
  focus?: (root: ShadowRoot) => void;
};

export const keeping = (keep: KeepSpec): Keeping => ({
  capture(root, expire) {
    const kept = capture(root, keep, expire);
    if (!kept) return null;
    return target => {
      kept.focus?.release();
      const scrollers = kept.scroll.size ? (keep.scroll?.(target) ?? {}) : {};
      for (const [name, [top, left]] of kept.scroll) {
        const node = scrollers[name];
        if (!node || node.scrollHeight - node.clientHeight < top || node.scrollWidth - node.clientWidth < left) continue;
        node.scrollTop = top;
        node.scrollLeft = left;
      }
      kept.focus?.restore(target);
    };
  },
});

const withFocus = (focus: FocusSnapshot, state: Upgrade | null, expire: () => void): Upgrade => {
  const apply: Upgrade = state ?? (() => {});
  apply.focus = focus.restore;
  queueMicrotask(() => {
    focus.release();
    apply.focus = undefined;
    expire();
  });
  return apply;
};

/** Add focus to an existing state handoff, including when there is no edit. */
export const keepingFocus = (state: Keeping | undefined, keyOf: FocusKey, check?: FocusCheck): Keeping => ({
  capture(root, expire) {
    const focus = captureFocus(root, keyOf, true, check);
    const stateHandoff = state?.capture(root, expire) ?? null;
    return focus ? withFocus(focus, stateHandoff, expire) : stateHandoff;
  },
});

const disabled = '[hidden], [inert], [aria-disabled="true"]';
const enabled = (root: ShadowRoot, node: Element) =>
  !node.matches(":disabled") && !node.closest(disabled) && !shadowHost(root)?.closest(disabled);

/** Restore only an owned, enabled control. The browser also checks its visibility on focus. */
export const keepingControl = (keyOf: FocusKey, check?: FocusCheck): Keeping =>
  keepingFocus(undefined, keyOf, (root, node, key, before) =>
    enabled(root, node) && (!check || check(root, node, key, before)));

export const keepingSingleControl = (
  selector: string | (() => string),
  container?: string | (() => string),
): Keeping => {
  const find = (root: ShadowRoot) => {
    const sel = typeof selector === "function" ? selector() : selector;
    const cont = typeof container === "function" ? container() : container;
    return uniqueMatch(root, sel, node => {
      const owner = cont ? node.closest(cont) : node;
      return owner?.parentNode === root;
    });
  };
  return {
    capture(root, expire) {
      const node = root.activeElement;
      if (!node || find(root) !== node || !enabled(root, node)) return null;
      const focus = snapshotFocus(node, guardFocus(root), next => {
        const target = find(next);
        return target && enabled(next, target) ? target : null;
      }, node.matches(":focus-visible"));
      return withFocus(focus, null, expire);
    },
  };
};
