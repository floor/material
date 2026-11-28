#!/usr/bin/env bun
/**
 * Build first. `createTopAppBar({ scrollTarget })`: the bar follows the
 * scrolling of an element, as `<m-top-app-bar scroll-target>` does, where it
 * otherwise follows the window's.
 *
 * A medium bar sits over a list that scrolls inside a fixed frame, on a page
 * that is itself taller than the viewport. Scrolling the list sets the bar's
 * scrolled state and compresses it; scrolling the list back restores it;
 * scrolling the window changes nothing. The target is given once as the
 * element and once as a selector for an element rendered after the bar.
 */
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { launchChromium } from "./browser-profile";

const bundle = await Bun.build({
  entrypoints: [resolve("src/components/top-app-bar/index.ts")],
  target: "browser",
  format: "esm",
});
assert(bundle.success, String(bundle.logs));
const js = await bundle.outputs[0]!.text();

const server = Bun.serve({
  hostname: "127.0.0.1",
  port: 0,
  fetch(request) {
    const path = new URL(request.url).pathname;
    if (path === "/bar.js") return new Response(js, { headers: { "Content-Type": "text/javascript" } });
    if (path === "/styles.css") return new Response(Bun.file("dist/styles.css"));
    return new Response(
      `<!doctype html><html><head><link rel="stylesheet" href="/styles.css">
<style>body{margin:0;height:3000px}#frame{width:360px;height:480px;display:flex;flex-direction:column}
.list{flex:1;overflow:auto}.list>div{height:2000px}</style></head>
<body><div id="frame"><div id="slot"></div></div>
<script type="module">
import { createTopAppBar } from "/bar.js";
window.createTopAppBar = createTopAppBar;
window.ready = true;
</script></body></html>`,
      { headers: { "Content-Type": "text/html" } },
    );
  },
});

type Reading = { scrolled: boolean; height: number };

const browser = await launchChromium({ headless: true });
try {
  const page = await browser.browser()!.newPage({ viewport: { width: 800, height: 600 } });
  await page.goto(`http://127.0.0.1:${server.port}/`);
  await page.waitForFunction(() => (window as unknown as { ready?: boolean }).ready === true);

  for (const how of ["element", "selector"] as const) {
    const result = await page.evaluate(async (how) => {
      type Bar = { element: HTMLElement; destroy: () => void };
      const create = (window as unknown as { createTopAppBar: (config: Record<string, unknown>) => Bar }).createTopAppBar;
      const frames = (): Promise<void> => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done())));
      // The compression is a transition: wait until the bar's height stops changing.
      const settled = async (bar: Bar): Promise<{ scrolled: boolean; height: number }> => {
        let last = -1;
        for (let attempt = 0; attempt < 120; attempt++) {
          await frames();
          const height = bar.element.getBoundingClientRect().height;
          if (height === last) break;
          last = height;
        }
        return { scrolled: bar.element.classList.contains("mtrl-top-app-bar--scrolled"), height: last };
      };
      const frame = document.getElementById("frame")!;
      const slot = document.getElementById("slot")!;
      frame.querySelector(".list")?.remove();
      slot.replaceChildren();
      window.scrollTo(0, 0);
      const makeList = (): HTMLElement => {
        const list = document.createElement("div");
        list.className = "list";
        list.id = "list";
        list.append(document.createElement("div"));
        frame.append(list);
        return list;
      };
      // The selector names an element that does not exist yet when the bar is created.
      let list = how === "element" ? makeList() : null;
      const bar = create({ title: "Inbox", type: "medium", scrollTarget: how === "element" ? list : "#list" });
      slot.append(bar.element);
      list ??= makeList();
      const rest = await settled(bar);
      list.scrollTop = 200;
      const scrolled = await settled(bar);
      window.scrollTo(0, 400);
      const windowScrolled = await settled(bar);
      list.scrollTop = 0;
      const back = await settled(bar);
      window.scrollTo(0, 0);
      bar.destroy();
      list.scrollTop = 200;
      await frames();
      const afterDestroy = bar.element.classList.contains("mtrl-top-app-bar--scrolled");
      return { rest, scrolled, windowScrolled, back, afterDestroy };
    }, how);

    const { rest, scrolled, windowScrolled, back, afterDestroy } = result as Record<string, Reading> & { afterDestroy: boolean };
    assert.equal(rest.scrolled, false, `${how}: the bar is not scrolled at rest`);
    assert.equal(scrolled.scrolled, true, `${how}: scrolling the list did not set the bar's scrolled state`);
    assert.ok(scrolled.height < rest.height, `${how}: the medium bar did not compress when the list scrolled (${rest.height} to ${scrolled.height})`);
    assert.deepEqual(windowScrolled, scrolled, `${how}: scrolling the window changed a bar that follows the list`);
    assert.deepEqual(back, rest, `${how}: scrolling the list back did not restore the bar`);
    assert.equal(afterDestroy, false, `${how}: a destroyed bar still followed the list`);
    console.log(`MEASURE ${how}: at rest ${rest.height}px, list scrolled ${scrolled.height}px scrolled=${scrolled.scrolled}, window scrolled ${windowScrolled.height}px, back ${back.height}px`);
  }
  console.log("Top app bar scroll target check passed.");
} finally {
  await browser.close();
  server.stop(true);
}
