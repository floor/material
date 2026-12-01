#!/usr/bin/env bun
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { firefox, webkit, type Browser, type Page } from "playwright";
import { launchChromium } from "./browser-profile";

const root = resolve(import.meta.dir, "..");
const dist = resolve(root, process.env.MTRL_SEARCH_DIST ?? "dist");
const file = (path: string) => JSON.stringify(resolve(dist, path));
const build = await Bun.build({
  entrypoints: ["search-input-focus-entry.ts"],
  target: "browser",
  plugins: [{ name: "search-input-focus", setup(plugin) {
    plugin.onResolve({ filter: /^search-input-focus-entry\.ts$/ }, () => ({ path: resolve(root, "search-input-focus-entry.ts") }));
    plugin.onLoad({ filter: /search-input-focus-entry\.ts$/ }, () => ({ contents: [
      'import ' + file("elements/css/search.js"),
      'import ' + file("elements/css/ripple.js"),
      'import createSearch from ' + file("components/search/index.js"),
      'import { defineSearch } from ' + file("elements/search.js"),
      "defineSearch(); window.createSearch = createSearch;",
    ].join("\n"), loader: "js" }));
  } }],
});
assert(build.success, String(build.logs));
const js = await build.outputs[0]!.text();
const server = Bun.serve({
  hostname: "127.0.0.1",
  port: 0,
  fetch(request) {
    switch (new URL(request.url).pathname) {
      case "/styles.css": return new Response(Bun.file(resolve(dist, "styles.css")));
      case "/demo.js": return new Response(js, { headers: { "Content-Type": "text/javascript" } });
      default: return new Response(
        '<!doctype html><html data-theme="baseline"><link rel="stylesheet" href="/styles.css">' +
        '<body><button id="before">Before search</button><div id="stage" style="width: 420px; margin: 20px"></div>' +
        '<button id="after">After search</button><script type="module" src="/demo.js"></script>',
        { headers: { "Content-Type": "text/html" } },
      );
    }
  },
});

const icon = '<svg viewBox="0 0 24 24"><path d="M10 2a8 8 0 1 0 0 16 8 8 0 0 0 0-16m6 14 6 6" fill="none" stroke="currentColor" stroke-width="2"/></svg>';
const avatar = '<img alt="" src="data:image/gif;base64,R0lGODlhAQABAAAAACw=">';
const outlineRule = ":focus-visible { outline: 5px solid rgb(255, 0, 128); outline-offset: 4px }";

type Mode = "open" | "mouse" | "touch" | "keyboard";
type Search = { element: HTMLElement; expand(): void; destroy(): void };
type Case = { form: string; variant: string; layout: string; mode: Mode; theme: string; pageRule: boolean; collapsed?: boolean; value?: string; withoutAvatar?: boolean; noCollapse?: boolean };
type SearchWindow = Window & { createSearch: (config: object) => Search; search?: Search };

async function mount(page: Page, sample: Case) {
  await page.evaluate(({ sample, icon, avatar, outlineRule }) => {
    const w = window as unknown as SearchWindow;
    w.search?.destroy();
    w.search = undefined;
    const stage = document.querySelector<HTMLElement>("#stage")!;
    stage.replaceChildren();
    document.documentElement.dataset.themeMode = sample.theme === "dark" ? "dark" : "light";
    document.getElementById("browser-style")?.remove();
    if (sample.pageRule) {
      const style = document.createElement("style");
      style.id = "browser-style";
      style.textContent = outlineRule;
      document.head.append(style);
    }
    const suggestions = [{ text: "Invoice from Lumen" }, { text: "Trip to Lisbon" }];
    if (sample.form === "factory") {
      const search = w.createSearch({
        variant: sample.variant, viewMode: sample.layout, leadingIcon: icon,
        placeholder: "Search mail", suggestions, expandOnFocus: !sample.collapsed,
        value: sample.value, collapseOnBlur: !sample.noCollapse,
        trailingItems: sample.withoutAvatar ? [] : [{ id: "account", type: "avatar", content: avatar, ariaLabel: "Account", onClick: () => {} }],
      });
      stage.append(search.element);
      w.search = search;
    } else {
      const search = document.createElement("m-search");
      search.setAttribute("variant", sample.variant);
      search.setAttribute("view-mode", sample.layout);
      search.setAttribute("leading-icon", icon);
      search.setAttribute("placeholder", "Search mail");
      if (sample.value) search.setAttribute("value", sample.value);
      if (!sample.withoutAvatar) {
        search.setAttribute("avatar", avatar);
        search.setAttribute("avatar-label", "Account");
      }
      search.toggleAttribute("no-collapse-on-blur", !!sample.noCollapse);
      search.toggleAttribute("no-expand-on-focus", !!sample.collapsed);
      for (const { text } of suggestions) {
        const option = document.createElement("m-search-suggestion");
        option.textContent = text;
        search.append(option);
      }
      stage.append(search);
    }
  }, { sample, icon, avatar, outlineRule });
  const input = page.locator(".mtrl-search__input");
  // Input handlers are installed on a zero-delay timer after mounting.
  await input.evaluate(() => new Promise(done => requestAnimationFrame(() => done(null))));
  return input;
}

const expandSearch = () => {
  const w = window as unknown as SearchWindow;
  if (w.search) w.search.expand();
  else (document.querySelector("m-search") as HTMLElement & { show(): void }).show();
};

async function measure(page: Page, sample: Case, engine: string) {
  const input = await mount(page, sample);
  switch (sample.mode) {
    case "mouse": await input.click(); break;
    case "touch": await input.tap(); break;
    case "open":
      await page.evaluate(expandSearch);
      break;
    case "keyboard": {
      const key = engine === "webkit" ? "Alt+Tab" : "Tab";
      await page.locator("#before").focus();
      // Firefox and WebKit also tab to the dialog before its leading button.
      const leading = page.locator(".mtrl-search__leading-icon");
      for (let step = 0; step < 4; step++) {
        await page.keyboard.press(key);
        if (await input.evaluate(el => el.matches(":focus"))) break;
        if (!sample.collapsed && await leading.evaluate(el => el.matches(":focus"))) {
          await page.keyboard.press("Enter");
          break;
        }
      }
      break;
    }
  }
  await page.waitForFunction((collapsed) => {
    const host = document.querySelector("m-search");
    const root = host ? host.shadowRoot! : document;
    const input = root.querySelector(".mtrl-search__input");
    return root.activeElement === input && input?.closest(".mtrl-search")?.classList.contains(collapsed ? "mtrl-search--bar" : "mtrl-search--view");
  }, !!sample.collapsed, { timeout: 1600 });
  return input.evaluate((element) => {
    const bar = element.closest(".mtrl-search__container")!;
    const indicator = getComputedStyle(element.parentElement!, "::after");
    const read = (node: Element) => {
      const style = getComputedStyle(node);
      return { style: style.outlineStyle, width: style.outlineWidth, color: style.outlineColor, offset: style.outlineOffset };
    };
    return {
      input: read(element), bar: read(bar), visible: element.matches(":focus-visible"),
      caret: getComputedStyle(element).caretColor, forced: matchMedia("(forced-colors: active)").matches,
      underline: { width: indicator.borderBottomWidth, style: indicator.borderBottomStyle, color: indicator.borderBottomColor, content: indicator.content },
    };
  });
}

async function checkKeyboardControls(page: Page, form: string, engine: string) {
  await measure(page, { form, variant: "contained", layout: "docked", mode: "keyboard", theme: "light", pageRule: false }, engine);
  const input = page.locator(".mtrl-search__input");
  const hasRing = (selector: string) => page.locator(selector).evaluate(el => {
    const style = getComputedStyle(el);
    return style.outlineStyle === "solid" && style.outlineWidth === "3px";
  });
  await page.keyboard.press("ArrowDown");
  const selected = await input.getAttribute("aria-activedescendant");
  assert.ok(selected, "keyboard selection has an active suggestion");
  assert.ok(await hasRing("#" + selected), "the active suggestion retains its ring");
  // Keep the keyboard modality from ArrowDown and focus each target directly.
  // Suggestion navigation has its own Tab behavior.
  for (const selector of ["button.mtrl-search__avatar", ".mtrl-search__leading-icon"]) {
    await page.locator(selector).focus();
    assert.ok(await page.locator(selector).evaluate(el => el.matches(":focus-visible")));
    assert.ok(await hasRing(selector), selector + " retains its keyboard ring");
  }
}

async function checkCollapsedTyping(page: Page, form: string, engine: string) {
  await measure(page, { form, variant: "contained", layout: "docked", mode: "mouse", theme: "light", pageRule: false, collapsed: true }, engine);
  const input = page.locator(".mtrl-search__input");
  const bar = page.locator(".mtrl-search__container");
  const outline = () => bar.evaluate(el => getComputedStyle(el).outlineStyle);
  await page.keyboard.type("Mail");
  assert.equal(await outline(), "none", "typing after a click keeps the pointer focus appearance");
  for (const key of ["ArrowLeft", "ArrowRight", "Escape"]) {
    await page.keyboard.press(key);
    assert.equal(await outline(), "none", key + " keeps the pointer focus appearance");
  }
  assert.ok(await input.evaluate(el => el.matches(":focus")), "the bar stays focused");
  const tab = engine === "webkit" ? "Alt+Tab" : "Tab";
  await page.keyboard.press(tab);
  assert.ok(!await input.evaluate(el => el.matches(":focus")), "Tab leaves the input");
  await page.keyboard.press("Shift+" + tab);
  assert.ok(await input.evaluate(el => el.matches(":focus")), "Tab brings focus back to the input");
  assert.equal(await outline(), "solid", "keyboard entry shows the bar ring again");
}

async function checkDockedFocusExit(browser: Browser, engine: string) {
  const page = await browser.newPage({ viewport: { width: 900, height: 650 } });
  try {
    await page.goto("http://127.0.0.1:" + server.port);
    await page.waitForFunction(() => !!customElements.get("m-search"));
    await page.clock.install();
    const tab = engine === "webkit" ? "Alt+Tab" : "Tab";
    for (const form of ["factory", "element"]) {
      for (const [control, selector, direction, destination, policy] of [
        ["Clear", ".mtrl-search__clear-button", tab, "#after", "close"],
        ["trailing", "button.mtrl-search__avatar", tab, "#after", "close"],
        ["Back", ".mtrl-search__leading-icon", "Shift+" + tab, "#before", "close"],
        ["Clear with auto-collapse off", ".mtrl-search__clear-button", tab, "#after", "off"],
        ["Clear then focus returns", ".mtrl-search__clear-button", tab, "#after", "return"],
      ] as const) {
        const label = `${engine} ${form} ${control}`;
        try {
          const input = await mount(page, {
            form, variant: "contained", layout: "docked", mode: "open", theme: "light", pageRule: false,
            value: "Rail", withoutAvatar: control !== "trailing", noCollapse: policy === "off",
          });
          const expanded = () => input.getAttribute("aria-expanded");
          await input.focus();
          await page.clock.runFor(50);
          assert.equal(await expanded(), "true", "view opens");
          const start = page.locator(selector);
          await start.focus();
          await page.clock.runFor(200);
          assert.ok(await start.evaluate(el => el.matches(":focus")), "focus stays on the control");
          assert.equal(await expanded(), "true", "focus moving inside keeps the view open past the delay");
          const outside = page.locator(destination);
          await page.keyboard.press(direction);
          if (control === "Back" && await page.locator(".mtrl-search__surface").evaluate(el => el.matches(":focus"))) {
            await page.keyboard.press(direction);
          }
          assert.ok(await outside.evaluate(el => el.matches(":focus")), "Tab reaches the outside button");
          if (policy === "return") await start.focus();
          await page.clock.runFor(200);
          assert.equal(await expanded(), policy === "close" ? "false" : "true", "expanded state after the focus exit");
          const focused = policy === "return" ? start : outside;
          assert.ok(await focused.evaluate(el => el.matches(":focus")), "the view leaves focus where Tab or the app placed it");
          console.log(label + ": pass");
        } catch (error) {
          failures.push(label + ": " + String(error));
        }
      }
      await checkDockedCloseIntent(page, form, tab, engine);
    }
  } finally {
    await page.close();
  }
}

async function checkDockedCloseIntent(page: Page, form: string, tab: string, engine: string) {
  for (const selector of [".mtrl-search__input", ".mtrl-search__clear-button"]) {
    for (const action of ["renew expand", "window focusout"] as const) {
      const label = `${engine} ${form} ${selector} ${action}`;
      try {
        const input = await mount(page, {
          form, variant: "contained", layout: "docked", mode: "open", theme: "light", pageRule: false,
          value: "Rail", withoutAvatar: true,
        });
        await input.focus();
        await page.clock.runFor(50);
        const start = page.locator(selector);
        await start.focus();
        const expanded = () => input.getAttribute("aria-expanded");
        assert.equal(await expanded(), "true");

        if (action === "window focusout") {
          // Page switching is not observable in headless browsers. Reproduce
          // the null relatedTarget while the document retains its active input.
          await start.dispatchEvent("focusout", { bubbles: true, composed: true, relatedTarget: null });
          await page.clock.runFor(200);
          assert.ok(await start.evaluate(el => el.matches(":focus")), "the control remains active in its document");
          assert.equal(await expanded(), "true", "the delayed focus recheck keeps the view open");
        } else {
          const after = page.locator("#after");
          // Freeze wall time so the explicit open request arrives just before
          // the previous focus exit would close the view.
          await page.clock.pauseAt(await page.evaluate(() => Date.now() + 100));
          try {
            for (let step = 0; step < 3 && !await after.evaluate(el => el.matches(":focus")); step++) {
              await page.keyboard.press(tab);
            }
            assert.ok(await after.evaluate(el => el.matches(":focus")), "Tab reaches the next page button");
            await page.clock.runFor(149);
            assert.equal(await expanded(), "true", "the previous view is still open at 149 ms");
            await page.evaluate(expandSearch);
            await page.clock.runFor(51);
            assert.equal(await expanded(), "true", "an explicit expand supersedes the pending close");
            assert.ok(await after.evaluate(el => el.matches(":focus")), "the open view does not move focus");
          } finally {
            await page.clock.resume();
          }
        }
        console.log(label + ": pass");
      } catch (error) {
        failures.push(label + ": " + String(error));
      }
    }
  }
}

const engines = ["chromium", "firefox", "webkit"];
const failures: string[] = [];
const record = process.argv.includes("--record");
let total = 0;
try {
  for (const engine of engines) {
    const context = engine === "chromium" ? await launchChromium({ headless: true }) : undefined;
    const browser: Browser = context?.browser() ?? await (engine === "firefox" ? firefox : webkit).launch();
    const before = total;
    let supportsForced = false;
    try {
      await checkDockedFocusExit(browser, engine);
      for (const theme of ["light", "dark", "forced"]) {
        const page = await browser.newPage({ viewport: { width: 900, height: 650 }, hasTouch: true, colorScheme: theme === "dark" ? "dark" : "light" });
        try {
          if (theme === "forced") {
            await page.emulateMedia({ forcedColors: "active" });
            supportsForced = await page.evaluate(() => matchMedia("(forced-colors: active)").matches);
            if (!supportsForced) continue;
          }
          await page.goto("http://127.0.0.1:" + server.port);
          await page.waitForFunction(() => !!customElements.get("m-search"));
          for (const form of ["factory", "element"]) for (const variant of ["contained", "divided"]) for (const pageRule of [false, true]) {
            const cases: Case[] = [
              ...["docked", "fullscreen"].flatMap(layout => (["mouse", "touch", "keyboard", "open"] as const)
                .map(mode => ({ form, variant, layout, mode, theme, pageRule }))),
              ...(["mouse", "touch", "keyboard"] as const)
                .map(mode => ({ form, variant, layout: "docked", mode, theme, pageRule, collapsed: true })),
            ];
            for (const sample of cases) {
              const label = [engine, form, variant, sample.layout, sample.mode, theme, pageRule ? "page rule" : "plain page", sample.collapsed ? "bar" : "view"].join(" ");
              try {
                const result = await measure(page, sample, engine);
                if (record) console.log(JSON.stringify({ label, ...result }));
                assert.equal(result.input.style, "none", "the native input outline is suppressed");
                if (sample.collapsed && sample.mode === "keyboard") {
                  assert.equal(result.bar.style, "solid");
                  assert.equal(result.bar.width, "3px", "the collapsed bar retains its keyboard ring");
                } else {
                  // Stable has a persistent forced-colors edge around some bars.
                  const edge = theme === "forced" && result.bar.style === "solid" &&
                    result.bar.width === "1px" && result.bar.offset === "-1px";
                  assert.ok(result.bar.style === "none" || edge, "the container has no extra ring");
                }
                if (theme === "forced" && !sample.collapsed) {
                  assert.notEqual(result.underline.content, "none");
                  assert.equal(result.underline.style, "solid");
                  assert.equal(result.underline.width, "2px", "expanded input has a forced-colors underline");
                  assert.notEqual(result.underline.color, "rgba(0, 0, 0, 0)");
                }
                assert.notEqual(result.caret, "transparent");
                assert.notEqual(result.caret, "rgba(0, 0, 0, 0)");
              } catch (error) {
                failures.push(label + ": " + String(error));
              }
              total++;
            }
          }
          if (theme === "light") {
            for (const form of ["factory", "element"]) {
              await checkKeyboardControls(page, form, engine);
              await checkCollapsedTyping(page, form, engine);
            }
          }
        } finally {
          await page.close();
        }
      }
      console.log(engine + " " + browser.version() + ": " + (total - before) + " search focus cases; forced colors " + (supportsForced ? "active" : "unsupported"));
    } finally {
      await browser.close();
    }
  }
} finally {
  server.stop();
}
assert.deepEqual(failures, [], failures.join("\n"));
