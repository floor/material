import assert from "node:assert/strict";
import { resolve } from "node:path";
import { compileString, Logger } from "sass";
import type { SegmentedButtonElement } from "../src/components/segmented-button/element";

import type { Page } from "./fixtures";
import { engines, test } from "./fixtures";

engines("chromium", "firefox", "webkit");

const compile = (source: string) => compileString(`@use "${source}";`, {
  loadPaths: [resolve("src/styles")], style: "compressed", logger: Logger.silent,
}).css;
let sheets: { "segmented-button": string; ripple: string };
const entry = resolve("segmented-focus-entry.ts");
let client: string;
test.beforeAll(async () => {
sheets = {
  "segmented-button": compile("components/segmented-button"),
  ripple: compile("utilities/ripple"),
};
const bundle = await Bun.build({
  entrypoints: [entry],
  target: "browser",
  format: "iife",
  plugins: [{ name: "segmented-focus", setup(build) {
    build.onResolve({ filter: /segmented-focus-entry\.ts$/ }, () => ({ path: entry }));
    build.onLoad({ filter: /segmented-focus-entry\.ts$/ }, () => ({
      contents: `
        import { defineSegmentedButton } from "./src/components/segmented-button/element";
        import { registerStyles } from "./src/elements/styles";
        registerStyles(${JSON.stringify(sheets)});
        defineSegmentedButton();
      `,
      loader: "ts",
    }));
  } }],
});
assert(bundle.success, String(bundle.logs));
client = await bundle.outputs[0]!.text();
});

const icon = '<svg viewBox="0 0 24 24" data-focus-probe="week"><path d="M2 12h20"/></svg>';
const steps = [
  { title: "change another value", previousFocus: "week", change: "month", attribute: "value", value: "monthly",
    values: ["day", "week", "monthly"], focus: "week", inPlace: true },
  { title: "change the focused text", previousFocus: "week", change: "week", attribute: "text", value: "This week",
    values: ["day", "week", "monthly"], focus: "week", inPlace: true },
  { title: "change the focused icon", previousFocus: "week", change: "week", attribute: "icon", value: icon,
    values: ["day", "week", "monthly"], focus: "week", inPlace: false },
  { title: "disable another segment", previousFocus: "week", change: "monthly", attribute: "disabled", value: "",
    values: ["day", "week", "monthly"], focus: "week", inPlace: true },
  { title: "re-enable another segment", previousFocus: "week", change: "monthly", attribute: "disabled", value: null,
    values: ["day", "week", "monthly"], focus: "week", inPlace: true },
  { title: "change the focused value", previousFocus: "week", change: "week", attribute: "value", value: "weekly",
    values: ["day", "weekly", "monthly"], focus: "weekly", inPlace: true },
  { title: "disable the focused segment", previousFocus: "weekly", change: "weekly", attribute: "disabled", value: "",
    values: ["day", "weekly", "monthly"], focus: "monthly", inPlace: true },
  { title: "re-enable the previously focused segment", previousFocus: "monthly", change: "weekly", attribute: "disabled", value: null,
    values: ["day", "weekly", "monthly"], focus: "monthly", inPlace: true },
  { title: "remove the focused segment", previousFocus: "monthly", change: "monthly", attribute: null, value: null,
    values: ["day", "weekly"], focus: "weekly", inPlace: false },
] as const;

async function check(page: Page, engine: string, failures: string[]) {
  await page.setContent(`<!doctype html>
    <m-segmented-button value="day">
      <m-segment value="day">Day</m-segment>
      <m-segment value="week">Week</m-segment>
      <m-segment value="month">Month</m-segment>
    </m-segmented-button>`);
  await page.addScriptTag({ content: client });
  const button = (value: string) => page.locator(`m-segmented-button button[value="${value}"]`);
  await button("week").focus();

  for (const step of steps) {
    // Restore only a lost precondition so the red run can report every mutation.
    if (!(await button(step.previousFocus).evaluate(node => node.matches(":focus")))) {
      await button(step.previousFocus).focus();
    }
    const focusedButton = step.inPlace ? await button(step.previousFocus).elementHandle() : null;
    await page.evaluate(({ change, attribute, value }) => {
      const segment = document.querySelector(`m-segment[value="${change}"]`)!;
      if (attribute === null) segment.remove();
      else if (value === null) segment.removeAttribute(attribute);
      else if (attribute === "text") segment.textContent = value;
      else segment.setAttribute(attribute, value);
    }, step);
    await page.waitForFunction(({ values, change, attribute, value }) => {
      const buttons = [...document.querySelector("m-segmented-button")!.shadowRoot!.querySelectorAll("button")];
      if (JSON.stringify(buttons.map(button => button.value)) !== JSON.stringify(values)) return false;
      const changed = buttons.find(button => button.value === change);
      if (attribute === "text") return changed?.textContent?.trim() === value;
      if (attribute === "icon") return !!changed?.querySelector('[data-focus-probe="week"]');
      if (attribute === "disabled") return changed?.disabled === (value !== null);
      return true;
    }, step);
    const measured = await page.evaluate(() => {
      const group = document.querySelector("m-segmented-button") as SegmentedButtonElement;
      const root = group.shadowRoot!;
      const active = root.activeElement as HTMLButtonElement | null;
      return {
        focus: active?.value ?? document.activeElement?.localName ?? null,
        value: group.value,
        pressed: [...root.querySelectorAll("button")].map(button => button.getAttribute("aria-pressed")),
      };
    });
    const label = `${engine} ${step.title}`;
    console.log(`${label}: focus ${measured.focus}, value ${measured.value}, pressed ${measured.pressed.join("/")}`);
    if (focusedButton) {
      try {
        if (!(await focusedButton.evaluate(node => node.isConnected))) {
          failures.push(`${label}: focused button was replaced (rebuilt) instead of updated in place`);
        }
      } finally {
        await focusedButton.dispose();
      }
    }
    assert.equal(measured.value, "day", label);
    assert.deepEqual(measured.pressed, step.values.map(value => String(value === "day")), label);
    if (measured.focus !== step.focus) failures.push(`${label}: expected focus on ${step.focus}, got ${measured.focus}`);
  }
}

test("segmented button focus", async ({ launchBrowser, browserName }) => {
const failures: string[] = [];
  const browser = await launchBrowser();
  try {
    await check(await browser.newPage(), browserName, failures);
  } finally {
    await browser.close();
  }
assert.deepEqual(failures, [], "Focus after declared segment changes");
console.log("Segmented button focus check passed in Chromium, Firefox, and WebKit.");
});
