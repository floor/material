// src/components/progress/constants.ts
//
// Measurements and timings from the Material 3 progress indicator tokens
// (Compose ProgressIndicatorTokens.kt, LinearProgressIndicatorTokens.kt,
// CircularProgressIndicatorTokens.kt) and from ProgressIndicator.kt and
// WavyProgressIndicator.kt for the motion.

export const PROGRESS_VARIANTS = {
  LINEAR: "linear",
  CIRCULAR: "circular",
} as const;

export const PROGRESS_SHAPES = {
  FLAT: "flat",
  WAVY: "wavy",
} as const;

export const PROGRESS_EVENTS = {
  CHANGE: "change",
  COMPLETE: "complete",
} as const;

export const PROGRESS_DEFAULTS = {
  VARIANT: "linear",
  VALUE: 0,
  MAX: 100,
  BUFFER: 0,
  SHAPE: "flat",
  SHOW_LABEL: false,
  INDETERMINATE: false,
  /** Accessible name when none is given */
  LABEL: "Loading",
} as const;

export const PROGRESS_CLASSES = {
  CONTAINER: "progress",
  LINEAR: "progress--linear",
  CIRCULAR: "progress--circular",
  TRACK: "progress__track",
  INDICATOR: "progress__indicator",
  BUFFER: "progress__buffer",
  LABEL: "progress__label",
  INDETERMINATE: "progress--indeterminate",
  DISABLED: "progress--disabled",
  TEST: "progress--test",
  TRANSITION: "progress--transition",
} as const;

/**
 * Colour roles (ProgressIndicatorTokens): the active indicator and the stop
 * indicator take primary, the track secondary-container. A circular
 * indeterminate indicator has no track.
 */
export const PROGRESS_COLORS = {
  INDICATOR: "sys-color-primary",
  TRACK: "sys-color-secondary-container",
  STOP: "sys-color-primary",
  /**
   * The buffer is this library's own extension, not an M3 role. It reads as
   * the on-surface role at a tint over the track (the tint lives in
   * features/colors.ts, not in the public constants): primary-container sat at
   * the track's own lightness (1.00:1 both schemes), so the buffer could not be
   * seen; on-surface at 17% is 1.38-1.53:1 from the track and 3.04-10.24:1
   * from the active indicator across the baseline, sunset, monochrome and a
   * generated theme, light and dark, the sunset light pair the closest at
   * 3.04:1 (the owner's 3:1 floor, 2026-11-25).
   */
  BUFFER: "sys-color-on-surface",
} as const;

export const PROGRESS_MEASUREMENTS = {
  LINEAR: {
    /** Track and active indicator thickness (LinearProgressIndicatorTokens.Height) */
    HEIGHT: 4,
    /** Space between the active indicator and the track (TrackActiveSpace) */
    GAP: 4,
    /** The dot that marks the end of the track (StopSize) */
    STOP_INDICATOR: 4,
    /** How far the stop indicator sits from the trailing edge, at most */
    STOP_TRAILING_SPACE: 6,
    /** Container height of a wavy linear indicator (WaveHeight) */
    WAVE_HEIGHT: 10,
    /** Inset from the edge of the element (m3.material.io: 4dp minimum) */
    EDGE_INSET: 4,
    MIN_HEIGHT: 4,
  },
  CIRCULAR: {
    /** Flat container size (CircularProgressIndicatorTokens.Size) */
    SIZE: 40,
    /** Wavy container size (CircularProgressIndicatorTokens.WaveSize) */
    WAVE_SIZE: 48,
    /** Space between the active indicator and the track (TrackActiveSpace) */
    GAP: 4,
    /** The guidelines' range for a circular indicator */
    MIN_SIZE: 24,
    MAX_SIZE: 240,
  },
  COMMON: {
    STROKE_WIDTH: 4,
  },
} as const;

export const PROGRESS_THICKNESS = {
  THIN: 4,
  THICK: 8,
} as const;

/**
 * Wave geometry (LinearProgressIndicatorTokens, CircularProgressIndicatorTokens).
 * Wavelengths and amplitudes are in dp. The linear ones hold at every
 * thickness; the circular ones are for the 48dp wavy size and scale with it.
 */
export const PROGRESS_WAVE = {
  LINEAR: {
    /** ActiveWaveWavelength */
    WAVELENGTH: 40,
    /** IndeterminateActiveWaveWavelength */
    INDETERMINATE_WAVELENGTH: 20,
    /** ActiveWaveAmplitude */
    AMPLITUDE: 3,
    /** Wave shape power (lower = rounder peaks, higher = sharper) */
    POWER: 0.8,
  },
  CIRCULAR: {
    /** ActiveWaveWavelength */
    WAVELENGTH: 15,
    /** ActiveWaveAmplitude */
    AMPLITUDE: 1.6,
    /** Wave shape power (lower = rounder peaks, higher = sharper) */
    POWER: 0.8,
  },
  /** The wave travels one wavelength per second (WavyProgressIndicatorDefaults) */
  SPEED: 1,
  /**
   * Where the wave's height ramps with the value: flat at 0, full at the
   * start fraction, full until the end fraction, flat at 1. The owner's
   * look choice over Compose's indicatorAmplitude, 2026-12-03; overridable
   * through the ramp-start and ramp-end wave tokens.
   */
  RAMP_START: 0.1,
  RAMP_END: 0.9,
} as const;

/**
 * Indeterminate motion (ProgressIndicator.kt)
 */
export const PROGRESS_MOTION = {
  LINEAR: {
    /** LinearAnimationDuration */
    DURATION: 1750,
    FIRST_HEAD_DELAY: 0,
    FIRST_HEAD_DURATION: 1000,
    FIRST_TAIL_DELAY: 250,
    FIRST_TAIL_DURATION: 1000,
    SECOND_HEAD_DELAY: 650,
    SECOND_HEAD_DURATION: 850,
    SECOND_TAIL_DELAY: 900,
    SECOND_TAIL_DURATION: 850,
  },
  CIRCULAR: {
    /** CircularAnimationProgressDuration */
    DURATION: 6000,
    /** CircularAnimationAdditionalRotationDuration */
    ROTATION_DURATION: 300,
    /** CircularAnimationAdditionalRotationDelay */
    ROTATION_DELAY: 1500,
    /** CircularGlobalRotationDegreesTarget */
    GLOBAL_ROTATION: 1080,
    /** CircularAdditionalRotationDegreesTarget */
    ADDITIONAL_ROTATION: 360,
    /** CircularIndeterminateMinProgress */
    MIN_PROGRESS: 0.1,
    /** CircularIndeterminateMaxProgress */
    MAX_PROGRESS: 0.87,
  },
  /** How long a value change takes to animate (MotionTokens.DurationLong2) */
  VALUE_DURATION: 500,
} as const;

/**
 * Easing curves (MotionTokens), as cubic Bézier control points
 */
export const PROGRESS_EASING = {
  /** EasingEmphasizedAccelerateCubicBezier */
  EMPHASIZED_ACCELERATE: [0.3, 0.0, 0.8, 0.15],
  /** EasingEmphasizedDecelerateCubicBezier */
  EMPHASIZED_DECELERATE: [0.05, 0.7, 0.1, 1.0],
  /** EasingStandardCubicBezier */
  STANDARD: [0.2, 0.0, 0.0, 1.0],
  /** EasingLinearCubicBezier */
  LINEAR: [0.0, 0.0, 1.0, 1.0],
} as const;
