import assert from "node:assert/strict";
import { resolve } from "node:path";
import { chromium, webkit, type Page } from "playwright";
import type * as motion from "../src/core/motion";
import { compileString } from "sass";
import { BASE_HOST_STYLES } from "../src/elements/define";
import { assertMotionProperties } from "./conformance/motion";

function compileProbe(prefix: string): string {
  return compileString(`
    @use "sass:map";
    @use "sass:meta";
    @use "abstract/base";
    @use "abstract/emit";
    @use "abstract/mixins" as m;
    @use "abstract/variables" as v;
    base.$prefix: "${prefix}";
    @if map.has-key(meta.module-variables("emit"), "motion-tokens") {
      emit.$motion-tokens: true;
      emit.$motion-curve-scope: "standalone";
    }
    .target {
      opacity: 0;
      transform: translateX(0px);
      transition:
        opacity v.motion("duration-short4") v.motion("easing-standard"),
        transform v.motion("spring-fast-spatial-duration") v.motion("spring-fast-spatial-easing");
    }
    .target.active { opacity: 1; transform: translateX(10px); }
    @if meta.mixin-exists("motion-curve-fallbacks", "v") {
      :host, :root { @include v.motion-curve-fallbacks; }
    }
    @include m.global-reduced-motion;
  `, { loadPaths: [process.env.MOTION_BASE_STYLES ?? "src/styles"] }).css;
}

async function assertReducedMotion(page: Page): Promise<void> {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.setContent("<article></article>");
  const observed = await page.evaluate(({ styles, hostCss }) => {
    const host = document.querySelector("article")!;
    const root = host.attachShadow({ mode: "open" });
    const stylesheet = document.createElement("style");
    stylesheet.textContent = styles + hostCss +
      "@keyframes probe { from { opacity: 0 } to { opacity: 1 } }" +
      ".running { animation-name: probe; animation-duration: 200ms; }";
    const target = document.createElement("div");
    target.className = "target";
    root.append(stylesheet, target);

    return new Promise<{ duration: string; property: string; event: string }>((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error("Reduced motion animation did not finish")), 1000);
      target.addEventListener("animationend", (event) => {
        clearTimeout(timeout);
        const style = getComputedStyle(target);
        resolve({
          duration: style.animationDuration,
          property: style.transitionProperty,
          event: event.animationName,
        });
      }, { once: true });
      target.classList.add("running");
    });
  }, { styles: compileProbe("mtrl"), hostCss: BASE_HOST_STYLES });
  assert.equal(Number.parseFloat(observed.duration) * 1000, 0.01);
  assert.deepEqual(observed.property.split(/,\s*/), [
    "opacity", "color", "background-color", "border-color", "box-shadow", "visibility",
  ]);
  assert.equal(observed.event, "probe");
}

const readerBundle = await Bun.build({
  entrypoints: ["motion-reader-browser-entry"],
  target: "browser",
  format: "iife",
  plugins: [{
    name: "motion-reader-entry",
    setup(builder) {
      builder.onResolve({ filter: /^motion-reader-browser-entry$/ }, () => ({
        path: "motion-reader-browser-entry", namespace: "motion-reader",
      }));
      builder.onLoad({ filter: /.*/, namespace: "motion-reader" }, () => ({
        contents: `import * as motion from "./src/core/motion"; globalThis.motionProbe = motion;`,
        loader: "ts",
        resolveDir: resolve("."),
      }));
    },
  }],
});
assert(readerBundle.success, "Motion reader browser bundle");
const readerScript = await readerBundle.outputs[0]!.text();

async function assertReaderRealms(page: Page): Promise<void> {
  await page.setContent("<iframe></iframe>");
  await page.addScriptTag({ content: readerScript });
  const result = await page.evaluate(async (script) => {
    const { motionProbe } = globalThis as typeof globalThis & { motionProbe: typeof motion };
    const host = document.documentElement;
    const foreign = document.querySelector("iframe")!.contentDocument!.documentElement;
    host.style.setProperty("--mtrl-sys-motion-duration-short4", ".23s");
    foreign.style.setProperty("--mtrl-sys-motion-duration-short4", "715ms");
    foreign.style.setProperty("--mtrl-sys-motion-easing-standard", "ease-in-out");
    const fromWorker = await new Promise<[number, boolean]>((resolve, reject) => {
      const url = URL.createObjectURL(new Blob([
        script, '\npostMessage([motionProbe.readMotionDuration("short4"), motionProbe.isReducedMotion()]);',
      ], { type: "text/javascript" }));
      const worker = new Worker(url);
      const cleanup = () => {
        worker.terminate();
        URL.revokeObjectURL(url);
        clearTimeout(timeout);
      };
      const timeout = setTimeout(() => {
        cleanup();
        reject(new Error("Motion reader worker did not report"));
      }, 2000);
      worker.onmessage = ({ data }) => { cleanup(); resolve(data); };
      worker.onerror = (error) => { cleanup(); reject(new Error(error.message)); };
    });
    return {
      document: motionProbe.readMotionDuration("short4"),
      iframe: motionProbe.readMotionDuration("short4", foreign),
      iframeEasing: motionProbe.readMotionEasing("standard", foreign),
      worker: fromWorker,
    };
  }, readerScript);
  assert.deepEqual(result, { document: 230, iframe: 715, iframeEasing: "ease-in-out", worker: [200, false] });
}

const failures: unknown[] = [];
for (const engine of [chromium, webkit]) {
  const started = performance.now();
  const browser = await engine.launch({ headless: true });
  try {
    const page = await browser.newPage();
    for (const prefix of ["mtrl", "example"]) {
      await page.setContent("<section><article></article><aside></aside></section>");
      const timings = await page.evaluate(({ style, prefix, hostCss }) => {
        const section = document.querySelector("section")!;
        const host = document.querySelector("article")!;
        const light = document.querySelector("aside")!;
        const root = host.attachShadow({ mode: "open" });
        const install = (scope: HTMLElement | ShadowRoot, text: string) => {
          const sheet = document.createElement("style");
          sheet.textContent = text;
          scope.append(sheet);
        };
        install(document.head, style);
        install(root, style + hostCss);

        const measure = (scope: HTMLElement | ShadowRoot) => {
          const target = document.createElement("div");
          target.className = "target";
          scope.append(target);
          getComputedStyle(target).opacity;
          target.classList.add("active");
          getComputedStyle(target).opacity;
          const values = target.getAnimations().map((entry) => {
            if (!(entry instanceof CSSTransition) || !(entry.effect instanceof KeyframeEffect) ||
                entry.effect.target !== target || entry.effect.pseudoElement != null) {
              throw new Error("Missing native transition on the animated target");
            }
            const timing = entry.effect.getTiming();
            const segmentEasing = entry.effect.getKeyframes()[0]?.easing;
            entry.cancel();
            return [entry.transitionProperty, { duration: timing.duration, delay: timing.delay, easing: timing.easing, segmentEasing }] as const;
          });
          target.remove();
          return Object.fromEntries(values);
        };
        const key = `--${prefix}-sys-motion-duration-short4`;
        const baseline = measure(root);
        document.documentElement.style.setProperty(key, "230ms");
        const pageRoot = measure(root);
        section.style.setProperty(key, "340ms");
        const inherited = measure(root);
        host.style.setProperty(key, "510ms");
        const explicit = measure(root);
        host.style.removeProperty(key);
        const restored = measure(root);
        return { baseline, pageRoot, inherited, explicit, restored, light: measure(light) };
      }, { style: compileProbe(prefix), prefix, hostCss: BASE_HOST_STYLES });
      const observed = Object.values(timings).map(value => value.opacity?.duration);
      assert.deepEqual(observed, [200, 230, 340, 510, 340, 340], `${engine.name()} ${prefix}`);
      assert.equal(timings.baseline.transform?.duration, 425);
      assert.equal(timings.baseline.transform?.delay, 0);
      assert.match(timings.baseline.transform?.easing ?? "", /^linear\(/);
      assert.equal(timings.baseline.transform?.segmentEasing, "linear");
      assert.equal(timings.baseline.opacity?.easing, "cubic-bezier(0.2, 0, 0, 1)");
      console.log(`${engine.name()} ${prefix}: ${observed.join(", ")} ms`);
    }
    await assertMotionProperties(page);
    await assertReaderRealms(page);
    await assertReducedMotion(page);
  } catch (error) {
    failures.push(error);
  } finally {
    await browser.close();
    console.log(`${engine.name()}: ${Math.round((performance.now() - started) / 1000)} s`);
  }
}
for (const failure of failures) console.error(failure);
assert.equal(failures.length, 0, "Motion runtime browser check failed");
console.log("Motion runtime browser check passed.");
