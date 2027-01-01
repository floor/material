/**
 * Flexible app bars (medium and large), as a factory and as an element, in
 * every scroll mode, plus the declarative server markup and its upgrade.
 *
 * Converted from scripts/check-app-bar-flexible.ts: its loop over Chromium,
 * Firefox and WebKit is gone, and each project runs the body once.
 */
import assert from "node:assert/strict";
import { resolve } from "node:path";
import * as sass from "sass";
import { registerStyles } from "../src/elements/styles";
import { renderElement } from "../src/ssr";
import type { createAppBar as factory, createIconButton as makeIconButton } from "../src";
import { engines, test } from "./fixtures";

const root = resolve(import.meta.dir, "..");
const css = (name: string) => sass.compileString(`@use "${name}";`, {
  loadPaths: [resolve(root, "src/styles")], style: "compressed", logger: sass.Logger.silent,
}).css;
const forms = ["factory", "element"] as const;
const types = ["medium-flexible", "large-flexible"] as const;
const modes = ["plain", "subtitle", "wrapped", "image", "no-compress", "no-scroll", "window", "zoom", "forced-colors"] as const;
const expectedCases = forms.length * types.length * modes.length;
let sheet: string;
let iconSheet: string;
let mainSheet: string;
let serverMarkup: string;
let entry: string;
let js: string;

engines("chromium", "firefox", "webkit");

test.use({ plainChromium: true });

test.beforeAll(async () => {
  sheet = css("components/top-app-bar");
  iconSheet = css("components/icon-button");
  mainSheet = css("main");
  registerStyles({ "top-app-bar": sheet, ripple: css("utilities/ripple") });
  serverMarkup = renderElement("m-app-bar", {
    type: "large-flexible", headline: "Explore", subtitle: "Plan a trip", "headline-align": "center",
  }, '<img slot="image" alt="" width="40" height="24" src="data:image/svg+xml,%3Csvg%20xmlns=%27http://www.w3.org/2000/svg%27%20width=%2740%27%20height=%2724%27/%3E">');
  entry = `
import { createAppBar, createIconButton } from ${JSON.stringify(resolve(root, "src/index.ts"))};
import { defineAppBar, defineTopAppBar, defineIconButton, registerStyles } from ${JSON.stringify(resolve(root, "src/elements/index.ts"))};
registerStyles({"top-app-bar": ${JSON.stringify(sheet)}, "icon-button": ${JSON.stringify(iconSheet)}});
defineAppBar(); defineTopAppBar(); defineIconButton();
window.appBarCheck = { createAppBar, createIconButton };`;
  const build = await Bun.build({ entrypoints: ["app-bar-flexible-entry.ts"], target: "browser", format: "iife",
    plugins: [{ name: "app-bar-flexible", setup(plugin) {
      plugin.onResolve({ filter: /^app-bar-flexible-entry\.ts$/ }, () => ({ path: resolve(root, "app-bar-flexible-entry.ts") }));
      plugin.onLoad({ filter: /app-bar-flexible-entry\.ts$/ }, () => ({ contents: entry, loader: "ts" }));
    } }],
  });
  assert(build.success, String(build.logs));
  js = await build.outputs[0]!.text();
});

test.use({ contextOptions: { reducedMotion: "reduce", viewport: { width: 900, height: 600 } } });

test("flexible app bars", async ({ page, browserName }) => {
  const failures: string[] = [];
  let passed = 0;
  await page.setContent(`<!doctype html><html lang="en" data-theme="baseline"><body>${serverMarkup}</body></html>`);
  await page.addStyleTag({ content: mainSheet });
  const measureServer = () => page.locator("m-app-bar").evaluate(host => {
    const bar = host.shadowRoot?.querySelector(".mtrl-top-app-bar");
    const title = bar?.querySelector("h1");
    return {
      height: bar?.getBoundingClientRect().height,
      title: title?.textContent,
      align: title && getComputedStyle(title).textAlign,
      subtitle: bar?.querySelector(".mtrl-top-app-bar__subtitle")?.textContent,
    };
  });
  const server = await measureServer();
  assert.deepEqual(server, { height: 176, title: "Explore", align: "center", subtitle: "Plan a trip" });
  await page.addScriptTag({ content: js });
  assert.deepEqual(await measureServer(), server, `${browserName}: declarative and upgraded app bars match`);
  await page.locator("m-app-bar").evaluate(host => {
    host.removeAttribute("subtitle");
    host.removeAttribute("headline-align");
  });
  assert.deepEqual(await measureServer(), { height: 144, title: "Explore", align: "start", subtitle: "" });
  for (const tag of ["m-app-bar", "m-top-app-bar"]) {
    const layouts = await page.evaluate(tag => {
      const host = document.createElement(tag);
      const image = document.createElement("span");
      image.slot = "image";
      image.style.cssText = "display:block;height:24px";
      host.append(image);
      document.body.append(host);
      const initialSlot = image.assignedSlot;
      const read = () => ({
        assigned: image.assignedSlot !== null && image.assignedSlot === initialSlot,
        height: image.getBoundingClientRect().height,
      });
      const small = read();
      host.setAttribute("type", "medium-flexible");
      const flexible = read();
      host.setAttribute("type", "large");
      const large = read();
      host.remove();
      return [small, flexible, large];
    }, tag);
    assert.deepEqual(layouts, [
      { assigned: true, height: 0 },
      { assigned: true, height: 24 },
      { assigned: true, height: 0 },
    ], `${browserName} ${tag}: the image slot stays assigned across layout changes`);
  }
  for (const form of forms) for (const type of types) {
    for (const mode of modes) {
      const label = `${browserName} ${form} ${type} ${mode}`;
      await page.emulateMedia({ forcedColors: mode === "forced-colors" ? "active" : "none" });
      const result = await page.evaluate(async ({ form, type, mode }) => {
        const { createAppBar, createIconButton } = (window as unknown as {
          appBarCheck: { createAppBar: typeof factory; createIconButton: typeof makeIconButton };
        }).appBarCheck;
        const pause = () => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        const wrap = mode === "wrapped" || mode === "zoom";
        const zoom = mode === "zoom" ? 1.5 : 1;
        const title = wrap ? "Explore spectacular mountain destinations" : "Explore";
        const subtitle = mode === "plain" ? "" : "Plan a trip";
        const center = mode === "subtitle" || mode === "image";
        document.documentElement.dir = center ? "rtl" : "ltr";
        const frame = Object.assign(document.createElement("div"), { id: "test-frame" });
        frame.style.cssText = `position:relative;width:${wrap ? 270 : 520}px;zoom:${zoom}`;
        const scroller = Object.assign(document.createElement("div"), { id: "app-bar-check-scroll" });
        scroller.style.cssText = "height:60px;overflow:auto";
        const spacer = document.createElement("div");
        spacer.style.height = "400px";
        scroller.append(spacer);
        document.body.style.minHeight = mode === "window" ? "1200px" : "";
        document.body.replaceChildren(frame, scroller);
        window.scrollTo(0, 0);
        const scrollTo = (position: number) => {
          if (mode === "window") window.scrollTo(0, position);
          else scroller.scrollTop = position;
        };
        const image = document.createElement("img");
        image.alt = "";
        image.style.cssText = "display:block;width:40px;height:24px";
        const icon = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 4h16v16H4z"/></svg>';
        let bar: HTMLElement, headline: HTMLElement, trailing: HTMLElement;
        let clean = () => {};
        if (form === "factory") {
          const config = { type, title, subtitle, titleAlign: center ? "center" : "start",
            image: mode === "image" ? image : undefined, scrollTarget: mode === "window" ? undefined : scroller,
            scrollable: mode !== "no-scroll", compressible: mode !== "no-compress" };
          const component = createAppBar(config as Parameters<typeof factory>[0]);
          trailing = createIconButton({ ariaLabel: "More", icon, variant: "filled", width: "wide" }).element;
          component.addLeadingElement(createIconButton({ ariaLabel: "Back", icon }).element).addTrailingElement(trailing);
          ({ element: bar } = component);
          headline = component.getHeadlineElement();
          frame.append(bar);
          clean = () => component.destroy();
        } else {
          const host = document.createElement("m-app-bar");
          const action = (slot: string) => {
            const element = document.createElement("m-icon-button");
            element.slot = slot;
            element.setAttribute("aria-label", slot === "leading" ? "Back" : "More");
            element.setAttribute("icon", icon);
            return element;
          };
          const end = action("trailing");
          end.setAttribute("variant", "filled");
          end.setAttribute("width", "wide");
          host.setAttribute("type", type);
          host.setAttribute("headline", title);
          host.setAttribute("subtitle", subtitle);
          host.setAttribute("headline-align", center ? "center" : "start");
          if (mode !== "window") host.setAttribute("scroll-target", scroller.id);
          host.toggleAttribute("no-scroll", mode === "no-scroll");
          host.toggleAttribute("no-compress", mode === "no-compress");
          host.append(action("leading"), end);
          if (mode === "image") {
            image.slot = "image";
            host.append(image);
          }
          frame.append(host);
          bar = host.shadowRoot!.querySelector(".mtrl-top-app-bar")!;
          headline = bar.querySelector("h1")!;
          trailing = end.shadowRoot!.querySelector("button")!;
          clean = () => host.remove();
        }
        const centerX = (el: Element) => { const r = el.getBoundingClientRect(); return r.left + r.width / 2; };
        const read = () => {
          const titleBottom = headline.getBoundingClientRect().bottom;
          const subtitle = bar.querySelector<HTMLElement>(".mtrl-top-app-bar__subtitle");
          const sub = subtitle?.getBoundingClientRect();
          return {
            height: bar.getBoundingClientRect().height / zoom, size: parseFloat(getComputedStyle(headline).fontSize),
            lines: headline.getBoundingClientRect().height / (parseFloat(getComputedStyle(headline).lineHeight) * zoom),
            color: getComputedStyle(bar).backgroundColor, shadow: getComputedStyle(bar).boxShadow,
            separator: parseFloat(getComputedStyle(bar).borderBottomWidth),
            offset: Math.abs(centerX(bar) - centerX(headline)), align: getComputedStyle(headline).textAlign,
            subtitle: subtitle?.textContent ?? "", gap: bar.getBoundingClientRect().bottom - (sub?.height ? sub.bottom : titleBottom),
            image: image.getBoundingClientRect().height,
            focus: (trailing.getRootNode() as Document | ShadowRoot).activeElement === trailing,
          };
        };
        bar.style.transition = "none";
        headline.style.transition = "none";
        await pause();
        const open = read();
        trailing.focus();
        scrollTo(40);
        await pause();
        const scrolled = read();
        scrollTo(1);
        await pause();
        const nearTop = read();
        scrollTo(0);
        await pause();
        const reset = read();
        const headings = bar.querySelectorAll("h1").length;
        clean();
        return { open, scrolled, nearTop, reset, headings, forcedColors: matchMedia("(forced-colors: active)").matches };
      }, { form, type, mode });
      try {
        const medium = type === "medium-flexible";
        // The inherited forced-colors border adds one pixel outside the rows.
        const border = mode === "forced-colors" ? 1 : 0;
        const nominal = border + (mode === "plain" ? (medium ? 112 : 120) : (medium ? 136 : 152));
        const expanded = mode === "wrapped" || mode === "image" || mode === "zoom";
        assert.ok(expanded ? result.open.height > nominal : result.open.height === nominal, `expanded height ${result.open.height}, expected ${expanded ? ">" : ""}${nominal}`);
        assert.equal(result.open.size, medium ? 28 : 36);
        assert.equal(result.open.subtitle, mode === "plain" ? "" : "Plan a trip");
        if (mode === "plain" || mode === "subtitle") assert.equal(result.open.gap, mode === "plain" ? 12 : (medium ? 16 : 20));
        if (mode === "wrapped" || mode === "zoom") assert.equal(result.open.lines, 2);
        if (mode === "subtitle" || mode === "image") assert.ok(result.open.offset < 1 && result.open.align === "center");
        if (mode === "image") assert.equal(result.open.image, 24);
        assert.equal(result.open.shadow, "none", "the app bar has no drop shadow at rest");
        assert.equal(result.scrolled.shadow, "none", "no drop shadow on the scrolled app bar");
        if (mode === "no-scroll" || mode === "no-compress") {
          assert.equal(result.scrolled.height, result.open.height);
          assert.equal(result.open.color === result.scrolled.color, mode === "no-scroll");
        } else {
          assert.equal(result.scrolled.height, 64 + border);
          assert.equal(result.scrolled.size, 22);
          assert.equal(result.scrolled.subtitle, result.open.subtitle);
          assert.equal(result.scrolled.image, 0);
          assert.equal(result.nearTop.height, 64 + border);
          if (mode === "forced-colors") {
            assert.ok(result.forcedColors);
            assert.equal(result.scrolled.separator, border);
          }
          else assert.notEqual(result.open.color, result.scrolled.color);
        }
        assert.ok(result.scrolled.focus, "the same action keeps focus through scrolling");
        assert.equal(result.reset.height, result.open.height);
        assert.equal(result.headings, 1);
        passed++;
      } catch (error) {
        failures.push(`${label}: ${String(error)}`);
      }
    }
  }
  console.log(`${browserName}: ${passed}/${expectedCases} flexible app bars`);
  assert.deepEqual(failures, [], failures.join("\n"));
});

test("flexible app bar treats an SVG image as a block", async ({ page, browserName }) => {
  await page.setViewportSize({ width: 600, height: 600 });
  const svgServerMarkup = renderElement(
    "m-app-bar",
    { type: "medium-flexible", headline: "Inbox" },
    '<svg slot="image" width="72" height="32" viewBox="0 0 72 32"><rect width="72" height="32"/></svg>',
  );
  await page.setContent(`<!doctype html><html lang="en" data-theme="baseline"><body>${svgServerMarkup}</body></html>`);
  await page.addStyleTag({ content: mainSheet });
  const serverHeight = await page.locator("m-app-bar").evaluate(host =>
    host.shadowRoot!.querySelector(".mtrl-top-app-bar")!.getBoundingClientRect().height,
  );
  assert.equal(serverHeight, 144, `${browserName}: declarative flexible app bar with SVG image should be 144px`);
  await page.addScriptTag({ content: js });
  const upgradedHeight = await page.locator("m-app-bar").evaluate(host =>
    host.shadowRoot!.querySelector(".mtrl-top-app-bar")!.getBoundingClientRect().height,
  );
  assert.equal(upgradedHeight, 144, `${browserName}: upgraded flexible app bar with SVG image should stay 144px`);

  const rows = await page.evaluate(() => {
    const { createAppBar } = (window as unknown as {
      appBarCheck: { createAppBar: typeof factory };
    }).appBarCheck;
    const imgSrc = "data:image/svg+xml,%3Csvg%20xmlns=%27http://www.w3.org/2000/svg%27%20width=%2772%27%20height=%2732%27/%3E";
    const makeImage = (kind: "img" | "svg" | "svg-viewbox"): Element => {
      if (kind === "img") {
        const img = document.createElement("img");
        img.alt = "";
        img.width = 72;
        img.height = 32;
        img.src = imgSrc;
        return img;
      }
      const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
      svg.setAttribute("width", "72");
      svg.setAttribute("height", "32");
      if (kind === "svg-viewbox") svg.setAttribute("viewBox", "0 0 72 32");
      const rect = document.createElementNS("http://www.w3.org/2000/svg", "rect");
      rect.setAttribute("width", "72");
      rect.setAttribute("height", "32");
      svg.append(rect);
      return svg;
    };

    const measure = (form: "factory" | "m-app-bar" | "m-top-app-bar", type: "medium-flexible" | "large-flexible", kind: "img" | "svg" | "svg-viewbox") => {
      const frame = document.createElement("div");
      frame.style.cssText = "position:relative;width:600px";
      document.body.replaceChildren(frame);
      const child = makeImage(kind);
      let bar: HTMLElement;
      let clean = () => {};
      if (form === "factory") {
        const component = createAppBar({ type, title: "Inbox", image: child as HTMLElement });
        bar = component.element;
        frame.append(bar);
        clean = () => component.destroy();
      } else {
        const host = document.createElement(form);
        host.setAttribute("type", type);
        host.setAttribute("headline", "Inbox");
        child.setAttribute("slot", "image");
        host.append(child);
        frame.append(host);
        bar = host.shadowRoot!.querySelector<HTMLElement>(".mtrl-top-app-bar")!;
        clean = () => host.remove();
      }
      const box = bar.querySelector<HTMLElement>(".mtrl-top-app-bar__image")!;
      const out = {
        form,
        type,
        kind,
        barHeight: bar.getBoundingClientRect().height,
        boxHeight: box.getBoundingClientRect().height,
        childHeight: child.getBoundingClientRect().height,
        display: getComputedStyle(child).display,
      };
      clean();
      return out;
    };

    const results = [];
    for (const form of ["factory", "m-app-bar", "m-top-app-bar"] as const) {
      for (const type of ["medium-flexible", "large-flexible"] as const) {
        const ref = measure(form, type, "img");
        for (const kind of ["svg", "svg-viewbox"] as const) {
          results.push({ ...measure(form, type, kind), expectedBarHeight: ref.barHeight });
        }
      }
    }

    // Wide SVG scales down proportionally inside a narrow bar instead of overflowing.
    const narrow = document.createElement("div");
    narrow.style.cssText = "position:relative;width:200px";
    document.body.replaceChildren(narrow);
    const wideHost = document.createElement("m-app-bar");
    wideHost.setAttribute("type", "medium-flexible");
    wideHost.setAttribute("headline", "Inbox");
    const wideSvg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    wideSvg.setAttribute("slot", "image");
    wideSvg.setAttribute("width", "400");
    wideSvg.setAttribute("height", "100");
    wideSvg.setAttribute("viewBox", "0 0 400 100");
    wideHost.append(wideSvg);
    narrow.append(wideHost);
    const wideRect = wideSvg.getBoundingClientRect();
    wideHost.remove();

    return { results, wide: { width: wideRect.width, height: wideRect.height } };
  });

  for (const row of rows.results) {
    assert.equal(row.display, "block", `${browserName} ${row.form} ${row.type} ${row.kind}: display ${row.display}`);
    assert.equal(row.boxHeight, 32, `${browserName} ${row.form} ${row.type} ${row.kind}: box height ${row.boxHeight}`);
    assert.equal(row.childHeight, 32, `${browserName} ${row.form} ${row.type} ${row.kind}: child height ${row.childHeight}`);
    assert.equal(
      row.barHeight,
      row.expectedBarHeight,
      `${browserName} ${row.form} ${row.type} ${row.kind}: bar height ${row.barHeight}, expected ${row.expectedBarHeight}`,
    );
    if (row.type === "medium-flexible") {
      assert.equal(row.barHeight, 144, `${browserName} ${row.form} ${row.type} ${row.kind}: medium-flexible bar height ${row.barHeight}`);
    }
  }
  assert.ok(rows.wide.width <= 200, `${browserName}: wide SVG width ${rows.wide.width} exceeds container`);
  assert.ok(Math.abs(rows.wide.height - rows.wide.width / 4) < 0.5, `${browserName}: wide SVG lost aspect ratio (${rows.wide.width}x${rows.wide.height})`);
  console.log(`${browserName}: ${rows.results.length}/${rows.results.length} flexible app bar SVG image cases`);
});
