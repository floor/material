import assert from "node:assert/strict";
import type { Page } from "playwright";
import { compileString } from "sass";
import compose from "../../src/core/motion/tokens.json";

const curve = (points: number[]) => `cubic-bezier(${points.join(", ")})`;

// Compose references and the two library compatibility values are kept
// separately in tokens.json. Spring durations and curves are library outputs.
export async function assertMotionProperties(page: Page): Promise<void> {
  const sheets = compileString(`
    @use "config" with ($motion-tokens: true);
    @use "motion";
    :root { @include motion.tokens; }
    [data-scheme="standard"] { @include motion.tokens("standard"); }
  `, { loadPaths: ["src/styles"] }).css;
  await page.setContent('<section data-scheme="standard"></section>');
  await page.addStyleTag({ content: sheets });
  for (const [scheme, expected] of Object.entries(compose.springs)) {
    const properties: Record<string, string> = {};
    for (const [key, duration] of Object.entries(compose.durations)) properties[`duration-${key}`] = `${duration}ms`;
    for (const [key, points] of Object.entries(compose.easings)) {
      properties[`easing-${key}`] = key === "linear" ? key : curve(Reflect.get(compose.compatEasings, key) ?? points);
    }
    for (const [key, spring] of Object.entries(expected)) {
      properties[`spring-${key}-damping`] = String(spring.damping);
      properties[`spring-${key}-stiffness`] = String(spring.stiffness);
      properties[`spring-${key}-duration`] = `${spring.durationMs}ms`;
    }
    const observed = await page.evaluate(({ scheme, keys }) => {
      const target = scheme === "standard" ? document.querySelector("section")! : document.documentElement;
      const style = getComputedStyle(target);
      return Object.fromEntries(keys.map(key => [key, style.getPropertyValue(`--mtrl-sys-motion-${key}`).trim()]));
    }, { scheme, keys: Object.keys(properties) });
    assert.deepEqual(observed, properties, `${scheme} motion properties`);
  }
}
