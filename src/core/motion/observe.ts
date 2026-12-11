/** A frame-driven motion segment and its lifecycle. */
export interface MotionObservation {
  readonly phase: "start" | "retarget" | "cancel" | "finish";
  readonly runId: number;
  readonly segmentId: number;
  readonly element: Element;
  readonly property: string;
  readonly token: string;
  readonly kind: "spring" | "timed";
  readonly reduced: boolean;
  readonly damping?: number;
  readonly stiffness?: number;
  readonly expectedDurationMs: number;
  readonly actualDurationMs?: number;
  readonly easing?: string;
  readonly threshold?: number;
  readonly omega?: number;
  readonly timestamp: number;
}

/** Receives one event for each reported lifecycle change. */
export type MotionObserver = (event: MotionObservation) => void;

type Segment = Omit<MotionObservation, "phase" | "runId" | "segmentId" | "actualDurationMs" | "timestamp">;
type Run = { readonly id: number; segmentId: number; active?: { details: Segment; start: number } };
const observers = new Set<MotionObserver>();
let nextRunId = 0;

/** Subscribe to frame-driven motion. Returns a function that removes the subscription. */
export function observeMotion(observer: MotionObserver): () => void {
  // Independent subscriptions can register the same callback.
  const subscription: MotionObserver = (event) => observer(event);
  observers.add(subscription);
  return () => { observers.delete(subscription); };
}

function reportFrameMotion(
  phase: MotionObservation["phase"], run: Run, details: Segment, timestamp: number, actualDurationMs?: number,
): void {
  if (!observers.size) return;
  const event: MotionObservation = Object.freeze({
    ...details, phase, runId: run.id, segmentId: run.segmentId, timestamp,
    ...(actualDurationMs === undefined ? {} : { actualDurationMs }),
  });
  for (const observer of [...observers]) {
    try { observer(event); } catch { /* Motion continues independently of observers. */ }
  }
}

/** Internal lifecycle tracker. Terminal callbacks carry their original segment ID. */
export function startFrameMotion(details: Segment, now: () => number = () => performance.now()) {
  if (!observers.size) return;
  const start = now();
  const run: Run = { id: ++nextRunId, segmentId: 1, active: { details, start } };
  reportFrameMotion("start", run, details, start);

  function terminal(phase: "cancel" | "finish", segmentId: number, timestamp: number): void {
    const active = run.active;
    if (!active || segmentId !== run.segmentId) return;
    run.active = undefined;
    reportFrameMotion(phase, run, active.details, timestamp, timestamp - active.start);
  }

  return {
    segmentId: 1,
    retarget(details: Segment): number {
      const timestamp = now();
      terminal("cancel", run.segmentId, timestamp);
      run.segmentId += 1;
      run.active = { details, start: timestamp };
      reportFrameMotion("retarget", run, details, timestamp);
      return run.segmentId;
    },
    cancel: (segmentId: number) => terminal("cancel", segmentId, now()),
    finish: (segmentId: number) => terminal("finish", segmentId, now()),
  };
}
