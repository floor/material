import { motionRealm, parseMotionDuration } from "./duration";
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
