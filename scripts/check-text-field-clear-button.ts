#!/usr/bin/env bun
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
 *   bun run scripts/check-text-field-clear-button.ts
 */
import assert from "node:assert/strict";
import { join, resolve } from "node:path";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";

import { firefox, webkit, type Browser, type BrowserContext } from "playwright";
import * as sass from "sass";

import { launchChromium } from "./browser-profile";
import { settle } from "./browser-settle";
import { baseStyles, componentStyles } from "./style-manifest";

const root = resolve(import.meta.dir, "..");
const compile = (...entries: string[]): string => sass.compileString(
  entries.map((entry) => `@use "${entry}";`).join("\n"),
  { loadPaths: [resolve(root, "src/styles")], style: "compressed", logger: sass.Logger.silent },
).css;
const pageCss = `${compile(...baseStyles)}\n${compile("utilities/ripple")}\n${compile(componentStyles["text-field"].source)}`;

const elementsBuilt = await Bun.build({
  entrypoints: [resolve(root, "src/elements/index.ts")],
  target: "browser",
  format: "esm",
});
assert(elementsBuilt.success, String(elementsBuilt.logs));
const elementsJs = await elementsBuilt.outputs[0]!.text();

const tmp = mkdtempSync(join(tmpdir(), "text-field-clear-button-"));
let componentJs = "";
try {
  const componentEntry = join(tmp, "component.ts");
  writeFileSync(componentEntry, `export * from ${JSON.stringify(resolve(root, "src/components/text-field/index.ts"))};\n`);
  const componentBuilt = await Bun.build({ entrypoints: [componentEntry], target: "browser", format: "esm" });
  assert(componentBuilt.success, String(componentBuilt.logs));
  componentJs = await componentBuilt.outputs[0]!.text();
} finally {
  rmSync(tmp, { recursive: true, force: true });
}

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

const server = Bun.serve({
  hostname: "127.0.0.1",
  port: 0,
  fetch(request) {
    const { pathname } = new URL(request.url);
    if (pathname === "/component.js") return new Response(componentJs, { headers: { "Content-Type": "text/javascript" } });
    if (pathname === "/elements.js") return new Response(elementsJs, { headers: { "Content-Type": "text/javascript" } });
    return new Response(pageHtml, { headers: { "Content-Type": "text/html" } });
  },
});

const failures: string[] = [];
const check = (cond: boolean, msg: string): void => { if (!cond) failures.push(msg); };

interface FieldHandle {
  element: HTMLElement;
  getValue(): string;
  on(event: string, handler: (e: unknown) => void): unknown;
}

const runEngine = async (engine: string, host: Browser | BrowserContext): Promise<void> => {
  const ownsContext = "newContext" in host;
  const context: BrowserContext = ownsContext
    ? await (host as Browser).newContext({ viewport: { width: 900, height: 800 } })
    : (host as BrowserContext);
  const page = await context.newPage();
  try {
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
          const host = (w.__field as { element?: HTMLElement }).element ?? (w.__field as unknown as HTMLElement);
          const scope = (host as HTMLElement).shadowRoot ?? host;
          scope.querySelector(".mtrl-text-field__input")?.addEventListener("input", () => {
            w.__inputs = (w.__inputs ?? 0) + 1;
          });
        }, { api, dir });
        await settle(page);

        const state = async () => page.evaluate(() => {
          const w = window as unknown as { __field: FieldHandleLike; __inputs: number };
          const root = w.__field.element ?? w.__field;
          const host = root.shadowRoot ? root.shadowRoot.querySelector(".mtrl-text-field") ?? root : root;
          const button = host.querySelector(".mtrl-text-field__clear-button") as HTMLButtonElement | null;
          const input = host.querySelector(".mtrl-text-field__input") as HTMLInputElement;
          const fieldEl = host.querySelector(".mtrl-text-field__field") as HTMLElement;
          return {
            hasButton: !!button,
            hidden: button?.hidden ?? null,
            label: button?.getAttribute("aria-label") ?? null,
            value: input?.value ?? null,
            inputs: w.__inputs,
            activeElementIsInput: (input.getRootNode() as ShadowRoot).activeElement === input || document.activeElement === input,
            buttonSide: button ? (button.getBoundingClientRect().left < fieldEl.getBoundingClientRect().left + fieldEl.getBoundingClientRect().width / 2 ? "start" : "end") : null,
          };
        });
        type FieldHandleLike = FieldHandle & { element?: HTMLElement };

        // Option on: button exists, labelled, hidden while not focused.
        let s = await state();
        check(s.hasButton, `${tag}: clear button present with the option`);
        check(s.label === "Clear text", `${tag}: button labelled for its action, got ${JSON.stringify(s.label)}`);
        check(s.hidden === true, `${tag}: hidden before focus, got ${s.hidden}`);

        // Focus with a value: visible; on the inline-end side.
        await page.evaluate(() => {
          const w = window as unknown as { __field: { element?: HTMLElement } };
          const host = (w.__field.element ?? w.__field) as HTMLElement;
          const scope = host.shadowRoot ?? host;
          (scope.querySelector(".mtrl-text-field__input") as HTMLElement).focus();
        });
        await settle(page);
        s = await state();
        check(s.hidden === false, `${tag}: visible while focused with a value, got ${s.hidden}`);
        check(s.buttonSide === (dir === "ltr" ? "end" : "start"), `${tag}: button on the inline-end side (${dir}), got ${s.buttonSide}`);

        // Activate: value cleared, input fired, focus kept, button hidden.
        await page.evaluate(() => {
          const w = window as unknown as { __field: { element?: HTMLElement } };
          const host = (w.__field.element ?? w.__field) as HTMLElement;
          const scope = host.shadowRoot ?? host;
          (scope.querySelector(".mtrl-text-field__clear-button") as HTMLElement).dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
        });
        await settle(page);
        s = await state();
        check(s.value === "", `${tag}: click clears the value, got ${JSON.stringify(s.value)}`);
        check(s.inputs === 1, `${tag}: click fires one input event like typing, got ${s.inputs}`);
        check(s.activeElementIsInput, `${tag}: focus stays in the input after clearing`);
        check(s.hidden === true, `${tag}: button hides once the value is gone, got ${s.hidden}`);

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

        // App trailing icon keeps its slot; the clear button sits before it.
        await page.evaluate(({ api }) => {
          const stage = document.getElementById("stage")!;
          stage.innerHTML = "";
          const w = window as unknown as { tf: { createTextField: (cfg: Record<string, unknown>) => { element: HTMLElement } }; __field?: unknown };
          if (api === "factory") {
            const field = w.tf.createTextField({
              label: "Password", clearButton: true,
              trailingIcon: '<svg viewBox="0 0 24 24"><path d="M1 1h22v22H1z"/></svg>',
              trailingIconLabel: "Show password",
            });
            stage.appendChild(field.element);
            w.__field = field;
          } else {
            const el = document.createElement("m-text-field");
            el.setAttribute("label", "Password");
            el.setAttribute("clear-button", "");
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
      }
    }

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
  } finally {
    await page.close();
    if (ownsContext) await context.close();
  }
};

const chromiumHost = await launchChromium({ viewport: { width: 900, height: 800 } });
const ff = await firefox.launch({ headless: true });
const wk = await webkit.launch({ headless: true });
try {
  await Promise.all([
    runEngine("chromium", chromiumHost),
    runEngine("firefox", ff),
    runEngine("webkit", wk),
  ]);
} finally {
  await Promise.all([chromiumHost.close(), ff.close(), wk.close()]);
  server.stop(true);
}

if (failures.length > 0) {
  for (const f of failures) console.error(`FAIL: ${f}`);
  process.exit(1);
}
console.log("text-field-clear-button:check passed (chromium + firefox + webkit, factory + element, LTR + RTL: button shows while active with a value, clears and fires input keeping focus, coexists with an app trailing icon)");
