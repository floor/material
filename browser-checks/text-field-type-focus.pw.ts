// The focus when the type of a text field changes. A password field shows its
// value by setting `type="text"` from the trailing button: the button, or the
// input with its caret and selection, must still have the focus, and the next
// key must reach it. A change to or from `multiline` needs another element,
// which takes the focus over. The page reads the shadow root's own active
// element, and every key is a real one.
//
//   bun run text-field-type-focus:check
import assert from "node:assert/strict";
import { resolve } from "node:path";
import * as sass from "sass";
import { engines, test } from "./fixtures";

const root = resolve(import.meta.dir, "..");
const css = (entry: string): string => sass.compileString(`@use "${entry}";`, {
  loadPaths: [resolve(root, "src/styles")], style: "compressed", logger: sass.Logger.silent,
}).css;

let js = "";

engines("chromium", "firefox", "webkit");

test.beforeAll(async () => {
  const styles = { ripple: css("utilities/ripple"), "text-field": css("components/text-field") };
  const build = await Bun.build({
    entrypoints: ["text-field-type-focus-entry.ts"], target: "browser", format: "iife",
    plugins: [{
      name: "text-field-type-focus",
      setup(plugin) {
        plugin.onResolve({ filter: /^text-field-type-focus-entry\.ts$/ }, () => ({ path: resolve(root, "text-field-type-focus-entry.ts") }));
        plugin.onLoad({ filter: /text-field-type-focus-entry\.ts$/ }, () => ({ loader: "ts", contents: `
import { defineTextField, registerStyles } from ${JSON.stringify(resolve(root, "src/elements/index.ts"))};
registerStyles(${JSON.stringify(styles)});
defineTextField();` }));
      },
    }],
  });
  assert(build.success, build.logs.join("\n"));
  js = await build.outputs[0]!.text();
});

const read = (): { focus: string; value: string; type: string; caret: Array<number | null>; focused: boolean } => {
  const host = document.querySelector("m-text-field")!;
  const active = host.shadowRoot!.activeElement;
  const input = host.shadowRoot!.querySelector<HTMLInputElement>("[part~=input]")!;
  return {
    focus: document.activeElement === host && active ? active.getAttribute("part")! : "none",
    value: host.value as string, type: input.type, caret: [input.selectionStart, input.selectionEnd],
    focused: !!host.shadowRoot!.querySelector(".mtrl-text-field--focused"),
  };
};

test("text field type focus", async ({ page, browserName }) => {
  const failures: string[] = [];
  const check = (name: string, actual: unknown, expected: unknown): void => {
    try { assert.deepEqual(actual, expected); } catch {
      failures.push(`${name}: ${JSON.stringify(actual)}, expected ${JSON.stringify(expected)}`);
    }
  };
  const load = async (type: string): Promise<void> => {
    await page.setContent(`<!doctype html><form><m-text-field name="p" label="Password" type="${type}" trailing-icon="<svg viewBox='0 0 24 24'></svg>" trailing-icon-label="Show password"></m-text-field></form>`);
    await page.addScriptTag({ content: js });
    await page.evaluate(() => {
      const host = document.querySelector("m-text-field")!;
      host.addEventListener("trailing", () => {
        const shown = host.getAttribute("type") === "text";
        host.setAttribute("type", shown ? "password" : "text");
        host.setAttribute("trailing-icon-label", shown ? "Show password" : "Hide password");
      });
    });
    await page.locator("m-text-field input, m-text-field textarea").focus();
    await page.keyboard.type("secret");
  };
  const to = (type: string | null): Promise<void> => page.evaluate(next => {
    const host = document.querySelector("m-text-field")!;
    if (next === null) host.removeAttribute("type");
    else host.setAttribute("type", next);
  }, type);
  const select = (start: number, end: number): Promise<void> => page.evaluate(([from, until]) => {
    document.querySelector("m-text-field")!.shadowRoot!.querySelector<HTMLInputElement>("[part~=input]")!.setSelectionRange(from!, until!);
  }, [start, end]);

  // The button, by keyboard: it keeps the focus, and a second press hides again.
  await load("password");
  await page.locator("m-text-field button").focus();
  await page.keyboard.press("Enter");
  let state = await page.evaluate(read);
  check("button, show", [state.focus, state.type, state.value], ["trailing-icon", "text", "secret"]);
  await page.keyboard.press("Enter");
  state = await page.evaluate(read);
  check("button, hide", [state.focus, state.type, state.value], ["trailing-icon", "password", "secret"]);

  // The input: caret, selection, and the letter typed next.
  for (const [from, next] of [["password", "text"], ["text", "password"], ["text", "search"]] as const) {
    await load(from);
    await select(2, 4);
    await to(next);
    check(`${from} to ${next}`, await page.evaluate(read), { focus: "input", value: "secret", type: next, caret: [2, 4], focused: true });
    await page.keyboard.type("X");
    check(`${from} to ${next}, typed`, (await page.evaluate(read)).value, "seXet");
  }

  // Another element, or a value the type refuses: the new field takes the focus.
  await load("text");
  await select(2, 4);
  await to("multiline");
  check("text to multiline", await page.evaluate(read), { focus: "input", value: "secret", type: "textarea", caret: [2, 4], focused: true });
  await to("text");
  check("multiline to text", await page.evaluate(read), { focus: "input", value: "secret", type: "text", caret: [2, 4], focused: true });
  await to("password");
  await to(null);
  check("password to no type", await page.evaluate(read), { focus: "input", value: "secret", type: "text", caret: [2, 4], focused: true });
  await to("number");
  state = await page.evaluate(read);
  check("text to number", [state.focus, state.value, state.type], ["input", "", "number"]);

  // A field nobody is in does not take the focus.
  for (const next of ["password", "multiline"]) {
    await load("text");
    await page.evaluate(() => (document.activeElement as HTMLElement).blur());
    await to(next);
    check(`unfocused to ${next}`, (await page.evaluate(read)).focus, "none");
  }

  assert.deepEqual(failures, [], `${failures.length} type changes went wrong:\n${failures.join("\n")}`);
  console.log(`Text field type changes kept the focus in ${browserName}.`);
});
