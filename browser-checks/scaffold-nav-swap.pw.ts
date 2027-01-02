// Browser check for optional scaffold navigation swap by breakpoint (#993).
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import * as sass from "sass";
import { engines, test, type Page } from "./fixtures";
import { preupgradeSheet, registerStyles } from "../src/elements/styles";
import { hostStyleText } from "../src/elements/define";
import { navigationRailElement } from "../src/elements/navigation-rail";
import { renderScaffold } from "../src/components/scaffold/server";
import { renderElement } from "../src/ssr/index";

const root = resolve(".");
// removed: assert(namedEngine in engines, `Unknown engine: ${namedEngine}`);
const reportAll = false;

type Direction = "ltr" | "dir-rtl" | "css-rtl";
const DIRECTIONS: readonly Direction[] = ["ltr", "dir-rtl", "css-rtl"];
const TOL = 0.5;

const ITEMS = [
  { id: "home", label: "Home", icon: "<span>H</span>" },
  { id: "inbox", label: "Inbox", icon: "<span>I</span>", badge: 3 },
  { id: "saved", label: "Saved", icon: "<span>S</span>" },
];

const compileStyle = (use: string): string =>
  sass.compileString(use, {
    loadPaths: [resolve(root, "src/styles")],
    style: "compressed",
    logger: sass.Logger.silent,
  }).css;

let scaffoldCss = "";
let navBarCss = "";
let navRailCss = "";
let rippleCss = "";
let badgeCss = "";
let navPreupgradeCss = "";
let scriptText = "";
let server: ReturnType<typeof Bun.serve> | undefined;
let origin = "";

const wrapHtml = (
  direction: Direction,
  body: string,
  sheets = {
    preupgrade: navPreupgradeCss,
    scaffold: scaffoldCss,
    bar: navBarCss,
    rail: navRailCss,
    recipe: "",
  },
): string => {
  const htmlDir = direction === "dir-rtl" ? ' dir="rtl"' : "";
  const wrapStyle = direction === "css-rtl" ? "direction:rtl;" : "";
  return `<!doctype html><html${htmlDir}><head><meta charset="utf-8"><style>
    *{box-sizing:border-box}
    html,body{margin:0;padding:0;height:100%}
    #host{${wrapStyle}height:560px}
    .pane{height:100%;padding:8px}
  </style><style id="pre-css">${sheets.preupgrade}</style><style id="sc-css">${sheets.scaffold}</style><style id="nb-css">${sheets.bar}</style><style id="nr-css">${sheets.rail}</style><style>${sheets.recipe}</style></head><body><div id="host">${body}</div><script src="/bundle.js"></script></body></html>`;
};

const loadPage = async (p: Page, html: string, width: number, waitUntil: "load" | "commit" = "load"): Promise<void> => {
  await p.setViewportSize({ width, height: 600 });
  await p.route(`${origin}/test`, (route) => route.fulfill({ body: html, contentType: "text/html" }));
  await p.goto(`${origin}/test`, { waitUntil });
  await p.unroute(`${origin}/test`);
};

const settle = async (p: Page): Promise<void> => {
  await p.evaluate(() => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))));
};

const waitForRailTransitions = async (page: Page): Promise<void> => {
  await page.evaluate(async () => {
    const rails = [...document.querySelectorAll("m-navigation-rail")];
    const roots = rails.flatMap(rail => [rail, rail.shadowRoot!, rail.querySelector("m-extended-fab")?.shadowRoot]);
    // Flush the new width before collecting transitions. The spring crosses its target before settling.
    for (const rail of rails) void rail.getBoundingClientRect();
    const transitions = roots.flatMap(root => root?.getAnimations({ subtree: true }) ?? [])
      .filter(animation => "transitionProperty" in animation);
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      await Promise.race([
        Promise.all(transitions.map(animation => animation.finished)),
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(new Error("Rail transitions did not finish within 5 seconds")), 5000);
        }),
      ]);
    } finally {
      clearTimeout(timer);
    }
  });
};

const resizeTo = async (p: Page, width: number): Promise<void> => {
  await p.setViewportSize({ width, height: 600 });
  await settle(p);
};

const declaredNavItems = (tag: "m-navigation-bar-item" | "m-navigation-rail-item", labelled = false): string =>
  ITEMS.map(
    (item) =>
      `<${tag} value="${item.id}"${labelled ? ` label="${item.label}"` : ""} icon="${item.icon.replace(/"/g, "&quot;")}"${item.badge !== undefined ? ` badge="${item.badge}"` : ""}>${item.label}</${tag}>`,
  ).join("");

const navMarkup = (layout: "list-detail" | "split-pane", navigationAttr = ' navigation="auto"', labelled = false): string => {
  const [p1, p2] = layout === "list-detail" ? ["list", "detail"] : ["primary", "secondary"];
  return `<m-scaffold layout="${layout}"${navigationAttr}>
    <m-navigation-rail slot="leading" value="inbox">${declaredNavItems("m-navigation-rail-item", labelled)}</m-navigation-rail>
    <div slot="${p1}" class="pane">Pane 1</div>
    <div slot="${p2}" class="pane">Pane 2</div>
    <m-navigation-bar slot="bottom" value="inbox">${declaredNavItems("m-navigation-bar-item", labelled)}</m-navigation-bar>
  </m-scaffold>`;
};

const defineAll = async (p: Page, stage: "all" | "rail" | "scaffold" = "all", prefix = "m"): Promise<void> => {
  await p.evaluate(({ stage, prefix }) => {
    const { defineScaffold, defineNavigationBar, defineNavigationRail, registerStyles } = (window as unknown as {
      __navSwapTest: {
        defineScaffold: (opts: { prefix: string }) => void;
        defineNavigationBar: (opts: { prefix: string }) => void;
        defineNavigationRail: (opts: { prefix: string }) => void;
        registerStyles: (s: Record<string, string>) => void;
      };
    }).__navSwapTest;
    registerStyles({
      scaffold: document.getElementById("sc-css")!.textContent!,
      "navigation-bar": document.getElementById("nb-css")!.textContent!,
      "navigation-rail": document.getElementById("nr-css")!.textContent!,
    });
    defineNavigationBar({ prefix });
    if (stage !== "scaffold") defineNavigationRail({ prefix });
    if (stage !== "rail") defineScaffold({ prefix });
  }, { stage, prefix });
  await settle(p);
};

engines("chromium", "firefox", "webkit");

test.use({ plainChromium: true, contextOptions: { viewport: { width: 1200, height: 600 } } });

test.beforeAll(async () => {
  scaffoldCss = compileStyle('@use "components/scaffold";');
  navBarCss = compileStyle('@use "components/navigation-bar";');
  navRailCss = compileStyle('@use "components/navigation-rail-shadow";');
  rippleCss = compileStyle('@use "utilities/ripple";');
  badgeCss = compileStyle('@use "components/badge";');
  navPreupgradeCss = preupgradeSheet(compileStyle('@use "elements/navigation-bar"; @use "elements/navigation-rail";'));
  registerStyles({
    scaffold: scaffoldCss,
    "navigation-bar": navBarCss,
    "navigation-rail": navRailCss,
    ripple: rippleCss,
    badge: badgeCss,
  });

  const navHelperPath = resolve(root, "src/components/scaffold/navigation.ts");
  const hasNavHelper = existsSync(navHelperPath);

  const bundle = await Bun.build({
    entrypoints: ["nav-swap-entry.ts"],
    target: "browser",
    format: "iife",
    plugins: [
      {
        name: "nav-swap-check",
        setup(plugin) {
          plugin.onResolve({ filter: /^nav-swap-entry\.ts$/ }, () => ({ path: "nav-swap-entry.ts", namespace: "virtual" }));
          plugin.onLoad({ filter: /^nav-swap-entry\.ts$/, namespace: "virtual" }, () => ({
            contents: `
          import createScaffold from ${JSON.stringify(resolve(root, "src/core/layout/scaffold/scaffold.ts"))};
          import { defineScaffold } from ${JSON.stringify(resolve(root, "src/components/scaffold/element.ts"))};
          import { defineNavigationBar } from ${JSON.stringify(resolve(root, "src/elements/navigation-bar.ts"))};
          import { defineNavigationRail } from ${JSON.stringify(resolve(root, "src/elements/navigation-rail.ts"))};
          import { setComponentDefaults } from ${JSON.stringify(resolve(root, "src/core/config/global.ts"))};
          import { defineExtendedFab } from ${JSON.stringify(resolve(root, "src/elements/extended-fab.ts"))};
          import { registerStyles } from ${JSON.stringify(resolve(root, "src/elements/styles.ts"))};
          ${hasNavHelper ? `import { createAdaptiveNavigation } from ${JSON.stringify(navHelperPath)};` : "const createAdaptiveNavigation = undefined;"}
          window.__navSwapTest = { createScaffold, defineScaffold, defineNavigationBar, defineNavigationRail, defineExtendedFab, registerStyles, createAdaptiveNavigation, setComponentDefaults };
        `,
            loader: "ts",
          }));
        },
      },
    ],
  });
  assert(bundle.success, bundle.logs.map(String).join("\n"));
  scriptText = await bundle.outputs[0]!.text();

  server = Bun.serve({
    port: 0,
    fetch(req) {
      if (new URL(req.url).pathname === "/bundle.js") {
        return new Response(scriptText, { headers: { "content-type": "application/javascript" } });
      }
      return new Response("ok");
    },
  });
  origin = `http://127.0.0.1:${server.port}`;
});

test.afterAll(() => {
  server?.stop(true);
});

test("scaffold navigation swap by breakpoint", async ({ page, browserName: engineName }) => {
  let passed = 0;
  const failures: string[] = [];

  const runRow = async (rowId: string, fn: () => Promise<void>): Promise<void> => {
    try {
      await fn();
      passed++;
    } catch (err) {
      const msg = `${engineName} | ${rowId}: ${err instanceof Error ? err.message : String(err)}`;
      if (reportAll) {
        failures.push(msg);
        console.error(`FAIL: ${msg}`);
      } else {
        throw new Error(msg);
      }
    }
  };

  await runRow("served-rail-preview", async () => {
    const header = '<button slot="header" style="flex:none;width:160px;height:56px">Compose</button>';
    const rail = (content: string, hide = false, linked = false) => renderElement("m-navigation-rail", {
      slot: "leading", value: "inbox", "hide-when-collapsed": hide,
    },
      declaredNavItems("m-navigation-rail-item", true).replace('value="inbox"', 'value="inbox" href="#inbox"') + content,
      linked ? { styles: "link", cssBase: "/preview-css" } : {});
    const frame = (width: number, servedRail: string, bottom = true) => {
      const children = servedRail + '<div slot="list">List</div><div slot="detail">Detail</div>' +
        (bottom ? '<m-navigation-bar slot="bottom"></m-navigation-bar>' : "");
      return `<div style="width:${width}px;height:560px">${renderScaffold({ layout: "list-detail", navigation: "auto" }, children)}</div>`;
    };
    const plain = rail(header);
    const wide = frame(1200, plain);
    // Compose two already-rendered rails in the page, outside the renderer's input audit.
    const nested = plain.replace(header, '<div slot="header">' + header + plain + "</div>");
    await loadPage(page, wrapHtml("ltr", wide + frame(1199, plain) + frame(1200, plain, false) +
      frame(1200, nested)), 1200);
    const read = async (phase: string) => {
      await settle(page);
      const rows = await page.evaluate(() => [...document.querySelectorAll("m-navigation-rail")].map(host => {
        const nav = host.shadowRoot!.querySelector(".mtrl-navigation-rail")!;
        const header = nav.querySelector(".mtrl-navigation-rail__header")!;
        const button = host.querySelector(":scope > button, :scope > [slot=header] > button")!;
        const box = (el: Element) => {
          const { x, width } = el.getBoundingClientRect();
          return { x, width };
        };
        const style = getComputedStyle(host);
        const visible = [...header.querySelectorAll<HTMLButtonElement>("button[aria-expanded]")]
          .filter(toggle => getComputedStyle(toggle).display !== "none");
        const toggles = visible.map(toggle => [toggle.getAttribute("aria-label"), toggle.getAttribute("aria-expanded"), toggle.disabled]);
        const item = nav.querySelector(".mtrl-navigation-rail__item--active")!;
        const positions = [header, item, item.querySelector(".mtrl-navigation-rail__icon")!,
          item.querySelector(".mtrl-navigation-rail__label")!, visible[0]!].map(node => {
          const { x, y } = node.getBoundingClientRect();
          return [x, y];
        });
        return {
          host: box(host), nav: box(nav), header: box(header), button: box(button),
          toggles, positions,
          pair: style.getPropertyValue("--mtrl-navigation-rail-pair").trim(),
          signal: style.getPropertyValue("--mtrl-navigation-rail-open").trim(),
          expanded: host.hasAttribute("expanded"),
        };
      }));
      console.log(JSON.stringify({ engineName, phase, rows }));
      return rows;
    };
    const served = await read("served");
    // Isolate the CSS handover from the factory's own first decision. Like the
    // real upgrade, discard the server-only button when the rail is defined.
    await page.evaluate(() => customElements.define("m-navigation-rail", class extends HTMLElement {
      connectedCallback() {
        this.shadowRoot!.querySelector('button[aria-expanded="true"]')?.remove();
      }
    }));
    // The stand-in keeps the served nodes, so losing the preview animates their width.
    await waitForRailTransitions(page);
    const live = await read("defined");
    assert.deepEqual(served.map(row => row.nav.width), [280, 96, 96, 280, 96]);
    assert.deepEqual(live.map(row => row.nav.width), Array(5).fill(96));
    const collapsed = [["Expand navigation", "false", false]];
    const preview = [["Collapse navigation", "true", true]];
    assert.deepEqual(served.map(row => row.toggles), [preview, collapsed, collapsed, preview, collapsed]);
    assert.deepEqual(live.map(row => row.toggles), Array(5).fill(collapsed));
    assert.deepEqual([served[4]!.pair, served[4]!.signal], ["", ""]);
    for (const row of [...served, ...live]) {
      assert.equal(row.header.x, row.nav.x);
      assert.equal(row.header.width, row.nav.width);
      assert.equal(row.button.x - row.host.x, 20);
      assert.equal(row.button.width, 160);
    }

    const hidden = rail(header, true);
    for (const [name, markup] of [["plain", wide], ["attribute", frame(1200, hidden)], ["app default", wide]] as const) {
      await loadPage(page, wrapHtml("ltr", markup), 1200);
      if (name === "app default") await page.evaluate(() => {
        const { setComponentDefaults } = (window as unknown as {
          __navSwapTest: { setComponentDefaults: (name: string, defaults: { hideWhenCollapsed: boolean }) => void };
        }).__navSwapTest;
        setComponentDefaults("navigation-rail", { hideWhenCollapsed: true });
      });
      const first = await read(name + "-served");
      const accessibility = await page.locator("m-navigation-rail").evaluate(host => {
        const root = host.shadowRoot!;
        const nav = root.querySelector("nav")!;
        const link = nav.querySelector<HTMLAnchorElement>("a[href]")!;
        link.focus();
        return { inert: nav.hasAttribute("inert"), hidden: nav.hasAttribute("aria-hidden"), focused: root.activeElement === link };
      });
      assert.deepEqual(accessibility, { inert: false, hidden: false, focused: true }, name);
      await defineAll(page, "rail");
      const between = await read(name + "-rail-first");
      const handover = await page.locator("m-navigation-rail").evaluate(host => {
        const root = host.shadowRoot!;
        return { hidden: root.querySelector("nav")!.hasAttribute("hidden"), focused: root.activeElement === root.querySelector("a[href]") };
      });
      assert.deepEqual(handover, { hidden: false, focused: true }, name);
      await defineAll(page, "scaffold");
      const both = await read(name + "-both");
      assert.deepEqual([first, between, both].map(rows => rows[0]!.nav.width), [280, 280, 280]);
      assert.deepEqual([first, between, both].map(rows => rows[0]!.expanded), [false, true, true]);
      assert.deepEqual(first[0]!.toggles, preview);
      for (const rows of [between, both]) {
        assert.deepEqual(rows[0]!.toggles, [["Collapse navigation", "true", false]]);
        const positions = rows[0]!.positions;
        for (const [index, part] of ["header", "item", "icon", "label", "toggle"].entries()) {
          assert(positions[index]!.every((value, axis) => Math.abs(value - first[0]!.positions[index]![axis]!) <= TOL),
            `${part} moved from ${first[0]!.positions[index]} to ${positions[index]}`);
        }
      }
    }
    await loadPage(page, wrapHtml("ltr", frame(900, hidden)), 900);
    const hiddenDisplay = () => page.locator("m-navigation-rail").evaluate(host =>
      getComputedStyle(host.shadowRoot!.querySelector("nav")!).display);
    const before = await hiddenDisplay();
    await defineAll(page, "rail");
    const afterRail = await hiddenDisplay();
    await defineAll(page, "scaffold");
    assert.deepEqual([before, afterRail, await hiddenDisplay()], ["none", "none", "none"]);

    const release = Promise.withResolvers<void>();
    const sheets = `${origin}/preview-css/**`;
    await page.route(sheets, async route => {
      const path = new URL(route.request().url()).pathname;
      if (path === "/preview-css/navigation-rail.css") await release.promise;
      const body = path.endsWith("/hosts/navigation-rail.css") ? hostStyleText(navigationRailElement.spec)
        : path.endsWith("/ripple.css") ? rippleCss : navRailCss;
      await route.fulfill({ contentType: "text/css", body });
    });
    try {
      await loadPage(page, wrapHtml("ltr", frame(1200, rail(header, true, true))), 1200, "commit");
      await page.waitForFunction(() => !!document.querySelector("m-navigation-rail")?.shadowRoot
        ?.querySelector('link[rel="stylesheet"][href="/preview-css/navigation-rail.css"]'),
      undefined, { polling: 50, timeout: 5000 });
      const held = await page.evaluate(() => {
        const root = document.querySelector("m-navigation-rail")!.shadowRoot!;
        const nav = root.querySelector("nav");
        const link = nav?.querySelector<HTMLAnchorElement>("a[href]");
        link?.focus();
        const drawn = Array.from(root.querySelectorAll("*")).filter(element => {
          const { width, height } = element.getBoundingClientRect();
          return width > 0 && height > 0;
        }).map(element => element.localName);
        // Text can paint outside a zero-sized box, including under display:contents.
        const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
        const range = document.createRange();
        let text = false;
        for (let node = walker.nextNode(); node; node = walker.nextNode()) {
          if (!node.textContent?.trim() || (node.parentElement && getComputedStyle(node.parentElement).visibility !== "visible")) continue;
          range.selectNodeContents(node);
          if (Array.from(range.getClientRects()).some(rect => rect.width > 0 && rect.height > 0)) {
            text = true;
            break;
          }
        }
        return {
          nav: !!nav, link: !!link, display: nav ? getComputedStyle(nav).display : null,
          width: nav?.getBoundingClientRect().width ?? null, focused: !!link && root.activeElement === link,
          drawn, text,
        };
      });
      const missing = !held.nav || !held.link;
      const hidden = held.display === "none" && held.width === 0 && !held.focused;
      assert.ok(!held.drawn.length && !held.text && (missing || hidden),
        `Rail drawn before navigation-rail.css arrived: ${JSON.stringify(held)}`);
      console.log(`${engineName}: held rail sheet, ${missing ? "destinations not parsed" : "navigation hidden"}`);
      release.resolve();
      await page.waitForLoadState("load", { timeout: 5000 });
      await page.waitForFunction(() => !!document.querySelector("m-navigation-rail")?.shadowRoot?.querySelector("nav a[href]"),
        undefined, { polling: 50, timeout: 5000 });
      const linkedState = () => page.locator("m-navigation-rail").evaluate(host => {
        const root = host.shadowRoot!;
        const nav = root.querySelector("nav")!;
        const link = nav.querySelector<HTMLAnchorElement>("a[href]")!;
        link.focus();
        return { display: getComputedStyle(nav).display, width: nav.getBoundingClientRect().width, focused: root.activeElement === link };
      });
      assert.deepEqual(await linkedState(), { display: "flex", width: 280, focused: true });
    } finally {
      release.resolve();
      await page.unroute(sheets);
    }

    await loadPage(page, wrapHtml("ltr", wide), 1200);
    await defineAll(page);
    const disabledDisplay = await page.locator("m-navigation-rail").evaluate(host => {
      const toggle = host.shadowRoot!.querySelector<HTMLButtonElement>("button[aria-expanded]")!;
      toggle.disabled = true;
      return getComputedStyle(toggle).display;
    });
    assert.equal(disabledDisplay, "grid");
  });

  await runRow("first-rail-decision", async () => {
    const fab = '<m-extended-fab slot="header" icon="<span>+</span>">Compose</m-extended-fab>';
    const markup = navMarkup("list-detail").replace("</m-navigation-rail>", fab + "</m-navigation-rail>");
    const fabCss = compileStyle('@use "components/extended-fab";');
    for (const initial of ["visible", "hidden", "zero", "compact"] as const) {
      await loadPage(page, wrapHtml("ltr", markup), initial === "compact" ? 500 : 1200);
      await page.emulateMedia({ reducedMotion: "no-preference" });
      await page.evaluate(({ initial, fabCss }) => {
        const api = (window as unknown as { __navSwapTest: Record<string, (styles?: Record<string, string>) => void> }).__navSwapTest;
        const host = document.querySelector<HTMLElement>("m-scaffold")!;
        if (initial === "hidden") host.style.display = "none";
        if (initial === "zero") host.style.width = "0";
        api.registerStyles!({
          scaffold: document.getElementById("sc-css")!.textContent!,
          "navigation-bar": document.getElementById("nb-css")!.textContent!,
          "navigation-rail": document.getElementById("nr-css")!.textContent!,
          "extended-fab": fabCss,
        });
        api.defineExtendedFab!();
        api.defineNavigationBar!();
        api.defineNavigationRail!();
      }, { initial, fabCss });
      await settle(page);
      await page.evaluate(() => (window as unknown as { __navSwapTest: { defineScaffold(): void } }).__navSwapTest.defineScaffold());
      await settle(page);
      if (initial === "hidden" || initial === "zero") {
        await page.evaluate(() => document.querySelector("m-scaffold")!.removeAttribute("style"));
        await settle(page);
      }
      const read = async (phase: string) => {
        const state = await page.evaluate(() => {
          const rail = document.querySelector("m-navigation-rail")!;
          const nav = rail.shadowRoot!.querySelector<HTMLElement>(".mtrl-navigation-rail")!;
          const fab = rail.querySelector("m-extended-fab")!.shadowRoot!.querySelector<HTMLElement>(".mtrl-extended-fab")!;
          const transitions = (element: HTMLElement) => element.getAnimations({ subtree: true })
            .filter(animation => "transitionProperty" in animation)
            .map(animation => (animation as CSSTransition).transitionProperty);
          return {
            expanded: rail.hasAttribute("expanded"), switching: nav.classList.contains("mtrl-navigation-rail--switching"),
            rail: transitions(nav), fab: transitions(fab),
            opacity: getComputedStyle(fab.querySelector(".mtrl-extended-fab__text")!).opacity,
          };
        });
        console.log(JSON.stringify({ engineName, initial, phase, ...state }));
        return state;
      };
      const first = await read("first");
      if (initial === "compact") {
        assert.equal(first.expanded, false);
      } else {
        assert.deepEqual(first, { expanded: true, switching: false, rail: [], fab: [], opacity: "1" });
      }
      await resizeTo(page, 1199);
      await waitForRailTransitions(page);
      await resizeTo(page, 1200);
      const later = await read("resize");
      assert(later.expanded && later.switching && later.rail.length && later.fab.length, "a later expansion must animate");
    }
  });

  await runRow("served-rail-indicator", async () => {
    const icon = '<svg width="24" height="24" viewBox="0 0 24 24"><path d="M2 4H22V20H2Z"/></svg>';
    const fabCss = compileStyle('@use "components/extended-fab";');
    registerStyles({ "extended-fab": fabCss });
    const fab = `<m-extended-fab slot="header" icon="${icon.replaceAll('"', "&quot;")}">Compose</m-extended-fab>`;
    for (const preview of [false, true]) {
      for (const dir of DIRECTIONS) {
        for (const width of [280, 360]) {
          for (const variant of ["short", "long", "full-width"] as const) {
            const label = variant === "long" ? "A very long destination that needs to be truncated" : "Inbox";
            const item = `<m-navigation-rail-item value="inbox" label="${label}" badge="${variant === "long" ? "" : 3}"
              icon="${icon.replaceAll('"', "&quot;")}">${label}</m-navigation-rail-item>`;
            const rail = renderElement("m-navigation-rail", {
              slot: "leading", expanded: !preview, value: "inbox", "expanded-width": width,
              ...(variant === "full-width" ? { "indicator-width": "full-width" } : {}),
            }, item + (preview ? fab : ""));
            const markup = preview ? renderScaffold({ layout: "list-detail", navigation: "auto" },
              rail + '<div slot="list">List</div><div slot="detail">Detail</div><m-navigation-bar slot="bottom"></m-navigation-bar>') : rail;
            await loadPage(page, wrapHtml(dir, markup), 1200);
            if (preview) await page.evaluate(css => {
              const api = (window as unknown as { __navSwapTest: {
                registerStyles(sheets: Record<string, string>): void; defineExtendedFab(): void;
              } }).__navSwapTest;
              api.registerStyles({ "extended-fab": css });
              api.defineExtendedFab();
            }, fabCss);
            await page.evaluate(async () => {
              await document.fonts.ready;
              const read = () => {
                const root = document.querySelector("m-navigation-rail")!.shadowRoot!;
                const box = (part: string) => root.querySelector(".mtrl-navigation-rail__" + part)!.getBoundingClientRect();
                const item = box("item");
                const indicator = box("indicator");
                const label = box("label");
                const rtl = getComputedStyle(root.host).direction === "rtl";
                const start = (r: DOMRect) => rtl ? item.right - r.right : r.left - item.left;
                const fab = root.host.querySelector("m-extended-fab")?.shadowRoot?.querySelector(".mtrl-extended-fab");
                return [item.width, item.height, start(indicator), indicator.width, start(label),
                  label.top - item.top, label.width, start(box("icon")), start(box("badge")),
                  start([...root.querySelectorAll(".mtrl-navigation-rail__toggle")]
                    .find(toggle => getComputedStyle(toggle).display !== "none")!.getBoundingClientRect()),
                  fab?.getBoundingClientRect().width ?? 0, root.host.getBoundingClientRect().width];
              };
              const samples = [read()];
              const host = document.querySelector("m-navigation-rail")!;
              const observer = new MutationObserver(() => {
                if (!host.matches(":defined")) return;
                observer.disconnect();
                requestAnimationFrame(() => {
                  samples.push(read());
                  requestAnimationFrame(() => samples.push(read()));
                });
              });
              observer.observe(host.shadowRoot!, { childList: true });
              (window as unknown as { samples: number[][]; readRail: typeof read }).samples = samples;
              (window as unknown as { readRail: typeof read }).readRail = read;
            });
            await settle(page);
            await defineAll(page, "rail");
            if (preview) await defineAll(page, "scaffold");
            const samples = await page.evaluate(() => {
              const state = window as unknown as { samples: number[][]; readRail: () => number[] };
              return [...state.samples, state.readRail()];
            });
            assert.equal(samples.length, 4);
            if (preview) {
              assert(samples.slice(1, 3).every(sample => sample.at(-1)! >= width),
                JSON.stringify({ dir, width, variant, samples }));
            }
            const settled = samples[3]!;
            assert.equal(settled[0], width);
            assert.equal(settled[1], 56);
            assert(Math.abs(settled[3]! - (variant === "short" ? settled[6]! + 64 : width - 40)) <= 1);
            for (const sample of samples) {
              assert(sample.every((value, i) => Math.abs(value - settled[i]!) <= 1),
                JSON.stringify({ preview, dir, width, variant, samples }));
            }
          }
        }
      }
    }
  });

  await runRow("rail-first-click-and-resize", async () => {
    const markup = navMarkup("list-detail", ' navigation="auto"', true);
    for (const dir of ["ltr", "dir-rtl"] as const) {
      await loadPage(page, wrapHtml(dir, markup), 1200);
      await page.emulateMedia({ reducedMotion: "no-preference" });
      await page.evaluate(async () => {
        await document.fonts.ready;
        const rail = document.querySelector("m-navigation-rail")!;
        rail.setAttribute("data-events", "");
        for (const name of ["expand", "collapse"]) {
          rail.addEventListener(name, () => rail.setAttribute("data-events", rail.getAttribute("data-events") + name));
        }
      });
      const read = () => page.evaluate(() => {
        const rail = document.querySelector("m-navigation-rail")!;
        const nav = rail.shadowRoot!.querySelector(".mtrl-navigation-rail")!;
        return {
          expanded: rail.hasAttribute("expanded"),
          aria: nav.querySelector("button[aria-expanded]")!.getAttribute("aria-expanded"),
          events: rail.getAttribute("data-events"),
          moving: nav.getAnimations({ subtree: true }).some(a => "transitionProperty" in a),
          bar: !document.querySelector("m-navigation-bar")!.hasAttribute("inert"),
        };
      });
      await defineAll(page, "rail");
      assert.deepEqual(await read(), { expanded: true, aria: "true", events: "", moving: false, bar: true });
      await page.locator("m-navigation-rail button[aria-expanded]").click();
      await defineAll(page, "scaffold");
      const collapsed = await read();
      assert.deepEqual([collapsed.expanded, collapsed.aria, collapsed.events], [false, "false", "collapse"]);
      await resizeTo(page, 500);
      assert.equal((await read()).bar, true);
      await resizeTo(page, 900);
      const tablet = await read();
      assert.deepEqual([tablet.bar, tablet.expanded, tablet.aria], [false, false, "false"]);
      await resizeTo(page, 1200);
      const wide = await read();
      assert.deepEqual([wide.bar, wide.expanded, wide.aria, wide.moving], [false, true, "true", true]);
    }
  });

  await runRow("rail-handover-ends", async () => {
    const markup = navMarkup("list-detail", ' navigation="auto"', true);
    for (const change of ["move", "off"] as const) {
      await loadPage(page, wrapHtml("ltr", markup + markup), 1200);
      await defineAll(page, "rail");
      const rail = page.locator("m-navigation-rail").first();
      await rail.locator("button[aria-expanded=true]").click();
      await defineAll(page, "scaffold");
      assert.equal(await rail.getAttribute("expanded"), null);
      await page.evaluate(change => {
        const [first, second] = document.querySelectorAll("m-scaffold");
        if (change === "move") {
          second!.querySelector("m-navigation-rail")!.replaceWith(first!.querySelector("m-navigation-rail")!);
        } else {
          first!.setAttribute("navigation", "off");
          first!.setAttribute("navigation", "auto");
        }
      }, change);
      await settle(page);
      assert.equal(await rail.getAttribute("expanded"), "", change);
    }
  });

  await runRow("effective-leading-rail", async () => {
    const markup = navMarkup("list-detail", ' navigation="auto"', true);
    for (const change of ["slot", "reorder"] as const) {
      await loadPage(page, wrapHtml("ltr", markup), 1200);
      await defineAll(page, "rail");
      const rail = page.locator("m-navigation-rail").first();
      await rail.locator("button[aria-expanded=true]").click();
      await defineAll(page, "scaffold");
      assert.equal(await rail.getAttribute("expanded"), null);
      await page.evaluate(change => {
        const scaffold = document.querySelector("m-scaffold")!;
        const rail = scaffold.querySelector("m-navigation-rail")!;
        if (change === "reorder") {
          scaffold.append(rail);
          return;
        }
        const replacement = document.createElement("m-navigation-rail");
        replacement.slot = "trailing";
        scaffold.append(replacement);
      }, change);
      await settle(page);
      if (change === "slot") {
        await page.evaluate(() => {
          const [original, replacement] = document.querySelectorAll("m-navigation-rail");
          original!.slot = "trailing";
          replacement!.slot = "leading";
        });
        await settle(page);
      }
      assert.equal(await page.locator("m-navigation-rail[slot=leading]").getAttribute("expanded"),
        change === "slot" ? "" : null, change);
    }
  });

  await runRow("rail-signal-scope", async () => {
    const markup = navMarkup("list-detail", ' navigation="auto"', true);
    const rail = markup.match(/<m-navigation-rail .*<\/m-navigation-rail>/)![0];
    for (const [name, html, expected] of [
      ["lone", rail, false],
      ["off", markup.replace('navigation="auto"', 'navigation="off"'), false],
      ["modal", markup.replace(rail, rail.replace("slot=", 'layout="modal" slot=')), false],
      ["hidden", markup.replace(rail, rail.replace("slot=", "hide-when-collapsed slot=")), true],
      ["no-toggle", markup.replace(rail, rail.replace("slot=", "no-toggle slot=")), true],
      ["nested", markup.replace(rail, rail.replace("</m-navigation-rail>", '<div slot="header">' + rail + "</div></m-navigation-rail>")), true],
      ["narrow", '<div style="width:900px;height:100%">' + markup + "</div>", false],
      ["split", navMarkup("split-pane"), true],
    ] as const) {
      await loadPage(page, wrapHtml("ltr", html), 1400);
      await defineAll(page, "rail");
      const states = await page.evaluate(() => [...document.querySelectorAll("m-navigation-rail")].map(node => ({
        expanded: node.hasAttribute("expanded"),
        signal: getComputedStyle(node).getPropertyValue("--mtrl-navigation-rail-open").trim(),
        toggle: !!node.shadowRoot!.querySelector("button[aria-expanded]"),
      })));
      assert.equal(states[0]!.expanded, expected, name);
      if (name === "no-toggle") assert.equal(states[0]!.toggle, false);
      if (name === "nested") assert.deepEqual([states[1]!.expanded, states[1]!.signal], [false, ""]);
    }
    await loadPage(page, wrapHtml("ltr", markup), 1200);
    await page.evaluate(() => {
      const api = (window as unknown as {
        __navSwapTest: { setComponentDefaults: (name: string, defaults: { hideWhenCollapsed: boolean }) => void };
      }).__navSwapTest;
      api.setComponentDefaults("navigation-rail", { hideWhenCollapsed: true });
    });
    await defineAll(page, "rail");
    assert.equal(await page.locator("m-navigation-rail").getAttribute("expanded"), "", "app default");

    const children = markup.replace(/^<m-scaffold[^>]*>|<\/m-scaffold>$/g, "").replaceAll("m-", "x-");
    const served = renderScaffold({ layout: "list-detail", navigation: "auto" }, children, { prefix: "x" });
    await loadPage(page, wrapHtml("ltr", served), 1200);
    await defineAll(page, "rail", "x");
    assert.equal(await page.locator("x-navigation-rail").getAttribute("expanded"), "", "published shadow sheet");

    const withoutBar = renderScaffold({ layout: "list-detail", navigation: "auto" },
      children.replace(/<x-navigation-bar .*<\/x-navigation-bar>/, ""), { prefix: "x" });
    await loadPage(page, wrapHtml("ltr", withoutBar), 1200);
    await defineAll(page, "rail", "x");
    const unpaired = page.locator("x-navigation-rail");
    assert.equal(await unpaired.getAttribute("expanded"), null);
    assert.equal(await unpaired.evaluate(node => node.getBoundingClientRect().width), 96);
    await defineAll(page, "scaffold", "x");
    assert.equal(await unpaired.evaluate(node => node.getBoundingClientRect().width), 96);

    const custom = compileStyle(`@use "abstract/element-prefix" with ($tag-prefix: "x");
      @use "abstract/variables" with ($breakpoints: ("compact": 0, "medium": 600px, "expanded": 840px, "large": 1100px, "extra-large": 1600px));
      @use "components/scaffold";`);
    for (const width of [1099, 1100, 1101]) {
      const html = wrapHtml("ltr", markup.replaceAll("m-", "x-")).replace(scaffoldCss, custom);
      await loadPage(page, html, width);
      await defineAll(page, "rail", "x");
      assert.equal(await page.locator("x-navigation-rail").getAttribute("expanded") !== null, width >= 1100);
    }
  });

  await runRow("rail-reserve-between-definitions", async () => {
    const props = { layout: "list-detail", navigation: "auto" } as const;
    const readings: {
      writer: string;
      requested: number;
      width: number;
      direction: Direction;
      first: string;
      phase: string;
      expected: number;
      left: number;
      right: number;
    }[] = [];
    for (const width of [280, 360]) {
      const markup = navMarkup("list-detail", ' navigation="auto"', true)
        .replace("<m-navigation-rail ", `<m-navigation-rail expanded-width="${width}" `);
      const children = markup.replace(/^<m-scaffold[^>]*>|<\/m-scaffold>$/g, "");
      for (const [writer, html] of [
        ["html", markup],
        ["renderScaffold", renderScaffold(props, children)],
        ["renderElement", renderElement("m-scaffold", props, children)],
      ] as const) {
        for (const direction of DIRECTIONS) {
          for (const first of ["rail", "scaffold"] as const) {
            await loadPage(page, wrapHtml(direction, html), 1200);
            const measure = async (phase: string, expected: number) => {
              const state = await page.evaluate(() => {
                const host = document.querySelector("m-scaffold")!;
                const rail = host.querySelector("m-navigation-rail")!.getBoundingClientRect();
                const area = host.shadowRoot?.querySelector(".mtrl-scaffold__area")?.getBoundingClientRect();
                const panes = [...host.querySelectorAll(".pane")].map((pane) => {
                  const box = pane.getBoundingClientRect();
                  const style = getComputedStyle(pane);
                  return { left: box.left - parseFloat(style.marginLeft), right: box.right + parseFloat(style.marginRight) };
                });
                return {
                  width: rail.width,
                  left: area?.left ?? Math.min(...panes.map((pane) => pane.left)),
                  right: area?.right ?? Math.max(...panes.map((pane) => pane.right)),
                };
              });
              readings.push({ writer, requested: width, direction, first, phase, expected, ...state });
            };
            await settle(page);
            await measure("served", width);
            await defineAll(page, first);
            await measure("between", width);
            await defineAll(page, first === "rail" ? "scaffold" : "rail");
            await measure("both", width);
            await page.evaluate(() => document.querySelector("m-navigation-rail")!.removeAttribute("expanded"));
            await waitForRailTransitions(page);
            await settle(page);
            await measure("collapsed", 96);
          }
        }
      }
    }
    console.log(JSON.stringify({ engineName, readings }));
    for (const row of readings) {
      const left = row.direction === "ltr" ? row.expected : 0;
      const right = row.direction === "ltr" ? 1200 : 1200 - row.expected;
      assert(Math.abs(row.width - row.expected) <= TOL && Math.abs(row.left - left) <= TOL &&
        Math.abs(row.right - right) <= TOL, JSON.stringify(row));
    }
  });

  await runRow("rail-late-bar", async () => {
    const markup = navMarkup("list-detail", ' navigation="auto"', true);
    await loadPage(page, wrapHtml("ltr", markup.replace(/<m-navigation-bar .*<\/m-navigation-bar>/, "")), 1200);
    await defineAll(page);
    const expanded = () => page.evaluate(() => document.querySelector("m-navigation-rail")!.hasAttribute("expanded"));
    const before = await expanded();
    await page.evaluate((html) => {
      const template = document.createElement("template");
      template.innerHTML = html;
      document.querySelector("m-scaffold")!.append(template.content.querySelector("m-navigation-bar")!);
    }, markup);
    await settle(page);
    const after = await expanded();
    console.log(JSON.stringify({ engineName, before, after }));
    assert.deepEqual([before, after], [false, true]);
  });

  // Row 1: Factory helper forward & back sweep across 500, 700, 900, 1200, 1600 px (list-detail)
  await runRow("factory-breakpoints", async () => {
    await loadPage(page, wrapHtml("ltr", ""), 500);
    await page.evaluate((items) => {
      const { createScaffold, createAdaptiveNavigation } = (window as unknown as {
        __navSwapTest: {
          createScaffold: (c: Record<string, unknown>) => unknown;
          createAdaptiveNavigation?: (s: unknown, c: Record<string, unknown>) => unknown;
        };
      }).__navSwapTest;
      if (typeof createAdaptiveNavigation !== "function") {
        throw new Error("createAdaptiveNavigation is not exported from src/components/scaffold/navigation.ts");
      }
      const mk = (t: string) => Object.assign(document.createElement("div"), { className: "pane", textContent: t });
      const sc = createScaffold({ layout: "list-detail", container: document.getElementById("host"), panes: { list: mk("L"), detail: mk("D") } });
      const modes: string[] = [];
      const nav = createAdaptiveNavigation(sc, { items, active: "inbox", onModeChange: ({ mode }: { mode: string }) => modes.push(mode) });
      Object.assign(window, { __sc: sc, __nav: nav, __modes: modes });
    }, ITEMS);
    await settle(page);

    await page.evaluate(() => {
      const btn = document.querySelector<HTMLElement>('[data-id="inbox"], button[aria-current="page"], a[aria-current="page"]');
      btn?.focus();
    });

    const sweep: readonly [number, string][] = [
      [500, "bar"],
      [700, "rail-collapsed"],
      [900, "rail-collapsed"],
      [1200, "rail-expanded"],
      [1600, "rail-expanded"],
      [1200, "rail-expanded"],
      [900, "rail-collapsed"],
      [700, "rail-collapsed"],
      [500, "bar"],
    ];

    for (const [width, expectedMode] of sweep) {
      await page.evaluate(() => {
        (window as unknown as { __modes: string[] }).__modes.length = 0;
      });
      await page.setViewportSize({ width, height: 600 });
      await settle(page);
      const state = await page.evaluate(() => {
        const nav = (window as unknown as { __nav: { getMode: () => string; getActive: () => string | null } }).__nav;
        const modes = (window as unknown as { __modes: string[] }).__modes;
        const visibleNavs = [...document.querySelectorAll("nav")].filter((n) => n.getClientRects().length > 0 && !n.hasAttribute("inert"));
        const currents = [...document.querySelectorAll('[aria-current="page"]')];
        const active = document.activeElement;
        return {
          mode: nav.getMode(),
          activeId: nav.getActive(),
          transitionsInStep: modes.length,
          visibleNavCount: visibleNavs.length,
          ariaCurrentCount: currents.length,
          focusOnBody: active === document.body || active === document.documentElement || active === null,
          focusedCurrent: active?.getAttribute("aria-current") === "page",
        };
      });
      assert.equal(state.mode, expectedMode, `width ${width}: expected mode ${expectedMode}, got ${state.mode}`);
      assert.equal(state.activeId, "inbox", `width ${width}: selection must persist`);
      assert(state.transitionsInStep <= 1, `width ${width}: flip-flop detected (${state.transitionsInStep} transitions)`);
      assert.equal(state.visibleNavCount, 1, `width ${width}: expected exactly 1 visible nav landmark`);
      assert.equal(state.ariaCurrentCount, 1, `width ${width}: expected exactly 1 aria-current="page"`);
      assert.equal(state.focusOnBody, false, `width ${width}: focus must not fall to document.body`);
      assert.equal(state.focusedCurrent, true, `width ${width}: focus must stay on active destination`);
    }
  });

  // Row 2: Medium 2-pane (split-pane at 700px) uses bar without oscillation, plus expandAt: "never"
  await runRow("factory-medium-two-pane", async () => {
    await loadPage(page, wrapHtml("ltr", ""), 700);
    await page.evaluate((items) => {
      const { createScaffold, createAdaptiveNavigation } = (window as unknown as {
        __navSwapTest: {
          createScaffold: (c: Record<string, unknown>) => unknown;
          createAdaptiveNavigation?: (s: unknown, c: Record<string, unknown>) => unknown;
        };
      }).__navSwapTest;
      if (typeof createAdaptiveNavigation !== "function") {
        throw new Error("createAdaptiveNavigation is not exported from src/components/scaffold/navigation.ts");
      }
      const mk = (t: string) => Object.assign(document.createElement("div"), { className: "pane", textContent: t });
      const sc = createScaffold({ layout: "split-pane", container: document.getElementById("host"), panes: { primary: mk("P"), secondary: mk("S") } });
      const nav = createAdaptiveNavigation(sc, { items, active: "home", expandAt: "never" });
      Object.assign(window, { __nav: nav });
    }, ITEMS);
    await settle(page);

    for (const [w, expected] of [
      [700, "bar"],
      [900, "rail-collapsed"],
      [1200, "rail-collapsed"],
      [700, "bar"],
    ] as const) {
      await page.setViewportSize({ width: w, height: 600 });
      await settle(page);
      const mode = await page.evaluate(() => (window as unknown as { __nav: { getMode: () => string } }).__nav.getMode());
      assert.equal(mode, expected, `split-pane expandAt=never at ${w}px: expected ${expected}, got ${mode}`);
    }
  });

  // Row 3: Declarative <m-scaffold navigation="auto"> sync + focus transfer (LTR, dir="rtl", CSS-inherited RTL)
  await runRow("declarative-sync-focus", async () => {
    for (const dir of DIRECTIONS) {
      await loadPage(page, wrapHtml(dir, navMarkup("list-detail")), 500);
      await defineAll(page);

      const clicks = await page.evaluate(() => {
        const host = document.querySelector("m-scaffold")!;
        const events: string[] = [];
        host.addEventListener("change", (e) => events.push((e as CustomEvent<{ value?: string }>).detail?.value ?? ""));
        const bar = host.querySelector("m-navigation-bar") as HTMLElement & { value: string };
        const savedBtn = bar.shadowRoot!.querySelector<HTMLElement>('[data-id="saved"], button:nth-of-type(3)');
        savedBtn?.click();
        savedBtn?.focus();
        const rail = host.querySelector("m-navigation-rail") as HTMLElement & { value: string };
        return { events, barVal: bar.value, railVal: rail.value };
      });
      assert.equal(clicks.barVal, "saved", `${dir}: bar value should be saved`);
      assert.equal(clicks.railVal, "saved", `${dir}: rail value must sync to saved`);
      assert.equal(clicks.events.length, 1, `${dir}: expected 1 change event per user action, got ${clicks.events.length}`);

      for (const w of [700, 1200, 500]) {
        await page.setViewportSize({ width: w, height: 600 });
        await settle(page);
        const focused = await page.evaluate(() => {
          let active: Element | null = document.activeElement;
          while (active?.shadowRoot?.activeElement) active = active.shadowRoot.activeElement;
          const host = document.querySelector("m-scaffold")!;
          const rail = host.querySelector("m-navigation-rail") as HTMLElement & { expanded?: boolean };
          return {
            onBody: active === document.body || active === document.documentElement || active === null,
            ariaCurrent: active?.getAttribute("aria-current"),
            railExpanded: rail.hasAttribute("expanded"),
          };
        });
        assert.equal(focused.onBody, false, `${dir} @ ${w}px: focus must not fall to body`);
        assert.equal(focused.ariaCurrent, "page", `${dir} @ ${w}px: focus must land on matching active destination`);
        if (w === 1200) assert.equal(focused.railExpanded, true, `${dir} @ ${w}px: rail must expand at large breakpoint`);
      }
    }
  });

  // Row 4: Declarative hidden nav is display:none + inert with no aria-current (1 nav landmark, 1 aria-current)
  await runRow("declarative-hidden-a11y", async () => {
    for (const [layout, checks] of [
      ["list-detail", [[500, "bar"], [700, "rail"], [900, "rail"], [1200, "rail"]]],
      ["split-pane", [[500, "bar"], [700, "bar"], [900, "rail"], [1200, "rail"]]],
    ] as const) {
      await loadPage(page, wrapHtml("ltr", navMarkup(layout)), 500);
      await defineAll(page);
      for (const [w, expected] of checks) {
        await page.setViewportSize({ width: w, height: 600 });
        await settle(page);
        const a11y = await page.evaluate(() => {
          const host = document.querySelector("m-scaffold")!;
          const bar = host.querySelector("m-navigation-bar")!;
          const rail = host.querySelector("m-navigation-rail")!;
          const info = (el: Element) => {
            const nav = el.shadowRoot!.querySelector("nav");
            return {
              visible: el.getClientRects().length > 0 && getComputedStyle(el).display !== "none",
              inert: el.hasAttribute("inert") || (el as HTMLElement).inert === true,
              ariaCurrentCount: el.shadowRoot!.querySelectorAll('[aria-current="page"]').length,
              hasNav: !!nav,
            };
          };
          return { bar: info(bar), rail: info(rail) };
        });
        const shown = expected === "bar" ? a11y.bar : a11y.rail;
        const hidden = expected === "bar" ? a11y.rail : a11y.bar;
        assert.equal(shown.visible, true, `${layout} @ ${w}px: ${expected} must be visible`);
        assert.equal(shown.inert, false, `${layout} @ ${w}px: ${expected} must not be inert`);
        assert.equal(shown.ariaCurrentCount, 1, `${layout} @ ${w}px: visible nav must have 1 aria-current`);
        assert.equal(hidden.visible, false, `${layout} @ ${w}px: hidden nav must be display:none`);
        assert.equal(hidden.inert, true, `${layout} @ ${w}px: hidden nav must be inert`);
        assert.equal(hidden.ariaCurrentCount, 0, `${layout} @ ${w}px: hidden nav must have 0 aria-current`);
      }
    }
  });

  // Row 5: Declarative SSR first paint (LTR): 1 variant visible before define, <= 0.5 px shift on upgrade
  await runRow("ssr-first-paint-ltr", async () => {
    for (const [layout, w, expected] of [
      ["list-detail", 500, "bar"],
      ["list-detail", 700, "rail"],
      ["split-pane", 700, "bar"],
      ["list-detail", 900, "rail"],
    ] as const) {
      const [p1, p2] = layout === "list-detail" ? ["list", "detail"] : ["primary", "secondary"];
      const ssr = renderScaffold(
        { layout, navigation: "auto" },
        `<m-navigation-rail slot="leading" value="inbox">${declaredNavItems("m-navigation-rail-item")}</m-navigation-rail>` +
          `<div slot="${p1}" class="pane">P1</div><div slot="${p2}" class="pane">P2</div>` +
          `<m-navigation-bar slot="bottom" value="inbox">${declaredNavItems("m-navigation-bar-item")}</m-navigation-bar>`,
      );
      await loadPage(page, wrapHtml("ltr", ssr), w);
      await settle(page);
      const measure = () =>
        page.evaluate((firstPane) => {
          const host = document.querySelector("m-scaffold")!;
          const sr = host.shadowRoot!;
          const bar = host.querySelector("m-navigation-bar")!;
          const rail = host.querySelector("m-navigation-rail")!;
          const pane = sr.querySelector(`.mtrl-scaffold__pane--${firstPane}`)!;
          const r = pane.getBoundingClientRect();
          return {
            barVisible: bar.getClientRects().length > 0,
            railVisible: rail.getClientRects().length > 0,
            pane: { left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width, height: r.height },
          };
        }, p1);
      const before = await measure();
      assert.equal(before.barVisible, expected === "bar", `SSR LTR ${layout} @ ${w}px before define: barVisible`);
      assert.equal(before.railVisible, expected === "rail", `SSR LTR ${layout} @ ${w}px before define: railVisible`);
      await defineAll(page);
      const after = await measure();
      assert.equal(after.barVisible, expected === "bar", `SSR LTR ${layout} @ ${w}px after define: barVisible`);
      assert.equal(after.railVisible, expected === "rail", `SSR LTR ${layout} @ ${w}px after define: railVisible`);
      for (const prop of ["left", "right", "top", "bottom", "width", "height"] as const) {
        const delta = Math.abs(before.pane[prop] - after.pane[prop]);
        assert(delta <= TOL, `SSR LTR ${layout} @ ${w}px upgrade shift on pane.${prop}: ${delta.toFixed(2)}px`);
      }
    }
  });

  await runRow("third-pane", async () => {
    const light =
      `<m-navigation-rail slot="leading" value="inbox">${declaredNavItems("m-navigation-rail-item")}</m-navigation-rail>` +
      '<div slot="list-top" style="height:56px">List bar</div>' +
      '<div slot="list" class="pane">List</div><div slot="detail" class="pane">Detail</div><div slot="extra" class="pane">Extra</div>' +
      `<m-navigation-bar slot="bottom" value="inbox">${declaredNavItems("m-navigation-bar-item")}</m-navigation-bar>`;
    const markup = renderScaffold({ navigation: "auto", "extra-open": true, "pane-bars": "list-top" }, light);
    const handwritten = `<m-scaffold navigation="auto" extra-open pane-bars="list-top">${light}</m-scaffold>`;
    for (const dir of ["ltr", "css-rtl"] as const) {
      for (const [width, rail, extra] of [
        [500, false, 0],
        [1600, true, 400],
      ] as const) {
        await loadPage(page, wrapHtml(dir, markup), width);
        const measure = () =>
          page.locator("m-scaffold").evaluate((host) => {
            const rail = host.querySelector("m-navigation-rail")!;
            const bar = host.querySelector("m-navigation-bar")!;
            const extra = host.shadowRoot!.querySelector(".mtrl-scaffold__pane--extra")!;
            const list = host.shadowRoot!.querySelector(".mtrl-scaffold__pane--list")!.getBoundingClientRect();
            const listBar = host.shadowRoot!
              .querySelector(".mtrl-scaffold__pane-bar--top.mtrl-scaffold__pane-bar--list")!
              .getBoundingClientRect();
            return {
              rail: rail.getClientRects().length > 0,
              bar: bar.getClientRects().length > 0,
              extra: extra.getBoundingClientRect().width,
              listBarHeight: listBar.height,
              listBarAligned:
                Math.abs(list.left - listBar.left) <= 0.5 &&
                Math.abs(list.width - listBar.width) <= 0.5 &&
                Math.abs(list.top - listBar.bottom) <= 0.5,
            };
          });
        const before = await measure();
        await defineAll(page);
        const after = await measure();
        const expected = { rail, bar: !rail, extra, listBarHeight: 56, listBarAligned: true };
        assert.deepEqual(before, expected, `${dir} @ ${width}px: navigation, extra pane and list bar before define`);
        assert.deepEqual(after, expected, `${dir} @ ${width}px: navigation, extra pane and list bar after define`);
        await loadPage(page, wrapHtml(dir, handwritten), width);
        const lightBoxes = () =>
          page.locator("m-scaffold").evaluate((host) => {
            const slots = ["list-top", "list", "detail", "extra"];
            return Object.fromEntries(
              slots.map((slot) => {
                const { x, y, width, height } = host.querySelector(`[slot="${slot}"]`)!.getBoundingClientRect();
                return [slot, [x, y, width, height]];
              }),
            );
          });
        const preview = await lightBoxes();
        await defineAll(page);
        const upgraded = await lightBoxes();
        for (const [slot, box] of Object.entries(preview)) {
          box.forEach((value, index) => {
            const delta = Math.abs(value - upgraded[slot]![index]!);
            assert(
              delta <= TOL,
              `Handwritten ${dir} @ ${width}px, ${slot} ${["x", "y", "width", "height"][index]}: ${value} -> ${upgraded[slot]![index]}`,
            );
          });
        }
        console.log(
          `Scaffold navigation and third pane ${engineName} ${dir} @ ${width}px: ${rail ? "rail" : "bar"}, extra ${extra}px, list top bar 56px before and after define; handwritten upgrade geometry matches`,
        );
      }
    }
  });

  // Row 6: Declarative SSR first paint (dir="rtl" and CSS-inherited direction: rtl)
  await runRow("ssr-first-paint-rtl", async () => {
    for (const dir of ["dir-rtl", "css-rtl"] as const) {
      const ssr = renderScaffold(
        { layout: "list-detail", navigation: "auto" },
        `<m-navigation-rail slot="leading" value="inbox">${declaredNavItems("m-navigation-rail-item")}</m-navigation-rail>` +
          `<div slot="list" class="pane">L</div><div slot="detail" class="pane">D</div>` +
          `<m-navigation-bar slot="bottom" value="inbox">${declaredNavItems("m-navigation-bar-item")}</m-navigation-bar>`,
      );
      for (const [w, expected] of [
        [500, "bar"],
        [900, "rail"],
      ] as const) {
        await loadPage(page, wrapHtml(dir, ssr), w);
        await settle(page);
        const measure = () =>
          page.evaluate(() => {
            const host = document.querySelector("m-scaffold")!;
            const sr = host.shadowRoot!;
            const bar = host.querySelector("m-navigation-bar")!;
            const rail = host.querySelector("m-navigation-rail")!;
            const pane = sr.querySelector(".mtrl-scaffold__pane--list")!;
            const r = pane.getBoundingClientRect();
            const rr = rail.getBoundingClientRect();
            return {
              barVisible: bar.getClientRects().length > 0,
              railVisible: rail.getClientRects().length > 0,
              railRightOfPane: rr.left >= r.right - 1,
              pane: { left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width, height: r.height },
            };
          });
        const before = await measure();
        assert.equal(before.barVisible, expected === "bar", `SSR ${dir} @ ${w}px before define: barVisible`);
        assert.equal(before.railVisible, expected === "rail", `SSR ${dir} @ ${w}px before define: railVisible`);
        await defineAll(page);
        const after = await measure();
        if (expected === "rail")
          assert.equal(after.railRightOfPane, true, `SSR ${dir} @ ${w}px: leading rail must sit at right (inline-start) in RTL`);
        for (const prop of ["left", "right", "top", "bottom", "width", "height"] as const) {
          const delta = Math.abs(before.pane[prop] - after.pane[prop]);
          assert(delta <= TOL, `SSR ${dir} @ ${w}px upgrade shift on pane.${prop}: ${delta.toFixed(2)}px`);
        }
      }
    }
  });

  // Row 7: Default scaffold without navigation="auto" stays byte-identical
  await runRow("default-byte-identical", async () => {
    const ssr = renderScaffold({ layout: "list-detail" }, '<div slot="list">L</div><div slot="detail">D</div>');
    const ssrTree = ssr.slice(ssr.indexOf("</style>") + "</style>".length, ssr.indexOf("</template>"));
    assert(!ssrTree.includes("data-navigation"), "default SSR tree must not set data-navigation");
    await loadPage(page, wrapHtml("ltr", ssr), 1000);
    await defineAll(page);
    const attr = await page.evaluate(() =>
      document.querySelector("m-scaffold")!.shadowRoot!.querySelector(".mtrl-scaffold")!.getAttribute("data-navigation"),
    );
    assert.equal(attr, null, "default element must not set data-navigation");
  });

  // Row 8 (Finding 1): Medium custom-width fit agrees between factory and element in CSS-inherited RTL
  await runRow("medium-custom-width-fit", async () => {
    await loadPage(page, wrapHtml("css-rtl", '<div id="mount" style="height:100%"></div>'), 750);
    await page.evaluate((items) => {
      const { createScaffold, createAdaptiveNavigation } = (window as unknown as { __navSwapTest: Record<string, Function> })
        .__navSwapTest;
      const mk = (t: string) => {
        const d = document.createElement("div");
        d.className = "pane";
        d.textContent = t;
        return d;
      };
      const sc = createScaffold({
        layout: "list-detail",
        twoPaneMinWidth: 780,
        fixedPaneWidth: 340,
        container: document.getElementById("mount"),
        panes: { list: mk("List"), detail: mk("Detail") },
      });
      const nav = createAdaptiveNavigation(sc, { items, active: "home" });
      (window as unknown as Record<string, unknown>).__f1 = { sc, nav };
    }, ITEMS);
    await settle(page);

    const readFactory = () =>
      page.evaluate(() => {
        const { sc, nav } = (window as unknown as { __f1: { sc: { element: HTMLElement; getVisible: () => string[] }; nav: { getMode: () => string } } })
          .__f1;
        const bar = sc.element.querySelector<HTMLElement>(".mtrl-navigation-bar");
        const rail = sc.element.querySelector<HTMLElement>(".mtrl-navigation-rail");
        return {
          mode: nav.getMode(),
          barVisible: !!bar && bar.getClientRects().length > 0,
          railVisible: !!rail && rail.getClientRects().length > 0,
          visible: sc.getVisible(),
        };
      });

    for (const [w, expectedMode, expectedPanes] of [
      [750, "rail-collapsed", ["list"]],
      [799, "bar", ["list", "detail"]],
      [750, "rail-collapsed", ["list"]],
      [799, "bar", ["list", "detail"]],
    ] as const) {
      await resizeTo(page, w);
      const r = await readFactory();
      assert.equal(r.mode, expectedMode, `factory CSS-RTL @ ${w}px: expected mode ${expectedMode}, got ${r.mode}`);
      assert.equal(r.barVisible, expectedMode === "bar", `factory CSS-RTL @ ${w}px: barVisible`);
      assert.equal(r.railVisible, expectedMode !== "bar", `factory CSS-RTL @ ${w}px: railVisible`);
      assert.deepEqual(r.visible, [...expectedPanes], `factory CSS-RTL @ ${w}px: visible panes`);
    }

    const markup = `<m-scaffold navigation="auto" layout="list-detail" two-pane-min-width="780" fixed-pane-width="340">
      <div slot="list" class="pane">List</div>
      <div slot="detail" class="pane">Detail</div>
      <m-navigation-bar slot="bottom" value="home">
        <m-navigation-bar-item value="home" label="Home" icon="<span>H</span>"></m-navigation-bar-item>
        <m-navigation-bar-item value="inbox" label="Inbox" icon="<span>I</span>"></m-navigation-bar-item>
      </m-navigation-bar>
      <m-navigation-rail slot="leading" value="home">
        <m-navigation-rail-item value="home" label="Home" icon="<span>H</span>"></m-navigation-rail-item>
        <m-navigation-rail-item value="inbox" label="Inbox" icon="<span>I</span>"></m-navigation-rail-item>
      </m-navigation-rail>
    </m-scaffold>`;
    await loadPage(page, wrapHtml("css-rtl", markup), 750);
    await defineAll(page);
    await settle(page);

    const readElement = () =>
      page.evaluate(() => {
        const host = document.querySelector("m-scaffold") as HTMLElement & { visible: string[] };
        const bar = host.querySelector<HTMLElement>("m-navigation-bar")!;
        const rail = host.querySelector<HTMLElement>("m-navigation-rail")!;
        return {
          barVisible: bar.getClientRects().length > 0 && getComputedStyle(bar).display !== "none",
          railVisible: rail.getClientRects().length > 0 && getComputedStyle(rail).display !== "none",
          visible: host.visible,
        };
      });

    for (const [w, expectBar, expectedPanes] of [
      [750, false, ["list"]],
      [799, true, ["list", "detail"]],
      [750, false, ["list"]],
      [799, true, ["list", "detail"]],
    ] as const) {
      await resizeTo(page, w);
      const r = await readElement();
      assert.equal(r.barVisible, expectBar, `element CSS-RTL @ ${w}px: barVisible`);
      assert.equal(r.railVisible, !expectBar, `element CSS-RTL @ ${w}px: railVisible`);
      assert.deepEqual(r.visible, [...expectedPanes], `element CSS-RTL @ ${w}px: visible panes`);
    }
  });

  // Row 9 (Finding 2): SSR expanded rail at 1200 and 1600 px has <= 0.5px upgrade shift for renderScaffold & renderElement
  await runRow("ssr-expanded-rail-shift", async () => {
    const children =
      `<div slot="list" class="pane">List</div><div slot="detail" class="pane">Detail</div>` +
      `<m-navigation-bar slot="bottom" value="home"><m-navigation-bar-item value="home" label="Home"></m-navigation-bar-item><m-navigation-bar-item value="inbox" label="Inbox"></m-navigation-bar-item></m-navigation-bar>` +
      `<m-navigation-rail slot="leading" value="home"><m-navigation-rail-item value="home" label="Home"></m-navigation-rail-item><m-navigation-rail-item value="inbox" label="Inbox"></m-navigation-rail-item></m-navigation-rail>`;

    const writers: ReadonlyArray<[string, string]> = [
      ["renderScaffold", renderScaffold({ layout: "list-detail", navigation: "auto" }, children)],
      ["renderElement", renderElement("m-scaffold", { layout: "list-detail", navigation: "auto" }, children)],
    ];

    for (const [writerName, ssr] of writers) {
      for (const w of [1200, 1600] as const) {
        await loadPage(page, wrapHtml("css-rtl", ssr), w);
        await settle(page);
        const measure = () =>
          page.evaluate(() => {
            const host = document.querySelector("m-scaffold")!;
            const sr = host.shadowRoot!;
            const area = sr.querySelector(".mtrl-scaffold__area")!.getBoundingClientRect();
            const rail = host.querySelector("m-navigation-rail")!.getBoundingClientRect();
            return {
              area: { left: area.left, right: area.right, width: area.width },
              railWidth: rail.width,
            };
          });
        const before = await measure();
        await defineAll(page);
        const after = await measure();
        for (const prop of ["left", "right", "width"] as const) {
          const delta = Math.abs(before.area[prop] - after.area[prop]);
          assert(
            delta <= TOL,
            `${writerName} CSS-RTL @ ${w}px expanded rail shift on area.${prop}: ${delta.toFixed(2)}px (before=${before.area[prop].toFixed(1)}, after=${after.area[prop].toFixed(1)}, railBefore=${before.railWidth.toFixed(1)}, railAfter=${after.railWidth.toFixed(1)})`,
          );
        }
      }
    }
  });

  // Row 10 (Finding 3): Hand-written markup shows only 1 navigation variant before upgrade
  await runRow("handwritten-preupgrade-single-nav", async () => {
    const markup = (layout: string) => `<m-scaffold navigation="auto" layout="${layout}">
      <div slot="list" class="pane">List</div>
      <div slot="detail" class="pane">Detail</div>
      <m-navigation-bar slot="bottom" value="home"><m-navigation-bar-item value="home" label="Home"></m-navigation-bar-item></m-navigation-bar>
      <m-navigation-rail slot="leading" value="home"><m-navigation-rail-item value="home" label="Home"></m-navigation-rail-item></m-navigation-rail>
    </m-scaffold>`;

    for (const [w, expectBar] of [
      [599, true],
      [600, false],
      [839, false],
      [840, false],
      [1200, false],
      [1600, false],
    ] as const) {
      await loadPage(page, wrapHtml("ltr", markup("list-detail")), w);
      await settle(page);
      const r = await page.evaluate(() => {
        const bar = document.querySelector<HTMLElement>("m-navigation-bar")!;
        const rail = document.querySelector<HTMLElement>("m-navigation-rail")!;
        return {
          barVisible: bar.getClientRects().length > 0 && getComputedStyle(bar).display !== "none",
          railVisible: rail.getClientRects().length > 0 && getComputedStyle(rail).display !== "none",
        };
      });
      assert.equal(r.barVisible, expectBar, `hand-written list-detail @ ${w}px before upgrade: barVisible`);
      assert.equal(r.railVisible, !expectBar, `hand-written list-detail @ ${w}px before upgrade: railVisible`);
    }

    for (const [w, expectBar] of [
      [599, true],
      [600, true],
      [839, true],
      [840, false],
    ] as const) {
      await loadPage(page, wrapHtml("ltr", markup("split-pane")), w);
      await settle(page);
      const r = await page.evaluate(() => {
        const bar = document.querySelector<HTMLElement>("m-navigation-bar")!;
        const rail = document.querySelector<HTMLElement>("m-navigation-rail")!;
        return {
          barVisible: bar.getClientRects().length > 0 && getComputedStyle(bar).display !== "none",
          railVisible: rail.getClientRects().length > 0 && getComputedStyle(rail).display !== "none",
        };
      });
      assert.equal(r.barVisible, expectBar, `hand-written split-pane @ ${w}px before upgrade: barVisible`);
      assert.equal(r.railVisible, !expectBar, `hand-written split-pane @ ${w}px before upgrade: railVisible`);
    }
  });

  // The page rule is shared, but it must not activate a rail on a default scaffold.
  await runRow("default-render-scaffold-no-preview", async () => {
    const rail = renderElement("m-navigation-rail", { slot: "leading" }, "");
    const ssr = renderScaffold({ layout: "list-detail" }, rail +
      '<div slot="list">L</div><div slot="detail">D</div><m-navigation-bar slot="bottom"></m-navigation-bar>');
    await loadPage(page, wrapHtml("ltr", ssr), 1200);
    const state = await page.locator("m-navigation-rail").evaluate(host => ({
      pair: getComputedStyle(host).getPropertyValue("--mtrl-navigation-rail-pair").trim(),
      width: host.shadowRoot!.querySelector("nav")!.getBoundingClientRect().width,
    }));
    assert.deepEqual(state, { pair: "", width: 96 });
  });

  // Row 12 (Finding 5): Factory ariaLabel is preserved across bar, collapsed rail, expanded rail, and back to bar
  await runRow("factory-aria-label-preserved", async () => {
    await loadPage(page, wrapHtml("ltr", '<div id="mount" style="height:100%"></div>'), 599);
    await page.evaluate((items) => {
      const { createScaffold, createAdaptiveNavigation } = (window as unknown as { __navSwapTest: Record<string, Function> })
        .__navSwapTest;
      const mk = (t: string) => {
        const d = document.createElement("div");
        d.className = "pane";
        d.textContent = t;
        return d;
      };
      const sc = createScaffold({
        layout: "list-detail",
        container: document.getElementById("mount"),
        panes: { list: mk("List"), detail: mk("Detail") },
      });
      const nav = createAdaptiveNavigation(sc, { items, active: "home", ariaLabel: "Workspace destinations" });
      (window as unknown as Record<string, unknown>).__f5 = { sc, nav };
    }, ITEMS);
    await settle(page);

    for (const w of [599, 600, 1200, 599] as const) {
      await resizeTo(page, w);
      const label = await page.evaluate(() => {
        const { sc } = (window as unknown as { __f5: { sc: { element: HTMLElement } } }).__f5;
        const nav = sc.element.querySelector("nav");
        return nav?.getAttribute("aria-label") ?? null;
      });
      assert.equal(label, "Workspace destinations", `factory @ ${w}px: aria-label must stay "Workspace destinations"`);
    }
  });

  const widthAttrs = ' two-pane-min-width="780" fixed-pane-width="340"';
  await runRow("handwritten-custom-width-recipe", async () => {
    const recipe = await Bun.file(resolve(root, "scripts/fixtures/scaffold-custom-widths-recipe.css")).text();
    const dist = (path: string) => Bun.file(resolve(root, "dist", path)).text();
    const preupgrade = await dist("elements/preupgrade.css");
    const scaffold = await dist("styles/scaffold.css");
    const shadowStyles = Object.fromEntries(
      await Promise.all(
        ["scaffold", "navigation-bar", "navigation-rail"].map(async (name) => [name, await dist(`elements/css/${name}.css`)] as const),
      ),
    );

    for (const dir of ["ltr", "css-rtl"] as const) {
      for (const width of [780, 839]) {
        const fixture = navMarkup("list-detail", ' navigation="auto"' + widthAttrs, true);
        const html = wrapHtml(dir, fixture, {
          preupgrade,
          scaffold,
          bar: "",
          rail: "",
          recipe,
        });
        await loadPage(page, html, width);
        const { before, firstFrame, settled } = await page.evaluate(async (styles) => {
          const measure = () =>
            Object.fromEntries(
              ["list", "detail", "bottom", "leading"].map((slot) => {
                const element = document.querySelector<HTMLElement>(`[slot="${slot}"]`)!;
                if (element.getClientRects().length === 0) return [slot, null];
                const { x, y, width, height } = element.getBoundingClientRect();
                return [slot, [x, y, width, height]];
              }),
            );
          const frame = () =>
            new Promise<ReturnType<typeof measure>>((done, reject) => {
              const timeout = setTimeout(() => reject(new Error("No animation frame within two seconds")), 2000);
              requestAnimationFrame(() => {
                clearTimeout(timeout);
                done(measure());
              });
            });
          const before = await frame();
          const test = (window as unknown as {
            __navSwapTest: {
              registerStyles: (s: Record<string, string>) => void;
              defineNavigationBar: () => void;
              defineNavigationRail: () => void;
              defineScaffold: () => void;
            };
          }).__navSwapTest;
          test.registerStyles(styles);
          test.defineNavigationBar();
          test.defineNavigationRail();
          test.defineScaffold();
          const firstFrame = await frame();
          await frame();
          return { before, firstFrame, settled: await frame() };
        }, shadowStyles);
        const context = `${engineName} ${dir} @ ${width}px`;
        for (const [phase, boxes] of Object.entries({ before, firstFrame, settled })) {
          assert.equal(boxes.leading, null, `${context} ${phase}: rail should be hidden`);
          for (const slot of ["list", "detail", "bottom"] as const) {
            const box = boxes[slot];
            const expected = settled[slot];
            assert(box && expected && box[2]! > 0 && box[3]! > 0, `${context} ${phase}: ${slot} should have a painted box`);
            assert(
              box.every((value, i) => Math.abs(value - expected[i]!) <= TOL),
              `${context} ${phase}: ${slot} [${box}] differs from settled [${expected}]`,
            );
          }
        }
        assert.equal(settled.list![2], 340, `${context}: fixed list width`);
        console.log(`Scaffold recipe ${context}: pane and bar geometry match before, on the first frame and settled`);
      }
    }
  });

  const readDeclaredNav = () =>
    page.evaluate(() => {
      const bar = document.querySelector<HTMLElement>("m-navigation-bar")!;
      const rail = document.querySelector<HTMLElement>("m-navigation-rail")!;
      const host = document.querySelector<HTMLElement>("m-scaffold")!;
      return {
        barVisible: bar.getClientRects().length > 0,
        railVisible: rail.getClientRects().length > 0,
        barInert: bar.inert,
        railInert: rail.inert,
        layoutWidth: host.clientWidth,
        paintedWidth: host.getBoundingClientRect().width.toFixed(2),
      };
    });

  await runRow("transformed-frame-nav", async () => {
    const transformed = (body: string) => `<div style="transform:scaleX(.9);height:100%">${body}</div>`;
    await loadPage(page, wrapHtml("css-rtl", transformed(navMarkup("list-detail", ' navigation="auto"' + widthAttrs))), 799);
    await defineAll(page);
    const declared = await readDeclaredNav();
    await loadPage(page, wrapHtml("css-rtl", transformed('<div id="mount" style="height:100%"></div>')), 799);
    const factory = await page.evaluate(async (items) => {
      const { createScaffold, createAdaptiveNavigation } = (window as unknown as {
        __navSwapTest: {
          createScaffold: typeof import("../src/core/layout/scaffold/scaffold").default;
          createAdaptiveNavigation: typeof import("../src/components/scaffold/navigation").createAdaptiveNavigation;
        };
      }).__navSwapTest;
      const pane = () => document.createElement("div");
      const scaffold = createScaffold({
        layout: "list-detail",
        twoPaneMinWidth: 780,
        fixedPaneWidth: 340,
        container: document.getElementById("mount")!,
        panes: { list: pane(), detail: pane() },
      });
      const navigation = createAdaptiveNavigation(scaffold, { items });
      await new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done())));
      return navigation.getMode();
    }, ITEMS);
    assert.deepEqual(
      { ...declared, factory },
      {
        barVisible: true,
        railVisible: false,
        barInert: false,
        railInert: true,
        layoutWidth: 799,
        paintedWidth: "719.10",
        factory: "bar",
      },
      `CSS-inherited RTL: 799px layout (719.10px painted): ${JSON.stringify({ ...declared, factory })}`,
    );
  });

  await runRow("handwritten-custom-width-nav", async () => {
    for (const layout of ["list-detail", "split-pane"] as const) {
      for (const width of [779, 780, 781, 799]) {
        await loadPage(page, wrapHtml("css-rtl", navMarkup(layout, ' navigation="auto"' + widthAttrs)), width);
        await settle(page);
        const before = await readDeclaredNav();
        await defineAll(page);
        const after = await readDeclaredNav();
        const beforeBar = layout === "split-pane";
        const afterBar = width >= 780;
        assert.deepEqual(
          [before.barVisible, before.railVisible, after.barVisible, after.railVisible],
          [beforeBar, !beforeBar, afterBar, !afterBar],
          `hand-written ${layout}, CSS-inherited RTL @ ${width}px, bar before/after ${before.barVisible}/${after.barVisible}`,
        );
      }
    }
  });

  await runRow("ssr-custom-expanded-rail-width", async () => {
    const inner = navMarkup("list-detail").replace(/^<m-scaffold[^>]*>|<\/m-scaffold>$/g, "");
    const props = { layout: "list-detail", navigation: "auto" } as const;
    for (const [name, write] of [
      ["renderScaffold", (children: string) => renderScaffold(props, children)],
      ["renderElement", (children: string) => renderElement("m-scaffold", props, children)],
    ] as const) {
      for (const width of [280, 360]) {
        const children = width === 280 ? inner : inner.replace("<m-navigation-rail ", '<m-navigation-rail expanded-width="360" ');
        await loadPage(page, wrapHtml("css-rtl", write(children)), 1200);
        const measure = () =>
          page.evaluate(() => {
            const scaffold = document.querySelector("m-scaffold")!;
            return [
              scaffold.querySelector("m-navigation-rail")!.getBoundingClientRect().width,
              scaffold.shadowRoot!.querySelector(".mtrl-scaffold__area")!.getBoundingClientRect().width,
            ];
          });
        const before = await measure();
        await defineAll(page);
        const after = await measure();
        assert(
          Math.abs(before[0]! - width) <= TOL &&
            Math.abs(after[0]! - width) <= TOL &&
            Math.abs(before[1]! - after[1]!) <= TOL,
          `${name} CSS-inherited RTL @ 1200px: expected rail ${width}px, got ${before[0]} → ${after[0]}px; area ${before[1]} → ${after[1]}px`,
        );
      }
    }
  });

  await runRow("ssr-nav-off-custom-width-css", async () => {
    const props = { layout: "list-detail", "two-pane-min-width": 780, "fixed-pane-width": 340 } as const;
    const children = navMarkup("list-detail").replace(/^<m-scaffold[^>]*>|<\/m-scaffold>$/g, "");
    for (const [name, off, on] of [
      ["renderScaffold", renderScaffold(props, children), renderScaffold({ ...props, navigation: "auto" }, children)],
      ["renderElement", renderElement("m-scaffold", props, children), renderElement("m-scaffold", { ...props, navigation: "auto" }, children)],
    ] as const) {
      const widthRules = (html: string) => {
        const [, marker, css] = html.match(/<style data-scaffold-widths="(780-340:[^"]+)"[^>]*>([\s\S]*?)<\/style>/) ?? [];
        const start = css?.indexOf(`.mtrl-scaffold[data-scaffold-widths="${marker}"]`) ?? -1;
        return start >= 0 ? css?.slice(start) : undefined;
      };
      const offRules = widthRules(off);
      const onRules = widthRules(on);
      assert(offRules && onRules, `${name}: missing width rules`);
      assert(
        !offRules.includes('[data-navigation="auto"]') && onRules.includes('[data-navigation="auto"]'),
        `${name}: navigation-off custom widths serialize opt-in selectors (off ${off.length} B, on ${on.length} B)`,
      );
      await loadPage(page, wrapHtml("css-rtl", off), 799);
      await defineAll(page);
      await page.locator("m-scaffold").evaluate((host) => host.setAttribute("navigation", "auto"));
      await settle(page);
      const { barVisible, railVisible, barInert, railInert } = await readDeclaredNav();
      assert.deepEqual(
        [barVisible, railVisible, barInert, railInert],
        [true, false, false, true],
        `${name}: runtime opt-in after a navigation-off render must apply the width-specific rules`,
      );
    }
  });

  if (failures.length > 0) {
    console.error(`${engineName}: ${passed} passed, ${failures.length} failed.`);
    throw new Error(`${engineName}: ${passed} passed, ${failures.length} failed.\n${failures.join("\n")}`);
  }
  console.log(`${engineName}: ${passed} nav-swap checks passed.`);
});
