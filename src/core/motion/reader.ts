import { motionRealm, parseMotionDuration } from "./duration";
import { startFrameMotion } from "./observe";
import { MOTION_TOKENS } from "./tokens.generated";

export { readMotionDuration } from "./duration";
export type { MotionDurationKey } from "./duration";

/** An easing token, without the CSS property prefix. */
export type MotionEasingKey = keyof typeof MOTION_TOKENS.easings;

type SchemeSpringKey = keyof typeof MOTION_TOKENS.springs.expressive;

/** An active spring or a spring explicitly drawn from the Standard scheme. */
export type MotionSpringKey = SchemeSpringKey | `standard-${SchemeSpringKey}`;

/** A spring whose shipped defaults belong to one component. */
export type CompatSpringKey = keyof typeof MOTION_TOKENS.compatSprings;

/** Spring values resolved for the animated element at the start of a segment. */
export interface ResolvedSpring {
  readonly token: string;
  readonly reduced: boolean;
  readonly damping: number;
  readonly stiffness: number;
  readonly durationMs: number;
  readonly easing: string;
}

const reduce = (view?: Window) => view?.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;

function positive(value: string | undefined, fallback: number): number {
  const number = Number(value);
  return Number.isFinite(number) && number > 0 ? number : fallback;
}

function easing(value: string | undefined, fallback: string, css?: typeof CSS): string {
  const candidate = value?.trim();
  if (!candidate || /^(?:inherit|initial|revert(?:-layer)?|unset)$/i.test(candidate)) return fallback;
  return css?.supports("animation-timing-function", candidate) && !/,(?![^()]*\))/.test(candidate)
    && !/\bvar\(/i.test(candidate) ? candidate : fallback;
}

/** Read the motion preference of the animated element's owning window. */
export function isReducedMotion(element?: Element | null): boolean {
  return reduce(motionRealm(element)?.view);
}

/** Resolve a CSS timing function, using the shipped default when unset. */
export function readMotionEasing(key: MotionEasingKey, element?: Element | null, prefix = "mtrl"): string {
  const context = motionRealm(element);
  const css = context?.view.getComputedStyle(context.target);
  return easing(css?.getPropertyValue(`--${prefix}-sys-motion-easing-${key}`), MOTION_TOKENS.easings[key], context?.view.CSS);
}

function springDefault(key: MotionSpringKey | CompatSpringKey): { property: string } & Omit<ResolvedSpring, "token" | "reduced"> {
  if (Object.hasOwn(MOTION_TOKENS.compatSprings, key)) {
    const defaults = MOTION_TOKENS.springs.expressive["default-spatial"];
    return { ...defaults, ...MOTION_TOKENS.compatSprings[key as CompatSpringKey], property: `${key}-spring` };
  }
  if (key.startsWith("standard-")) {
    const role = key.slice("standard-".length) as SchemeSpringKey;
    const defaults = MOTION_TOKENS.springs.standard[role];
    return {
      ...defaults,
      property: `sys-motion-standard-spring-${role}`,
      easing: role === "default-spatial" ? MOTION_TOKENS.standardDial : defaults.easing,
    };
  }
  return { ...MOTION_TOKENS.springs.expressive[key as SchemeSpringKey], property: `sys-motion-spring-${key}` };
}

const slowEffects = MOTION_TOKENS.springs.expressive["slow-effects"];
const loadingMorph = MOTION_TOKENS.compatSprings["loading-indicator-morph"];

/** Fallbacks for the three frame loops. The property is read once, at animation start. */
const FRAME_SPRINGS = {
  "fab-menu-stagger": {
    damping: { property: "sys-motion-spring-slow-effects-damping", fallback: slowEffects.damping },
    stiffness: { property: "sys-motion-spring-slow-effects-stiffness", fallback: slowEffects.stiffness },
  },
  "loading-indicator": {
    damping: { property: "sys-motion-spring-loading-damping", fallback: loadingMorph.damping },
    stiffness: { property: "sys-motion-spring-loading-stiffness", fallback: loadingMorph.stiffness },
    threshold: { property: "sys-motion-spring-loading-threshold", fallback: 0.1 },
  },
  "time-picker-scroll": {
    omega: { property: "sys-motion-spring-time-picker-scroll-omega", fallback: 0.02 },
  },
} as const;

type FrameToken = keyof typeof FRAME_SPRINGS;
type FramePart = { readonly property: string; readonly fallback: number };

export interface FabMenuStaggerSpring { damping: number; stiffness: number }
export interface LoadingIndicatorSpring { damping: number; stiffness: number; threshold: number }
export interface TimePickerScrollSpring { omega: number }

type FrameSpring = FabMenuStaggerSpring | LoadingIndicatorSpring | TimePickerScrollSpring;

function readPart(css: CSSStyleDeclaration | undefined, part: FramePart, prefix: string): number {
  const raw = css?.getPropertyValue(`--${prefix}-${part.property}`)?.trim();
  const number = Number(raw);
  return raw && Number.isFinite(number) && number > 0 ? number : part.fallback;
}

function readFrame(token: "fab-menu-stagger", css: CSSStyleDeclaration | undefined, prefix: string): FabMenuStaggerSpring;
function readFrame(token: "loading-indicator", css: CSSStyleDeclaration | undefined, prefix: string): LoadingIndicatorSpring;
function readFrame(token: "time-picker-scroll", css: CSSStyleDeclaration | undefined, prefix: string): TimePickerScrollSpring;
function readFrame(token: FrameToken, css: CSSStyleDeclaration | undefined, prefix: string): FrameSpring {
  if (token === "fab-menu-stagger") {
    const spec = FRAME_SPRINGS[token];
    return {
      damping: readPart(css, spec.damping, prefix),
      stiffness: readPart(css, spec.stiffness, prefix),
    };
  }
  if (token === "loading-indicator") {
    const spec = FRAME_SPRINGS[token];
    return {
      damping: readPart(css, spec.damping, prefix),
      stiffness: readPart(css, spec.stiffness, prefix),
      threshold: readPart(css, spec.threshold, prefix),
    };
  }
  const spec = FRAME_SPRINGS[token];
  return { omega: readPart(css, spec.omega, prefix) };
}

/** Numbers for one frame loop, from one `getComputedStyle` on the animated element. */
export function readMotionFrame(token: "fab-menu-stagger", element?: Element | null, prefix?: string): FabMenuStaggerSpring;
export function readMotionFrame(token: "loading-indicator", element?: Element | null, prefix?: string): LoadingIndicatorSpring;
export function readMotionFrame(token: "time-picker-scroll", element?: Element | null, prefix?: string): TimePickerScrollSpring;
export function readMotionFrame(token: FrameToken, element?: Element | null, prefix = "mtrl"): FrameSpring {
  const context = motionRealm(element);
  const css = context?.view.getComputedStyle(context.target);
  if (token === "fab-menu-stagger") {
    const resolved = readFrame(token, css, prefix);
    if (context) {
      startFrameMotion({
        element: context.target,
        property: `--${prefix}-${FRAME_SPRINGS[token].stiffness.property}`,
        token,
        kind: "spring",
        reduced: reduce(context.view),
        damping: resolved.damping,
        stiffness: resolved.stiffness,
        expectedDurationMs: 0,
      });
    }
    return resolved;
  }
  if (token === "loading-indicator") {
    const resolved = readFrame(token, css, prefix);
    if (context) {
      startFrameMotion({
        element: context.target,
        property: `--${prefix}-${FRAME_SPRINGS[token].stiffness.property}`,
        token,
        kind: "spring",
        reduced: reduce(context.view),
        damping: resolved.damping,
        stiffness: resolved.stiffness,
        threshold: resolved.threshold,
        expectedDurationMs: 0,
      });
    }
    return resolved;
  }
  const resolved = readFrame(token, css, prefix);
  if (context) {
    startFrameMotion({
      element: context.target,
      property: `--${prefix}-${FRAME_SPRINGS[token].omega.property}`,
      token,
      kind: "spring",
      reduced: reduce(context.view),
      omega: resolved.omega,
      expectedDurationMs: 0,
    });
  }
  return resolved;
}

/** Shipped frame-loop numbers, without reading a document. */
export function motionFrameDefaults(token: "loading-indicator"): LoadingIndicatorSpring;
export function motionFrameDefaults(token: "fab-menu-stagger"): FabMenuStaggerSpring;
export function motionFrameDefaults(token: "time-picker-scroll"): TimePickerScrollSpring;
export function motionFrameDefaults(token: FrameToken): FrameSpring {
  if (token === "fab-menu-stagger") return readFrame(token, undefined, "mtrl");
  if (token === "loading-indicator") return readFrame(token, undefined, "mtrl");
  return readFrame(token, undefined, "mtrl");
}

/** Resolve a spring from the actual animated target. Running segments keep their resolved values. */
export function readMotionSpring(key: MotionSpringKey | CompatSpringKey, element?: Element | null, prefix = "mtrl"): ResolvedSpring {
  const defaults = springDefault(key);
  const context = motionRealm(element);
  const css = context?.view.getComputedStyle(context.target);
  const read = (part: string) => css?.getPropertyValue(`--${prefix}-${defaults.property}-${part}`);
  return {
    token: key,
    reduced: reduce(context?.view),
    damping: positive(read("damping"), defaults.damping),
    stiffness: positive(read("stiffness"), defaults.stiffness),
    durationMs: parseMotionDuration(read("duration"), defaults.durationMs),
    easing: easing(read("easing"), defaults.easing, context?.view.CSS),
  };
}
