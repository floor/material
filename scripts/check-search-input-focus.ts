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
        '<script type="module" src="/demo.js"></script>',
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
type Case = { form: string; variant: string; layout: string; mode: Mode; theme: string; pageRule: boolean; collapsed?: boolean };
type SearchWindow = Window & { createSearch: (config: object) => Search; search?: Search };

async function mount(page: Page, sample: Case, suggestionCount?: number) {
  await page.evaluate(({ sample, icon, avatar, outlineRule, suggestionCount }) => {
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
    const suggestions = suggestionCount === undefined
      ? [{ text: "Invoice from Lumen" }, { text: "Trip to Lisbon" }]
      : Array.from({ length: suggestionCount }, (_, index) => ({ text: `Result ${index + 1}` }));
    if (sample.form === "factory") {
      const search = w.createSearch({
        variant: sample.variant, viewMode: sample.layout, leadingIcon: icon,
        placeholder: "Search mail", suggestions, expandOnFocus: !sample.collapsed,
        trailingItems: [{ id: "account", type: "avatar", content: avatar, ariaLabel: "Account", onClick: () => {} }],
      });
      stage.append(search.element);
      w.search = search;
    } else {
      const search = document.createElement("m-search");
      search.setAttribute("variant", sample.variant);
      search.setAttribute("view-mode", sample.layout);
      search.setAttribute("leading-icon", icon);
      search.setAttribute("placeholder", "Search mail");
      search.setAttribute("avatar", avatar);
      search.setAttribute("avatar-label", "Account");
      search.toggleAttribute("no-expand-on-focus", !!sample.collapsed);
      for (const { text } of suggestions) {
        const option = document.createElement("m-search-suggestion");
        option.textContent = text;
        search.append(option);
      }
      stage.append(search);
    }
  }, { sample, icon, avatar, outlineRule, suggestionCount });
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
    case "open": await page.evaluate(expandSearch); break;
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

async function checkSuggestionScrolling(browser: Browser, engine: string) {
  const page = await browser.newPage({ hasTouch: true, reducedMotion: "reduce" });
  const touch = engine === "chromium" ? await page.context().newCDPSession(page) : undefined;
  try {
    await page.goto("http://127.0.0.1:" + server.port);
    await page.waitForFunction(() => !!customElements.get("m-search"));
    const list = page.locator(".mtrl-search__suggestions");
    const geometry = () => list.evaluate(el => {
      const panel = el.parentElement!;
      const bar = panel.parentElement!.querySelector(".mtrl-search__container")!;
      const { x, y, width, height } = el.getBoundingClientRect();
      return {
        x, y, width, height, listHeight: el.clientHeight, resultsHeight: el.scrollHeight,
        panelHeight: panel.clientHeight, panelScroll: panel.scrollTop, listScroll: el.scrollTop,
        headerHeight: bar.getBoundingClientRect().height, pageScroll: window.scrollY,
      };
    });
    const scrolls = () => list.evaluate(el => el.scrollTop > 0 || new Promise<boolean>(done => {
      const onScroll = () => { clearTimeout(timer); done(el.scrollTop > 0); };
      const timer = setTimeout(() => { el.removeEventListener("scroll", onScroll); done(el.scrollTop > 0); }, 1000);
      el.addEventListener("scroll", onScroll, { once: true });
    }));
    let passed = 0;
    for (const viewport of [{ width: 1440, height: 900 }, { width: 390, height: 500 }]) {
      await page.setViewportSize(viewport);
      for (const layout of ["docked", "fullscreen"]) for (const variant of ["contained", "divided"]) for (const form of ["factory", "element"]) {
        const label = `${engine} ${form} ${variant} ${layout} ${viewport.width}×${viewport.height}`;
        await mount(page, { form, variant, layout, mode: "open", theme: "light", pageRule: false }, 30);
        await page.evaluate(expandSearch);
        await list.waitFor({ state: "visible" });
        const before = await geometry();
        const x = Math.round(before.x + before.width / 2);
        const y = Math.round(before.y + 180);
        await page.mouse.move(x, y);
        await page.mouse.wheel(0, 340);
        const wheel = await scrolls();
        const afterWheel = await geometry();
        let swipe: boolean | undefined;
        if (touch) {
          await list.evaluate(el => { el.scrollTop = 0; });
          await touch.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
          for (let distance = 24; distance <= 144; distance += 24) {
            await touch.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x, y: y - distance }] });
          }
          await touch.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
          swipe = await scrolls();
        }
        const afterSwipe = await geometry();
        const input = page.locator(".mtrl-search__input");
        await input.focus();
        for (let index = 0; index < 30; index++) await page.keyboard.press("ArrowDown");
        const selected = await input.getAttribute("aria-activedescendant");
        const afterKeys = await geometry();
        const last = await page.locator(".mtrl-search__suggestion-item").last().evaluate(el => {
          const box = el.getBoundingClientRect();
          return { id: el.id, top: box.top, bottom: box.bottom };
        });
        if (record) console.log(JSON.stringify({ label, before, wheel, afterWheel, swipe, afterSwipe, afterKeys, selected, last }));
        try {
          assert.ok(wheel, `wheel scrolls the results (${before.resultsHeight}/${before.listHeight}, panel ${before.panelHeight})`);
          if (touch) assert.ok(swipe, "a Chromium touch swipe scrolls the results");
          assert.equal(before.listHeight, before.panelHeight, "results fit the panel below the header");
          if (layout === "docked" && viewport.width >= 600) {
            assert.equal(before.panelHeight, 544, "desktop docked results keep the viewport cap less the header");
          } else {
            const bottomInset = variant === "contained" ? 12 : 0;
            assert.ok(Math.abs(before.y + before.height + bottomInset - viewport.height) < 1, "results fill the panel to its bottom inset");
          }
          for (const after of [afterWheel, afterSwipe, afterKeys]) {
            assert.equal(after.panelScroll, 0, "the panel does not scroll");
            assert.equal(after.pageScroll, before.pageScroll, "the page does not scroll");
            assert.equal(after.headerHeight, before.headerHeight, "the header keeps its height");
          }
          assert.equal(selected, last.id, "ArrowDown reaches the last result");
          assert.ok(last.top >= afterKeys.y && last.bottom <= afterKeys.y + afterKeys.height, "the active result is visible");
          passed++;
        } catch (error) {
          failures.push(label + ": " + String(error));
        }
      }
    }
    console.log(`${engine}: ${passed}/16 search results scrolling cases`);
  } finally {
    await page.close();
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
      await checkSuggestionScrolling(browser, engine);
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
