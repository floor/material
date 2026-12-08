/** Runtime motion tokens and frame-motion observation. @packageDocumentation */
export { readMotionDuration, readMotionEasing, readMotionSpring, isReducedMotion } from "./reader";
export type { MotionDurationKey, MotionEasingKey, MotionSpringKey, CompatSpringKey, ResolvedSpring } from "./reader";
export { observeMotion } from "./observe";
export type { MotionObservation, MotionObserver } from "./observe";
export { applyMotionTheme } from "./theme";
export type { MotionTheme } from "./theme";
