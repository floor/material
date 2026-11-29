#!/usr/bin/env bun
/**
 * A factory component created detached, kept past its task, then mounted in
 * a shadow tree the library does not watch yet: no DOM record reports that
 * mount, so its direction is read by the pass over the waiting roots that
 * follows the page's next DOM change (core/dom/direction). In Chromium and in
 * WebKit:
 *
 * - the component is read after that change with no further one, alone and
 *   beside 1,000 components kept detached; the check waits for the result
 *   itself, up to five seconds, and prints when it came (on the change's
 *   callback, one task after) without asserting it: that is the pass's
 *   timing, not its result;
 * - the same on a page that holds forms named `_f` and `_d`, the names
 *   3.16.12 kept its state under on the document;
 * - with no `MessageChannel`, a component alone is still read;
 * - a listener told of that component's direction mounts another waiting
 *   component the pass has already checked, in the same shadow tree or in a
 *   second one nobody watches: after two changes a microtask apart, both are
 *   read once the page is idle.
 *
 * These are cases a change to the pass must keep. `--skip-missing-webkit` is
 * the explicit local escape for a machine without WebKit; CI must run both.
 */
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { webkit, type Page } from "playwright";
import { launchChromium } from "./browser-profile";

const bundle = await Bun.build({ entrypoints: [resolve("scripts/direction-late-mount-entry.ts")], target: "browser", format: "esm" });
assert(bundle.success, String(bundle.logs));
const js = await bundle.outputs[0]!.text();

const server = Bun.serve({
  hostname: "127.0.0.1",
  port: 0,
  fetch(request) {
    if (new URL(request.url).pathname === "/button.js") return new Response(js, { headers: { "Content-Type": "text/javascript" } });
    return new Response(
      `<!doctype html><html><body>
<script type="module">
import "/button.js";
const { createButton, onDirectionChange } = window.lib;
const errors = [];
window.addEventListener("error", (event) => errors.push(event.message));
const RealChannel = window.MessageChannel;
// A turn of the task queue that the library's own pass shares: its message was posted first.
const task = () => new Promise((done) => { const c = new RealChannel(); c.port1.onmessage = () => { c.port1.close(); done(); }; c.port2.postMessage(0); });
const tasks = async (count) => { for (let turn = 0; turn < count; turn++) await task(); };
const rtl = (component) => component.element.classList.contains("mtrl-rtl");
// Waits for the result itself, with no DOM change: however many steps the pass takes
// is the pass's own business. Five seconds without it is a root that was not read.
const until = async (done) => {
  const limit = performance.now() + 5000;
  while (!done() && performance.now() < limit) await tasks(2);
  return done();
};

window.lateMount = async ({ pool = 0, forms = [], channel = true }) => {
  errors.length = 0;
  const named = forms.map((name) => { const form = document.createElement("form"); form.name = name; document.body.append(form); return form; });
  const host = document.createElement("div");
  const inner = document.createElement("div");
  inner.dir = "rtl";
  host.attachShadow({ mode: "closed" }).append(inner);
  document.body.append(host);
  let thrown = "";
  let late;
  const kept = [];
  try {
    for (let i = 0; i < pool; i++) kept.push(createButton({ text: "Kept" }));
    late = createButton({ text: "Late" });
  } catch (error) {
    thrown = String(error);
  }
  // Past the task that created them: the roots now wait.
  await tasks(3);
  inner.append(late.element);
  await tasks(3);
  const beforeChange = rtl(late);
  if (!channel) window.MessageChannel = undefined;
  document.body.append(document.createElement("i"));
  await Promise.resolve();
  await Promise.resolve();
  const onCallback = rtl(late);
  await tasks(2);
  const afterTask = rtl(late);
  const idle = await until(() => rtl(late));
  window.MessageChannel = RealChannel;
  late.destroy();
  kept.forEach((component) => component.destroy());
  host.remove();
  named.forEach((form) => form.remove());
  return { thrown, errors: [...errors], beforeChange, onCallback, afterTask, idle };
};
// A listener that mounts, during the pass, a waiting root the pass has already checked.
// The earlier root was created first, so it is checked before the trigger; 40 more wait behind them.
window.reentrant = async (secondTree) => {
  errors.length = 0;
  const shadowed = () => {
    const host = document.createElement("div");
    const inner = document.createElement("div");
    inner.dir = "rtl";
    host.attachShadow({ mode: "closed" }).append(inner);
    document.body.append(host);
    return { host, inner };
  };
  const first = shadowed();
  const second = secondTree ? shadowed() : first;
  const earlier = createButton({ text: "Earlier" });
  const trigger = createButton({ text: "Trigger" });
  const fillers = [];
  for (let i = 0; i < 40; i++) fillers.push(createButton({ text: "Filler" }));
  await tasks(3);
  const stop = onDirectionChange(trigger.element, () => second.inner.append(earlier.element));
  first.inner.append(trigger.element);
  // Two observed document changes, one microtask apart; then nothing.
  document.body.append(document.createElement("i"));
  await Promise.resolve();
  document.body.append(document.createElement("i"));
  await until(() => rtl(trigger) && rtl(earlier));
  const result = { errors: [...errors], trigger: rtl(trigger), earlier: rtl(earlier), earlierConnected: earlier.element.isConnected };
  stop();
  [earlier, trigger, ...fillers].forEach((component) => component.destroy());
  first.host.remove();
  second.host.remove();
  return result;
};
window.ready = true;
</script></body></html>`,
      { headers: { "Content-Type": "text/html" } },
    );
  },
});

type Result = { thrown: string; errors: string[]; beforeChange: boolean; onCallback: boolean; afterTask: boolean; idle: boolean };
type Options = { pool?: number; forms?: string[]; channel?: boolean };

const run = async (page: Page, engine: string): Promise<void> => {
  await page.goto(`http://127.0.0.1:${server.port}/`);
  await page.waitForFunction(() => (window as unknown as { ready?: boolean }).ready === true);
  const lateMount = (options: Options): Promise<Result> =>
    page.evaluate((options) => (window as unknown as { lateMount: (options: Options) => Promise<Result> }).lateMount(options), options);

  // First, and both measured before either is asserted, so that a run against
  // another copy of the module shows the two of them whatever stops it later.
  type Reentrant = { errors: string[]; trigger: boolean; earlier: boolean; earlierConnected: boolean };
  const reentrant: Array<[string, Reentrant]> = [];
  for (const secondTree of [false, true]) {
    const where = secondTree ? "in a second shadow tree nobody watches" : "in the same shadow tree";
    const result = await page.evaluate((secondTree) => (window as unknown as { reentrant: (second: boolean) => Promise<Reentrant> }).reentrant(secondTree), secondTree);
    console.log(`MEASURE ${engine}, a listener mounts a checked root ${where}: trigger read=${result.trigger}, the mounted root read=${result.earlier}`);
    reentrant.push([where, result]);
  }
  for (const [where, result] of reentrant) {
    assert.deepEqual(result, { errors: [], trigger: true, earlier: true, earlierConnected: true },
      `${engine}: a root a listener mounted during the pass, ${where}, was not read on an idle page (${JSON.stringify(result)})`);
  }

  const cases: Array<[string, Options]> = [
    ["alone", {}],
    ["beside 1,000 kept detached", { pool: 1000 }],
    ["with forms named _f and _d", { forms: ["_f", "_d"] }],
    ["with forms named _f and _d, beside 1,000", { pool: 1000, forms: ["_f", "_d"] }],
  ];
  for (const [name, options] of cases) {
    const result = await lateMount(options);
    assert.equal(result.thrown, "", `${engine}, ${name}: creating a component threw`);
    assert.deepEqual(result.errors, [], `${engine}, ${name}: the page reported an error`);
    assert.equal(result.beforeChange, false, `${engine}, ${name}: read before any DOM change, with no record to report the mount`);
    assert.equal(result.idle, true, `${engine}, ${name}: the late root was not read once the page was idle after the next DOM change`);
    console.log(`MEASURE ${engine}, ${name}: read on the change's callback=${result.onCallback}, one task after=${result.afterTask}, idle=${result.idle}`);
  }

  const fallback = await lateMount({ channel: false });
  assert.deepEqual(fallback.errors, [], `${engine}, no MessageChannel: the page reported an error`);
  assert.equal(fallback.idle, true, `${engine}, no MessageChannel: a late root that is alone was not read after the next DOM change`);
  console.log(`MEASURE ${engine}, no MessageChannel, alone: read on the change's callback=${fallback.onCallback}, read=${fallback.idle}`);
};

try {
  const chromium = await launchChromium({ headless: true });
  try { await run(await chromium.browser()!.newPage(), "chromium"); } finally { await chromium.close(); }

  let safari: Awaited<ReturnType<typeof webkit.launch>> | null = null;
  try {
    safari = await webkit.launch({ headless: true });
  } catch (error) {
    if (!process.argv.includes("--skip-missing-webkit")) throw error;
    console.log("direction late mount: WebKit not installed here, skipped by --skip-missing-webkit");
  }
  if (safari) {
    try { await run(await safari.newPage(), "webkit"); } finally { await safari.close(); }
  }
  console.log("Direction late mount check passed.");
} finally {
  server.stop(true);
}
