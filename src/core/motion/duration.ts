import { isServerDocument } from "../dom/server-document";
import { MOTION_DURATIONS } from "./tokens.generated";

/** A duration token, without the CSS property prefix. */
export type MotionDurationKey = keyof typeof MOTION_DURATIONS;

export function motionRealm(element?: Element | null) {
  const document = element?.ownerDocument ?? globalThis.document;
  const target = element ?? document?.documentElement;
  const view = document?.defaultView;
  if (!target || !view || isServerDocument(document) || typeof view.getComputedStyle !== "function") return;
  return { target, view };
}

export function parseMotionDuration(value: string | undefined, fallback: number): number {
  const match = /^(\+?(?:\d+(?:\.\d*)?|\.\d+))(ms|s)$/i.exec(value?.trim() ?? "");
  if (!match) return fallback;
  const ms = Number(match[1]) * (match[2]?.toLowerCase() === "s" ? 1000 : 1);
  return Number.isFinite(ms) ? ms : fallback;
}

/** Resolve a duration in milliseconds, using the shipped default when unset. */
export function readMotionDuration(key: MotionDurationKey, element?: Element | null, prefix = "mtrl"): number {
  const context = motionRealm(element);
  const css = context?.view.getComputedStyle(context.target);
  return parseMotionDuration(css?.getPropertyValue(`--${prefix}-sys-motion-duration-${key}`), MOTION_DURATIONS[key]);
}

