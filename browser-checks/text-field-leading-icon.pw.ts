#!/usr/bin/env bun
/**
 * Interactive leading icon button in the text field's Tab order (#2100).
 *
 * M3 text fields, checked December 30, 2026:
 * https://m3.material.io/components/text-fields/accessibility
 * https://m3.material.io/components/text-fields/guidelines
 *
 * Checks, in Chromium, Firefox and WebKit, LTR and RTL, factory and element:
 * with `leadingIconLabel` the leading icon is a labelled button with a 48px
 * touch target, placed before the input so Tab lands on it first and then the
 * field; a disabled field skips both; activating the button emits `leading`;
 * without a label the icon stays a decorative span. The element's client
 * markup matches the server-rendered markup.
 *
 * Run with `bun run text-field-leading-icon:check`.
 */
import assert from "node:assert/strict";
import { resolve } from "node:path";

import { engines, test, type Browser, type BrowserContext } from "./fixtures";
import * as sass from "sass";

import { settle } from "../scripts/browser-settle";
import { baseStyles, componentStyles } from "../scripts/style-manifest";

const root = resolve(import.meta.dir, "..");
const compile = (...entries: string[]): string => sass.compileString(
  entries.map((entry) => `@use "${entry}";`).join("\n"),
  { loadPaths: [resolve(root, "src/styles")], style: "compressed", logger: sass.Logger.silent },
).css;
const ICON = '<svg viewBox="0 0 24 24"><path d="M1 1h22v22H1z"/></svg>';
let server: ReturnType<typeof Bun.serve>;
let ssrCanon: string;

test.beforeAll(async () => {
  const pageCss = `${compile(...baseStyles)}\n${compile("utilities/ripple")}\n${compile(componentStyles["text-field"].source)}`;

  const elementsBuilt = await Bun.build({
    entrypoints: [resolve(root, "src/elements/index.ts")],
    target: "browser",
    format: "esm",
  });
  assert(elementsBuilt.success, String(elementsBuilt.logs));
  const elementsJs = await elementsBuilt.outputs[0]!.text();

  const componentBuilt = await Bun.build({
    entrypoints: [resolve(root, "src/components/text-field/index.ts")],
    target: "browser",
    format: "esm",
  });
  assert(componentBuilt.success, String(componentBuilt.logs));
  const componentJs = await componentBuilt.outputs[0]!.text();

  const pageHtml = `<!doctype html><html data-theme="baseline"><head><meta charset="utf-8"><style>${pageCss}
    body { margin: 0; padding: 24px; }
    #stage { width: 320px; }
  </style></head><body><button id="before">before</button><div id="stage"></div><button id="after">after</button><script type="module">
    const tf = await import("/component.js");
    const elements = await import("/elements.js");
    elements.registerStyles({ ripple: ${JSON.stringify(compile("utilities/ripple"))}, "text-field": ${JSON.stringify(compile(componentStyles["text-field"].source))} });
    elements.defineTextField();
    window.tf = { createTextField: tf.createTextField };
    window.ready = true;
  </script></body></html>`;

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

  // Server-rendered markup for the same element, for the parity check. Rendered
  // without JSDOM globals, in this same process before any DOM global exists.
  await import(resolve(root, "test/ssr/css.fixture.ts"));
  const { renderElement } = await import(resolve(root, "src/ssr/index.ts"));
  const ssrHtml = renderElement("m-text-field", {
    label: "Date",
    "leading-icon": ICON,
    "leading-icon-label": "Pick date",
    value: "2026-12-22",
  }).replace(/<style>[\s\S]*?<\/style>/, "");

  // Canonical form for the parity comparison: tag, sorted attributes, children —
  // attribute order and the generated id differ between the two serialisers.
  const canonNode = (el: Element): string => {
    const attrs = Array.from(el.attributes)
      .map((a) => [a.name, a.value.replace(/mtrl-text-field-[a-z0-9]+/g, "ID")] as const)
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .map(([n, v]) => `${n}=${v}`)
      .join(" ");
    return `${el.tagName}[${attrs}]${Array.from(el.children).map(canonNode).join("")}`;
  };
  const { JSDOM: JSDOMParse } = await import("jsdom");
  const ssrFieldEl = new JSDOMParse(ssrHtml).window.document
    .querySelector("m-text-field template") as HTMLTemplateElement;
  ssrCanon = canonNode(ssrFieldEl.content.querySelector(".mtrl-text-field__field")!);
});
test.afterAll(() => server?.stop(true));

const deepActive = `(() => {
  let a = document.activeElement;
  while (a && a.shadowRoot && a.shadowRoot.activeElement) a = a.shadowRoot.activeElement;
  return a;
})()`;

const runEngine = async (engine: string, host: Browser | BrowserContext): Promise<void> => {
  const failures: string[] = [];
  const check = (cond: boolean, msg: string): void => { if (!cond) failures.push(msg); };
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
            __leading?: number;
          };
          if (api === "factory") {
            const field = w.tf.createTextField({
              label: "Date",
              leadingIcon: '<svg viewBox="0 0 24 24"><path d="M1 1h22v22H1z"/></svg>',
              leadingIconLabel: "Pick date",
              value: "2026-12-22",
            });
            stage.appendChild(field.element);
            w.__field = field;
          } else {
            const el = document.createElement("m-text-field");
            el.setAttribute("label", "Date");
            el.setAttribute("leading-icon", '<svg viewBox="0 0 24 24"><path d="M1 1h22v22H1z"/></svg>');
            el.setAttribute("leading-icon-label", "Pick date");
            el.setAttribute("value", "2026-12-22");
            stage.appendChild(el);
            w.__field = el;
          }
          w.__leading = 0;
          const host = (w.__field as { element?: HTMLElement }).element ?? (w.__field as unknown as HTMLElement);
          if (api === "factory") {
            (w.__field as unknown as { on: (e: string, h: (ev: unknown) => void) => void }).on("leading", () => {
              w.__leading = (w.__leading ?? 0) + 1;
            });
          } else {
            (host as HTMLElement).addEventListener("leading", () => {
              w.__leading = (w.__leading ?? 0) + 1;
            });
          }
        }, { api, dir });
        await settle(page);

        const state = () => page.evaluate(() => {
          const w = window as unknown as { __field: HTMLElement & { element?: HTMLElement }; __leading?: number };
          const root = w.__field.element ?? w.__field;
          const host = root.shadowRoot ? root.shadowRoot.querySelector(".mtrl-text-field") ?? root : root;
          const button = host.querySelector(".mtrl-text-field__leading-icon") as HTMLButtonElement | null;
          const input = host.querySelector(".mtrl-text-field__input") as HTMLInputElement;
          const fieldEl = host.querySelector(".mtrl-text-field__field") as HTMLElement;
          const target = getComputedStyle(button as HTMLElement, "::after");
          return {
            tag: button?.tagName ?? null,
            label: button?.getAttribute("aria-label") ?? null,
            isButtonClass: button?.classList.contains("mtrl-text-field__leading-icon--button") ?? false,
            beforeInput: !!button && !!input && Boolean(button.compareDocumentPosition(input) & Node.DOCUMENT_POSITION_FOLLOWING),
            targetWidth: target.width,
            targetHeight: target.height,
            leading: w.__leading ?? 0,
            value: input?.value ?? null,
            disabled: button?.disabled ?? null,
            fieldHtml: fieldEl.outerHTML,
          };
        });

        let s = await state();
        check(s.tag === "BUTTON", `${tag}: leading icon is a button with the label option, got ${s.tag}`);
        check(s.label === "Pick date", `${tag}: button labelled for its action, got ${JSON.stringify(s.label)}`);
        check(s.isButtonClass, `${tag}: button carries the --button class`);
        check(s.beforeInput, `${tag}: button precedes the input in the DOM (Tab lands on it first)`);
        check(s.targetWidth === "48px" && s.targetHeight === "48px", `${tag}: 48px touch target, got ${s.targetWidth}x${s.targetHeight}`);

        // Focus order: the button takes focus and precedes the input in the DOM.
        // (Real Tab-key navigation is asserted in Chromium and Firefox; this
        // WebKit build skips <button> in synthetic Tab order, so there the
        // structural prerequisites are asserted instead.)
        await page.evaluate(() => {
          const w = window as unknown as { __field: { element?: HTMLElement } };
          const host = (w.__field.element ?? w.__field) as HTMLElement;
          const scope = host.shadowRoot ?? host;
          (scope.querySelector(".mtrl-text-field__leading-icon") as HTMLElement).focus();
        });
        await settle(page);
        let focused = await page.evaluate((sel) => {
          const a = eval(sel) as HTMLElement | null;
          return a ? (a.className || a.id || a.tagName) : null;
        }, deepActive);
        check(String(focused).includes("leading-icon"), `${tag}: the leading icon button is focusable, got ${focused}`);
        if (engine !== "webkit") {
          await page.evaluate(() => { (document.getElementById("before") as HTMLElement).focus(); });
          await page.keyboard.press("Tab");
          await settle(page);
          focused = await page.evaluate((sel) => {
            const a = eval(sel) as HTMLElement | null;
            return a ? (a.className || a.id || a.tagName) : null;
          }, deepActive);
          check(String(focused).includes("leading-icon"), `${tag}: first Tab lands on the leading icon button, got ${focused}`);
          await page.keyboard.press("Tab");
          await settle(page);
          focused = await page.evaluate((sel) => {
            const a = eval(sel) as HTMLElement | null;
            return a ? (a.className || a.id || a.tagName) : null;
          }, deepActive);
          check(String(focused).includes("__input"), `${tag}: second Tab lands on the text field input, got ${focused}`);
        }

        // Activate with a real pointer click: `leading` fired once with the value.
        await page.click(".mtrl-text-field__leading-icon");
        await settle(page);
        s = await state();
        check(s.leading === 1, `${tag}: real click emits one leading event, got ${s.leading}`);
        check(s.value === "2026-12-22", `${tag}: value untouched by the icon, got ${JSON.stringify(s.value)}`);

        // Keyboard: Enter and Space on the focused button each emit `leading`.
        await page.evaluate(() => {
          const w = window as unknown as { __field: { element?: HTMLElement } };
          const host = (w.__field.element ?? w.__field) as HTMLElement;
          const scope = host.shadowRoot ?? host;
          (scope.querySelector(".mtrl-text-field__leading-icon") as HTMLElement).focus();
        });
        await page.keyboard.press("Enter");
        await page.keyboard.press("Space");
        await settle(page);
        s = await state();
        check(s.leading === 3, `${tag}: Enter and Space on the button each emit leading, got ${s.leading}`);

        // Accessibility tree: the button is a named button, the input is a named
        // textbox, and the decorative span (separate scenario below) is hidden.
        const a11y = await page.locator("#stage").ariaSnapshot();
        check(a11y.includes('button "Pick date"'), `${tag}: a11y tree has a button named Pick date, got ${a11y.slice(0, 400)}`);
        check(a11y.includes('textbox "Date"'), `${tag}: a11y tree has a textbox named Date, got ${a11y.slice(0, 400)}`);

        // Element API: client markup equals the server-rendered markup.
        if (api === "element") {
          // Canonical form: tag, sorted attributes, children — attribute order
          // and the generated id differ between the two serialisers.
          const canon = (el: Element): string => {
            const attrs = Array.from(el.attributes)
              .map((a) => [a.name, a.value.replace(/mtrl-text-field-[a-z0-9]+/g, "ID")] as const)
              .sort(([a], [b]) => (a < b ? -1 : 1))
              .map(([n, v]) => `${n}=${v}`)
              .join(" ");
            return `${el.tagName}[${attrs}]${Array.from(el.children).map(canon).join("")}`;
          };
          const client = await page.evaluate((canonSrc) => {
            const canon = eval(canonSrc) as (el: Element) => string;
            const w = window as unknown as { __field: { element?: HTMLElement } };
            const host = (w.__field.element ?? w.__field) as HTMLElement;
            const scope = host.shadowRoot ?? host;
            const field = scope.querySelector(".mtrl-text-field__field") as HTMLElement;
            return canon(field);
          }, canon.toString());
          if (client !== ssrCanon) {
            console.error(`PARITY DIFF ${tag}:\nCLIENT: ${client}\nSSR:    ${ssrCanon}`);
          }
          check(client === ssrCanon, `${tag}: client markup equals server markup`);
        }

        if (api === "element") {
          const retained = await page.evaluate(() => {
            const field = document.querySelector("m-text-field")!;
            const root = field.shadowRoot!;
            root.querySelector<HTMLButtonElement>("[part~=leading-icon]")!.focus();
            field.setAttribute("type", "multiline");
            return root.activeElement?.matches("[part~=leading-icon]") === true
              && root.querySelector("[part~=input]")?.localName === "textarea";
          });
          check(retained, `${tag}: rebuilding as a multiline field keeps focus on its leading button`);
        }

        // Disabled field: Tab skips the button and the input, landing after.
        await page.evaluate((api) => {
          const w = window as unknown as { __field: { element?: HTMLElement; disable?: () => void } };
          if (api === "factory") w.__field.disable?.();
          else (w.__field as unknown as HTMLElement).setAttribute("disabled", "");
        }, api);
        await settle(page);
        s = await state();
        check(s.disabled === true, `${tag}: leading button disabled with the field`);
        if (engine !== "webkit") {
          await page.evaluate(() => { (document.getElementById("before") as HTMLElement).focus(); });
          await page.keyboard.press("Tab");
          await settle(page);
          focused = await page.evaluate((sel) => {
            const a = eval(sel) as HTMLElement | null;
            return a ? (a.id || a.className || a.tagName) : null;
          }, deepActive);
          check(focused === "after", `${tag}: disabled field skips button and input on Tab, got ${focused}`);
        } else {
          // This WebKit build skips buttons in synthetic Tab order, so assert
          // the disabled state that removes both from the focus order.
          const dis = await page.evaluate(() => {
            const w = window as unknown as { __field: { element?: HTMLElement } };
            const host = (w.__field.element ?? w.__field) as HTMLElement;
            const scope = host.shadowRoot ?? host;
            const button = scope.querySelector(".mtrl-text-field__leading-icon") as HTMLButtonElement;
            const input = scope.querySelector(".mtrl-text-field__input") as HTMLInputElement;
            return { button: button.disabled, input: input.disabled };
          });
          check(dis.button && dis.input, `${tag}: disabled field disables button and input, got ${JSON.stringify(dis)}`);
        }
      }
    }

    // No label: decorative span, not focusable.
    await page.evaluate(() => {
      const stage = document.getElementById("stage")!;
      stage.innerHTML = "";
      const w = window as unknown as { tf: { createTextField: (cfg: Record<string, unknown>) => { element: HTMLElement } } };
      stage.appendChild(w.tf.createTextField({
        label: "Plain",
        leadingIcon: '<svg viewBox="0 0 24 24"><path d="M1 1h22v22H1z"/></svg>',
      }).element);
    });
    await settle(page);
    const deco = await page.evaluate(() => {
      const icon = document.querySelector(".mtrl-text-field__leading-icon") as HTMLElement | null;
      return { tag: icon?.tagName ?? null, hidden: icon?.getAttribute("aria-hidden") ?? null };
    });
    check(deco.tag === "SPAN" && deco.hidden === "true", `${engine}: no label keeps a decorative span, got ${deco.tag}`);
    // The decorative span is aria-hidden, so it is absent from the a11y tree.
    const decoA11y = await page.locator("#stage").ariaSnapshot();
    check(!decoA11y.includes("button"), `${engine}: decorative span is not a button in the accessibility tree, got ${decoA11y.slice(0, 300)}`);
  } finally {
    await context.close();
    if (ownsContext) await (host as Browser).close();
  }
  assert.deepEqual(failures, [], failures.join("\n"));
};

engines("chromium", "firefox", "webkit");

test("leading icon button is accessible before the text field input", async ({ launch, browserName }) => {
  await runEngine(browserName, await launch({ viewport: { width: 900, height: 800 } }));
});

test("host and field clicks focus the input before and after adding a trailing button", async ({ page, browserName }) => {
  await page.goto(`http://127.0.0.1:${server.port}/`);
  await page.waitForFunction(() => "ready" in window);
  const failures: string[] = [];
  for (const trailing of [false, true]) {
    await page.evaluate(({ trailing, icon }) => {
      const field = document.createElement("m-text-field");
      field.setAttribute("label", "Date");
      field.setAttribute("supporting-text", "Enter a date");
      field.setAttribute("maxlength", "10");
      field.setAttribute("leading-icon", icon);
      field.setAttribute("leading-icon-label", "Pick date");
      if (trailing) {
        field.setAttribute("trailing-icon", icon);
        field.setAttribute("trailing-icon-label", "More options");
      }
      document.querySelector("#stage")!.replaceChildren(field);
      field.focus();
    }, { trailing, icon: ICON });
    const target = page.locator("m-text-field");
    const active = () => target.evaluate(host => host.shadowRoot?.activeElement?.className);
    if (!(await active())?.includes("__input")) failures.push(`host.focus(), trailing=${trailing}: ${await active()}`);

    await page.locator("#before").focus();
    const field = target.locator(".mtrl-text-field__field");
    // Make a patch of container surface outside the stretched input hit area.
    await target.locator(".mtrl-text-field__input-insets").evaluate(el => {
      (el as HTMLElement).style.pointerEvents = "none";
    });
    await target.locator(".mtrl-text-field__input").evaluate(el => {
      (el as HTMLElement).style.pointerEvents = "none";
    });
    await field.click({ position: { x: 220, y: 3 } });
    if (!(await active())?.includes("__input")) failures.push(`field click, trailing=${trailing}: ${await active()}`);

    for (const [part, selector] of [
      ["supporting text", ".mtrl-text-field__helper"],
      ["counter", ".mtrl-text-field__counter"],
    ] as const) {
      await page.locator("#before").focus();
      await target.locator(selector).click();
      if (!(await active())?.includes("__input")) failures.push(`${part} click, trailing=${trailing}: ${await active()}`);
    }

    if (browserName !== "webkit") {
      await page.locator("#before").focus();
      await page.keyboard.press("Tab");
      if (!(await active())?.includes("__leading-icon")) failures.push(`first Tab, trailing=${trailing}: ${await active()}`);
      await page.keyboard.press("Tab");
      if (!(await active())?.includes("__input")) failures.push(`second Tab, trailing=${trailing}: ${await active()}`);
    }
  }
  assert.deepEqual(failures, [], failures.join("\n"));
});

test("RTL mirrors the leading glyph without mirroring its button", async ({ page }) => {
  await page.goto(`http://127.0.0.1:${server.port}/`);
  await page.waitForFunction(() => "ready" in window);
  const actual = await page.evaluate(icon => {
    const field = document.createElement("m-text-field");
    field.dir = "rtl";
    field.setAttribute("leading-icon", icon);
    field.setAttribute("leading-icon-label", "Go back");
    field.setAttribute("leading-icon-directional", "");
    document.querySelector("#stage")!.replaceChildren(field);
    const button = field.shadowRoot!.querySelector("button")!;
    const glyph = button.querySelector("span");
    return [getComputedStyle(button).scale, glyph?.matches(".mtrl-icon--directional"), glyph && getComputedStyle(glyph).scale];
  }, ICON);
  assert.deepEqual(actual, ["none", true, "-1 1"]);
});
