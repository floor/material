// src/core/layout/breakpoints.ts
//
// The resolved Material 3 window size classes, one source for layout and the
// scaffold: the generated numeric defaults come from the Sass `$breakpoints`
// map, and a page can supply the matching profile as read-only CSS custom
// properties (`--<prefix>-breakpoint-<class>`), emitted by
// `material/styles/breakpoints` on :root/:host and locally on the scaffold frame.
//
// References (read 2026-12-23):
// - https://m3.material.io/foundations/layout/breakpoints/overview
// - https://m3.material.io/foundations/layout/breakpoints/compact
// - https://m3.material.io/foundations/layout/breakpoints/medium
// - https://m3.material.io/foundations/layout/breakpoints/expanded
// - https://m3.material.io/foundations/layout/breakpoints/large-extra-large
import { BREAKPOINT_DEFAULTS } from "./breakpoint-defaults.generated";
import { warnDev } from "../utils/warn";

export { BREAKPOINT_DEFAULTS };

export const BREAKPOINT_NAMES = ["compact", "medium", "expanded", "large", "extra-large"] as const;
export type Breakpoint = (typeof BREAKPOINT_NAMES)[number];
export type BreakpointTuple = readonly [number, number, number, number, number];
export type BreakpointProfile = Readonly<Record<Breakpoint, number>>;

export const DEFAULT_BREAKPOINT_TUPLE: BreakpointTuple = BREAKPOINT_DEFAULTS;

export const profileFromTuple = (tuple: BreakpointTuple): BreakpointProfile => Object.freeze({
  compact: tuple[0],
  medium: tuple[1],
  expanded: tuple[2],
  large: tuple[3],
  "extra-large": tuple[4],
});

export const DEFAULT_BREAKPOINT_PROFILE: BreakpointProfile = profileFromTuple(DEFAULT_BREAKPOINT_TUPLE);

export const tupleOfProfile = (profile: BreakpointProfile): BreakpointTuple => [
  profile.compact,
  profile.medium,
  profile.expanded,
  profile.large,
  profile["extra-large"],
];

/** Stable key for sheet caches and profile equality. */
export const profileKey = (profile: BreakpointProfile): string =>
  BREAKPOINT_NAMES.map(name => profile[name]).join(",");

/** Ascending finite px values, compact through extra-large. */
export const isValidBreakpointValues = (values: readonly number[]): boolean =>
  values.length === BREAKPOINT_NAMES.length &&
  values.every(value => Number.isFinite(value) && value >= 0) &&
  values.every((value, index) => index === 0 || value > values[index - 1]!);

/** Parse one CSS custom-property value: unitless 0 or a finite px length. */
export const parseBreakpointValue = (raw: string): number | null => {
  const text = raw.trim();
  if (/^0(?:\.0+)?(?:px)?$/.test(text)) return 0;
  const match = /^(\d+(?:\.\d+)?)px$/.exec(text);
  if (!match) return null;
  const value = Number(match[1]);
  return Number.isFinite(value) ? value : null;
};

export interface BreakpointProfileRead {
  readonly profile: BreakpointProfile;
  /** True when the frame carried at least one breakpoint custom property. */
  readonly present: boolean;
  /** The document root's profile when it declares one. */
  readonly root?: BreakpointProfile;
  readonly rootPresent?: boolean;
  /** Why the document root's values were refused, when they declare any. */
  readonly rootError?: string;
  /** Why the local values were refused and the generated defaults used. */
  readonly error?: string;
}

const readRaw = (
  element: Element,
  prefix: string,
  view: Window | null,
): { present: boolean; raw: string[]; profile?: BreakpointProfile; error?: string } => {
  if (!view) return { present: false, raw: [] };
  let style: CSSStyleDeclaration;
  try {
    style = view.getComputedStyle(element);
  } catch {
    return { present: false, raw: [] };
  }
  const raw = BREAKPOINT_NAMES.map(name => style.getPropertyValue(`--${prefix}-breakpoint-${name}`).trim());
  const presentCount = raw.filter(value => value !== "").length;
  if (presentCount === 0) return { present: false, raw };
  if (presentCount !== BREAKPOINT_NAMES.length) {
    return {
      present: true,
      raw,
      error: `all five --${prefix}-breakpoint-* values are required together; using generated defaults`,
    };
  }
  const parsed = raw.map(parseBreakpointValue);
  if (parsed.some(value => value === null) || !isValidBreakpointValues(parsed as number[])) {
    return {
      present: true,
      raw,
      error: `breakpoint values must be ascending finite px values (${raw.join(", ")}); using generated defaults`,
    };
  }
  return { present: true, raw, profile: profileFromTuple(parsed as unknown as BreakpointTuple) };
};

/**
 * Read the five local breakpoint values together from the frame (or any
 * element inheriting them). Without CSS or with an invalid profile it returns
 * the generated defaults.
 */
export const readBreakpointProfile = (element: Element, prefix: string): BreakpointProfileRead => {
  const view = element.ownerDocument?.defaultView ?? null;
  const local = readRaw(element, prefix, view);
  if (!local.present) return { profile: DEFAULT_BREAKPOINT_PROFILE, present: false };
  const rootElement = element.ownerDocument?.documentElement;
  let root: BreakpointProfile | undefined;
  let rootPresent: boolean | undefined;
  let rootError: string | undefined;
  if (rootElement && rootElement !== element && view) {
    const rootRead = readRaw(rootElement, prefix, view);
    rootPresent = rootRead.present;
    rootError = rootRead.error;
    if (rootRead.profile) root = rootRead.profile;
  }
  const shared = {
    present: true,
    ...(root ? { root } : {}),
    ...(rootPresent !== undefined ? { rootPresent } : {}),
    ...(rootError ? { rootError } : {}),
  };
  if (local.error || !local.profile) {
    return { profile: DEFAULT_BREAKPOINT_PROFILE, ...shared, error: local.error };
  }
  return { profile: local.profile, ...shared };
};

const isStyleRecord = (record: MutationRecord, frame: Element): boolean => {
  if (record.type === "characterData") {
    const parent = record.target.parentNode;
    return parent instanceof Element && (parent.localName === "style" || parent.localName === "link");
  }
  if (record.type === "attributes") {
    return record.target instanceof Element &&
      (record.target.localName === "style" || record.target.localName === "link" ||
        (record.attributeName === "style" && (record.target === frame || record.target === frame.ownerDocument?.documentElement)));
  }
  if (record.target instanceof Element && (record.target.localName === "style" || record.target.localName === "link")) return true;
  const nodes = [...record.addedNodes, ...record.removedNodes];
  return nodes.some(node => node instanceof Element &&
    (node.localName === "style" || node.localName === "link" || node.querySelector("style, link") !== null));
};

/**
 * Watch the local profile once styles are ready and on style/link replacement.
 * Invalid values and a frame profile that disagrees with the document root are
 * diagnosed in development; the generated defaults stay in force.
 */
export const watchBreakpointProfile = (
  element: HTMLElement,
  prefix: string,
  current: BreakpointProfile,
  onChange: (profile: BreakpointProfile, read: BreakpointProfileRead) => void,
  options: { readonly defer?: boolean } = {},
): (() => void) => {
  let lastKey = profileKey(current);
  let stopped = false;
  let connected = element.isConnected;
  let warned: string | undefined;
  const check = (): void => {
    if (stopped || !element.isConnected) return;
    const read = readBreakpointProfile(element, prefix);
    const mismatch = read.present && read.rootPresent && read.root && profileKey(read.root) !== profileKey(read.profile)
      ? `breakpoint profile on the scaffold frame differs from the document root; using the frame profile (${profileKey(read.profile)})`
      : undefined;
    const issue = read.error ?? read.rootError ?? mismatch;
    if (issue && warned !== issue) {
      warned = issue;
      warnDev("Scaffold", issue);
    }
    const key = profileKey(read.profile);
    if (key !== lastKey) {
      lastKey = key;
      onChange(read.profile, read);
    }
  };
  const onLoad = (): void => check();
  const doc = element.ownerDocument;
  doc.addEventListener("load", onLoad, true);
  const rootNode = element.getRootNode();
  if (rootNode !== doc && rootNode instanceof EventTarget) rootNode.addEventListener("load", onLoad, true);
  let observer: MutationObserver | null = null;
  if (typeof MutationObserver === "function") {
    observer = new MutationObserver(records => {
      const nowConnected = element.isConnected;
      const moved = nowConnected !== connected;
      connected = nowConnected;
      if (moved || records.some(record => isStyleRecord(record, element))) check();
    });
    const options: MutationObserverInit = {
      childList: true,
      subtree: true,
      characterData: true,
      attributes: true,
      attributeFilter: ["href", "media", "disabled", "style"],
    };
    observer.observe(doc, options);
    if (rootNode !== doc && rootNode instanceof Node) observer.observe(rootNode, options);
  }
  if (options.defer) queueMicrotask(check);
  else check();
  return () => {
    stopped = true;
    doc.removeEventListener("load", onLoad, true);
    if (rootNode !== doc && rootNode instanceof EventTarget) rootNode.removeEventListener("load", onLoad, true);
    observer?.disconnect();
  };
};
