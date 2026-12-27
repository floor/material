/**
 * A clickable card with `promote-child-actions` is an article container when
 * its light-DOM children include actions, not a nested button tab stop.
 *
 * Material guidance read 2026-12-27:
 * https://m3.material.io/components/cards/accessibility
 * A card is either a non-actionable container holding buttons or links, or
 * directly actionable without child actions; an action is not placed on an
 * actionable surface.
 */
import assert from "node:assert/strict";
import { resolve } from "node:path";
import * as sass from "sass";
import { registerStyles } from "../src/elements/styles";
import { renderElement } from "../src/ssr/render-element";
import { engines, test, type Page } from "./fixtures";

engines("chromium", "firefox", "webkit");

const root = resolve(import.meta.dir, "..");
let css: { theme: string; card: string; ripple: string };
let js: string;

interface Case {
  id: string;
  attrs: Record<string, string | boolean>;
  children: string;
  role: "article" | "button";
  tabindex: "0" | null;
  disabled?: boolean;
}

const cases: readonly Case[] = [
  {
    id: "promoted-default-link",
    attrs: { variant: "filled", clickable: true, "promote-child-actions": true },
    children: '<a href="/test">Test</a>',
    role: "article",
    tabindex: null,
  },
  {
    id: "promoted-default-button",
    attrs: { variant: "outlined", clickable: true, "promote-child-actions": true, headline: "Button action" },
    children: "<p>Body</p><button type='button'>Share</button>",
    role: "article",
    tabindex: null,
  },
  {
    id: "promoted-actions-slot",
    attrs: { variant: "filled", clickable: true, "promote-child-actions": true, headline: "Actions slot" },
    children: '<button slot="actions" type="button">Share</button>',
    role: "article",
    tabindex: null,
  },
  {
    id: "promoted-header-action",
    attrs: { variant: "filled", clickable: true, "promote-child-actions": true, headline: "Header action" },
    children: '<button slot="header-action" type="button">More</button><p>Body</p>',
    role: "article",
    tabindex: null,
  },
  {
    id: "promoted-no-action",
    attrs: { variant: "filled", clickable: true, "promote-child-actions": true, headline: "Plain promoted" },
    children: "<p>Body</p>",
    role: "button",
    tabindex: "0",
  },
  {
    id: "promoted-disabled",
    attrs: { variant: "filled", clickable: true, "promote-child-actions": true, disabled: true, headline: "Disabled promoted" },
    children: '<a href="/test">Test</a>',
    role: "article",
    tabindex: null,
    disabled: true,
  },
  {
    id: "clickable-without-promote",
    attrs: { variant: "filled", clickable: true, headline: "Without promote" },
    children: '<button type="button">Share</button>',
    role: "button",
    tabindex: "0",
  },
];

type Reading = { role: string | null; tabindex: string | null; disabled: string | null };

const readCards = (page: Page, ids: readonly string[]): Promise<Record<string, Reading>> =>
  page.evaluate((ids) => Object.fromEntries(ids.map((id) => {
    const host = document.getElementById(id);
    const card = host?.shadowRoot?.querySelector(".mtrl-card") ?? null;
    return [id, {
      role: card?.getAttribute("role") ?? null,
      tabindex: card?.getAttribute("tabindex") ?? null,
      disabled: card?.getAttribute("aria-disabled") ?? null,
    }];
  })), ids);

const checkReadings = (
  engine: string,
  prefix: string,
  expected: readonly Case[],
  readings: Record<string, Reading>,
  failures: string[],
): void => {
  for (const item of expected) {
    const reading = readings[item.id];
    const ok = reading?.role === item.role
      && reading.tabindex === item.tabindex
      && (item.disabled === undefined ? true : reading.disabled === "true");
    console.log(`${engine} ${prefix} ${item.id} ${JSON.stringify(reading)}`);
    if (!ok) failures.push(`${engine} ${prefix} ${item.id}: ${JSON.stringify(reading)} (want role=${item.role}, tabindex=${item.tabindex}${item.disabled ? ", aria-disabled=true" : ""})`);
  }
};

test.beforeAll(async () => {
  const options = { loadPaths: [resolve(root, "src/styles")], logger: sass.Logger.silent };
  const compile = (source: string) => sass.compileString(source, options).css;
  css = {
    theme: compile('@use "themes/baseline";'),
    card: compile('@use "components/card";'),
    ripple: compile('@use "utilities/ripple";'),
  };
  registerStyles({ card: css.card, ripple: css.ripple });
  const bundle = await Bun.build({
    entrypoints: ["card-promoted-actions-entry.ts"],
    target: "browser",
    format: "iife",
    plugins: [{
      name: "card-promoted-actions-entry",
      setup(builder) {
        builder.onResolve({ filter: /^card-promoted-actions-entry\.ts$/ }, () => ({
          path: "card-promoted-actions-entry.ts",
          namespace: "card-promoted-actions-entry",
        }));
        builder.onLoad({ filter: /.*/, namespace: "card-promoted-actions-entry" }, () => ({
          contents: `
            import { defineCard } from ${JSON.stringify(resolve(root, "src/elements/card.ts"))};
            import { registerStyles } from ${JSON.stringify(resolve(root, "src/elements/styles.ts"))};
            registerStyles(${JSON.stringify({ card: css.card, ripple: css.ripple })});
            Object.assign(window, { __defineCard: defineCard });
          `,
          loader: "ts",
        }));
      },
    }],
  });
  assert(bundle.success, String(bundle.logs));
  js = await bundle.outputs[0]!.text();
});

test("promoted card light-DOM actions", async ({ page, browserName }) => {
  const failures: string[] = [];
  const ids = cases.map((item) => item.id);

  // Server rendering: the shadow card is already an article when a light-DOM
  // action is present, and stays a button when promoted without one.
  const markup = cases.map((item) =>
    `<div data-case="${item.id}">${renderElement("m-card", { id: item.id, ...item.attrs }, item.children)}</div>`,
  ).join("");
  const url = "https://mtrl.test/card-promoted-actions";
  await page.route(url, (route) => route.fulfill({
    contentType: "text/html",
    body: `<!doctype html><html lang="en" data-theme="baseline"><head><meta charset="utf-8"><style>${css.theme}\n${css.card}\n${css.ripple}</style></head><body>${markup}</body></html>`,
  }));
  await page.goto(url);
  checkReadings(browserName, "ssr", cases, await readCards(page, ids), failures);

  // Upgrading the server markup keeps the same roles and tab stops.
  await page.addScriptTag({ content: js });
  await page.evaluate(() => (window as unknown as { __defineCard: () => void }).__defineCard());
  await page.waitForFunction(() => customElements.get("m-card") !== undefined);
  checkReadings(browserName, "ssr-upgrade", cases, await readCards(page, ids), failures);

  // Client-created elements, including nested light-DOM actions in any slot.
  await page.setContent('<!doctype html><html lang="en" data-theme="baseline"><head><meta charset="utf-8"></head><body></body></html>');
  await page.addStyleTag({ content: css.theme + "\n" + css.card + "\n" + css.ripple });
  await page.addScriptTag({ content: js });
  await page.evaluate((cases) => {
    const host = document.createElement("div");
    host.id = "cases";
    host.innerHTML = cases.map((item) => {
      const attrs = Object.entries(item.attrs)
        .map(([name, value]) => value === true ? name : `${name}="${String(value)}"`)
        .join(" ");
      return `<m-card id="${item.id}" ${attrs}>${item.children}</m-card>`;
    }).join("");
    document.body.append(host);
    (window as unknown as { __defineCard: () => void }).__defineCard();
  }, cases);
  await page.waitForFunction((ids) => ids.every((id) => !!document.getElementById(id)?.shadowRoot?.querySelector(".mtrl-card")), ids);
  checkReadings(browserName, "client", cases, await readCards(page, ids), failures);

  // A promoted card gains the article role when a light-DOM action arrives
  // and returns to the button when the action is removed.
  const dynamic = await page.evaluate(async () => {
    const wait = () => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
    const read = (id: string) => {
      const card = document.getElementById(id)?.shadowRoot?.querySelector(".mtrl-card");
      return { role: card?.getAttribute("role") ?? null, tabindex: card?.getAttribute("tabindex") ?? null };
    };
    const host = document.createElement("div");
    host.innerHTML = `<m-card id="dynamic-action" clickable promote-child-actions headline="Dynamic action"><p>Body</p></m-card>
      <m-card id="dynamic-disabled" clickable promote-child-actions headline="Dynamic disabled"><a href="/test">Test</a></m-card>`;
    document.body.append(host);
    await wait();
    const before = read("dynamic-action");
    const action = document.createElement("button");
    action.type = "button";
    action.textContent = "Share";
    document.getElementById("dynamic-action")!.append(action);
    await wait();
    const added = read("dynamic-action");
    action.remove();
    await wait();
    const removed = read("dynamic-action");
    const disabled = document.getElementById("dynamic-disabled")!;
    disabled.setAttribute("disabled", "");
    await wait();
    const disabledSet = { ...read("dynamic-disabled"), ariaDisabled: disabled.shadowRoot?.querySelector(".mtrl-card")?.getAttribute("aria-disabled") ?? null };
    disabled.removeAttribute("disabled");
    await wait();
    const disabledCleared = { ...read("dynamic-disabled"), ariaDisabled: disabled.shadowRoot?.querySelector(".mtrl-card")?.getAttribute("aria-disabled") ?? null };
    return { before, added, removed, disabledSet, disabledCleared };
  });
  console.log(`${browserName} dynamic ${JSON.stringify(dynamic)}`);
  if (dynamic.before.role !== "button" || dynamic.before.tabindex !== "0") failures.push(`${browserName} dynamic-before: ${JSON.stringify(dynamic.before)}`);
  if (dynamic.added.role !== "article" || dynamic.added.tabindex !== null) failures.push(`${browserName} dynamic-added: ${JSON.stringify(dynamic.added)}`);
  if (dynamic.removed.role !== "button" || dynamic.removed.tabindex !== "0") failures.push(`${browserName} dynamic-removed: ${JSON.stringify(dynamic.removed)}`);
  if (dynamic.disabledSet.role !== "article" || dynamic.disabledSet.tabindex !== null || dynamic.disabledSet.ariaDisabled !== "true") failures.push(`${browserName} dynamic-disabled-set: ${JSON.stringify(dynamic.disabledSet)}`);
  if (dynamic.disabledCleared.role !== "article" || dynamic.disabledCleared.tabindex !== null || dynamic.disabledCleared.ariaDisabled !== null) failures.push(`${browserName} dynamic-disabled-cleared: ${JSON.stringify(dynamic.disabledCleared)}`);

  assert.deepEqual(failures, [], `${browserName}: ${failures.length} promoted card action failure(s)`);
});
