// browser-checks/bottom-sheet-motion.pw.ts
//
// #2292: the top of a bottom sheet's container, sampled on every frame.
// Opening and closing are one movement on the spring (no jump in the first
// frames, no step backwards before the target, and nothing past the target
// beyond the spring's own 1.5% of the travel plus 1px). Expanding and
// collapsing use the whole spring, to the content's real height. Checked for
// standard and modal sheets, with and without a peek height, closed while it
// opens, released halfway through a drag, and under reduced motion.
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { compileString, Logger } from "sass";
import { engines, expect, test, type Page } from "./fixtures";

engines("chromium", "firefox", "webkit");
test.use({ viewport: { width: 800, height: 920 } });

interface Frame {
  t: number;
  top: number;
  height: number;
}

interface Mark {
  index: number;
  time: number;
  top: number;
  afterTop: number;
}

interface Host extends HTMLElement {
  show: () => unknown;
  close: () => unknown;
  expand: () => unknown;
  collapse: () => unknown;
}

type FixtureWindow = Window & {
  defineBottomSheet: typeof import("../src/elements/bottom-sheet").defineBottomSheet;
  __bm: {
    mount: (modal: boolean, peek: number | null, handle?: boolean) => void;
    host: () => Host;
    top: () => number;
    state: () => { open: boolean; expanded: boolean };
    expandedVar: () => string;
    transition: (property: "max-height" | "transform") => CSSTransition;
    dragMark?: Mark;
    expectedTop: (rest: "hidden" | "partial" | "expanded", peek: number | null) => number;
    start: () => void;
    mark: (top?: number) => Mark;
    finish: (options?: { minMs?: number; timeout?: number }) => Promise<Frame[]>;
  };
};

const root = resolve(import.meta.dir, "..");
const compile = (source: string): string =>
  compileString(`@use "${source}";`, { loadPaths: [resolve(root, "src/styles")], style: "compressed", logger: Logger.silent }).css;

let js: string;
let theme: string;
let sheetCss: string;

test.beforeAll(async () => {
  theme = compile("themes/baseline");
  sheetCss = compile("components/bottom-sheet");
  const virtualEntry = "bottom-sheet-motion-entry.ts";
  const bundle = await Bun.build({
    entrypoints: [virtualEntry],
    target: "browser",
    format: "iife",
    plugins: [{
      name: "bottom-sheet-motion-fixture",
      setup(build) {
        build.onResolve({ filter: /^bottom-sheet-motion-entry\.ts$/ }, () => ({ path: virtualEntry, namespace: "bottom-sheet-motion" }));
        build.onLoad({ filter: /.*/, namespace: "bottom-sheet-motion" }, () => ({
          contents: `
            import { defineBottomSheet } from ${JSON.stringify(resolve(root, "src/elements/bottom-sheet.ts"))};
            import { registerStyles } from ${JSON.stringify(resolve(root, "src/elements/styles.ts"))};
            registerStyles({ "bottom-sheet": ${JSON.stringify(sheetCss)} });
            Object.assign(window, { defineBottomSheet });
          `,
          loader: "ts",
        }));
      },
    }],
  });
  assert(bundle.success, String(bundle.logs));
  js = (await bundle.outputs[0]!.text()).replaceAll("\u0000", "\\u0000");
});

const installHelpers = async (page: Page): Promise<void> => {
  await page.evaluate(() => {
    const w = window as unknown as FixtureWindow;
    let frames: Frame[] = [];
    let recording = false;
    let host: Host | null = null;
    const container = (): HTMLElement => host!.shadowRoot!.querySelector<HTMLElement>(".mtrl-bottom-sheet__container")!;
    const readFrame = (): Frame => {
      const rect = container().getBoundingClientRect();
      return { t: performance.now(), top: rect.top, height: rect.height };
    };
    const transition = (property: "max-height" | "transform"): CSSTransition => {
      const match = container().getAnimations().find((animation): animation is CSSTransition =>
        (animation as Partial<CSSTransition>).transitionProperty === property && animation.playState === "running");
      if (!match) throw new Error(`The sheet has no running ${property} transition`);
      return match;
    };
    const step = (): void => {
      if (!recording) return;
      frames.push(readFrame());
      requestAnimationFrame(step);
    };

    w.__bm = {
      mount(modal, peek, handle = true) {
        document.querySelector("#stage")!.replaceChildren();
        host = document.createElement("m-bottom-sheet") as Host;
        if (modal) {
          host.setAttribute("variant", "modal");
          host.setAttribute("modal", "");
        }
        if (peek !== null) host.setAttribute("peek-height", String(peek));
        if (!handle) host.setAttribute("no-drag-handle", "");
        host.setAttribute("headline", "Share");
        const body = document.createElement("div");
        body.style.height = "560px";
        body.textContent = "Notes";
        host.append(body);
        document.querySelector("#stage")!.append(host);
      },
      host: () => host!,
      top: () => container().getBoundingClientRect().top,
      state: () => ({ open: host!.hasAttribute("open"), expanded: host!.hasAttribute("expanded") }),
      expandedVar: () => container().style.getPropertyValue("--mtrl-bottom-sheet-expanded-height"),
      transition,
      expectedTop(rest, peek) {
        const viewport = window.innerHeight;
        if (rest === "hidden") return viewport;
        const box = container();
        const content = box.querySelector<HTMLElement>(".mtrl-bottom-sheet__content")!;
        const boxStyle = getComputedStyle(box);
        let natural = (Number.parseFloat(boxStyle.paddingTop) || 0) + (Number.parseFloat(boxStyle.paddingBottom) || 0);
        for (const child of Array.from(box.children)) {
          const el = child as HTMLElement;
          const childStyle = getComputedStyle(el);
          const margins = (Number.parseFloat(childStyle.marginTop) || 0) + (Number.parseFloat(childStyle.marginBottom) || 0);
          natural += el === content ? Math.max(el.scrollHeight, el.offsetHeight) : el.offsetHeight;
          natural += margins;
        }
        const computed = getComputedStyle(box);
        const clearance = Number.parseFloat(computed.getPropertyValue("--mtrl-bottom-sheet-top-clearance")) ||
          Number.parseFloat(computed.getPropertyValue("--mtrl-bottom-sheet-top-clearance-default")) || 0;
        const expandedCap = Math.max(0, viewport - clearance);
        const cap = rest === "expanded" ? expandedCap : Math.min(peek ?? viewport * 0.5, expandedCap);
        return viewport - Math.min(natural, cap);
      },
      start() {
        frames = [];
        recording = true;
        requestAnimationFrame(step);
      },
      mark(top) {
        return {
          index: frames.length,
          time: performance.now(),
          top: top ?? container().getBoundingClientRect().top,
          afterTop: container().getBoundingClientRect().top,
        };
      },
      finish({ minMs = 0, timeout = 900 } = {}) {
        return new Promise<Frame[]>((resolve) => {
          const begin = performance.now();
          let last = container().getBoundingClientRect().top;
          let stable = 0;
          const check = (): void => {
            const now = performance.now();
            const top = container().getBoundingClientRect().top;
            if (Math.abs(top - last) <= 0.2) stable += 1;
            else stable = 0;
            last = top;
            const running = container().getAnimations().some((animation) => {
              const property = (animation as Partial<CSSTransition>).transitionProperty;
              return (property === "transform" || property === "max-height") && animation.playState === "running";
            });
            if ((now - begin >= minMs && stable >= 4 && !running) || now - begin >= timeout) {
              if (recording) frames.push(readFrame());
              recording = false;
              resolve(frames);
              return;
            }
            requestAnimationFrame(check);
          };
          requestAnimationFrame(check);
        });
      },
    };
  });
};

const openPage = async (page: Page): Promise<void> => {
  await page.setContent('<!doctype html><html lang="en" data-theme="baseline"><body style="margin:0;padding:0"><div id="stage"></div></body></html>');
  await page.addStyleTag({ content: theme });
  await page.addScriptTag({ content: js });
  await page.evaluate(() => (window as unknown as FixtureWindow).defineBottomSheet());
  await installHelpers(page);
};

const quietFrames = async (page: Page): Promise<void> => {
  await page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
};

const mount = async (page: Page, modal: boolean, peek: number | null, handle = true): Promise<void> => {
  await page.evaluate(({ modal, peek, handle }) => (window as unknown as FixtureWindow).__bm.mount(modal, peek, handle), { modal, peek, handle });
  await quietFrames(page);
};

const act = async (page: Page, action: "show" | "close" | "expand" | "collapse"): Promise<Mark> => {
  await page.evaluate(() => (window as unknown as FixtureWindow).__bm.start());
  await quietFrames(page);
  return page.evaluate((name) => {
    const bm = (window as unknown as FixtureWindow).__bm;
    const before = bm.top();
    bm.host()[name]();
    return bm.mark(before);
  }, action);
};

const settle = async (page: Page): Promise<number> => {
  return page.evaluate(() => (window as unknown as FixtureWindow).__bm.finish().then(() => (window as unknown as FixtureWindow).__bm.top()));
};

interface MotionOptions {
  minReachMs?: number;
  withinByMs?: number;
  target: number;
}

const checkMotion = (label: string, frames: Frame[], mark: Mark, options: MotionOptions): string[] => {
  const failures: string[] = [];
  const post = frames.slice(mark.index);
  if (post.length < 2) {
    failures.push(`${label}: too few frames (${frames.length})`);
    return failures;
  }
  const target = options.target;
  const before = mark.top;
  const after = mark.afterTop;
  const rough = target - before;
  if (Math.abs(rough) > 1) {
    const roughSign = Math.sign(rough);
    if ((after - before) * roughSign < -Math.max(3, 0.25 * Math.abs(rough))) {
      failures.push(`${label}: moves backwards on the action (${before.toFixed(1)} -> ${after.toFixed(1)}, target ${target.toFixed(1)})`);
    }
    if (Math.abs(after - before) > Math.max(0.4 * Math.abs(rough) + 2, 4)) {
      failures.push(`${label}: jumps on the action (${before.toFixed(1)} -> ${after.toFixed(1)}, target ${target.toFixed(1)})`);
    }
  }
  const start = after;
  const travel = target - start;
  if (Math.abs(travel) < 1) {
    failures.push(`${label}: no movement (${start} -> ${target})`);
    return failures;
  }
  const sign = Math.sign(travel);
  const allowance = 0.015 * Math.abs(travel) + 1;
  const initial = post[0]!;
  const delta = initial.top - start;
  if (delta * sign < -0.5) failures.push(`${label}: first sample moves backwards (${start} -> ${initial.top}, target ${target})`);
  // The spring's early travel bound is meaningful only if we actually sampled
  // its first 25 ms. A later sample can include several updates.
  const dt = initial.t - mark.time;
  if (dt <= 25 && Math.abs(delta) > 0.4 * Math.abs(travel) + 2) {
    failures.push(`${label}: first sample jumps ${delta.toFixed(1)} px of ${travel.toFixed(1)} in ${dt.toFixed(1)} ms`);
  }
  let prev = start;
  let maxBeyond = 0;
  let reachedTarget = false;
  for (const frame of post) {
    const delta = frame.top - prev;
    const remaining = (target - prev) * sign;
    if (!reachedTarget && remaining > 0.5 && delta * sign < -0.5) {
      failures.push(`${label}: step backwards before the target (${prev.toFixed(1)} -> ${frame.top.toFixed(1)}, target ${target.toFixed(1)})`);
      break;
    }
    const beyond = (frame.top - target) * sign;
    reachedTarget ||= beyond >= -0.5;
    maxBeyond = Math.max(maxBeyond, beyond);
    prev = frame.top;
  }
  if (maxBeyond > allowance + 0.01) {
    failures.push(`${label}: ${maxBeyond.toFixed(1)} px past the target (allowance ${allowance.toFixed(1)})`);
  }
  const last = post[post.length - 1]!.top;
  if (Math.abs(last - target) > 0.5) {
    failures.push(`${label}: ended at ${last.toFixed(1)}, not the expected edge ${target.toFixed(1)}`);
  }
  if (options.minReachMs !== undefined || options.withinByMs !== undefined) {
    const settledIndex = post.findIndex((frame) => Math.abs(frame.top - target) <= 1);
    const settledFrame = post[settledIndex];
    const reach = settledFrame ? settledFrame.t - mark.time : Number.POSITIVE_INFINITY;
    if (options.minReachMs !== undefined && reach < options.minReachMs) {
      failures.push(`${label}: reached the target in ${reach.toFixed(0)} ms, before the spring (${options.minReachMs} ms)`);
    }
    // A missed sample can hide the actual arrival. Fail a late crossing only
    // when an observed off-target position is already beyond the time limit.
    const lastOutside = settledIndex === -1 ? post.at(-1) : post[settledIndex - 1];
    if (options.withinByMs !== undefined && lastOutside && lastOutside.t - mark.time > options.withinByMs) {
      failures.push(`${label}: still off target at ${(lastOutside.t - mark.time).toFixed(0)} ms (limit ${options.withinByMs} ms)`);
    }
  }
  return failures;
};

const dragRelease = async (page: Page): Promise<Mark> => {
  const handle = page.locator(".mtrl-bottom-sheet__handle");
  const box = await handle.boundingBox();
  assert(box, "drag handle has no box");
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  const steps = 10;
  for (let step = 1; step <= steps; step += 1) {
    await page.mouse.move(x, y - 25 * step);
    await page.waitForTimeout(30); // stays: pointer pacing inside a drag
  }
  await page.waitForTimeout(130); // stays: still before release, velocity zero
  await handle.evaluate((node) => {
    const bm = (window as unknown as FixtureWindow).__bm;
    let before = 0;
    node.addEventListener("pointerup", () => { before = bm.top(); }, { once: true, capture: true });
    node.addEventListener("pointerup", () => { bm.dragMark = bm.mark(before); }, { once: true });
  });
  await page.mouse.up();
  const mark = await page.evaluate(() => (window as unknown as FixtureWindow).__bm.dragMark);
  assert(mark, "the release was sampled on pointerup");
  return mark;
};

test("bottom sheet container top follows the spring on every frame", async ({ page }) => {
  await openPage(page);
  const failures: string[] = [];
  for (const modal of [false, true]) {
    for (const peek of [212, null]) {
      const tag = `${modal ? "modal" : "standard"} ${peek === null ? "no peek" : `peek ${peek}`}`;
      const mountPartial = async () => {
        await mount(page, modal, peek);
        await page.evaluate(() => (window as unknown as FixtureWindow).__bm.host().show());
        await settle(page);
      };
      const mountExpanded = async () => {
        await mount(page, modal, peek);
        await page.evaluate(() => {
          const host = (window as unknown as FixtureWindow).__bm.host();
          host.setAttribute("expanded", "");
          host.setAttribute("open", "");
        });
        await settle(page);
      };

      const restTop = (rest: "hidden" | "partial" | "expanded") =>
        page.evaluate(({ rest, peek }) => (window as unknown as FixtureWindow).__bm.expectedTop(rest, peek), { rest, peek });

      // Open: hidden -> partial.
      {
        await mount(page, modal, peek);
        const mark = await act(page, "show");
        const frames = await page.evaluate(() => (window as unknown as FixtureWindow).__bm.finish());
        failures.push(...checkMotion(`${tag} open`, frames, mark, { target: await restTop("partial") }));
        const state = await page.evaluate(() => (window as unknown as FixtureWindow).__bm.state());
        expect(state, `${tag} open state`).toEqual({ open: true, expanded: false });
      }

      // Close: partial -> hidden.
      {
        await mountPartial();
        const mark = await act(page, "close");
        const frames = await page.evaluate(() => (window as unknown as FixtureWindow).__bm.finish());
        failures.push(...checkMotion(`${tag} close`, frames, mark, { target: await restTop("hidden") }));
        expect(await page.evaluate(() => (window as unknown as FixtureWindow).__bm.state()), `${tag} close state`).toEqual({ open: false, expanded: false });
      }

      // Expand: partial -> expanded, the whole spatial spring.
      {
        await mountPartial();
        const mark = await act(page, "expand");
        const frames = await page.evaluate(() => (window as unknown as FixtureWindow).__bm.finish());
        failures.push(...checkMotion(`${tag} expand`, frames, mark, { minReachMs: 150, withinByMs: 420, target: await restTop("expanded") }));
        expect(await page.evaluate(() => (window as unknown as FixtureWindow).__bm.state()), `${tag} expand state`).toEqual({ open: true, expanded: true });
      }

      // Collapse: expanded -> partial.
      {
        await mountExpanded();
        const mark = await act(page, "collapse");
        const frames = await page.evaluate(() => (window as unknown as FixtureWindow).__bm.finish());
        failures.push(...checkMotion(`${tag} collapse`, frames, mark, { minReachMs: 150, target: await restTop("partial") }));
        expect(await page.evaluate(() => (window as unknown as FixtureWindow).__bm.state()), `${tag} collapse state`).toEqual({ open: true, expanded: false });
      }

      // Closed while it opens: the close reverses from where the sheet is and
      // reaches hidden without a jump or moving back up.
      {
        await mount(page, modal, peek);
        await page.evaluate(() => (window as unknown as FixtureWindow).__bm.start());
        await quietFrames(page);
        const mark = await page.evaluate(() => {
          const bm = (window as unknown as FixtureWindow).__bm;
          bm.host().show();
          bm.transition("transform").currentTime = 70;
          const before = bm.top();
          bm.host().close();
          return bm.mark(before);
        });
        const frames = await page.evaluate(() => (window as unknown as FixtureWindow).__bm.finish());
        failures.push(...checkMotion(`${tag} closed while opening`, frames, mark, { target: await restTop("hidden") }));
        expect(await page.evaluate(() => (window as unknown as FixtureWindow).__bm.state()), `${tag} closed while opening state`).toEqual({ open: false, expanded: false });
      }

      // Drag released halfway, slowly (velocity zero): settles on the nearest anchor.
      if (modal === false && peek === 212) {
        await mountPartial();
        await page.evaluate(() => (window as unknown as FixtureWindow).__bm.start());
        const mark = await dragRelease(page);
        const frames = await page.evaluate(() => (window as unknown as FixtureWindow).__bm.finish());
        failures.push(...checkMotion(`${tag} drag released halfway`, frames, mark, { minReachMs: 150, withinByMs: 420, target: await restTop("expanded") }));
        expect(await page.evaluate(() => (window as unknown as FixtureWindow).__bm.state()), `${tag} drag state`).toEqual({ open: true, expanded: true });
      }
    }
  }
  assert.equal(failures.length, 0, `Bottom sheet motion failures:\n${failures.join("\n")}`);
  console.log("bottom sheet motion: every container top follows the spring.");
});

test("bottom sheet motion holds at rest: no handle, growing content, resize and rapid reopen", async ({ page }) => {
  await openPage(page);
  const failures: string[] = [];
  const restTop = (rest: "hidden" | "partial" | "expanded", peek: number | null) =>
    page.evaluate(({ rest, peek }) => (window as unknown as FixtureWindow).__bm.expectedTop(rest, peek), { rest, peek });

  // No handle: the 24px container padding is part of the measured height.
  {
    await mount(page, false, 212, false);
    await page.evaluate(() => (window as unknown as FixtureWindow).__bm.host().show());
    await settle(page);
    const markExpand = await act(page, "expand");
    const expandFrames = await page.evaluate(() => (window as unknown as FixtureWindow).__bm.finish());
    failures.push(...checkMotion("no handle expand", expandFrames, markExpand, { minReachMs: 150, withinByMs: 420, target: await restTop("expanded", 212) }));
    if ((await page.evaluate(() => (window as unknown as FixtureWindow).__bm.expandedVar())) !== "") {
      failures.push("no handle expand: measured height stayed inline at rest");
    }
    const markCollapse = await act(page, "collapse");
    const collapseFrames = await page.evaluate(() => (window as unknown as FixtureWindow).__bm.finish());
    failures.push(...checkMotion("no handle collapse", collapseFrames, markCollapse, { minReachMs: 150, target: await restTop("partial", 212) }));
    if ((await page.evaluate(() => (window as unknown as FixtureWindow).__bm.expandedVar())) !== "") {
      failures.push("no handle collapse: measured height stayed inline at rest");
    }
  }

  // Children added while expanded: at rest the expanded cap stands and the sheet grows.
  {
    await mount(page, false, 212);
    await page.evaluate(() => (window as unknown as FixtureWindow).__bm.host().show());
    await settle(page);
    await act(page, "expand");
    await page.evaluate(() => (window as unknown as FixtureWindow).__bm.finish());
    const before = await page.evaluate(() => (window as unknown as FixtureWindow).__bm.top());
    await page.evaluate(async () => {
      const host = (window as unknown as FixtureWindow).__bm.host();
      const extra = document.createElement("div");
      extra.style.height = "120px";
      extra.textContent = "More";
      host.append(extra);
      await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
    });
    const after = await page.evaluate(() => (window as unknown as FixtureWindow).__bm.top());
    const expected = await restTop("expanded", 212);
    if (Math.abs(after - expected) > 0.6) failures.push(`content added while expanded: top ${after.toFixed(1)} not ${expected.toFixed(1)}`);
    if (!(after < before - 70)) failures.push(`content added while expanded: did not grow (${before.toFixed(1)} -> ${after.toFixed(1)})`);
    if ((await page.evaluate(() => (window as unknown as FixtureWindow).__bm.expandedVar())) !== "") {
      failures.push("content added while expanded: measured height stayed inline");
    }
  }

  // Resize while open: the rest cap follows the sheet's own viewport.
  {
    await mount(page, false, 212);
    await page.evaluate(() => {
      const host = (window as unknown as FixtureWindow).__bm.host();
      host.setAttribute("expanded", "");
      host.setAttribute("open", "");
    });
    await settle(page);
    await page.setViewportSize({ width: 800, height: 700 });
    await quietFrames(page);
    await quietFrames(page);
    const shrunk = await page.evaluate(() => (window as unknown as FixtureWindow).__bm.top());
    const expectedShrunk = await restTop("expanded", 212);
    if (Math.abs(shrunk - expectedShrunk) > 0.6) failures.push(`resize while expanded: top ${shrunk.toFixed(1)} not ${expectedShrunk.toFixed(1)}`);
    expect(await page.evaluate(() => (window as unknown as FixtureWindow).__bm.state()), "resize state").toEqual({ open: true, expanded: true });
    await page.setViewportSize({ width: 800, height: 920 });
    await quietFrames(page);
    await quietFrames(page);
    const back = await page.evaluate(() => (window as unknown as FixtureWindow).__bm.top());
    const expectedBack = await restTop("expanded", 212);
    if (Math.abs(back - expectedBack) > 0.6) failures.push(`resize back: top ${back.toFixed(1)} not ${expectedBack.toFixed(1)}`);
  }

  // Open, close and open again mid-flight: no jump and the final place is partial.
  {
    await mount(page, false, 212);
    await quietFrames(page);
    const reversals = await page.evaluate(() => {
      const bm = (window as unknown as FixtureWindow).__bm;
      const host = bm.host();
      host.show();
      bm.transition("transform").currentTime = 70;
      const beforeClose = bm.top();
      host.close();
      const close = bm.mark(beforeClose);
      bm.transition("transform").currentTime = 70;
      const beforeReopen = bm.top();
      host.show();
      return { close, reopen: bm.mark(beforeReopen) };
    });
    for (const [action, mark] of Object.entries(reversals)) {
      if (Math.abs(mark.afterTop - mark.top) > 1) {
        failures.push(`rapid ${action}: jumps on the action (${mark.top.toFixed(1)} -> ${mark.afterTop.toFixed(1)})`);
      }
    }
    const target = await restTop("partial", 212);
    const end = await settle(page);
    if (Math.abs(end - target) > 0.6) failures.push(`open/close/open quickly: ended at ${end.toFixed(1)}, not ${target.toFixed(1)}`);
    expect(await page.evaluate(() => (window as unknown as FixtureWindow).__bm.state()), "rapid reopen state").toEqual({ open: true, expanded: false });
    if ((await page.evaluate(() => (window as unknown as FixtureWindow).__bm.expandedVar())) !== "") {
      failures.push("open/close/open quickly: measured height stayed inline");
    }
  }

  assert.equal(failures.length, 0, `Bottom sheet rest motion failures:\n${failures.join("\n")}`);
  console.log("bottom sheet motion: no handle, growing content, resize and rapid reopen hold at rest.");
});

test("bottom sheet motion under reduced motion does not travel", async ({ page }) => {
  await openPage(page);
  await page.emulateMedia({ reducedMotion: "reduce" });
  const failures: string[] = [];
  for (const modal of [false, true]) {
    for (const peek of [212, null]) {
      const tag = `${modal ? "modal" : "standard"} ${peek === null ? "no peek" : `peek ${peek}`}`;
      const restTop = (rest: "hidden" | "partial" | "expanded") =>
        page.evaluate(({ rest, peek }) => (window as unknown as FixtureWindow).__bm.expectedTop(rest, peek), { rest, peek });
      const checkDirect = async (
        label: string,
        run: () => Promise<Mark>,
        expectedState: { open: boolean; expanded: boolean },
        rest: "hidden" | "partial" | "expanded",
      ) => {
        const mark = await run();
        const frames = await page.evaluate(() => (window as unknown as FixtureWindow).__bm.finish({ minMs: 60, timeout: 160 }));
        const post = frames.slice(mark.index);
        const target = await restTop(rest);
        if (!post.length) {
          failures.push(`${label}: no frames`);
          return;
        }
        const end = post[post.length - 1]!.top;
        if (Math.abs(mark.afterTop - target) > 0.5 || post.some(frame => Math.abs(frame.top - target) > 0.5)) {
          failures.push(`${label}: did not reach ${target.toFixed(1)} immediately (action ended at ${mark.afterTop.toFixed(1)})`);
        }
        if (Math.abs(end - mark.top) < 1) {
          failures.push(`${label}: did not move (${mark.top.toFixed(1)})`);
        }
        if (Math.abs(end - target) > 0.5) {
          failures.push(`${label}: ended at ${end.toFixed(1)}, not the expected edge ${target.toFixed(1)}`);
        }
        expect(await page.evaluate(() => (window as unknown as FixtureWindow).__bm.state()), `${label} state`).toEqual(expectedState);
      };
      // Open.
      await mount(page, modal, peek);
      const reducedAct = async (name: "show" | "expand" | "collapse" | "close") => {
        await page.evaluate(() => (window as unknown as FixtureWindow).__bm.start());
        await page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
        return page.evaluate((action) => {
          const bm = (window as unknown as FixtureWindow).__bm;
          const before = bm.top();
          bm.host()[action]();
          return bm.mark(before);
        }, name);
      };
      await checkDirect(`${tag} reduced open`, () => reducedAct("show"), { open: true, expanded: false }, "partial");
      // Expand (partial -> expanded), collapse (expanded -> partial), close.
      await checkDirect(`${tag} reduced expand`, () => reducedAct("expand"), { open: true, expanded: true }, "expanded");
      await checkDirect(`${tag} reduced collapse`, () => reducedAct("collapse"), { open: true, expanded: false }, "partial");
      await checkDirect(`${tag} reduced close`, () => reducedAct("close"), { open: false, expanded: false }, "hidden");
    }
  }
  assert.equal(failures.length, 0, `Bottom sheet reduced motion failures:\n${failures.join("\n")}`);
  console.log("bottom sheet motion: reduced motion jumps to the target.");
});

test("bottom sheet ignores unrelated container animations and drops measured height on cancel", async ({ page }) => {
  await openPage(page);
  const restTop = (rest: "hidden" | "partial" | "expanded", peek: number | null) =>
    page.evaluate(({ rest, peek }) => (window as unknown as FixtureWindow).__bm.expectedTop(rest, peek), { rest, peek });

  await mount(page, false, 212);
  await page.evaluate(() => (window as unknown as FixtureWindow).__bm.host().show());
  await settle(page);

  // Start an unrelated endless opacity animation on the container.
  await page.evaluate(() => {
    const host = (window as unknown as FixtureWindow).__bm.host();
    const box = host.shadowRoot!.querySelector<HTMLElement>(".mtrl-bottom-sheet__container")!;
    (window as unknown as { __foreign?: Animation }).__foreign = box.animate(
      [{ opacity: 1 }, { opacity: 0.96 }, { opacity: 1 }],
      { duration: 400, iterations: Number.POSITIVE_INFINITY },
    );
  });

  // Expand to rest: measured height must drop despite the endless opacity animation.
  await act(page, "expand");
  await page.evaluate(() => (window as unknown as FixtureWindow).__bm.finish());
  await quietFrames(page);

  expect(await page.evaluate(() => (window as unknown as FixtureWindow).__bm.expandedVar()), "expanded height dropped with foreign animation").toBe("");
  expect(await page.evaluate(() => (window as unknown as { __foreign?: Animation }).__foreign?.playState), "foreign animation kept after expand").toBe("running");

  // Late content added at rest must not be cut off by a stale measured height.
  const before = await page.evaluate(() => (window as unknown as FixtureWindow).__bm.top());
  await page.evaluate(async () => {
    const host = (window as unknown as FixtureWindow).__bm.host();
    const extra = document.createElement("div");
    extra.style.height = "120px";
    extra.textContent = "Late";
    host.append(extra);
    await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
  });
  const after = await page.evaluate(() => (window as unknown as FixtureWindow).__bm.top());
  const expected = await restTop("expanded", 212);
  assert(Math.abs(after - expected) <= 0.6, `late content with foreign animation: top ${after.toFixed(1)} not ${expected.toFixed(1)}`);
  assert(after < before - 70, `late content with foreign animation did not grow (${before.toFixed(1)} -> ${after.toFixed(1)})`);

  // Mid-flight reversal (freeze path) must not cancel the foreign animation.
  await page.evaluate(() => {
    const bm = (window as unknown as FixtureWindow).__bm;
    bm.host().collapse();
    bm.transition("max-height").currentTime = 70;
    bm.host().expand();
  });
  await page.evaluate(() => (window as unknown as FixtureWindow).__bm.finish());
  await quietFrames(page);
  expect(await page.evaluate(() => (window as unknown as { __foreign?: Animation }).__foreign?.playState), "foreign animation kept across reversal freeze").toBe("running");
  expect(await page.evaluate(() => (window as unknown as FixtureWindow).__bm.expandedVar()), "expanded height dropped after reversal").toBe("");

  // Cancelling the sheet's own max-height transition still drops the measured height.
  await page.evaluate(() => (window as unknown as FixtureWindow).__bm.host().collapse());
  await page.evaluate(() => (window as unknown as FixtureWindow).__bm.finish());
  await page.evaluate(() => {
    const bm = (window as unknown as FixtureWindow).__bm;
    bm.host().expand();
    const height = bm.transition("max-height");
    height.currentTime = 40;
    height.cancel();
  });
  await quietFrames(page);
  await quietFrames(page);
  expect(await page.evaluate(() => (window as unknown as FixtureWindow).__bm.expandedVar()), "expanded height dropped when sheet transition cancelled").toBe("");
  expect(await page.evaluate(() => (window as unknown as { __foreign?: Animation }).__foreign?.playState), "foreign animation kept after sheet cancel").toBe("running");

  // Seek the real opening spring to its fifth 60 Hz frame. Growing content
  // must resize the sheet at that instant, before the transform finishes.
  await mount(page, false, 212);
  await page.evaluate(() => {
    const body = (window as unknown as FixtureWindow).__bm.host().firstElementChild as HTMLElement;
    body.style.height = "180px";
  });
  await quietFrames(page);
  const growth = await page.evaluate(async () => {
    const bm = (window as unknown as FixtureWindow).__bm;
    const host = bm.host();
    const body = host.firstElementChild as HTMLElement;
    const box = host.shadowRoot!.querySelector<HTMLElement>(".mtrl-bottom-sheet__container")!;
    host.expand();
    const opening = bm.transition("transform");
    opening.pause();
    opening.currentTime = 5 * (1000 / 60);
    await opening.ready;
    const before = box.getBoundingClientRect().height;
    body.style.height = "410px";
    const grown = box.getBoundingClientRect().height;
    const cap = bm.expandedVar();
    const progress = opening.effect!.getComputedTiming().progress;
    opening.play();
    await bm.finish();
    return { before, grown, cap, progress, end: bm.top(), expected: bm.expectedTop("expanded", 212), restCap: bm.expandedVar() };
  });
  expect(growth.cap, "direct opening has no measured height cap").toBe("");
  assert(typeof growth.progress === "number" && growth.progress > 0 && growth.progress < 1, "the opening was sampled mid-spring");
  assert(Math.abs(growth.grown - growth.before - 230) <= 0.6,
    `mid-open growth was clipped (${growth.before.toFixed(1)} -> ${growth.grown.toFixed(1)} px)`);
  assert(Math.abs(growth.end - growth.expected) <= 0.6,
    `mid-open growth ended at ${growth.end.toFixed(1)}, not ${growth.expected.toFixed(1)}`);
  expect(growth.restCap, "mid-open growth left measured height inline").toBe("");
});

test("bottom sheet partial height never passes the expanded cap in motion", async ({ page }) => {
  await openPage(page);
  await page.setViewportSize({ width: 600, height: 300 });
  await quietFrames(page);
  await mount(page, false, 250);
  const expected = async (rest: "partial" | "expanded"): Promise<number> =>
    page.evaluate((state) => (window as unknown as FixtureWindow).__bm.expectedTop(state, 250), rest);
  const partialRest = await expected("partial");
  const expandedRest = await expected("expanded");
  const failures: string[] = [];
  if (Math.abs(partialRest - 72) > 0.75) failures.push(`partial rest top ${partialRest.toFixed(1)}, expected 72`);
  if (Math.abs(expandedRest - 72) > 0.75) failures.push(`expanded rest top ${expandedRest.toFixed(1)}, expected 72`);
  const cap = 228;
  const check = (
    label: string,
    samples: Frame[],
    target: number,
    bounds: { minHeight: number; maxHeight: number },
  ): void => {
    if (!samples.length) {
      failures.push(`${label}: no frames`);
      return;
    }
    for (const sample of samples) {
      if (sample.height > bounds.maxHeight + 0.75) {
        failures.push(`${label}: height ${sample.height.toFixed(1)} grew past the cap ${bounds.maxHeight.toFixed(1)}`);
      }
      if (sample.height < bounds.minHeight - 0.75) {
        failures.push(`${label}: height ${sample.height.toFixed(1)} shrank below ${bounds.minHeight.toFixed(1)}`);
      }
    }
    const end = samples[samples.length - 1]!;
    if (Math.abs(end.top - target) > 0.6) failures.push(`${label}: ended at ${end.top.toFixed(1)}, not ${target.toFixed(1)}`);
    if (Math.abs(end.height - (300 - target)) > 0.6) {
      failures.push(`${label}: ended at height ${end.height.toFixed(1)}, not ${(300 - target).toFixed(1)}`);
    }
  };
  const after = (frames: Frame[], mark: Mark): Frame[] => frames.filter((frame) => frame.t >= mark.time - 0.01);
  const openMark = await act(page, "show");
  check("open", after(await page.evaluate(() => (window as unknown as FixtureWindow).__bm.finish()), openMark), partialRest, {
    minHeight: 0, maxHeight: cap,
  });
  const expandMark = await act(page, "expand");
  check("expand", after(await page.evaluate(() => (window as unknown as FixtureWindow).__bm.finish()), expandMark), expandedRest, {
    minHeight: cap, maxHeight: cap,
  });
  const collapseMark = await act(page, "collapse");
  check("collapse", after(await page.evaluate(() => (window as unknown as FixtureWindow).__bm.finish()), collapseMark), partialRest, {
    minHeight: cap, maxHeight: cap,
  });
  assert.equal(failures.length, 0, `Bottom sheet capped motion failures:\n${failures.join("\n")}`);
  console.log("bottom sheet motion: partial height never passes the expanded cap.");
});
