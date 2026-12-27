/**
 * Converted from scripts/check-direction-connect.ts: each project runs the
 * cases once on its own context; the script's per-call page stays in run().
 */
// scripts/check-direction-connect.ts
// Deterministic connect-time read and scheduling checks against a built dist.
import assert from "node:assert/strict";
import { errors as playwrightErrors } from "playwright";
import { checkDirectionEdit, directionDefinitions, directionEdits } from "../../scripts/direction-check-support";
import { type BrowserContext, engines, test, type Page } from "../fixtures";

type Marker = "" | "ltr" | "rtl";
type Tree = "light" | "shadow" | "slot" | "declarative";

interface Fixture {
  name: string;
  tree?: Tree;
  dir?: string;
  text?: string;
  depth?: number;
  innerDir?: string;
  hostDir?: string;
  sheet?: "ancestor" | "host";
  semantic: boolean;
  computed: "ltr" | "rtl";
  initial: Marker;
  final: Marker;
  /** Computed-style reads expected after connect: 0 for plain markup, 1 for stylesheets, auto, shadow and slots. */
  reads: 0 | 1;
}

interface DirectionProbe {
  mark(host: Element): Marker;
  compute(host: Element): string;
  reads: Marker[][];
  batches: number[];
  reset(): void;
}

declare global {
  interface Window {
    defineDirectionDivider: () => string;
    observeDirectionReads: (hosts: HTMLElement[], markers?: HTMLElement[]) => DirectionProbe;
    settleDirection: () => Promise<void>;
    onDirectionProbe: (host: HTMLElement, listener: (rtl: boolean) => void) => () => void;
    streamParsed?: DocumentReadyState;
    streamFirst?: [DocumentReadyState, boolean];
    streamSecond?: [DocumentReadyState, boolean];
  }
}

const fixtures: Fixture[] = [
  { name: "agreement: light DOM LTR", semantic: false, computed: "ltr", initial: "", final: "", reads: 0 },
  { name: "agreement: light DOM RTL", dir: "rtl", semantic: true, computed: "rtl", initial: "rtl", final: "rtl", reads: 0 },
  { name: "agreement: LTR island", dir: "rtl", innerDir: "ltr", semantic: false, computed: "ltr", initial: "ltr", final: "ltr", reads: 0 },
  { name: "agreement: RTL above one shadow tree", tree: "shadow", dir: "rtl", semantic: true, computed: "rtl", initial: "rtl", final: "rtl", reads: 0 },
  { name: "agreement: RTL above two closed shadow trees", tree: "shadow", dir: "rtl", depth: 2, semantic: true, computed: "rtl", initial: "rtl", final: "rtl", reads: 0 },
  { name: "agreement: RTL on a shadow host", tree: "shadow", hostDir: "rtl", semantic: true, computed: "rtl", initial: "rtl", final: "rtl", reads: 0 },
  { name: "agreement: RTL inside a shadow tree", tree: "shadow", innerDir: "rtl", semantic: true, computed: "rtl", initial: "rtl", final: "rtl", reads: 0 },
  { name: "agreement: dir=auto with Hebrew text", dir: "auto", text: "שלום", semantic: true, computed: "rtl", initial: "rtl", final: "rtl", reads: 1 },
  { name: "agreement: dir=auto with English text", dir: "auto", text: "English", semantic: false, computed: "ltr", initial: "", final: "", reads: 1 },
  { name: "agreement: shadow tree under dir=auto", tree: "shadow", dir: "auto", text: "שלום", semantic: true, computed: "rtl", initial: "rtl", final: "rtl", reads: 1 },
  { name: "divergence: stylesheet on ancestor, no dir", sheet: "ancestor", semantic: false, computed: "rtl", initial: "", final: "rtl", reads: 1 },
  { name: "divergence: stylesheet on host, no dir", sheet: "host", semantic: false, computed: "rtl", initial: "", final: "rtl", reads: 1 },
  { name: "divergence: foreign RTL slot", tree: "slot", innerDir: "rtl", semantic: false, computed: "rtl", initial: "rtl", final: "rtl", reads: 0 },
  { name: "divergence: foreign LTR slot in RTL page scope", tree: "slot", dir: "rtl", innerDir: "ltr", semantic: true, computed: "ltr", initial: "ltr", final: "ltr", reads: 0 },
  { name: "declarative shadow root upgrades synchronously", tree: "declarative", semantic: true, computed: "rtl", initial: "rtl", final: "rtl", reads: 0 },
];



const dist = process.env.MTRL_DIRECTION_DIST ?? "dist";
let definitions: string;
let server: ReturnType<typeof Bun.serve>;

test.beforeAll(async () => {

definitions = await directionDefinitions(dist, { divider: "defineDivider" });
const streams = new Map<string, ReadableStreamDefaultController<Uint8Array>>();
const encode = new TextEncoder();
server = Bun.serve({
  hostname: "127.0.0.1",
  idleTimeout: 20,
  port: 0,
  fetch(request) {
    const { pathname, searchParams } = new URL(request.url);
    if (pathname === "/classic.js") return new Response(definitions, { headers: { "Content-Type": "text/javascript" } });
    if (pathname === "/stream" || pathname === "/stream-next") {
      const key = searchParams.get("key");
      if (!key) return new Response(null, { status: 400 });
      const plain = searchParams.has("plain");
      const host = (id: string): string => plain
        ? `<div id="${id}" class="mtrl-rtl"></div>`
        : `<m-divider id="${id}"></m-divider>`;
      const frame = (id: "first" | "second"): string => `<script>
        requestAnimationFrame(() => {
          window[${JSON.stringify(id === "first" ? "streamFirst" : "streamSecond")}] =
            [document.readyState, document.getElementById("${id}").classList.contains("mtrl-rtl")];
        });</script>`;
      if (pathname === "/stream-next") {
        const stream = streams.get(key);
        if (!stream) return new Response(null, { status: 404 });
        streams.delete(key);
        stream.enqueue(encode.encode(host("second") + frame("second") + "</main>"));
        stream.close();
        return new Response(null, { status: 204 });
      }
      const input = new ReadableStream<Uint8Array>({
        start(stream) {
          streams.set(key, stream);
          stream.enqueue(encode.encode(
            '<!doctype html><meta charset="utf-8"><style>main {direction:rtl}</style>'
            + (plain ? "" : '<script src="/classic.js"></script>')
            + "<main>" + host("first") + "<script>window.streamParsed = document.readyState;</script>"
            + frame("first") + `<!--${" ".repeat(4096)}-->`,
          ));
        },
        cancel() { streams.delete(key); },
      });
      return new Response(input, { headers: { "Content-Type": "text/html; charset=utf-8" } });
    }
    if (pathname.startsWith("/dist/")) {
      return new Response(Bun.file(dist + pathname.slice("/dist".length)), { headers: { "Content-Type": "text/javascript" } });
    }
    const declarative = searchParams.has("declarative")
      ? '<section dir="rtl"><m-divider id="declarative"><template shadowrootmode="open" shadowrootdelegatesfocus><hr id="server-separator"></template></m-divider></section>'
      : "";
    return new Response(
      '<!doctype html><meta charset="utf-8"><style>.css-rtl { direction: rtl }</style>' + declarative +
      '<script type="module">' +
      'import "/dist/elements/css/divider.js";' +
      'import { defineDivider } from "/dist/elements/divider.js";' +
      'import { onDirectionChange } from "/dist/core/dom/direction.js";' +
      'window.defineDirectionDivider = defineDivider;' +
      'window.onDirectionProbe = onDirectionChange;' +
      '</script>',
      { headers: { "Content-Type": "text/html" } },
    );
  },
});

});

test.afterAll(async () => {
  server.stop(true);
});


const installProbe = (): void => {
  const computed = window.getComputedStyle;
  let nextBatch = 0;
  let activeBatch = 0;
  const inBatch = (callback: () => void): void => {
    activeBatch = ++nextBatch;
    try { callback(); }
    finally { activeBatch = 0; }
  };
  const queue = window.queueMicrotask;
  window.queueMicrotask = (callback) => queue.call(window, () => inBatch(callback));
  const frame = window.requestAnimationFrame;
  window.requestAnimationFrame = (callback) => frame.call(window, (time) => inBatch(() => callback(time)));
  let trackRead: ((host: Element) => void) | undefined;
  window.getComputedStyle = (host, pseudo) => {
    trackRead?.(host);
    return computed(host, pseudo);
  };
  window.settleDirection = () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done())));
  window.observeDirectionReads = (hosts, markers = hosts) => {
    const watched = new Set<Element>(hosts);
    const reads: Marker[][] = [];
    const batches: number[] = [];
    const mark = (host: Element): Marker => {
      if (host.classList.contains("mtrl-rtl")) return "rtl";
      if (host.classList.contains("mtrl-ltr")) return "ltr";
      return "";
    };
    trackRead = (host) => {
      if (!watched.has(host)) return;
      reads.push(markers.map(mark));
      batches.push(activeBatch);
    };
    return {
      mark,
      compute: (host) => computed(host).direction,
      reads,
      batches,
      reset: () => { reads.length = batches.length = 0; },
    };
  };
};

const prepare = async (page: Page, declarative = false): Promise<void> => {
  await page.goto(server.url.href + (declarative ? "?declarative" : ""));
  await page.waitForFunction(() => typeof window.defineDirectionDivider === "function");
};

const checkFixture = async (page: Page, fixture: Fixture): Promise<void> => {
  const declarative = fixture.tree === "declarative";
  await prepare(page, declarative);
  const actual = await page.evaluate(async ({ tree, dir, text, depth, innerDir, hostDir, sheet }) => {
    const authored = document.querySelector<HTMLElement>("#declarative");
    const host = authored ?? document.createElement("m-divider");
    const existingRoot = host.shadowRoot;
    const parsed = !!existingRoot?.querySelector("#server-separator");
    const probe = window.observeDirectionReads([host]);

    if (!authored) {
      window.defineDirectionDivider();
      const scope = document.createElement("section");
      if (dir) scope.dir = dir;
      if (text) scope.append(text, " ");
      if (sheet === "ancestor") scope.className = "css-rtl";
      if (sheet === "host") host.className = "css-rtl";
      document.body.append(scope);

      let target: HTMLElement | ShadowRoot = scope;
      if (tree === "shadow" || tree === "slot") {
        for (let index = 0; index < (depth ?? 1); index++) {
          const outer = document.createElement("div");
          if (hostDir) outer.dir = hostDir;
          target.append(outer);
          const shadow = outer.attachShadow({ mode: tree === "slot" ? "open" : "closed" });
          if (tree === "slot") {
            const slotParent = document.createElement("section");
            if (innerDir) slotParent.dir = innerDir;
            slotParent.append(document.createElement("slot"));
            shadow.append(slotParent);
            target = outer;
          } else target = shadow;
        }
      }
      if (tree !== "slot" && innerDir) {
        const island = document.createElement("section");
        island.dir = innerDir;
        target.append(island);
        target = island;
      }
      target.append(host);
    } else window.defineDirectionDivider();

    const semantic = host.matches(":dir(rtl)");
    const initial = probe.mark(host);
    const syncReads = probe.reads.length;
    const built = !!host.shadowRoot?.querySelector("hr.mtrl-divider");
    const reusedRoot = authored ? host.shadowRoot === existingRoot : false;
    await window.settleDirection();

    return {
      semantic, initial, final: probe.mark(host), computed: probe.compute(host),
      syncReads, reads: probe.reads.length, built, parsed, reusedRoot,
    };
  }, fixture);
  const { final, reads, ...connect } = actual;
  assert.deepEqual(connect, {
    semantic: fixture.semantic,
    initial: fixture.initial,
    computed: fixture.computed,
    syncReads: 0,
    built: true,
    parsed: declarative,
    reusedRoot: declarative,
  });
  assert.deepEqual({ final, reads }, { final: fixture.final, reads: fixture.reads });
};

const checkPlainMarkup = async (page: Page): Promise<void> => {
  await prepare(page);
  const actual = await page.evaluate(async () => {
    window.defineDirectionDivider();
    const scope = document.createElement("section");
    scope.dir = "rtl";
    const island = document.createElement("section");
    island.dir = "ltr";
    scope.append(island);
    const rtl = document.createElement("m-divider");
    const ltr = document.createElement("m-divider");
    const plain = document.createElement("m-divider");
    const probe = window.observeDirectionReads([rtl, ltr, plain]);
    document.body.append(plain, scope);
    scope.append(rtl);
    island.append(ltr);
    const initial = [probe.mark(rtl), probe.mark(ltr), probe.mark(plain)];
    const syncReads = probe.reads.length;
    await window.settleDirection();
    return { initial, syncReads, reads: probe.reads.length, final: [probe.mark(rtl), probe.mark(ltr), probe.mark(plain)] };
  });
  assert.deepEqual(actual, {
    initial: ["rtl", "ltr", ""],
    syncReads: 0,
    reads: 0,
    final: ["rtl", "ltr", ""],
  });
};

const checkLateStylesheet = async (page: Page): Promise<void> => {
  await prepare(page);
  const actual = await page.evaluate(async () => {
    window.defineDirectionDivider();
    const originalAdopted = [...document.adoptedStyleSheets];
    // Warm the document's cached direction rules with one plain host.
    const warm = document.createElement("m-divider");
    document.body.append(warm);
    await window.settleDirection();

    const addedStyle = document.createElement("style");
    addedStyle.textContent = ".late-added-rtl { direction: rtl }";
    document.head.append(addedStyle);
    const added = document.createElement("m-divider");
    added.className = "late-added-rtl";
    const inserted = document.createElement("m-divider");
    inserted.className = "late-inserted-rtl";
    const sheet = document.styleSheets[0] as CSSStyleSheet;
    const insertedAt = sheet.cssRules.length;
    sheet.insertRule(".late-inserted-rtl { direction: rtl }", insertedAt);

    const adoptedSheet = new CSSStyleSheet();
    adoptedSheet.replaceSync(".late-adopted-rtl { direction: rtl }");
    const liveAdopted = new CSSStyleSheet();
    liveAdopted.replaceSync(".late-adopted-seed {}");
    document.adoptedStyleSheets = [...originalAdopted, adoptedSheet, liveAdopted];
    const adopted = document.createElement("m-divider");
    adopted.className = "late-adopted-rtl";
    // Warm liveAdopted into the cache before inserting a rule into it.
    const adoptedWarm = document.createElement("m-divider");
    document.body.append(added, inserted, adopted, adoptedWarm);
    await window.settleDirection();
    liveAdopted.insertRule(".late-adopted-inserted { direction: rtl }", liveAdopted.cssRules.length);
    const adoptedInserted = document.createElement("m-divider");
    adoptedInserted.className = "late-adopted-inserted";
    document.body.append(adoptedInserted);
    await window.settleDirection();
    const result = {
      added: added.classList.contains("mtrl-rtl"),
      inserted: inserted.classList.contains("mtrl-rtl"),
      adopted: adopted.classList.contains("mtrl-rtl"),
      adoptedInserted: adoptedInserted.classList.contains("mtrl-rtl"),
    };
    addedStyle.remove();
    sheet.deleteRule(insertedAt);
    document.adoptedStyleSheets = originalAdopted;
    return result;
  });
  assert.deepEqual(actual, { added: true, inserted: true, adopted: true, adoptedInserted: true });
};

const checkSvgDirection = async (page: Page): Promise<void> => {
  await prepare(page);
  const actual = await page.evaluate(async () => {
    window.defineDirectionDivider();
    const namespace = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(namespace, "svg");
    svg.setAttribute("direction", "rtl");
    svg.setAttribute("width", "100");
    svg.setAttribute("height", "100");
    const foreign = document.createElementNS(namespace, "foreignObject");
    foreign.setAttribute("width", "100");
    foreign.setAttribute("height", "100");
    svg.append(foreign);
    const host = document.createElement("m-divider");
    foreign.append(host);
    const probe = window.observeDirectionReads([host]);
    document.body.append(svg);
    await window.settleDirection();
    return { final: probe.mark(host), computed: probe.compute(host), reads: probe.reads.length };
  });
  assert.deepEqual(actual, { final: "rtl", computed: "rtl", reads: 1 });
};

const checkBatch = async (page: Page): Promise<void> => {
  await prepare(page);
  const actual = await page.evaluate(async () => {
    window.defineDirectionDivider();
    const rtl = document.createElement("m-divider");
    rtl.className = "css-rtl";
    const ltr = document.createElement("m-divider");
    const probe = window.observeDirectionReads([rtl, ltr]);
    const mutations: MutationRecord[] = [];
    const writes = new MutationObserver((records) => mutations.push(...records));
    for (const host of [rtl, ltr]) writes.observe(host, { attributes: true, attributeFilter: ["class"] });
    document.body.append(rtl, ltr);
    const syncReads = probe.reads.length;
    await window.settleDirection();
    mutations.push(...writes.takeRecords());
    const classesChanged = mutations.map((record) => record.target === rtl ? "rtl" : "ltr");
    writes.disconnect();
    return { syncReads, duringReads: probe.reads, final: [probe.mark(rtl), probe.mark(ltr)], classesChanged };
  });
  assert.deepEqual(actual, {
    syncReads: 0,
    duringReads: [["", ""]],
    final: ["rtl", ""],
    classesChanged: ["rtl"],
  });
};

const checkMove = async (page: Page): Promise<void> => {
  await prepare(page);
  const actual = await page.evaluate(async () => {
    window.defineDirectionDivider();
    const outer = document.createElement("div");
    outer.dir = "rtl";
    const initialTree = outer.attachShadow({ mode: "closed" });
    const destination = document.createElement("section");
    destination.className = "css-rtl";
    document.body.append(outer, destination);
    const host = document.createElement("m-divider");
    const probe = window.observeDirectionReads([host]);
    initialTree.append(host);
    const first = probe.mark(host);
    destination.append(host);
    const moved = probe.mark(host);
    const syncReads = probe.reads.length;
    await window.settleDirection();
    return { first, moved, syncReads, reads: probe.reads.length, final: probe.mark(host) };
  });
  const { first, moved, syncReads, reads, final } = actual;
  assert.deepEqual({ first, moved, syncReads }, { first: "rtl", moved: "", syncReads: 0 });
  assert.deepEqual({ reads, final }, { reads: 1, final: "rtl" });
};

const checkUpdate = async (page: Page, change: "dir" | "text"): Promise<void> => {
  await prepare(page);
  const actual = await page.evaluate(async (kind) => {
    window.defineDirectionDivider();
    const scope = document.createElement("section");
    scope.dir = kind === "text" ? "auto" : "ltr";
    scope.append("English");
    document.body.append(scope);
    const hosts = Array.from({ length: 2 }, () => document.createElement("m-divider"));
    const probe = window.observeDirectionReads(hosts);
    scope.append(...hosts);
    const syncReads = probe.reads.length;
    await window.settleDirection();
    probe.reset();
    // Observers watch childList under dir=auto. Replace the text node itself.
    if (kind === "text") scope.firstChild!.replaceWith(document.createTextNode("שלום"));
    else scope.dir = "rtl";
    await window.settleDirection();
    return { syncReads, duringReads: probe.reads, final: hosts.map(probe.mark) };
  }, change);
  assert.equal(actual.syncReads, 0);
  assert.equal(actual.duringReads.length, 2);
  assert.deepEqual(actual.final, ["rtl", "rtl"]);
  assert.deepEqual(actual.duringReads, [["", ""], ["", ""]]);
};

const checkFallback = async (page: Page): Promise<void> => {
  await prepare(page);
  const actual = await page.evaluate(async () => {
    const matches = Element.prototype.matches;
    let attempts = 0;
    Element.prototype.matches = function (selector: string): boolean {
      if (selector.includes(":dir(")) {
        attempts++;
        throw new DOMException("Fixture disables :dir()", "SyntaxError");
      }
      return matches.call(this, selector);
    };
    try {
      window.defineDirectionDivider();
      const host = document.createElement("m-divider");
      host.className = "css-rtl";
      const probe = window.observeDirectionReads([host]);
      document.body.append(host);
      const initial = probe.mark(host);
      const syncReads = probe.reads.length;
      await window.settleDirection();
      return { attempted: attempts > 0, initial, syncReads, reads: probe.reads.length, final: probe.mark(host) };
    } finally {
      Element.prototype.matches = matches;
    }
  });
  assert.deepEqual(actual, { attempted: true, initial: "rtl", syncReads: 1, reads: 1, final: "rtl" });
};

const countFixtures = [
  { name: "light DOM", dir: "rtl", initial: "rtl", final: "rtl", reads: 0, batches: 0 },
  { name: "LTR island", dir: "rtl", island: true, initial: "ltr", final: "ltr", reads: 0, batches: 0 },
  { name: "nested shadow trees", dir: "rtl", shadow: true, initial: "rtl", final: "rtl", reads: 0, batches: 0 },
  { name: "dir=auto", dir: "auto", initial: "rtl", final: "rtl", reads: 1000, batches: 1 },
  { name: "shadow under dir=auto", dir: "auto", shadow: true, initial: "rtl", final: "rtl", reads: 1000, batches: 1 },
  { name: "stylesheet direction", dir: "", sheet: true, initial: "", final: "rtl", reads: 1000, batches: 1 },
];

const checkCount = async (page: Page, fixture: typeof countFixtures[number]): Promise<void> => {
  await prepare(page);
  const actual = await page.evaluate(async ({ dir, island, shadow, sheet, initial, final }) => {
    window.defineDirectionDivider();
    const scope = document.createElement("section");
    if (dir) scope.dir = dir;
    if (dir === "auto") scope.append("שלום");
    if (sheet) scope.className = "css-rtl";
    document.body.append(scope);
    let target: HTMLElement | ShadowRoot = scope;
    if (island) {
      target = document.createElement("section");
      target.dir = "ltr";
      scope.append(target);
    }
    if (shadow) for (let depth = 0; depth < 2; depth++) {
      const outer = document.createElement("div");
      target.append(outer);
      target = outer.attachShadow({ mode: "closed" });
    }
    const hosts = Array.from({ length: 1000 }, () => document.createElement("m-divider"));
    const sample = [hosts[0], hosts[hosts.length - 1]];
    const probe = window.observeDirectionReads(hosts, sample);
    target.append(...hosts);
    const syncReads = probe.reads.length;
    const initialCount = hosts.filter((host) => probe.mark(host) === initial).length;
    await window.settleDirection();
    const batches = new Set(probe.batches);
    return {
      syncReads,
      initialCount,
      reads: probe.reads.length,
      batches: batches.size,
      synchronousBatch: batches.has(0),
      allReadsBeforeMarkers: probe.reads.every((marks) => marks.every((marker) => marker === initial)),
      corrected: hosts.filter((host) => probe.mark(host) === final).length,
    };
  }, fixture);
  assert.deepEqual(actual, {
    syncReads: 0, initialCount: 1000, reads: fixture.reads, batches: fixture.batches,
    synchronousBatch: false, allReadsBeforeMarkers: true, corrected: 1000,
  });
};

const checkHidden = async (page: Page): Promise<void> => {
  await prepare(page);
  const reads = await page.evaluate(async () => {
    Object.defineProperty(document, "hidden", { value: true });
    Object.defineProperty(document, "readyState", { value: "loading" });
    window.defineDirectionDivider();
    const host = document.createElement("m-divider");
    host.className = "css-rtl";
    const probe = window.observeDirectionReads([host]);
    document.body.append(host);
    const before = probe.reads.length;
    await Promise.resolve();
    return [before, probe.reads.length];
  });
  assert.deepEqual(reads, [0, 1]);
};

const checkRemoved = async (page: Page): Promise<void> => {
  await prepare(page);
  const actual = await page.evaluate(async () => {
    window.defineDirectionDivider();
    const gone = document.createElement("m-divider");
    const adopted = document.createElement("m-divider");
    const live = document.createElement("m-divider");
    gone.className = adopted.className = live.className = "css-rtl";
    const probe = window.observeDirectionReads([gone, adopted, live]);
    document.body.append(gone, adopted, live);
    gone.remove();
    document.implementation.createHTMLDocument().adoptNode(adopted);
    const syncReads = probe.reads.length;
    await window.settleDirection();
    return { syncReads, reads: probe.reads.length };
  });
  assert.deepEqual(actual, { syncReads: 0, reads: 1 });
};

const checkListeners = async (page: Page): Promise<void> => {
  await prepare(page);
  const actual = await page.evaluate(async () => {
    window.defineDirectionDivider();
    const host = document.createElement("m-divider");
    host.dir = "rtl";
    host.style.direction = "ltr";
    const heard: boolean[] = [];
    // The provisional RTL marker must not reach the listener.
    const stop = window.onDirectionProbe(host, (rtl) => heard.push(rtl));
    document.body.append(host);
    await window.settleDirection();
    const atConnect = [...heard];
    let reported = 0;
    const reporter = window.reportError;
    window.reportError = () => { reported++; };
    const stopThrow = window.onDirectionProbe(host, () => { throw Error("listener fixture"); });
    const afterThrow: boolean[] = [];
    const stopAfter = window.onDirectionProbe(host, (rtl) => afterThrow.push(rtl));
    try {
      host.style.direction = "rtl";
      host.removeAttribute("dir");
      await window.settleDirection();
      return { atConnect, heard, afterThrow, reported };
    } finally {
      stop();
      stopThrow();
      stopAfter();
      window.reportError = reporter;
    }
  });
  assert.deepEqual(actual, { atConnect: [], heard: [true], afterThrow: [true], reported: 1 });
};

const checkNoFrame = async (page: Page): Promise<void> => {
  await prepare(page);
  const actual = await page.evaluate(async () => {
    window.defineDirectionDivider();
    Object.defineProperty(document, "readyState", { value: "loading" });
    Object.defineProperty(window, "requestAnimationFrame", { value: undefined });
    const host = document.createElement("m-divider");
    host.className = "css-rtl";
    const probe = window.observeDirectionReads([host]);
    document.body.append(host);
    const first = probe.mark(host);
    await Promise.resolve();
    return [first, probe.mark(host), probe.reads.length];
  });
  assert.deepEqual(actual, ["", "rtl", 1]);
};

const checkHiddenPending = async (page: Page): Promise<void> => {
  await prepare(page);
  const actual = await page.evaluate(async () => {
    window.defineDirectionDivider();
    let hidden = false;
    Object.defineProperty(document, "readyState", { value: "loading" });
    Object.defineProperty(document, "hidden", { get: () => hidden });
    const frames: FrameRequestCallback[] = [];
    window.requestAnimationFrame = (callback) => frames.push(callback);
    const host = document.createElement("m-divider");
    host.className = "css-rtl";
    const probe = window.observeDirectionReads([host]);
    document.body.append(host);
    hidden = true;
    await Promise.resolve();
    const whileHidden = [probe.mark(host), probe.reads.length, frames.length];
    hidden = false;
    for (const callback of frames) callback(performance.now());
    return { whileHidden, shown: probe.mark(host), reads: probe.reads.length };
  });
  assert.deepEqual(actual, { whileHidden: ["", 0, 1], shown: "rtl", reads: 1 });
};

const checkIframe = async (page: Page): Promise<void> => {
  await prepare(page);
  const actual = await page.evaluate(async () => {
    Object.defineProperty(document, "hidden", { value: true });
    const frame = document.createElement("iframe");
    frame.src = location.pathname;
    const loaded = new Promise<void>((done) => frame.addEventListener("load", () => done(), { once: true }));
    document.body.append(frame);
    await loaded;
    const child = frame.contentWindow!;
    child.defineDirectionDivider();
    Object.defineProperty(child.document, "readyState", { value: "loading" });
    const frames: FrameRequestCallback[] = [];
    child.requestAnimationFrame = (callback) => frames.push(callback);
    const host = child.document.createElement("m-divider");
    host.className = "css-rtl";
    const probe = child.observeDirectionReads([host]);
    child.document.body.append(host);
    await Promise.resolve();
    const before = [probe.mark(host), frames.length, probe.reads.length];
    for (const callback of frames) callback(performance.now());
    frame.remove();
    return { before, after: probe.mark(host), reads: probe.reads.length };
  });
  assert.deepEqual(actual, { before: ["", 1, 0], after: "rtl", reads: 1 });
};

const checkInsideFrame = async (page: Page): Promise<void> => {
  await prepare(page);
  const actual = await page.evaluate(async () => {
    window.defineDirectionDivider();
    Object.defineProperty(document, "readyState", { value: "loading" });
    const authored = document.createElement("m-divider");
    authored.dir = "rtl";
    const styled = document.createElement("m-divider");
    styled.className = "css-rtl";
    const foreign = document.createElement("m-divider");
    const slotHost = document.createElement("div");
    const shadow = slotHost.attachShadow({ mode: "open" });
    shadow.innerHTML = '<div dir="rtl"><slot></slot></div>';
    document.body.append(slotHost);
    const hosts = [authored, styled, foreign];
    const probe = window.observeDirectionReads(hosts);
    return new Promise((done) => requestAnimationFrame(() => {
      document.body.append(authored, styled);
      slotHost.append(foreign);
      const currentFrame = hosts.map(probe.mark);
      requestAnimationFrame(() => done({ currentFrame, nextFrame: hosts.map(probe.mark), reads: probe.reads.length }));
    }));
  });
  assert.deepEqual(actual, { currentFrame: ["rtl", "", "rtl"], nextFrame: ["rtl", "rtl", "rtl"], reads: 1 });
};

const checkDocumentWrite = async (page: Page): Promise<void> => {
  await prepare(page);
  const actual = await page.evaluate(async () => {
    window.defineDirectionDivider();
    const mark = (id: string) => document.getElementById(id)?.classList.contains("mtrl-rtl");
    document.open();
    document.write('<style>main { direction: rtl }</style><main><m-divider id="first"></m-divider>');
    await window.settleDirection();
    const first = mark("first");
    document.write('<m-divider id="second"></m-divider></main>');
    document.close();
    await window.settleDirection();
    return [first, mark("first"), mark("second")];
  });
  assert.deepEqual(actual, [true, true, true]);
};

const readStream = async (page: Page, plain: boolean): Promise<boolean> => {
  const query = `?key=${crypto.randomUUID()}${plain ? "&plain" : ""}`;
  await page.goto(new URL("/stream" + query, server.url).href, { waitUntil: "commit" });
  await page.waitForFunction(() => window.streamParsed, undefined, { polling: 50 });
  assert.equal(await page.evaluate(() => window.streamParsed), "loading");

  // A timer-driven probe can observe a frame even on engines that suppress
  // rendering callbacks on a response still in progress.
  let betweenChunks = true;
  try {
    await page.waitForFunction(() => window.streamFirst, undefined, { polling: 50, timeout: 4_000 });
  } catch (error) {
    if (!(error instanceof playwrightErrors.TimeoutError)) throw error;
    betweenChunks = false;
  }
  if (betweenChunks) assert.deepEqual(await page.evaluate(() => window.streamFirst), ["loading", true]);
  const second = await page.request.get(new URL("/stream-next" + query, server.url).href);
  assert.equal(second.status(), 204, "the first response remained open until the second chunk");
  await page.waitForLoadState("load");
  await page.waitForFunction(() => window.streamFirst && window.streamSecond);
  const actual = await page.evaluate(() => [window.streamFirst?.[1], window.streamSecond?.[1]]);
  assert.deepEqual(actual, [true, true], "both chunks have their RTL marker after the response closes");
  return betweenChunks;
};

const checkStream = async (page: Page, engine: string): Promise<void> => {
  const control = await readStream(page, true);
  const material = await readStream(page, false);
  if (engine === "webkit" && !control) {
    assert.equal(material, false, "the Material fixture agrees with the plain HTML control");
    console.log("webkit LIMITATION streamed page: the plain HTML control had no frame while loading; verified both Material markers after the response closed");
    return;
  }
  assert(control, "the plain HTML control produced a frame between chunks");
  assert(material, "the Material fixture produced a frame and corrected the first host before the second chunk");
};

const run = async (engine: string, context: BrowserContext): Promise<boolean> => {
  const page = context.pages()[0] ?? await context.newPage();
  await page.addInitScript(installProbe);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const cases: { name: string; check: () => Promise<void> }[] = [
    ...fixtures.map((fixture) => ({ name: fixture.name, check: () => checkFixture(page, fixture) })),
    { name: "plain [dir] markup connects with no flush computed read", check: () => checkPlainMarkup(page) },
    { name: "a stylesheet added after the first host sets direction", check: () => checkLateStylesheet(page) },
    ...directionEdits.map((edit) => ({
      name: `live direction after ${edit} without a rule count change`,
      check: async () => {
        await prepare(page);
        await checkDirectionEdit(page, edit);
      },
    })),
    { name: "an SVG direction ancestor around foreignObject sets direction", check: () => checkSvgDirection(page) },
    { name: "a moved host gets the semantic marker in its new tree", check: () => checkMove(page) },
    { name: "a late dir change updates the markers", check: () => checkUpdate(page, "dir") },
    { name: "text replacement under dir=auto updates the markers", check: () => checkUpdate(page, "text") },
    { name: ":dir() throws and computed direction is immediate", check: () => checkFallback(page) },
    ...countFixtures.map((fixture) => ({ name: `1,000 connects without a synchronous read: ${fixture.name}`, check: () => checkCount(page, fixture) })),

    { name: "computed reads precede class writes and only mismatches mutate", check: () => checkBatch(page) },
    { name: "a hidden document batches before the next frame", check: () => checkHidden(page) },
    { name: "removed and adopted hosts leave the old batch", check: () => checkRemoved(page) },
    { name: "listeners hear only the computed answer and failures stay local", check: () => checkListeners(page) },
    { name: "loading without a frame clock uses a microtask", check: () => checkNoFrame(page) },
    { name: "a frame pending when hidden waits until shown", check: () => checkHiddenPending(page) },
    { name: "an iframe uses its own frame clock", check: () => checkIframe(page) },
    { name: "inside a frame the two corrections can wait one frame", check: () => checkInsideFrame(page) },
    { name: "document.open/write rebuilds in both chunks", check: () => checkDocumentWrite(page) },
    { name: "a streamed page corrects hosts before the next chunk", check: () => checkStream(page, engine) },
  ];
  let failed = 0;
  for (const { name, check } of cases) {
    try {
      await check();
      assert.deepEqual(errors, []);
      console.log(engine + " PASS " + name);
    } catch (error) {
      failed++;
      console.error(engine + " FAIL " + name);
      if (error instanceof assert.AssertionError) console.error(JSON.stringify({ actual: error.actual, expected: error.expected }));
      else console.error(error);
    } finally {
      errors.length = 0;
    }
  }
  console.log(engine + ": " + (cases.length - failed) + "/" + cases.length + " passed");
  return failed === 0;
};

engines("chromium", "firefox", "webkit");

test("connect-time direction cases", async ({ launch, launchBrowser, browserName }) => {
  if (browserName === "chromium") {
    const chromium = await launch() as BrowserContext;
    try {
      const ok = await run(browserName, chromium);
      assert(ok, "Connect-time direction cases failed");
    } finally {
      await chromium.close();
    }
  } else {
    const browser = await launchBrowser();
    try {
      const ok = await run(browserName, await browser.newContext());
      assert(ok, "Connect-time direction cases failed");
    } finally {
      await browser.close();
    }
  }
  console.log("Connect-time direction cases passed in " + browserName + ".");
});
