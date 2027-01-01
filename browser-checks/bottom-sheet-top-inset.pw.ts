import assert from "node:assert/strict";
import * as sass from "sass";
import { engines, test } from "./fixtures";

engines("chromium", "webkit");
test.use({ contextOptions: { reducedMotion: "reduce" } });

let css: string;
let factory: string;
let element: string;

test.beforeAll(async () => {
  css = sass.compileString('@use "components/bottom-sheet";', { loadPaths: ["src/styles"] }).css;
  const bundle = await Bun.build({
    entrypoints: ["src/components/bottom-sheet/index.ts", "src/elements/bottom-sheet.ts"],
    naming: "[dir]/[name].[ext]",
    target: "browser",
  });
  assert(bundle.success, String(bundle.logs));
  const source = async (suffix: string) => {
    const output = bundle.outputs.find(file => file.path.endsWith(suffix));
    assert(output, `Missing browser bundle: ${suffix}`);
    return `data:text/javascript;base64,${Buffer.from(await output.text()).toString("base64")}`;
  };
  factory = await source("/components/bottom-sheet/index.js");
  element = await source("/elements/bottom-sheet.js");
});

test("bottom sheet top inset", async ({ page, browserName }) => {
  const engine = browserName === "webkit" ? "WebKit" : "Chromium";
  const measurements = [];
  await page.setContent("<!doctype html><html><body></body></html>");
  await page.addStyleTag({ content: css });
  const rows = await page.evaluate(async ({ factory, element, css }) => {
    const { createBottomSheet } = await import(factory) as typeof import("../src/components/bottom-sheet");
    const { defineBottomSheet } = await import(element) as typeof import("../src/elements/bottom-sheet");
    defineBottomSheet();
    const rows = [];
    for (const api of ["factory", "element"]) {
      for (const headline of [true, false]) {
        for (const handle of [false, true]) {
          const content = document.createElement("div");
          content.textContent = "Sheet content";
          let root: ParentNode;
          let cleanup: () => void;
          if (api === "factory") {
            const sheet = createBottomSheet({
              title: headline ? "Sheet headline" : undefined,
              content: headline ? undefined : content,
              dragHandle: handle,
              variant: "standard",
              ariaLabel: "Sheet",
            });
            document.body.append(sheet.element);
            sheet.expand();
            root = sheet.element;
            cleanup = () => sheet.destroy();
          } else {
            const host = document.createElement("m-bottom-sheet");
            host.toggleAttribute("no-drag-handle", !handle);
            if (headline) host.setAttribute("headline", "Sheet headline");
            else host.append(content);
            document.body.append(host);
            const style = document.createElement("style");
            style.textContent = css;
            host.shadowRoot!.append(style);
            host.setAttribute("expanded", "");
            host.setAttribute("open", "");
            root = host.shadowRoot!;
            cleanup = () => host.remove();
          }
          const container = root.querySelector(".mtrl-bottom-sheet__container")!;
          const first = headline ? root.querySelector(".mtrl-bottom-sheet__title")! : content;
          const handleBox = root.querySelector(".mtrl-bottom-sheet__handle")?.getBoundingClientRect();
          rows.push({
            api, headline, handle,
            inset: first.getBoundingClientRect().top - container.getBoundingClientRect().top,
            handleHeight: handleBox?.height ?? 0,
            handleTop: handleBox ? handleBox.top - container.getBoundingClientRect().top : 0,
          });
          cleanup();
        }
      }
    }
    return rows;
  }, { factory, element, css });
  for (const row of rows) {
    const label = `${engine} ${row.api} ${row.headline ? "headline" : "content"}, handle ${row.handle ? "on" : "off"}`;
    console.log(`${label}: ${row.inset} px inset, ${row.handleHeight} px handle at ${row.handleTop} px`);
    measurements.push({ label, ...row });
  }

  assert.deepEqual(
    measurements.map(({ label, inset, handleHeight, handleTop }) => [label, inset, handleHeight, handleTop]),
    measurements.map(({ label, handle }) => [label, handle ? 48 : 24, handle ? 48 : 0, 0]),
    "First content has a 24 px inset without a handle. The 48 px handle keeps its original position.",
  );
});

test("expanded bottom sheet keeps its top clearance", async ({ page, browserName }) => {
  const engine = browserName === "webkit" ? "WebKit" : "Chromium";
  await page.setContent("<!doctype html><html><body></body></html>");
  await page.addStyleTag({ content: css });
  for (const [width, height, clearance] of [[600, 600, 72], [800, 600, 56]] as const) {
    await page.setViewportSize({ width, height });
    const rows = await page.evaluate(async ({ factory }) => {
      const { createBottomSheet } = await import(factory) as typeof import("../src/components/bottom-sheet");
      const mount = async (contentHeight: number) => {
        const content = document.createElement("div");
        content.style.height = `${contentHeight}px`;
        content.textContent = "Sheet content";
        const sheet = createBottomSheet({ variant: "modal", content, ariaLabel: "Sheet" });
        document.body.append(sheet.element);
        const container = sheet.element.querySelector<HTMLElement>(".mtrl-bottom-sheet__container")!;
        const read = () => {
          const rect = container.getBoundingClientRect();
          const style = getComputedStyle(container);
          return {
            top: rect.top,
            height: rect.height,
            full: sheet.element.classList.contains("mtrl-bottom-sheet--full-height"),
            radius: style.borderTopLeftRadius,
          };
        };
        sheet.open();
        await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
        const partial = read();
        sheet.expand();
        await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
        const expanded = read();
        sheet.destroy();
        return { partial, expanded };
      };
      return { tall: await mount(2000), short: await mount(100) };
    }, { factory });
    const label = `${engine} ${width}x${height}`;
    assert.ok(Math.abs(rows.tall.expanded.top - clearance) <= 0.75,
      `${label}: expanded tall sheet top is ${rows.tall.expanded.top.toFixed(1)} px, expected ${clearance} px`);
    assert.ok(Math.abs(rows.tall.expanded.height - (height - clearance)) <= 0.75,
      `${label}: expanded tall sheet height is ${rows.tall.expanded.height.toFixed(1)} px, expected ${height - clearance} px`);
    assert.equal(rows.tall.expanded.full, false, `${label}: full-height class stays off while the clearance holds`);
    assert.equal(rows.tall.expanded.radius, "28px", `${label}: expanded tall sheet keeps rounded top corners`);
    assert.ok(rows.short.expanded.top > clearance + 1,
      `${label}: short expanded sheet stops short of the top (top ${rows.short.expanded.top.toFixed(1)} px)`);
    assert.ok(rows.short.expanded.height < height - clearance,
      `${label}: short expanded sheet keeps its content height (${rows.short.expanded.height.toFixed(1)} px)`);
    assert.equal(rows.short.expanded.full, false, `${label}: short expanded sheet stays rounded`);
    assert.equal(rows.short.expanded.radius, "28px", `${label}: short expanded sheet keeps rounded top corners`);
    assert.ok(Math.abs(rows.tall.partial.top - (height - height / 2)) <= 0.75,
      `${label}: partial sheet top is ${rows.tall.partial.top.toFixed(1)} px, expected ${height / 2} px`);
  }
});

test("expanded bottom sheet accepts a 0px clearance and caps the partial height", async ({ page, browserName }) => {
  const engine = browserName === "webkit" ? "WebKit" : "Chromium";
  await page.setViewportSize({ width: 600, height: 300 });
  await page.setContent("<!doctype html><html><body></body></html>");
  await page.addStyleTag({ content: css });
  const rows = await page.evaluate(async ({ factory, element, css }) => {
    const { createBottomSheet } = await import(factory) as typeof import("../src/components/bottom-sheet");
    const { defineBottomSheet } = await import(element) as typeof import("../src/elements/bottom-sheet");
    defineBottomSheet();
    const frames = () => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
    const contentOf = (height: number) => {
      const content = document.createElement("div");
      content.style.height = `${height}px`;
      content.textContent = "Sheet content";
      return content;
    };
    const measure = (container: Element) => {
      const rect = container.getBoundingClientRect();
      return {
        top: rect.top,
        height: rect.height,
        radius: getComputedStyle(container).borderTopLeftRadius,
      };
    };
    const out: Record<string, unknown>[] = [];
    for (const api of ["factory", "element"]) {
      for (const target of ["parent", "sheet"]) {
        const wrapper = document.createElement("div");
        if (target === "parent") wrapper.style.setProperty("--mtrl-bottom-sheet-top-clearance", "0px");
        document.body.append(wrapper);
        if (api === "factory") {
          const sheet = createBottomSheet({ variant: "modal", content: contentOf(2000), ariaLabel: "Sheet" });
          if (target === "sheet") sheet.element.style.setProperty("--mtrl-bottom-sheet-top-clearance", "0px");
          wrapper.append(sheet.element);
          sheet.open();
          sheet.expand();
          await frames();
          const container = sheet.element.querySelector(".mtrl-bottom-sheet__container")!;
          out.push({
            api, target, ...measure(container),
            full: sheet.element.classList.contains("mtrl-bottom-sheet--full-height"),
          });
          sheet.destroy();
        } else {
          const host = document.createElement("m-bottom-sheet");
          host.setAttribute("modal", "");
          host.setAttribute("headline", "Sheet");
          host.append(contentOf(2000));
          if (target === "sheet") host.style.setProperty("--mtrl-bottom-sheet-top-clearance", "0px");
          wrapper.append(host);
          const shadow = host.shadowRoot!;
          const style = document.createElement("style");
          style.textContent = css;
          shadow.append(style);
          host.setAttribute("expanded", "");
          host.setAttribute("open", "");
          await frames();
          const root = shadow.querySelector(".mtrl-bottom-sheet")!;
          const container = root.querySelector(".mtrl-bottom-sheet__container")!;
          out.push({
            api, target, ...measure(container),
            full: root.classList.contains("mtrl-bottom-sheet--full-height"),
          });
          host.remove();
        }
        wrapper.remove();
      }
      if (api === "factory") {
        const sheet = createBottomSheet({
          variant: "modal", content: contentOf(2000), ariaLabel: "Sheet", peekHeight: 250,
        });
        document.body.append(sheet.element);
        sheet.open();
        await frames();
        const container = sheet.element.querySelector(".mtrl-bottom-sheet__container")!;
        const partial = measure(container);
        sheet.expand();
        await frames();
        const expanded = measure(container);
        out.push({ api, target: "peek", partial, expanded });
        sheet.destroy();
      } else {
        const host = document.createElement("m-bottom-sheet");
        host.setAttribute("modal", "");
        host.setAttribute("headline", "Sheet");
        host.setAttribute("peek-height", "250");
        host.append(contentOf(2000));
        document.body.append(host);
        const shadow = host.shadowRoot!;
        const style = document.createElement("style");
        style.textContent = css;
        shadow.append(style);
        host.setAttribute("open", "");
        await frames();
        const container = shadow.querySelector(".mtrl-bottom-sheet__container")!;
        const partial = measure(container);
        host.setAttribute("expanded", "");
        await frames();
        const expanded = measure(container);
        out.push({ api, target: "peek", partial, expanded });
        host.remove();
      }
    }
    return out;
  }, { factory, element, css });

  for (const row of rows) {
    const label = `${engine} ${row.api} ${row.target}`;
    if (row.target === "peek") {
      const { partial, expanded } = row as {
        partial: { top: number; height: number };
        expanded: { top: number; height: number };
      };
      assert.ok(Math.abs(partial.height - 228) <= 0.75,
        `${label}: partial height is ${partial.height.toFixed(1)} px, expected 228 px (300 - 72)`);
      assert.ok(Math.abs(partial.top - 72) <= 0.75,
        `${label}: partial top is ${partial.top.toFixed(1)} px, expected 72 px`);
      assert.ok(Math.abs(expanded.height - partial.height) <= 0.75,
        `${label}: expanding changed the height from ${partial.height.toFixed(1)} to ${expanded.height.toFixed(1)} px`);
      assert.ok(Math.abs(expanded.top - 72) <= 0.75,
        `${label}: expanded top is ${expanded.top.toFixed(1)} px, expected 72 px`);
    } else {
      const { top, height, radius, full } = row as {
        top: number; height: number; radius: string; full: boolean;
      };
      assert.ok(Math.abs(top) <= 0.75, `${label}: 0px clearance left a top of ${top.toFixed(1)} px`);
      assert.ok(Math.abs(height - 300) <= 0.75, `${label}: height is ${height.toFixed(1)} px, expected 300 px`);
      assert.equal(full, true, `${label}: a full-screen expanded sheet keeps the full-height class`);
      assert.equal(radius, "0px", `${label}: corners stay square at 0px clearance`);
    }
  }
});
