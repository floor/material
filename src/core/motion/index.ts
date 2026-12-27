// src/core/motion/index.ts
//
// Material 3 motion physics helpers (`material/core/motion`).
//
// Layering rule: `motionSpring` looks up Material 3's preset springs just like
// `shape(name)` looks up Material 3's shapes; `evaluateSpring` and `runSpring`
// accept any `SpringSpec`, so an app's own spring is a plain object with no
// registry.

export {
  evaluateSpring,
  motionSpring,
  runSpring,
  type MotionScheme,
  type MotionSpringToken,
  type SpringEvalOptions,
  type SpringRun,
  type SpringRunOptions,
  type SpringSample,
  type SpringSpec,
  type SpringState,
} from './spring';
