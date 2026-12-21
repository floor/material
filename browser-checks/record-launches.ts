/**
 * Loaded before a script by `compare.ts` (`BUN_OPTIONS=--preload=...`), so the
 * comparison knows which engines the script opened, whatever its text or its
 * spec says. Each browser that opens adds its engine's name as a line to the
 * file `RECORD_LAUNCHES` names; a launch that fails adds none. The variables
 * reach the Bun processes a script starts, which some do for each engine.
 */
import { appendFileSync } from "node:fs";
import { chromium, type BrowserType } from "playwright";

const file = process.env.RECORD_LAUNCHES;
if (file) {
  // The three engines share one class, and `launchChromium()` opens a persistent context.
  const shared = Object.getPrototypeOf(chromium) as Record<string, (this: BrowserType, ...args: unknown[]) => Promise<unknown>>;
  for (const method of ["launch", "launchPersistentContext", "launchServer"]) {
    const original = shared[method]!;
    shared[method] = async function (...args) {
      const opened = await original.apply(this, args);
      appendFileSync(file, `${this.name()}\n`);
      return opened;
    };
  }
}
