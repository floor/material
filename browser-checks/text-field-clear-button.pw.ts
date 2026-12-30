/**
 * Cancel (clear) icon button while the text field is active (#2067).
 *
 * M3 text fields, read 2026-12-22:
 * - guidelines (m3.material.io/components/text-fields/guidelines): "A clear icon
 *   button is part of the text field by default."
 * - accessibility (m3.material.io/components/text-fields/accessibility):
 *   "An active state is shown by: Cursor and cancel icon appearing; Label
 *   moving upward." and "Icon button labels should explain the action, like
 *   Show password, or Hide password." — so the button is labelled "Clear text".
 * - figure: "2 filled text fields both empty and populated, with label position,
 *   cancel icon, and cursor indicating active states"
 *   (https://lh3.googleusercontent.com/iKfDL22Zl-Kl7CrTVx6hD7Xyn8lN2Zrer-UGxQA9ff2JXtUYlPG7WWHFoAsnwIQ_rzh_A0EAuJ2oeuWHNLrTutvJzLifhwLyTZYkR37_VyJqRA=s0)
 *
 * Checks, in Chromium, Firefox and WebKit, LTR and RTL, factory and element:
 * the button exists only with the option, is hidden until the field is focused
 * with a value, and activating it clears the value, fires `input`, keeps focus
 * in the input and hides itself; with an app trailing icon both render, the
 * clear button nearest the text.
 *
 * Red on next (no such option), green on the branch:
 *
 *   bun run text-field-clear-button:check
 */
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { JSDOM } from "jsdom";
import * as sass from "sass";
import { engines, test } from "./fixtures";
import { settle } from "../scripts/browser-settle";
import { baseStyles, componentStyles } from "../scripts/style-manifest";
import "../test/ssr/css.fixture";
import { renderElement } from "../src/ssr";

engines("chromium", "firefox", "webkit");

const root = resolve(import.meta.dir, "..");
const compile = (...entries: string[]): string => sass.compileString(
  entries.map((entry) => `@use "${entry}";`).join("\n"),
  { loadPaths: [resolve(root, "src/styles")], style: "compressed", logger: sass.Logger.silent },
).css;
const pageCss = `${compile(...baseStyles)}\n${compile("utilities/ripple")}\n${compile(componentStyles["text-field"].source)}`;

let elementsJs: string;
let componentJs: string;
let server: ReturnType<typeof Bun.serve>;

test.beforeAll(async () => {
  const elementsBuilt = await Bun.build({
    entrypoints: [resolve(root, "src/elements/index.ts")],
    target: "browser",
    format: "esm",
  });
  assert(elementsBuilt.success, String(elementsBuilt.logs));
  elementsJs = await elementsBuilt.outputs[0]!.text();

  const componentEntry = "text-field-clear-button-entry.ts";
  const componentBuilt = await Bun.build({
    entrypoints: [componentEntry],
    target: "browser",
    format: "esm",
    plugins: [{
      name: "text-field-clear-button",
      setup(plugin) {
        plugin.onResolve({ filter: /^text-field-clear-button-entry\.ts$/ }, () => ({ path: resolve(root, componentEntry) }));
        plugin.onLoad({ filter: /text-field-clear-button-entry\.ts$/ }, () => ({
          loader: "ts",
          contents: 'export * from "./src/components/text-field/index.ts";',
        }));
      },
    }],
  });
  assert(componentBuilt.success, String(componentBuilt.logs));
  componentJs = await componentBuilt.outputs[0]!.text();

  server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch(request) {
      const { pathname } = new URL(request.url);
      if (pathname === "/component.js") return new Response(componentJs, { headers: { "Content-Type": "text/javascript" } });
      if (pathname === "/elements.js") return new Response(elementsJs, { headers: { "Content-Type": "text/javascript" } });
      return new Response(pageHtml, { headers: { "Content-Type": "text/html" } });
    },
  });
});

test.afterAll(() => server?.stop(true));

const pageHtml = `<!doctype html><html data-theme="baseline"><head><meta charset="utf-8"><style>${pageCss}
  body { margin: 0; padding: 24px; }
  #stage { width: 320px; }
</style></head><body><div id="stage"></div><script type="module">
  const tf = await import("/component.js");
  const elements = await import("/elements.js");
  elements.registerStyles({ ripple: "", "text-field": ${JSON.stringify(compile(componentStyles["text-field"].source))} });
  elements.defineTextField();
  window.tf = { createTextField: tf.createTextField };
  window.ready = true;
</script></body></html>`;

// Server-rendered markup for the same element, for the parity check (F6):
// canonical form compares tag, sorted attributes and children, since attribute
// order and the generated id differ between the serialisers.
const canonNode = (el: Element): string => {
  const attrs = Array.from(el.attributes)
    .map((a) => [a.name, a.value.replace(/mtrl-text-field-[a-z0-9]+/g, "ID")] as const)
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([n, v]) => `${n}=${v}`)
    .join(" ");
  return `${el.tagName}[${attrs}]${Array.from(el.children).map(canonNode).join("")}`;
};
const ssrFieldCanon = (() => {
  const html = renderElement("m-text-field", {
    label: "Search",
    "clear-button": "",
    value: "Ada",
  }).replace(/<style>[\s\S]*?<\/style>/, "");
  const el = new JSDOM(html).window.document
    .querySelector<HTMLTemplateElement>("m-text-field template")!.content.querySelector(".mtrl-text-field__field")!;
  return canonNode(el);
})();

interface FieldHandle {
  element: HTMLElement;
  getValue(): string;
  on(event: string, handler: (e: unknown) => void): unknown;
}

test("text field clear button", async ({ page, browserName: engine }) => {
  const failures: string[] = [];
  const check = (cond: boolean, msg: string): void => { if (!cond) failures.push(msg); };
  await page.goto(`http://127.0.0.1:${server.port}/`);
  await page.waitForFunction(() => (window as unknown as { ready?: boolean }).ready === true);

  for (const dir of ["ltr", "rtl"] as const) {
    for (const api of ["factory", "element"] as const) {
      const tag = `${engine} ${api} ${dir}`;
      await page.evaluate(({ api, dir }) => {
        const stage = document.getElementById("stage")!;
        stage.innerHTML = "";
        stage.dir = dir;
        const w = window as unknown as {
          tf: { createTextField: (cfg: Record<string, unknown>) => { element: HTMLElement } };
          __field?: unknown;
          __inputs?: number;
        };
        if (api === "factory") {
          const field = w.tf.createTextField({ label: "Search", clearButton: true, value: "Ada" });
          stage.appendChild(field.element);
          w.__field = field;
        } else {
          const el = document.createElement("m-text-field");
          el.setAttribute("label", "Search");
          el.setAttribute("clear-button", "");
          el.setAttribute("value", "Ada");
          stage.appendChild(el);
          w.__field = el;
        }
        w.__inputs = 0;
        const after = document.createElement("button");
        after.id = "after";
        after.type = "button";
        after.textContent = "After";
        stage.appendChild(after);
        const host = (w.__field as { element?: HTMLElement }).element ?? (w.__field as unknown as HTMLElement);
        const scope = (host as HTMLElement).shadowRoot ?? host;
        scope.querySelector(".mtrl-text-field__input")?.addEventListener("input", () => {
          w.__inputs = (w.__inputs ?? 0) + 1;
        });
      }, { api, dir });
      await settle(page);

      const state = async () => page.evaluate((canonSrc) => {
        const canonNode = eval(canonSrc) as (el: Element) => string;
        const w = window as unknown as { __field: FieldHandleLike; __inputs: number };
        const root = w.__field.element ?? w.__field;
        const host = root.shadowRoot ? root.shadowRoot.querySelector(".mtrl-text-field") ?? root : root;
        const button = host.querySelector(".mtrl-text-field__clear-button") as HTMLButtonElement | null;
        const input = host.querySelector(".mtrl-text-field__input") as HTMLInputElement;
        const fieldEl = host.querySelector(".mtrl-text-field__field") as HTMLElement;
        const trailing = host.querySelector(".mtrl-text-field__trailing-icon") as HTMLElement | null;
        const bRect = button?.getBoundingClientRect();
        const tRect = trailing?.getBoundingClientRect();
        const inputStyle = getComputedStyle(input);
        const endPadding = Number.parseFloat(
          getComputedStyle(host).direction === "rtl" ? inputStyle.paddingLeft : inputStyle.paddingRight,
        );
        const targetRect = (r: DOMRect) => {
          const padX = Math.max(0, (48 - r.width) / 2);
          return { left: r.left - padX, right: r.right + padX };
        };
        const bTarget = bRect && bRect.width > 0 ? targetRect(bRect) : null;
        const tTarget = tRect && tRect.width > 0 ? targetRect(tRect) : null;
        const activeEl = (input.getRootNode() as ShadowRoot).activeElement ?? document.activeElement;
        return {
          hasButton: !!button,
          hidden: button?.hidden ?? null,
          label: button?.getAttribute("aria-label") ?? null,
          tabIndex: button?.tabIndex ?? null,
          value: input?.value ?? null,
          readOnly: input?.readOnly ?? null,
          inputs: w.__inputs,
          activeElementIsInput: activeEl === input,
          activeElementIsButton: activeEl === button,
          endPadding,
          buttonRectWidth: bRect?.width ?? 0,
          trailingRectWidth: tRect?.width ?? 0,
          buttonSide: bRect ? (bRect.left < fieldEl.getBoundingClientRect().left + fieldEl.getBoundingClientRect().width / 2 ? "start" : "end") : null,
          trailingOverlap: bTarget && tTarget ? (tTarget.left < bTarget.right && bTarget.left < tTarget.right) : null,
          fieldCanon: canonNode(fieldEl),
        };
      }, canonNode.toString());
      type FieldHandleLike = FieldHandle & { element?: HTMLElement };

      // Option on: button exists, labelled, hidden while not focused; end padding stays 16px (normal).
      let s = await state();
      check(s.hasButton, `${tag}: clear button present with the option`);
      check(s.label === "Clear text", `${tag}: button labelled for its action, got ${JSON.stringify(s.label)}`);
      check(s.tabIndex === 0, `${tag}: button in the tab order like other icon buttons, got tabindex ${s.tabIndex}`);
      check(s.hidden === true, `${tag}: hidden before focus, got ${s.hidden}`);
      check(s.endPadding === 16, `${tag}: unfocused clearButton-only keeps 16px end padding, got ${s.endPadding}px`);
      if (api === "element") {
        check(s.fieldCanon === ssrFieldCanon, `${tag}: client markup equals server markup`);
      }

      // Focus with a value: visible; on the inline-end side; end padding widens to 52px.
      await page.evaluate(() => {
        const w = window as unknown as { __field: { element?: HTMLElement } };
        const host = (w.__field.element ?? w.__field) as HTMLElement;
        const scope = host.shadowRoot ?? host;
        (scope.querySelector(".mtrl-text-field__input") as HTMLElement).focus();
      });
      await settle(page);
      s = await state();
      check(s.hidden === false, `${tag}: visible while focused with a value, got ${s.hidden}`);
      check(s.endPadding === 52, `${tag}: focused clearButton-only with value widens end padding to 52px, got ${s.endPadding}px`);
      check(s.buttonSide === (dir === "ltr" ? "end" : "start"), `${tag}: button on the inline-end side (${dir}), got ${s.buttonSide}`);

      // Activate with a real pointer click (a dispatched event never sees the
      // blur-first problem): value cleared, input fired, focus kept, hidden, end padding returns to 16px.
      await page.click(".mtrl-text-field__clear-button");
      await settle(page);
      s = await state();
      check(s.value === "", `${tag}: click clears the value, got ${JSON.stringify(s.value)}`);
      check(s.inputs === 1, `${tag}: click fires one input event like typing, got ${s.inputs}`);
      check(s.activeElementIsInput, `${tag}: focus stays in the input after clearing`);
      check(s.hidden === true, `${tag}: button hides once the value is gone, got ${s.hidden}`);
      check(s.endPadding === 16, `${tag}: focused empty clearButton-only returns to 16px end padding, got ${s.endPadding}px`);

      // Type, then blur: hidden again until focused.
      await page.evaluate(() => {
        const w = window as unknown as { __field: { element?: HTMLElement } };
        const host = (w.__field.element ?? w.__field) as HTMLElement;
        const scope = host.shadowRoot ?? host;
        const input = scope.querySelector(".mtrl-text-field__input") as HTMLInputElement;
        input.value = "hello";
        input.dispatchEvent(new Event("input", { bubbles: true }));
      });
      await settle(page);
      s = await state();
      check(s.hidden === false, `${tag}: visible again after typing while focused`);
      await page.evaluate(() => {
        const w = window as unknown as { __field: { element?: HTMLElement } };
        const host = (w.__field.element ?? w.__field) as HTMLElement;
        const scope = host.shadowRoot ?? host;
        (scope.querySelector(".mtrl-text-field__input") as HTMLElement).blur();
      });
      await settle(page);
      s = await state();
      check(s.hidden === true, `${tag}: hidden on blur despite the value, got ${s.hidden}`);

      // Real Tab from input lands on the clear button (blur must not hide it
      // before focus arrives), and Tab out hides it again.
      // On macOS WebKit, Option+Tab ("Alt+Tab") is the native key to focus buttons.
      const tabKey = engine === "webkit" && process.platform === "darwin" ? "Alt+Tab" : "Tab";
      await page.evaluate(() => {
        const w = window as unknown as { __field: { element?: HTMLElement } };
        const host = (w.__field.element ?? w.__field) as HTMLElement;
        const scope = host.shadowRoot ?? host;
        (scope.querySelector(".mtrl-text-field__input") as HTMLElement).focus();
      });
      await settle(page);
      await page.keyboard.press(tabKey);
      await settle(page);
      s = await state();
      check(s.activeElementIsButton === true && s.hidden === false, `${tag}: real ${tabKey} from input focuses clear button and keeps it visible, activeIsButton=${s.activeElementIsButton} hidden=${s.hidden}`);
      await page.keyboard.press(tabKey);
      await settle(page);
      s = await state();
      check(s.hidden === true, `${tag}: ${tabKey} past clear button hides it, got ${s.hidden}`);

      // App trailing icon keeps its slot; the clear button sits before it.
      // Mount with a value so both controls are visible when measuring targets and text clearance.
      await page.evaluate(({ api }) => {
        const stage = document.getElementById("stage")!;
        stage.innerHTML = "";
        const w = window as unknown as { tf: { createTextField: (cfg: Record<string, unknown>) => { element: HTMLElement } }; __field?: unknown };
        if (api === "factory") {
          const field = w.tf.createTextField({
            label: "Password", clearButton: true, value: "secret",
            trailingIcon: '<svg viewBox="0 0 24 24"><path d="M1 1h22v22H1z"/></svg>',
            trailingIconLabel: "Show password",
          });
          stage.appendChild(field.element);
          w.__field = field;
        } else {
          const el = document.createElement("m-text-field");
          el.setAttribute("label", "Password");
          el.setAttribute("clear-button", "");
          el.setAttribute("value", "secret");
          el.setAttribute("trailing-icon", '<svg viewBox="0 0 24 24"><path d="M1 1h22v22H1z"/></svg>');
          el.setAttribute("trailing-icon-label", "Show password");
          stage.appendChild(el);
          w.__field = el;
        }
      }, { api });
      await settle(page);
      const order = await page.evaluate(() => {
        const w = window as unknown as { __field: { element?: HTMLElement } };
        const host = (w.__field.element ?? w.__field) as HTMLElement;
        const scope = host.shadowRoot ?? host;
        const field = scope.querySelector(".mtrl-text-field__field") as HTMLElement;
        return Array.from(field.children)
          .filter((el) => el.classList.contains("mtrl-text-field__clear-button") || el.classList.contains("mtrl-text-field__trailing-icon"))
          .map((el) => el.classList.contains("mtrl-text-field__clear-button") ? "clear" : "trailing");
      });
      check(order.join(",") === "clear,trailing", `${tag}: app trailing icon keeps its slot, clear button nearest the text, got ${order.join(",")}`);
      // Unfocused with a value: clear button is hidden, so end padding stays 52px (trailing icon only).
      const coexistUnfocused = await state();
      check(coexistUnfocused.hidden === true && coexistUnfocused.endPadding === 52, `${tag}: unfocused coexist keeps 52px end padding, hidden=${coexistUnfocused.hidden} endPadding=${coexistUnfocused.endPadding}px`);
      // F1 & F2: focused with a value, both buttons are visible, their 48px targets do not overlap,
      // and input inline-end padding widens to 100px (>= 96px) to clear both controls.
      await page.evaluate(() => {
        const w = window as unknown as { __field: { element?: HTMLElement } };
        const host = (w.__field.element ?? w.__field) as HTMLElement;
        const scope = host.shadowRoot ?? host;
        (scope.querySelector(".mtrl-text-field__input") as HTMLElement).focus();
      });
      await settle(page);
      const coexist = await state();
      check(coexist.hidden === false && coexist.buttonRectWidth > 0 && coexist.trailingRectWidth > 0, `${tag}: both clear and trailing buttons are visible, hidden=${coexist.hidden} w=${coexist.buttonRectWidth}/${coexist.trailingRectWidth}`);
      check(coexist.trailingOverlap === false, `${tag}: 48px targets of clear button and app trailing button do not overlap, overlap=${coexist.trailingOverlap}`);
      check(coexist.endPadding === 100, `${tag}: focused coexist with value widens end padding to 100px, got ${coexist.endPadding}px`);
      // Focused with empty value: clear button hides and end padding returns to 52px.
      await page.evaluate(() => {
        const w = window as unknown as { __field: { element?: HTMLElement } };
        const host = (w.__field.element ?? w.__field) as HTMLElement;
        const scope = host.shadowRoot ?? host;
        const input = scope.querySelector(".mtrl-text-field__input") as HTMLInputElement;
        input.value = "";
        input.dispatchEvent(new Event("input", { bubbles: true }));
      });
      await settle(page);
      const coexistEmpty = await state();
      check(coexistEmpty.hidden === true && coexistEmpty.endPadding === 52, `${tag}: focused empty coexist returns to 52px end padding, hidden=${coexistEmpty.hidden} endPadding=${coexistEmpty.endPadding}px`);

      // F5: readonly behaves like disabled — no clear button, no clearing.
      await page.evaluate(({ api }) => {
        const stage = document.getElementById("stage")!;
        stage.innerHTML = "";
        const w = window as unknown as { tf: { createTextField: (cfg: Record<string, unknown>) => { element: HTMLElement } }; __field?: unknown; __inputs?: number };
        if (api === "factory") {
          const field = w.tf.createTextField({ label: "Search", clearButton: true, value: "Ada", readonly: true });
          stage.appendChild(field.element);
          w.__field = field;
        } else {
          const el = document.createElement("m-text-field");
          el.setAttribute("label", "Search");
          el.setAttribute("clear-button", "");
          el.setAttribute("value", "Ada");
          el.setAttribute("readonly", "");
          stage.appendChild(el);
          w.__field = el;
        }
        w.__inputs = 0;
        const after = document.createElement("button");
        after.id = "after";
        after.type = "button";
        after.textContent = "After";
        stage.appendChild(after);
        const host = (w.__field as { element?: HTMLElement }).element ?? (w.__field as unknown as HTMLElement);
        const scope = (host as HTMLElement).shadowRoot ?? host;
        scope.querySelector(".mtrl-text-field__input")?.addEventListener("input", () => {
          w.__inputs = (w.__inputs ?? 0) + 1;
        });
        (scope.querySelector(".mtrl-text-field__input") as HTMLElement).focus();
      }, { api });
      await settle(page);
      const ro = await state();
      check(ro.hidden === true, `${tag}: readonly field hides the clear button even when focused with a value, got ${ro.hidden}`);
      check(ro.endPadding === 16, `${tag}: readonly clearButton-only keeps 16px end padding, got ${ro.endPadding}px`);
      await page.locator(".mtrl-text-field__clear-button").evaluate((button: HTMLButtonElement) => button.click());
      await settle(page);
      const ro2 = await state();
      check(ro2.value === "Ada" && ro2.inputs === 0, `${tag}: readonly field does not clear, value=${JSON.stringify(ro2.value)} inputs=${ro2.inputs}`);

      // Disabled clearButton-only: button stays hidden and end padding stays 16px.
      await page.evaluate(({ api }) => {
        const stage = document.getElementById("stage")!;
        stage.innerHTML = "";
        const w = window as unknown as { tf: { createTextField: (cfg: Record<string, unknown>) => { element: HTMLElement } }; __field?: unknown };
        if (api === "factory") {
          const field = w.tf.createTextField({ label: "Search", clearButton: true, value: "Ada", disabled: true });
          stage.appendChild(field.element);
          w.__field = field;
        } else {
          const el = document.createElement("m-text-field");
          el.setAttribute("label", "Search");
          el.setAttribute("clear-button", "");
          el.setAttribute("value", "Ada");
          el.setAttribute("disabled", "");
          stage.appendChild(el);
          w.__field = el;
        }
      }, { api });
      await settle(page);
      const dis = await state();
      check(dis.hidden === true && dis.endPadding === 16, `${tag}: disabled clearButton-only hides button and keeps 16px end padding, hidden=${dis.hidden} endPadding=${dis.endPadding}px`);
    }
  }

  // Type changes preserve the focused input and selection with the option on.
  const typeChanges = await page.evaluate(() => {
    const stage = document.getElementById("stage")!;
    const host = document.createElement("m-text-field");
    host.setAttribute("label", "Search");
    host.setAttribute("clear-button", "");
    host.setAttribute("value", "Ada");
    stage.replaceChildren(host);
    const root = host.shadowRoot!;
    const input = root.querySelector("input")!;
    input.focus();
    input.setSelectionRange(1, 2);
    const read = () => {
      const current = root.querySelector<HTMLInputElement | HTMLTextAreaElement>("input, textarea")!;
      const clear = root.querySelector<HTMLButtonElement>(".mtrl-text-field__clear-button")!;
      return [current === input, root.activeElement === current, current.value,
        current.selectionStart, current.selectionEnd, clear.hidden];
    };
    host.setAttribute("type", "search");
    const singleLine = read();
    host.setAttribute("type", "multiline");
    return [singleLine, read()];
  });
  assert.deepEqual(typeChanges, [
    [true, true, "Ada", 1, 2, false],
    [false, true, "Ada", 1, 2, false],
  ]);

  // Option off: no button at all.
  await page.evaluate(() => {
    const stage = document.getElementById("stage")!;
    stage.innerHTML = "";
    const w = window as unknown as { tf: { createTextField: (cfg: Record<string, unknown>) => { element: HTMLElement } } };
    stage.appendChild(w.tf.createTextField({ label: "Plain" }).element);
  });
  await settle(page);
  const off = await page.evaluate(() => !!document.querySelector(".mtrl-text-field__clear-button"));
  check(off === false, `${engine}: no clear button without the option`);
  assert.deepEqual(failures, [], failures.join("\n"));
  console.log("Text field clear button check passed.");
});

const runtimeCases = [
  { state: "enable", expected: [false, false] },
  { state: "disable", expected: [true, true] },
  { state: "readonly", expected: [false, true, false] },
  { state: "custom classes", expected: [true, true, true] },
] as const;

for (const api of ["factory", "element"] as const) {
  for (const { state, expected } of runtimeCases) {
    test(`${api} clear button follows ${state}`, async ({ page }) => {
      await page.goto(`http://127.0.0.1:${server.port}/`);
      await page.waitForFunction(() => "tf" in window);
      const actual = await page.evaluate(({ api, state }) => {
        const { tf } = window as unknown as {
          tf: typeof import("../src/components/text-field");
        };
        const enable = state === "enable";
        const custom = state === "custom classes";
        const icon = "<svg></svg>";
        const stage = document.getElementById("stage")!;
        const factory = api === "factory" ? tf.createTextField({
          label: "Search", value: "Ada", clearButton: !custom, disabled: enable,
          trailingIcon: icon, trailingIconLabel: "Show",
        }) : undefined;
        const host = factory ? undefined : document.createElement("m-text-field");
        if (host) {
          host.setAttribute("label", "Search");
          host.setAttribute("value", "Ada");
          host.setAttribute("trailing-icon", icon);
          host.setAttribute("trailing-icon-label", "Show");
          if (!custom) host.setAttribute("clear-button", "");
          if (enable) host.setAttribute("disabled", "");
        }
        stage.append(factory?.element ?? host!);
        const scope = factory?.element ?? host!.shadowRoot!;
        const input = scope.querySelector<HTMLInputElement>("input")!;
        if (custom) {
          const field = scope.querySelector(".mtrl-text-field__field")!;
          const trailing = scope.querySelector(".mtrl-text-field__trailing-icon")!;
          // The package prefix is fixed at build time. Give the mounted
          // field the DOM classes of a differently named and prefixed field.
          field.className = "demo-app-field__field";
          trailing.className = "demo-app-field__trailing-icon";
          input.className = "demo-app-field__input";
          const root = factory?.element ?? scope.querySelector(".mtrl-text-field")!;
          root.classList.replace("mtrl-text-field", "demo-app-field");
          if (factory) factory.setClearButton(true);
          else host!.setAttribute("clear-button", "");
          const button = scope.querySelector(".demo-app-field__clear-button");
          return [button !== null, button?.nextElementSibling === trailing,
            root.classList.contains("demo-app-field--with-clear-button")];
        }

        const button = scope.querySelector<HTMLButtonElement>(".mtrl-text-field__clear-button")!;
        if (enable) {
          if (factory) factory.enable();
          else host!.removeAttribute("disabled");
          input.focus();
          return [button.hidden, button.disabled];
        }
        input.focus();
        if (state === "disable") {
          if (factory) factory.disable();
          else host!.setAttribute("disabled", "");
          return [button.hidden, button.disabled];
        }

        const initial = button.hidden;
        if (factory) factory.setAttribute("readonly", "");
        else host!.setAttribute("readonly", "");
        const readonly = button.hidden;
        if (factory) factory.removeAttribute("readonly");
        else host!.removeAttribute("readonly");
        return [initial, readonly, button.hidden];
      }, { api, state });
      assert.deepEqual(actual, expected);
    });
  }
}
