// scripts/browser-settle.ts
/**
 * One settle for every browser check: wait for the animations to end, then for
 * the value that is read to stop changing.
 *
 * A check that reads a shadow, a size or an opacity after a fixed timeout races
 * the transition it is waiting on, and loses that race on a loaded CI machine —
 * a Linux WebKit run read a pressed card shadow at 0.298 of its resting value.
 * This helper has three steps and never returns a mid-flight value:
 *
 * 1. every finite animation and transition running on the target (or the
 *    document, or the element's subtree) has finished. A transition that
 *    starts on a later frame — a child that inherits a colour which is itself
 *    transitioning, and has its own colour transition — is not in the first
 *    snapshot, so after each set the step waits one frame and reads
 *    `getAnimations()` once, for the target subtree, its open shadow roots,
 *    and the document when there is no target, until none are running. An
 *    empty first read is confirmed on the next frame. A frame that arrives
 *    after the 2 s cap is still awaited and rescanned, because a late frame
 *    is what advances a late animation. Under CPU load a visible page's
 *    renderer can be starved past the cap with every animation still
 *    play-pending (no frame has started it); a frame that is the first one
 *    delivered restarts the cap for those animations. A grace timer cancels
 *    the frame wait only for a document the browser reports hidden, so a
 *    background page cannot hang the check. The whole step shares one cap of 2 s;
 * 2. every scroller has stopped — a `scrollTo({behavior: "smooth"})` or a fling
 *    is no Web Animations animation, so the document's scroller and every
 *    scroll container in the target's subtree, open shadow roots included, are
 *    checked for three quiet frame intervals. At the 2 s deadline an idle
 *    document can also pass a final position and event check;
 * 3. the reading passed as `read` is taken once per frame until two consecutive
 *    frames agree, capped at 1 s.
 *
 * A motion the Web Animations API cannot see — a `scrollTo({behavior: "smooth"})`,
 * a rAF spring — starts on a later task, so step 1 would find nothing running
 * and step 3 would read the value at rest before the motion began. For those,
 * pass `until`: the state the motion ends in. It is awaited first, capped like
 * the animations, and then the steps above run from there. It is semantic
 * readiness only; it is not a second scan of the animations.
 *
 * If the deadline beats the next frame, recheck both the captured animations
 * and the current subtree. When both are quiet, any caller-supplied end-state
 * check must still confirm the expected paint.
 *
 *   import { settle } from "./browser-settle";
 *
 *   await page.click(".mtrl-button");
 *   const shadow = await settle(page, { target: ".mtrl-button", read: () => page.evaluate(() =>
 *     getComputedStyle(document.querySelector(".mtrl-button")!).boxShadow) });
 *
 * Waits that are not about animation — a debounce, a show delay, a timer under
 * test — are not this helper's business: keep them, and say in a comment why.
 * Nor is a wait that runs inside `page.evaluate`: that is the page's own task
 * turn, for a MutationObserver or a render, not a wait on a Playwright clock.
 */
import type { Page } from "playwright";

const ANIMATION_CAP_MS = 2_000;
const READ_CAP_MS = 1_000;
// A late frame may still arrive after the animation deadline; this bounds how
// long the helper waits for it before settling on the deadline rescan.
const FRAME_GRACE_MS = 500;

export interface SettleOptions<T> {
  /** A selector to settle; the whole document when omitted. */
  target?: string;
  /** The value that must stop changing, read once per frame. */
  read?: () => Promise<T>;
  /**
   * The state a motion ends in, for a motion the Web Animations API cannot
   * see: a smooth scroll, a rAF spring. It is polled once per frame before
   * the animation step, so the motion is awaited rather than read at zero.
   * A colour transition that starts late is the animation step's own rescan,
   * not this.
   */
  until?: () => Promise<boolean>;
  /** How long the animations may take before the check fails. */
  animationCapMs?: number;
  /** Confirms the expected end state after an animation deadline with no running animations. */
  verifyAnimationEnd?: () => Promise<boolean>;
  /** How long the reading may keep changing before the check fails. */
  readCapMs?: number;
  /** How long the awaited state may take to arrive before the check fails. */
  untilCapMs?: number;
}

/**
 * Waits for the page to be at rest, throws when it never is.
 *
 * @param page - The Playwright page
 * @param options - The target, the reading, the awaited state, and the caps
 * @returns The last reading, when one was asked for
 */
export const settle = async <T = void>(page: Page, options: SettleOptions<T> = {}): Promise<T | undefined> => {
  const { target, read, until, animationCapMs = ANIMATION_CAP_MS, verifyAnimationEnd, readCapMs = READ_CAP_MS, untilCapMs = ANIMATION_CAP_MS } = options;

  const frame = (): Promise<void> => page.evaluate(() => new Promise<void>((done) => requestAnimationFrame(() => done())));

  if (until) {
    const started = Date.now();
    while (!(await until())) {
      if (Date.now() - started > untilCapMs) {
        const last = read ? JSON.stringify(await read().catch(() => null)) : null;
        throw new Error(
          `settle: ${target ?? "the page"} never reached the awaited state after ${untilCapMs} ms${last === null ? "" : ` (last read: ${last})`}`,
        );
      }
      await frame();
    }
  }

  const animations = await page.evaluate(
    async ({ target: selector, cap }) => {
      const root = selector ? document.querySelector(selector) : document;
      if (!root) return "missing" as const;
      // `document.getAnimations()` does not reach a shadow tree's transitions on
      // an element's own render; every open shadow root is asked too, so an
      // element's fade is awaited like the page's. With a target, only its
      // subtree and the shadow roots inside it are asked. The list is built
      // again after each set: a child that inherits a transitioning colour
      // starts its own colour transition on a later frame.
      const scopesOf = (): Array<Element | Document | ShadowRoot> => {
        const scopes: Array<Element | Document | ShadowRoot> = [root];
        const collect = (scope: Element | Document | ShadowRoot): void => {
          for (const element of scope.querySelectorAll("*")) {
            if (!element.shadowRoot) continue;
            scopes.push(element.shadowRoot);
            collect(element.shadowRoot);
          }
        };
        collect(root);
        // The target may itself be a shadow host: its own root is not a
        // descendant, and the element's transitions live in it.
        if (root instanceof Element && root.shadowRoot) {
          scopes.push(root.shadowRoot);
          collect(root.shadowRoot);
        }
        return scopes;
      };
      // A running animation with no end — an indeterminate progress bar, a
      // pulsing badge — never finishes, and a paused one is not moving, so
      // neither is awaited: only what will end is what "settled" means.
      const isRunning = (animation: Animation): boolean =>
        animation.playState === "running" && Number.isFinite(animation.effect?.getComputedTiming().iterations ?? 0);
      const running = (): Animation[] => scopesOf()
        .flatMap((scope) => (scope instanceof Element ? scope.getAnimations({ subtree: true }) : scope.getAnimations()))
        .filter(isRunning);
      let started = performance.now();
      const left = (): number => cap - (performance.now() - started);
      // A document the browser reports hidden renders no frames by design, so a throttled
      // tab or background page must not leave the frame wait pending; a visible page's
      // renderer can be starved under CPU load and is waited for.
      const hidden = (): boolean =>
        document.visibilityState === "hidden" || (document as unknown as { hidden?: boolean }).hidden === true;
      const nextFrame = (remaining: number): Promise<"frame" | "late" | "hidden"> => new Promise((resolve) => {
        // The deadline must not cancel the frame wait: WebKit advances its
        // animation timeline on a frame, so a late frame is what ends a late
        // animation. Report the expired deadline after that frame, and let
        // the fresh scan judge the state it produced. A bounded grace timer
        // cancels the frame only when the document is hidden; a visible page
        // whose renderer has been starved produces the frame when it gets CPU.
        let settled = false;
        let expired = false;
        let grace: ReturnType<typeof setTimeout> | undefined;
        const finish = (outcome: "frame" | "late" | "hidden"): void => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          if (grace !== undefined) clearTimeout(grace);
          resolve(outcome);
        };
        const checkHidden = (): void => {
          if (hidden()) {
            cancelAnimationFrame(frame);
            finish("hidden");
            return;
          }
          grace = setTimeout(checkHidden, FRAME_GRACE_MS);
        };
        const timer = setTimeout(() => {
          expired = true;
          grace = setTimeout(checkHidden, FRAME_GRACE_MS);
        }, Math.max(0, remaining));
        const frame = requestAnimationFrame(() => finish(expired ? "late" : "frame"));
      });
      // Scroller snapshot helpers shared with Step 2: when a page has zero
      // running animations on Frame 0 and Frame 1, zero scroll events, and no
      // element with scrollable overflow, Step 2 can be skipped safely. When
      // scrollable overflow exists, Frame 0 -> Frame 1 counts as quiet interval
      // #1 if no animation ran and scroll position + event count stayed flat.
      const canTrackScroll = typeof document.addEventListener === "function"
        && typeof getComputedStyle === "function";
      const hasScrollableOverflow = (scopes: Array<Element | Document | ShadowRoot>): boolean => {
        if (!canTrackScroll) return true;
        const scroller = document.scrollingElement;
        if (scroller) {
          const sw = (scroller as HTMLElement).scrollWidth;
          const cw = (scroller as HTMLElement).clientWidth;
          const sh = (scroller as HTMLElement).scrollHeight;
          const ch = (scroller as HTMLElement).clientHeight;
          if (typeof sw !== "number" || typeof cw !== "number" || typeof sh !== "number" || typeof ch !== "number") {
            return true;
          }
          if (sw > cw || sh > ch || scroller.scrollLeft !== 0 || scroller.scrollTop !== 0) return true;
        }
        for (const scope of scopes) {
          const elements = scope instanceof Element ? [scope, ...scope.querySelectorAll("*")] : [...scope.querySelectorAll("*")];
          for (const element of elements) {
            if (!(element instanceof HTMLElement)) continue;
            if (element.scrollWidth <= element.clientWidth && element.scrollHeight <= element.clientHeight
              && element.scrollLeft === 0 && element.scrollTop === 0) continue;
            const style = getComputedStyle(element);
            if (/auto|scroll/.test(style.overflowX) || /auto|scroll/.test(style.overflowY)) return true;
          }
        }
        return false;
      };
      const readScroll = (scopes: Array<Element | Document | ShadowRoot>): string => {
        const positions: string[] = [];
        const scroller = document.scrollingElement;
        if (scroller) positions.push(`${scroller.scrollLeft},${scroller.scrollTop}`);
        for (const scope of scopes) {
          const elements = scope instanceof Element ? [scope, ...scope.querySelectorAll("*")] : [...scope.querySelectorAll("*")];
          for (const element of elements) {
            if (!(element instanceof HTMLElement)) continue;
            if (element.scrollWidth <= element.clientWidth && element.scrollHeight <= element.clientHeight) continue;
            const style = getComputedStyle(element);
            if (!/auto|scroll/.test(style.overflowX) && !/auto|scroll/.test(style.overflowY)) continue;
            positions.push(`${element.scrollLeft},${element.scrollTop}`);
          }
        }
        return positions.join("|");
      };
      let scrollEvents = 0;
      const onScroll = (): void => {
        scrollEvents += 1;
      };
      if (canTrackScroll) document.addEventListener("scroll", onScroll, { capture: true, passive: true });
      const initialScopes = scopesOf();
      const overflowBefore = hasScrollableOverflow(initialScopes);
      const scrollBefore = canTrackScroll ? readScroll(initialScopes) : null;
      let pending = running();
      const initiallyIdle = pending.length === 0;
      // The timer can win after the last animation ended but before its frame
      // callback. A fresh scan also catches a child transition that just began.
      const atDeadline = (wait: "animation completion" | "animation confirmation frame") => ({
        wait,
        running: [...new Set([...running(), ...pending.filter(isRunning)])].map(animation => {
          const effect = animation.effect instanceof KeyframeEffect ? animation.effect : null;
          const element = effect?.target;
          const name = animation instanceof CSSTransition ? animation.transitionProperty
            : animation instanceof CSSAnimation ? animation.animationName
            : animation.id || "unnamed animation";
          const subject = element ? `${element.localName}${element.id ? `#${element.id}` : ""}${effect?.pseudoElement ?? ""}` : "";
          return subject ? `${name} on ${subject}` : name;
        }),
      });

      // Frames delivered inside the current cap window. A late frame after at most one frame
      // means the renderer was starved for the window rather than the animation running long;
      // the late frame is the first one the animations got, so the cap restarts from it.
      let framesSinceStart = 0;
      try {
        for (;;) {
          // WebKit can report a finished card ripple while its finished promise
          // is still pending. Check only the captured animations between scans.
          while (pending.some(animation => animation.playState === "running")) {
            const outcome = await nextFrame(left());
            if (outcome === "hidden") return atDeadline("animation completion");
            if (outcome === "frame") {
              framesSinceStart++;
              continue;
            }
            // A late frame: animations may have finished on it, or a starved renderer
            // delivered its first frame and started a play-pending animation.
            if (!pending.some(isRunning)) break;
            if (framesSinceStart <= 1) {
              started = performance.now();
              framesSinceStart = 1;
              continue;
            }
            return atDeadline("animation completion");
          }
          // Confirm on the next frame so a later transition joins the next batch.
          const confirm = await nextFrame(left());
          if (confirm === "hidden" || confirm === "late" || left() <= 0) {
            return atDeadline("animation confirmation frame");
          }
          framesSinceStart++;
          const nextScopes = scopesOf();
          pending = nextScopes
            .flatMap((scope) => (scope instanceof Element ? scope.getAnimations({ subtree: true }) : scope.getAnimations()))
            .filter(isRunning);
          if (pending.length === 0) {
            if (!canTrackScroll) return "finished" as const;
            const overflowAfter = hasScrollableOverflow(nextScopes);
            const scrollAfter = readScroll(nextScopes);
            const quietScroll = scrollEvents === 0 && scrollBefore !== null && scrollAfter === scrollBefore;
            const skipScroll = initiallyIdle && !overflowBefore && !overflowAfter && quietScroll;
            const idleScrollPos = initiallyIdle && quietScroll ? scrollAfter : null;
            return { status: "finished" as const, skipScroll, idleScrollPos };
          }
        }
      } finally {
        if (canTrackScroll) document.removeEventListener("scroll", onScroll, { capture: true } as EventListenerOptions);
      }
    },
    { target: target ?? null, cap: animationCapMs },
  );
  if (animations === "missing") throw new Error(`settle: ${target} is not in the page`);
  if (typeof animations === "object" && "wait" in animations) {
    const { wait, running } = animations;
    if (running.length || (verifyAnimationEnd && !await verifyAnimationEnd())) {
      throw new Error(
        `settle: ${target ?? "the document"} timed out waiting for ${wait} after ${animationCapMs} ms (running animations: ${running.join(", ") || "none"})`,
      );
    }
  }

  const skipScroll = typeof animations === "object" && "skipScroll" in animations && animations.skipScroll;
  const priorScrollPos = typeof animations === "object" && "idleScrollPos" in animations ? animations.idleScrollPos : null;

  // A smooth scroll is invisible to the animation step above: when any
  // container has scrollable overflow (or scroll activity occurred during Step 1),
  // every scroller is checked for three consecutive quiet frame intervals.
  if (!skipScroll) {
    const scrolled = await page.evaluate(
      async ({ target: selector, cap, priorPos }) => {
        const root = selector ? document.querySelector(selector) : document;
        if (!root) return "missing" as const;
        const scopes: Array<Element | Document | ShadowRoot> = [root];
        const collect = (scope: Element | Document | ShadowRoot): void => {
          for (const element of scope.querySelectorAll("*")) {
            if (!element.shadowRoot) continue;
            scopes.push(element.shadowRoot);
            collect(element.shadowRoot);
          }
        };
        collect(root);
        // The target may itself be a shadow host: its own root is not a descendant.
        if (root instanceof Element && root.shadowRoot) {
          scopes.push(root.shadowRoot);
          collect(root.shadowRoot);
        }
        const read = (): string => {
          const positions: string[] = [];
          const scroller = document.scrollingElement;
          if (scroller) positions.push(`${scroller.scrollLeft},${scroller.scrollTop}`);
          for (const scope of scopes) {
            const elements = scope instanceof Element ? [scope, ...scope.querySelectorAll("*")] : [...scope.querySelectorAll("*")];
            for (const element of elements) {
              if (!(element instanceof HTMLElement)) continue;
              if (element.scrollWidth <= element.clientWidth && element.scrollHeight <= element.clientHeight) continue;
              const style = getComputedStyle(element);
              if (!/auto|scroll/.test(style.overflowX) && !/auto|scroll/.test(style.overflowY)) continue;
              positions.push(`${element.scrollLeft},${element.scrollTop}`);
            }
          }
          return positions.join("|");
        };
        // WebKit scrolls smooth scrolls on the compositor, so its JS-visible
        // position can repeat mid-flight: a scroll event counts as motion too.
        let events = 0;
        const onScroll = (): void => {
          events += 1;
        };
        document.addEventListener("scroll", onScroll, { capture: true, passive: true });
        const sample = (): Promise<{ position: string; events: number }> =>
          new Promise((done) => requestAnimationFrame(() => done({ position: read(), events })));
        const started = Date.now();
        // When Step 1 already observed one full quiet frame interval with no
        // animations and no scroll events, count it toward the three quiet
        // intervals only if the first sample here still matches `priorPos`.
        let previous = await sample();
        let stable = priorPos !== null && previous.events === 0 && previous.position === priorPos ? 1 : 0;
        let idle = priorPos === null || stable === 1;
        try {
          for (;;) {
            const next = await sample();
            const quiet = next.position === previous.position && next.events === previous.events;
            idle &&= quiet;
            stable = quiet ? stable + 1 : 0;
            // Three quiet frames: a scroll that has not begun yet starts within
            // the first, and a compositor-driven one keeps firing events.
            if (stable >= 3) return "settled";
            if (Date.now() - started > cap) {
              // A delayed frame can consume the whole budget. Only a document
              // that never moved or fired a scroll event can take this shortcut.
              const position = read();
              if (idle && events === 0 && position === next.position) return "settled";
              return `scrolling:${position}`;
            }
            previous = next;
          }
        } finally {
          document.removeEventListener("scroll", onScroll, { capture: true } as EventListenerOptions);
        }
      },
      { target: target ?? null, cap: animationCapMs, priorPos: priorScrollPos },
    );
    if (scrolled === "missing") throw new Error(`settle: ${target} is not in the page`);
    if (scrolled !== "settled") {
      throw new Error(`settle: ${target ?? "the document"} was still scrolling after ${animationCapMs} ms (${scrolled.slice("scrolling:".length)})`);
    }
  }
  if (!read) return undefined;

  const started = Date.now();
  let previous = JSON.stringify(await read());
  for (;;) {
    await frame();
    const next = JSON.stringify(await read());
    if (next === previous) return JSON.parse(next) as T;
    if (Date.now() - started > readCapMs) {
      throw new Error(`settle: ${target ?? "the document"} kept changing after ${readCapMs} ms (${next})`);
    }
    previous = next;
  }
};
