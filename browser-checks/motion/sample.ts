import { compare, seekTimes, type Expected } from "./compare";
import { reverseFactor, type Curve } from "./reference";

interface Plan {
  duration: number;
  times: number[];
  interrupt: boolean;
  live: boolean;
  reduced: boolean;
}

interface Run<T> {
  before: T;
  sync: T;
  frames: { time: number; wall?: number; value: T }[];
  final: T;
  live: boolean;
  animations: number;
}

interface Operation<T> {
  read(): T;
  act(): void;
  transitions(): Animation[];
}

interface Cycle<T> {
  open: Run<T>;
  close: Run<T>;
  halfway: Run<T>;
  reverse: Run<T>;
  live: { open: Run<T>; close: Run<T> } | null;
}

export type MotionWindow = Window & {
  sampleMotion<T>(operation: Operation<T>, plan: Plan): Promise<Run<T>>;
  sampleToggle<T>(op: Omit<Operation<T>, "act"> & { toggle(open: boolean): void }, plans: ReturnType<typeof togglePlans>): Promise<Cycle<T>>;
};

export function plan(curve: Curve, options: {
  critical?: number[];
  until?: number;
  factor?: number;
  reduced?: boolean;
  live?: boolean;
} = {}): Plan {
  const { critical = [], factor = 1, reduced = false, live = false } = options;
  const duration = curve.duration * factor;
  const end = options.until ?? duration;
  const extra = critical.map(t => t * factor).filter(t => t > 0 && t < end);
  const times = [...new Set([...seekTimes(end), ...extra])].sort((a, b) => a - b);
  return { duration, times, interrupt: !reduced && end < duration, live, reduced };
}

export function togglePlans(curve: Curve, reduced: boolean, until: number, critical: number[]) {
  const factor = reverseFactor(curve.at(until));
  return {
    full: plan(curve, { reduced, critical }),
    halfway: plan(curve, { reduced, critical, until }),
    reverse: plan(curve, { reduced, critical, factor }),
    live: plan(curve, { live: true }),
  };
}

// Installed once in the test document. Playwright serializes this function,
// so keep its dependencies inside it. The fixture owns the action and edges.
export function installSampler(): void {
  const w = window as unknown as MotionWindow;
  w.sampleToggle = async ({ toggle, ...op }, plans) => {
    const take = (open: boolean, plan: Plan) => w.sampleMotion({ ...op, act: () => toggle(open) }, plan);
    const open = await take(true, plans.full);
    const close = await take(false, plans.full);
    const halfway = await take(true, plans.halfway);
    const reverse = await take(false, plans.reverse);
    const live = plans.full.reduced ? null : { open: await take(true, plans.live), close: await take(false, plans.live) };
    return { open, close, halfway, reverse, live };
  };
  w.sampleMotion = async <T>({ read, act, transitions }: Operation<T>, plan: Plan) => {
    const before = read();
    const started = performance.now();
    act();
    const sync = read(); // Flush placement before a late frame can mask a jump.
    const active = transitions();
    const frames: Run<T>["frames"] = [];
    let request = 0;
    let timer = 0;
    const frame = () => new Promise<void>(resolve => { request = requestAnimationFrame(() => resolve()); });
    const capture = async () => {
      if (plan.reduced) {
        if (active.length) throw new Error("Motion started under reduction");
      } else {
        const endOf = (a: Animation) => Number(a.effect!.getComputedTiming().endTime);
        // A delayed visibility flip may outlive the reversing grid track.
        const clock = active
          .filter(a => !(a instanceof CSSTransition && a.transitionProperty === "visibility"))
          .sort((a, b) => endOf(b) - endOf(a))[0];
        if (!clock || Math.abs(endOf(clock) - plan.duration) > 1) {
          throw new Error(`Expected ${plan.duration} ms, observed ${active.map(endOf).join(", ") || "no transition"}`);
        }
        if (plan.live) {
          // A pending CSS transition can report zero over multiple callbacks.
          // Start reading on activation, still timing the wait from act().
          await clock.ready;
          do {
            await frame();
            // The sheet drops its max-height transition on completion. Gecko
            // then returns null, not another frame at zero. The last observed
            // time must still cover the end window and final is read afresh.
            if (clock.currentTime === null) break;
            const time = Math.min(plan.duration, Number(clock.currentTime));
            frames.push({ time, wall: performance.now() - started, value: read() });
          } while (clock.playState === "running");
        } else {
          for (const a of active) {
            a.pause();
            a.currentTime = 0;
          }
          await Promise.all(active.map(a => a.ready));
          for (const time of plan.times) {
            for (const a of active) a.currentTime = Math.min(time, endOf(a));
            frames.push({ time, value: read() });
          }
          if (plan.interrupt) {
            // Keep the seek position until the synchronous reversal. Gecko
            // can otherwise restart a paused transition from wall time.
            for (const a of active) {
              const time = Number(a.currentTime);
              a.playbackRate = 0.001;
              a.startTime = Number(document.timeline.currentTime) - time / a.playbackRate;
            }
          } else {
            for (const a of active) a.finish();
          }
        }
      }
      if (!plan.interrupt) {
        await frame();
        await frame();
        if (transitions().some(a => a.playState === "running" || a.playState === "paused")) {
          throw new Error("A sampled transition survived cleanup");
        }
      }
      return { before, sync, frames, final: read(), live: plan.live, animations: active.length };
    };
    // A stalled frame clock cannot enforce its own deadline.
    const deadline = new Promise<never>((_, reject) => {
      timer = window.setTimeout(() => reject(new Error(`Motion stalled after ${frames.length} samples`)),
        Math.max(900, plan.duration + 450));
    });
    try {
      return await Promise.race([capture(), deadline]);
    } catch (error) {
      for (const a of active) a.cancel();
      throw error;
    } finally {
      clearTimeout(timer);
      cancelAnimationFrame(request);
    }
  };
}

export function checkPath<T>(name: string, run: Run<T>, edge: (value: T) => number, expected: Expected): void {
  const frames = run.frames.map(f => ({ ...f, value: edge(f.value) }));
  const failures = compare({
    before: edge(run.before), sync: edge(run.sync), frames, final: edge(run.final), live: run.live,
  }, expected);
  if (!failures.length) return;
  const error = (f: typeof failures[number]) => Math.abs(f.actual - f.expected);
  const worst = failures.reduce((a, b) => error(a) >= error(b) ? a : b);
  const i = frames.findIndex(f => f.time >= worst.time);
  const neighbours = i < 0 ? frames.slice(-3) : frames.slice(Math.max(0, i - 1), i + 2);
  const revision = process.env.GITHUB_SHA ?? Bun.spawnSync(["git", "rev-parse", "HEAD"]).stdout.toString().trim();
  throw new Error(`${name} at ${revision}, target ${expected.to}. ${JSON.stringify({
    kinds: [...new Set(failures.map(f => f.kind))], worst, error: error(worst), neighbours,
  })}`);
}

export function checkToggle<T>(name: string, cycles: Cycle<T>, edge: (value: T) => number, expected: Expected, until: number) {
  const { open, close, halfway, reverse, live } = cycles;
  const closing = { ...expected, from: expected.to, to: expected.from };
  checkPath(name + " open", open, edge, expected);
  checkPath(name + " close", close, edge, closing);
  checkPath(name + " interrupted", halfway, edge, { ...expected, until });
  checkPath(name + " reversed", reverse, edge, {
    ...closing, from: expected.reduced ? expected.to : edge(halfway.final), factor: reverseFactor(expected.curve.at(until)),
  });
  if (live) {
    checkPath(name + " live open", live.open, edge, expected);
    checkPath(name + " live close", live.close, edge, closing);
  }
}
