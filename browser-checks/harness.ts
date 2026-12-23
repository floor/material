/**
 * Hand the test runner's browser to the conformance harness
 * (`scripts/conformance/measure.ts`), so a spec uses the browser the project
 * opened and a script keeps launching its own: the wrapper patches the engine's
 * `launch` for the duration of `createConformanceHarness` and restores it after.
 * The harness opens its pages on the handed browser; its `close()` stops its
 * server and leaves the handed browser open (the fixtures close it), which the
 * proxy below arranges by making `close` a no-op.
 *
 *   const harness = await createSpecHarness({ component: "select", engine }, await launchBrowser());
 *
 * `args` holds the flags a script pushed onto `process.argv` before importing
 * the harness (the harness reads `--theme-cases=` and friends from the
 * argument list at creation); the wrapper pushes them for the creation call
 * only, so no spec reads the runner's argument list.
 */
import { chromium, firefox, webkit, type Browser } from "playwright";
import { createConformanceHarness, type Engine, type Harness, type HarnessOptions } from "../scripts/conformance/measure";

const browserTypes = { chromium, firefox, webkit };

export type SpecHarnessOptions = HarnessOptions & {
  /** Flags to push onto `process.argv` while the harness is created. */
  args?: string[];
};

export const createSpecHarness = async (options: SpecHarnessOptions, browser: Browser): Promise<Harness> => {
  const { args, ...harnessOptions } = options;
  const requested = harnessOptions.engines ?? [harnessOptions.engine ?? "chromium"];
  if (args?.length) process.argv.push(...args);
  const originals = new Map<Engine, typeof chromium.launch>();
  for (const engine of requested) {
    originals.set(engine, browserTypes[engine].launch);
    browserTypes[engine].launch = (async () =>
      new Proxy(browser, {
        get(target, property) {
          if (property === "close") return async () => {};
          const value = Reflect.get(target, property, target);
          return typeof value === "function" ? value.bind(target) : value;
        },
      })) as typeof chromium.launch;
  }
  try {
    return await createConformanceHarness(harnessOptions);
  } finally {
    for (const [engine, original] of originals) browserTypes[engine].launch = original;
    if (args?.length) process.argv.splice(process.argv.length - args.length, args.length);
  }
};
