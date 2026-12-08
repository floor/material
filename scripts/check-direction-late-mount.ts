#!/usr/bin/env bun
/** A factory component created detached, kept past its task, then mounted in
 * a shadow tree the library does not watch yet: no DOM record reports that
 * mount, so its direction is read by the pass over the waiting roots that
 * follows the page's next DOM change (core/dom/direction), or by the pass a
 * listener starts from `tell`. In Chromium, Firefox and WebKit:
 *
 * - the three faults and both holes of the pass: a throwing listener skips no
 *   listener after it and no root beside it, and its exception is reported
 *   (`reportError`, the platform's uncaught report) rather than unwound; a
 *   throw during the waiting pass does not latch its continuation; a listener
 *   that moves the root between unwatched trees is read where it lands; a
 *   listener that mounts an older waiting root into a second unwatched tree in
 *   the settle path still has the pass started for it;
 * - the component is read after a change with no further one, alone and
 *   beside 1,000 components kept detached; the check waits for the result
 *   itself, up to five seconds, and prints when it came (on the change's
 *   callback, one task after) without asserting it: that is the pass's
 *   timing, not its result;
 * - the same on a page that holds forms named `_f` and `_d`, the names
 *   3.16.12 kept its state under on the document;
 * - with no `MessageChannel`, a component alone is still read;
 * - a listener told of that component's direction mounts another waiting
 *   component the pass has already checked, in the same shadow tree or in a
 *   second one nobody watches: both are read once the page is idle.
 *
 * These are cases a change to the pass must keep. `--skip-missing-webkit` and
 * `--skip-missing-firefox` are the explicit local escapes for a machine
 * without that engine; CI must run all three. `PROBE=throw,continue,move,hole`
 * is a measurement aid only: a named probe's reading prints without its
 * assertion.
 *
 * A limit, measured and named rather than fixed: in the reporter fallback
 * (no `reportError` in the embedding), the error is rethrown in a microtask
 * after the delivery loop, so a window `error` handler that mounts an
 * already checked root into a second closed tree runs after the rescan
 * `tell` started; that root waits for the next observed document change.
 * With the native reporter the handler runs inside the delivery and the
 * mount is part of the pass.
 */
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { firefox, webkit, type Page } from "playwright";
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
window.reentrant = async (secondTree, changes = 2) => {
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
  // One observed document change; then nothing. The listener's own mount is
  // read because tell() starts the pass it owes. The changes parameter keeps
  // the old two-change control covered.
  document.body.append(document.createElement("i"));
  if (changes > 1) {
    await Promise.resolve();
    document.body.append(document.createElement("i"));
  }
  await until(() => rtl(trigger) && rtl(earlier));
  const result = { errors: [...errors], trigger: rtl(trigger), earlier: rtl(earlier), earlierConnected: earlier.element.isConnected };
  stop();
  [earlier, trigger, ...fillers].forEach((component) => component.destroy());
  first.host.remove();
  second.host.remove();
  return result;
};

// --- The three faults and both holes of the direction pass (FLO review, shape 3).
// Each returns the readings a review needs; assertions live outside.
const closedTree = (dir) => {
  const host = document.createElement("div");
  const inner = document.createElement("div");
  inner.dir = dir;
  host.attachShadow({ mode: "closed" }).append(inner);
  document.body.append(host);
  return { host, inner };
};

// 1. A throwing listener: the listeners after it still run, the peer root in
// the same batch still reflects, and the error is reported (never swallowed).
window.throwProbe = async () => {
  errors.length = 0;
  const r1 = createButton({ text: "Thrower" });
  const r2 = createButton({ text: "Peer" });
  const dir = document.createElement("div");
  dir.dir = "rtl";
  document.body.append(dir);
  let first = 0;
  let second = 0;
  const stopFirst = onDirectionChange(r1.element, () => { first += 1; throw new Error("boom"); });
  const stopSecond = onDirectionChange(r1.element, () => { second += 1; });
  dir.append(r1.element, r2.element);
  await tasks(2);
  // Both roots after the RTL mount, then after the switch back to LTR.
  const mounted = {
    r1: r1.element.classList.contains("mtrl-rtl"),
    r2: r2.element.classList.contains("mtrl-rtl"),
  };
  dir.dir = "ltr";
  await tasks(3);
  const result = {
    first,
    second,
    mounted,
    r1: r1.element.classList.contains("mtrl-rtl"),
    r2: r2.element.classList.contains("mtrl-rtl"),
    errors: [...errors],
  };
  stopFirst(); stopSecond(); r1.destroy(); r2.destroy(); dir.remove();
  return result;
};

// 2. A throw while the waiting pass runs: the continuation chain is not
// latched, so a second waiting root is still read.
window.continueProbe = async () => {
  errors.length = 0;
  const tree = closedTree("rtl");
  // The observer's callback checks at most 16 waiting roots; sixteen fillers
  // ahead of the thrower put it in the MessageChannel step, where an unwound
  // exception used to latch the continuation chain.
  const fillers = [];
  for (let i = 0; i < 16; i++) fillers.push(createButton({ text: 'Filler ' + i }));
  const thrower = createButton({ text: "Thrower" });
  const later = createButton({ text: "Later" });
  const realChannel = window.MessageChannel;
  let channels = 0;
  let closed = 0;
  class CountedChannel extends realChannel {
    constructor() {
      super();
      channels += 1;
      for (const port of [this.port1, this.port2]) {
        const close = port.close.bind(port);
        port.close = () => { closed += 1; close(); };
      }
    }
  }
  window.MessageChannel = CountedChannel;
  const stop = onDirectionChange(thrower.element, () => { throw new Error("boom"); });
  await tasks(3); // all roots now wait
  tree.inner.append(thrower.element);
  const second = closedTree("rtl");
  second.inner.append(later.element);
  document.body.append(document.createElement("i"));
  const idle = await until(() => later.element.classList.contains("mtrl-rtl"));
  await tasks(2);
  window.MessageChannel = realChannel;
  const result = { errors: [...errors], laterRead: later.element.classList.contains("mtrl-rtl"), idle, channels, closed };
  stop(); thrower.destroy(); later.destroy();
  fillers.forEach((component) => component.destroy());
  tree.host.remove(); second.host.remove();
  return result;
};

// 5. The same throw with no reporter: the fallback defers the error to a
// microtask, so the listeners after it and the pass still run.
window.throwNoReporter = async () => {
  errors.length = 0;
  const realReport = window.reportError;
  if (realReport) delete window.reportError;
  try {
    return await window.throwProbe();
  } finally {
    if (realReport) window.reportError = realReport;
  }
};

// 3. A listener that moves the root from the unwatched tree it connected in
// to another unwatched tree: the root is read where it lands.
window.moveProbe = async () => {
  errors.length = 0;
  const from = closedTree("rtl");
  const to = closedTree("ltr");
  const root = createButton({ text: "Mover" });
  const stop = onDirectionChange(root.element, () => { if (root.element.parentElement === from.inner) to.inner.append(root.element); });
  await tasks(3);
  from.inner.append(root.element);
  // The mount into the closed tree leaves no record: the pass starts with a
  // document change, as it does for any late root.
  document.body.append(document.createElement("i"));
  await tasks(4);
  const result = { errors: [...errors], rtl: root.element.classList.contains("mtrl-rtl"), ltr: root.element.classList.contains("mtrl-ltr") };
  stop(); root.destroy(); from.host.remove(); to.host.remove();
  return result;
};

// 4. Hole (b): a root mounted in the task that created it, into an unwatched
// tree, whose listener mounts an older waiting root into a second unwatched
// tree: the pass must start from the listener, with no further DOM change.
window.holeProbe = async () => {
  errors.length = 0;
  // Both closed trees exist before any waiting root does, and their document
  // mutations are drained: the trigger's mount then runs settle in the
  // creation microtask, with no observer callback in between.
  const first = closedTree("rtl");
  const second = closedTree("rtl");
  await tasks(3);
  const earlier = createButton({ text: "Earlier" });
  await tasks(3); // earlier now waits
  const trigger = createButton({ text: "Trigger" });
  const stop = onDirectionChange(trigger.element, () => { if (!earlier.element.isConnected) second.inner.append(earlier.element); });
  first.inner.append(trigger.element); // same task as its creation: settle reads it
  await tasks(4);
  const result = { errors: [...errors], earlierRead: earlier.element.classList.contains("mtrl-rtl"), earlierConnected: earlier.element.isConnected };
  stop(); trigger.destroy(); earlier.destroy(); first.host.remove(); second.host.remove();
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

/** A local measurement aid: with PROBE set, a named probe's result prints but is not asserted. */
const quiet = new Set((process.env.PROBE ?? "").split(",").filter(Boolean));
const gate = (name: string): boolean => !quiet.has(name);
const run = async (page: Page, engine: string): Promise<void> => {
  await page.goto(`http://127.0.0.1:${server.port}/`);
  await page.waitForFunction(() => (window as unknown as { ready?: boolean }).ready === true);
  const lateMount = (options: Options): Promise<Result> =>
    page.evaluate((options) => (window as unknown as { lateMount: (options: Options) => Promise<Result> }).lateMount(options), options);

  // The three faults and both holes, measured against the module under test.
  type Thrown = { first: number; second: number; mounted: { r1: boolean; r2: boolean }; r1: boolean; r2: boolean; errors: string[] };
  const thrown = await page.evaluate(() => (window as unknown as { throwProbe: () => Promise<Thrown> }).throwProbe());
  console.log(`MEASURE ${engine}, a throwing listener: callbacks ${thrown.first}/${thrown.second}, mounted rtl=${thrown.mounted.r1}/${thrown.mounted.r2}, after ltr rtl=${thrown.r1}/${thrown.r2}, errors ${JSON.stringify(thrown.errors)}`);
  // Engines prefix the error event's message differently ("Uncaught Error:
  // boom" in Chromium, "Error: boom" in WebKit); the report itself is what
  // matters, once per delivery, and is counted with the prefix stripped.
  const reported = (errors: string[]): string[] => errors.map((message) => message.replace(/^Uncaught /, ""));
  if (gate("throw")) {
    assert.deepEqual({ ...thrown, errors: reported(thrown.errors) }, { first: 2, second: 2, mounted: { r1: true, r2: true }, r1: false, r2: false, errors: ["Error: boom", "Error: boom"] },
    `${engine}: a throwing listener skipped the listeners after it or the roots beside it (${JSON.stringify(thrown)})`);
  }

  type Continued = { errors: string[]; laterRead: boolean; idle: boolean; channels: number; closed: number };
  const continued = await page.evaluate(() => (window as unknown as { continueProbe: () => Promise<Continued> }).continueProbe());
  console.log(`MEASURE ${engine}, a throw inside the waiting pass: later root read=${continued.laterRead}, idle=${continued.idle}, channels ${continued.channels} closed ${continued.closed}, errors ${JSON.stringify(continued.errors)}`);
  if (gate("continue")) {
    // The throw came from the posted step (a channel was made), the later root
    // was still read, and the chain closed both of its ports.
    assert.deepEqual({ ...continued, errors: continued.errors.map((message) => message.replace(/^Uncaught /, "")) }, { errors: ["Error: boom"], laterRead: true, idle: true, channels: 1, closed: 2 },
    `${engine}: a throw during the waiting pass latched the continuation (${JSON.stringify(continued)})`);
  }

  // The same throw with no reporter: the fallback defers it to a microtask,
  // and the delivery and the pass carry on.
  const unreported = await page.evaluate(() => (window as unknown as { throwNoReporter: () => Promise<Thrown> }).throwNoReporter());
  console.log(`MEASURE ${engine}, a throwing listener with no reportError: callbacks ${unreported.first}/${unreported.second}, mounted rtl=${unreported.mounted.r1}/${unreported.mounted.r2}, errors ${JSON.stringify(unreported.errors)}`);
  if (gate("reporter")) {
    assert.deepEqual({ ...unreported, errors: reported(unreported.errors) }, { first: 2, second: 2, mounted: { r1: true, r2: true }, r1: false, r2: false, errors: ["Error: boom", "Error: boom"] },
      `${engine}: without reportError the throw unwound the delivery (${JSON.stringify(unreported)})`);
  }

  type Moved = { errors: string[]; rtl: boolean; ltr: boolean };
  const moved = await page.evaluate(() => (window as unknown as { moveProbe: () => Promise<Moved> }).moveProbe());
  console.log(`MEASURE ${engine}, a listener moves the root between unwatched trees: rtl=${moved.rtl}, ltr=${moved.ltr}, errors ${JSON.stringify(moved.errors)}`);
  // In an LTR page the right outcome is no class at all: `mtrl-ltr` is only
  // carried under an RTL `dir` ancestor. The fault on main is the stale
  // `mtrl-rtl` from the tree it left.
  if (gate("move")) {
    assert.deepEqual(moved, { errors: [], rtl: false, ltr: false },
    `${engine}: a moved root kept the class of the tree it left (${JSON.stringify(moved)})`);
  }

  type Hole = { errors: string[]; earlierRead: boolean; earlierConnected: boolean };
  const hole = await page.evaluate(() => (window as unknown as { holeProbe: () => Promise<Hole> }).holeProbe());
  console.log(`MEASURE ${engine}, a listener mounts a waiting root into a second unwatched tree in the settle path: read=${hole.earlierRead}`);
  if (gate("hole")) {
    assert.deepEqual(hole, { errors: [], earlierRead: true, earlierConnected: true },
    `${engine}: the settle path did not start the pass for a waiting root a listener mounted (${JSON.stringify(hole)})`);
  }

  // First, and both measured before either is asserted, so that a run against
  // another copy of the module shows the two of them whatever stops it later.
  type Reentrant = { errors: string[]; trigger: boolean; earlier: boolean; earlierConnected: boolean };
  const reentrant: Array<[string, Reentrant]> = [];
  for (const secondTree of [false, true]) {
    for (const changes of [1, 2]) {
      const where = `${secondTree ? "in a second shadow tree nobody watches" : "in the same shadow tree"}, after ${changes === 1 ? "one change" : "two changes"}`;
      const result = await page.evaluate(
        (setup) => (window as unknown as { reentrant: (second: boolean, changes: number) => Promise<Reentrant> }).reentrant(setup.secondTree, setup.changes),
        { secondTree, changes },
      );
      console.log(`MEASURE ${engine}, a listener mounts a checked root ${where}: trigger read=${result.trigger}, the mounted root read=${result.earlier}`);
      reentrant.push([where, result]);
    }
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

  let mozilla: Awaited<ReturnType<typeof firefox.launch>> | null = null;
  try {
    mozilla = await firefox.launch({ headless: true });
  } catch (error) {
    if (!process.argv.includes("--skip-missing-firefox")) throw error;
    console.log("direction late mount: Firefox not installed here, skipped by --skip-missing-firefox");
  }
  if (mozilla) {
    try { await run(await mozilla.newPage(), "firefox"); } finally { await mozilla.close(); }
  }
  console.log("Direction late mount check passed.");
} finally {
  server.stop(true);
}
