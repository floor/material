import type { CompatSpringKey, MotionDurationKey, MotionEasingKey, MotionSpringKey, ResolvedSpring } from "./reader";

/** A partial theme. Each supplied spring replaces all four of its properties. */
export interface MotionTheme {
  durations?: Partial<Record<MotionDurationKey, number>>;
  easings?: Partial<Record<MotionEasingKey, string>>;
  springs?: Partial<Record<MotionSpringKey | CompatSpringKey, Pick<ResolvedSpring,
    "damping" | "stiffness" | "durationMs" | "easing">>>;
}

/** Apply a theme to an element so its descendants inherit the motion values. */
export function applyMotionTheme(theme: MotionTheme, scope: HTMLElement | SVGElement, prefix = "mtrl"): void {
  for (const [key, value] of Object.entries(theme.durations ?? {})) {
    scope.style.setProperty(`--${prefix}-sys-motion-duration-${key}`, `${value}ms`);
  }
  for (const [key, value] of Object.entries(theme.easings ?? {})) {
    scope.style.setProperty(`--${prefix}-sys-motion-easing-${key}`, value);
  }
  for (const [key, spring] of Object.entries(theme.springs ?? {})) {
    const property = key.startsWith("standard-") ? `sys-motion-standard-spring-${key.slice("standard-".length)}`
      : /^(fast|default|slow)-/.test(key) ? `sys-motion-spring-${key}` : `${key}-spring`;
    const stem = `--${prefix}-${property}`;
    scope.style.setProperty(`${stem}-damping`, String(spring.damping));
    scope.style.setProperty(`${stem}-stiffness`, String(spring.stiffness));
    scope.style.setProperty(`${stem}-duration`, `${spring.durationMs}ms`);
    scope.style.setProperty(`${stem}-easing`, spring.easing);
  }
}
