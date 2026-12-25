/**
 * Build first. `createAppBar({ scrollTarget })`: the bar follows the
 * scrolling of an element, as `<m-app-bar scroll-target>` does, where it
 * otherwise follows the window's.
 *
 * A medium bar sits over a list that scrolls inside a fixed frame, on a page
 * that is itself taller than the viewport. Scrolling the list sets the bar's
 * scrolled state and compresses it; scrolling the list back restores it;
 * scrolling the window changes nothing; a destroyed bar follows nothing.
 *
 * The target is given as the element, as a selector for an element rendered
 * after the bar, and as an element inside an open and a closed shadow tree.
 * Then the limits the option documents: a selector does not reach into a
 * shadow tree, and it follows the element that replaces the first. A selector
 * names one element, the first that matches in the document: a second list that
 * matches, or a scroller nested in the target, does not drive the bar, and a
 * selector scoped to the document (`:scope > body > …`) is followed on scroll as
 * it is found at creation.
 *
 * Chromium and WebKit: whether a scroll event leaves a shadow tree is the
 * engine's, and the option's documentation states it for both. CI must run
 * both; `--skip-missing-webkit` is the explicit local escape for a machine
 * without WebKit.
 */
/*
 * Converted from scripts/check-top-app-bar-scroll-target.ts: the bundle and
 * the server start before the tests; `run` is unchanged. Chromium took its
 * page from the profile's browser, `chromium.browser()!.newPage({ viewport })`,
 * a new context of that browser, so the test keeps the script's page lines and
 * replaces only the launches: `launch` for `launchChromium`, `launchBrowser`
 * for `webkit.launch`. The missing-WebKit catch and its
 * `--skip-missing-webkit` throw go with the launch; package.json never passed
 * the flag, so a missing WebKit fails, as it did there.
 */
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { engines, test, type BrowserContext, type Page } from "./fixtures";

let js: string;
let server: ReturnType<typeof Bun.serve>;

test.beforeAll(async () => {
  const bundle = await Bun.build({
    entrypoints: [resolve("src/components/top-app-bar/index.ts")],
    target: "browser",
    format: "esm",
  });
  assert(bundle.success, String(bundle.logs));
  js = await bundle.outputs[0]!.text();

  server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch(request) {
      const path = new URL(request.url).pathname;
      if (path === "/bar.js") return new Response(js, { headers: { "Content-Type": "text/javascript" } });
      if (path === "/styles.css") return new Response(Bun.file("dist/styles.css"));
      return new Response(
        `<!doctype html><html><head><link rel="stylesheet" href="/styles.css">
<style>body{margin:0;height:3000px}#frame{width:360px}</style></head>
<body><div id="frame"><div id="slot"></div><div id="below"></div></div>
<script type="module">
import { createAppBar } from "/bar.js";
const SCROLLED = "mtrl-top-app-bar--scrolled";
const frames = () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done())));
// The compression is a transition: wait until the bar's height stops changing.
const settled = async (bar) => {
  let last = -1;
  for (let attempt = 0; attempt < 120; attempt++) {
    await frames();
    const height = bar.element.getBoundingClientRect().height;
    if (height === last) break;
    last = height;
  }
  return { scrolled: bar.element.classList.contains(SCROLLED), height: last };
};
const slot = document.getElementById("slot");
const below = document.getElementById("below");
const reset = () => { slot.replaceChildren(); below.replaceChildren(); window.scrollTo(0, 0); };
// A list that scrolls, in the page or in a shadow tree of the given mode.
const makeList = (shadow) => {
  const list = document.createElement("div");
  list.id = "list";
  list.style.cssText = "height:400px;overflow:auto";
  const content = document.createElement("div");
  content.style.height = "2000px";
  list.append(content);
  if (shadow) {
    const host = document.createElement("div");
    below.append(host);
    host.attachShadow({ mode: shadow }).append(list);
  } else below.append(list);
  return list;
};

window.follow = async (how) => {
  reset();
  // The selector names an element that does not exist yet when the bar is created.
  let list = how === "selector" ? null : makeList(how === "open shadow tree" ? "open" : how === "closed shadow tree" ? "closed" : null);
  const bar = createAppBar({ title: "Inbox", type: "medium", scrollTarget: list ?? "#list" });
  slot.append(bar.element);
  list ??= makeList(null);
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
  return { rest, scrolled, windowScrolled, back, afterDestroy: bar.element.classList.contains(SCROLLED) };
};

// A selector and a list inside a shadow tree: the scroll event stays in the tree.
window.selectorIntoShadow = async () => {
  reset();
  const list = makeList("open");
  const bar = createAppBar({ title: "Inbox", type: "medium", scrollTarget: "#list" });
  slot.append(bar.element);
  list.scrollTop = 200;
  const after = await settled(bar);
  bar.destroy();
  return after.scrolled;
};

// A selector and a list that is replaced by another at its top.
// A selector names one element: the first match in the document, at creation and on every scroll.
window.oneTarget = async () => {
  reset();
  const first = makeList(null);
  first.className = "list";
  first.removeAttribute("id");
  const nested = document.createElement("div");
  nested.className = "list";
  nested.style.cssText = "height:100px;overflow:auto";
  nested.append(Object.assign(document.createElement("div"), { style: "height:600px" }));
  first.prepend(nested);
  const second = makeList(null);
  second.className = "list";
  second.removeAttribute("id");
  const bar = createAppBar({ title: "Inbox", type: "medium", scrollTarget: ".list" });
  slot.append(bar.element);
  await settled(bar);
  second.scrollTop = 200;
  const secondMatch = (await settled(bar)).scrolled;
  nested.scrollTop = 200;
  const nestedMatch = (await settled(bar)).scrolled;
  first.scrollTop = 200;
  const firstMatch = (await settled(bar)).scrolled;
  bar.destroy();

  // A selector that only the document can answer: found at creation, and followed on scroll.
  reset();
  const scoped = document.createElement("div");
  scoped.id = "scoped";
  scoped.style.cssText = "height:300px;overflow:auto";
  scoped.append(Object.assign(document.createElement("div"), { style: "height:1500px" }));
  document.body.append(scoped);
  scoped.scrollTop = 200;
  const scopedBar = createAppBar({ title: "Inbox", type: "medium", scrollTarget: ":scope > body > #scoped" });
  slot.append(scopedBar.element);
  const scopedAtCreation = (await settled(scopedBar)).scrolled;
  scoped.scrollTop = 0;
  const scopedBack = (await settled(scopedBar)).scrolled;
  scoped.scrollTop = 200;
  const scopedAgain = (await settled(scopedBar)).scrolled;
  scopedBar.destroy();
  scoped.remove();
  return { secondMatch, nestedMatch, firstMatch, scopedAtCreation, scopedBack, scopedAgain };
};

window.replaced = async () => {
  reset();
  const first = makeList(null);
  const bar = createAppBar({ title: "Inbox", type: "medium", scrollTarget: "#list" });
  slot.append(bar.element);
  first.scrollTop = 200;
  const before = (await settled(bar)).scrolled;
  first.remove();
  const second = makeList(null);
  const atReplacement = (await settled(bar)).scrolled;
  bar.setScrollState(false);
  const afterReset = (await settled(bar)).scrolled;
  second.scrollTop = 200;
  const secondScrolled = (await settled(bar)).scrolled;
  second.scrollTop = 0;
  const secondBack = (await settled(bar)).scrolled;
  bar.destroy();
  return { before, atReplacement, afterReset, secondScrolled, secondBack };
};
window.ready = true;
</script></body></html>`,
        { headers: { "Content-Type": "text/html" } },
      );
    },
  });
});

test.afterAll(() => {
  server.stop(true);
});

type Reading = { scrolled: boolean; height: number };
type Followed = { rest: Reading; scrolled: Reading; windowScrolled: Reading; back: Reading; afterDestroy: boolean };
type Probe = {
  follow: (how: string) => Promise<Followed>;
  selectorIntoShadow: () => Promise<boolean>;
  replaced: () => Promise<Record<string, boolean>>;
  oneTarget: () => Promise<Record<string, boolean>>;
};

const run = async (page: Page, engine: string): Promise<void> => {
  await page.goto(`http://127.0.0.1:${server.port}/`);
  await page.waitForFunction(() => (window as unknown as { ready?: boolean }).ready === true);

  for (const how of ["element", "selector", "open shadow tree", "closed shadow tree"]) {
    const { rest, scrolled, windowScrolled, back, afterDestroy } = await page.evaluate((how) => (window as unknown as Probe).follow(how), how);
    assert.equal(rest.scrolled, false, `${engine} ${how}: the bar is not scrolled at rest`);
    assert.equal(scrolled.scrolled, true, `${engine} ${how}: scrolling the list did not set the bar's scrolled state`);
    assert.ok(scrolled.height < rest.height, `${engine} ${how}: the medium bar did not compress when the list scrolled (${rest.height} to ${scrolled.height})`);
    assert.deepEqual(windowScrolled, scrolled, `${engine} ${how}: scrolling the window changed a bar that follows the list`);
    assert.deepEqual(back, rest, `${engine} ${how}: scrolling the list back did not restore the bar`);
    assert.equal(afterDestroy, false, `${engine} ${how}: a destroyed bar still followed the list`);
    console.log(`MEASURE ${engine} ${how}: at rest ${rest.height}px, list scrolled ${scrolled.height}px scrolled=${scrolled.scrolled}, window scrolled ${windowScrolled.height}px, back ${back.height}px`);
  }

  const reached = await page.evaluate(() => (window as unknown as Probe).selectorIntoShadow());
  assert.equal(reached, false, `${engine}: a selector reached a list inside a shadow tree: the documented limit no longer holds`);
  console.log(`MEASURE ${engine} selector into a shadow tree: scrolled=${reached}`);

  const oneTarget = await page.evaluate(() => (window as unknown as Probe).oneTarget());
  console.log(`MEASURE ${engine} one target for a selector: ${JSON.stringify(oneTarget)}`);
  assert.deepEqual(
    oneTarget,
    { secondMatch: false, nestedMatch: false, firstMatch: true, scopedAtCreation: true, scopedBack: false, scopedAgain: true },
    `${engine}: a selector did not name one element, the same at creation and on scroll: ${JSON.stringify(oneTarget)}`,
  );

  const replaced = await page.evaluate(() => (window as unknown as Probe).replaced());
  assert.deepEqual(
    replaced,
    { before: true, atReplacement: true, afterReset: false, secondScrolled: true, secondBack: false },
    `${engine}: a replaced list: ${JSON.stringify(replaced)}`,
  );
  console.log(`MEASURE ${engine} replaced list: ${JSON.stringify(replaced)}`);
};

const viewport = { width: 800, height: 600 };
engines("chromium", "webkit");

test("top app bar scroll target", async ({ launch, launchBrowser, browserName }) => {
  if (browserName === "chromium") {
    const chromium = await launch() as BrowserContext;
    try { await run(await chromium.browser()!.newPage({ viewport }), "chromium"); } finally { await chromium.close(); }
  }
  if (browserName === "webkit") {
    const safari = await launchBrowser();
    try { await run(await safari.newPage({ viewport }), "webkit"); } finally { await safari.close(); }
  }
  console.log("Top app bar scroll target check passed.");
});
