import { expect, test } from "bun:test";
import { JSDOM, type DOMWindow } from "jsdom";
import { snapshotGlobals, restoreGlobals } from "../../dom-globals";

type Direction = typeof import("../../../src/core/dom/direction");
type Read = { element: Element; direction: string };
type Fixture = {
  api: Direction;
  source: DOMWindow;
  destination: DOMWindow;
  reads: Read[];
};

let nextFixture = 0;
const settle = (): Promise<void> => new Promise((done) => setTimeout(done, 0));
const marked = (element: Element): boolean => element.classList.contains("mtrl-rtl");

const withPages = async (run: (fixture: Fixture) => Promise<void>): Promise<void> => {
  const source = new JSDOM(undefined, { pretendToBeVisual: true }).window;
  const destination = new JSDOM(undefined, { pretendToBeVisual: true }).window;
  const saved = snapshotGlobals(["MutationObserver", "getComputedStyle"]);
  const reads: Read[] = [];
  globalThis.MutationObserver = source.MutationObserver;
  const nativeComputed = source.getComputedStyle.bind(source);
  globalThis.getComputedStyle = ((element: HTMLElement) => {
    const direction =
      element.style.direction ||
      element.closest("[dir]")?.getAttribute("dir") ||
      element.ownerDocument.documentElement.dir ||
      (element.ownerDocument === source.document && source.document.body
        ? nativeComputed(source.document.body).direction
        : "") ||
      "ltr";
    reads.push({ element, direction });
    return { direction };
  }) as typeof getComputedStyle;
  try {
    const file = `../../../src/core/dom/direction?host-batch-${++nextFixture}`;
    const api = await import(file) as Direction;
    await run({ api, source, destination, reads });
  } finally {
    source.close();
    destination.close();
    restoreGlobals(saved);
  }
};

const followProbe = (realm: DOMWindow, api: Direction): HTMLElement => {
  class FollowedHost extends realm.HTMLElement {
    #stop?: () => void;

    connectedCallback(): void {
      this.#stop?.();
      this.#stop = api.trackDirection(this, true);
    }

    disconnectedCallback(): void {
      queueMicrotask(() => {
        if (!this.isConnected) this.#stop?.();
      });
    }
  }
  const tag = "m-direction-probe";
  realm.customElements.define(tag, FollowedHost);
  return realm.document.createElement(tag);
};

test("a re-follow during writes invalidates the earlier read", async () => {
  await withPages(async ({ api, source, reads }) => {
    const { document } = source;
    const first = document.createElement("div");
    const moved = followProbe(source, api);
    const destination = document.createElement("section");
    document.body.append(first, destination);
    first.style.direction = moved.style.direction = "rtl";
    const reports: boolean[] = [];
    let movedDuringWrite = false;
    const stopMoved = api.onDirectionChange(moved, (rtl) => reports.push(rtl));
    const stopFirst = api.onDirectionChange(first, () => {
      movedDuringWrite = true;
      moved.style.direction = "ltr";
      destination.append(moved);
    });
    const releaseFirst = api.trackDirection(first, true);
    document.body.append(moved);
    try {
      // The first queued callback reads both roots before the move runs.
      await Promise.resolve();
      expect(movedDuringWrite).toBe(true);
      expect(reads.filter(({ element }) => element === moved).map(({ direction }) => direction)).toEqual(["rtl"]);
      expect(reports).toEqual([]);
      expect(marked(moved)).toBe(false);
      await settle();
      expect(reads.filter(({ element }) => element === moved).map(({ direction }) => direction)).toEqual(["rtl", "ltr"]);
      expect(reports).toEqual([]);
    } finally {
      stopFirst();
      stopMoved();
      releaseFirst();
      moved.remove();
      await settle();
    }
  });
});

test("a mixed record batch with an adopted first target reads both destination and source hosts", async () => {
  await withPages(async ({ api, source, destination, reads }) => {
    const { document } = source;
    const original = document.createElement("div");
    const movedTarget = document.createElement("section");
    const other = destination.document.createElement("div");
    document.body.append(original, movedTarget);
    destination.document.body.append(other);
    const releaseOriginal = api.trackDirection(original);
    const releaseOther = api.trackDirection(other);
    const records: MutationRecord[] = [];
    const probe = new source.MutationObserver((batch) => records.push(...batch));
    probe.observe(document.documentElement, { attributes: true, subtree: true });
    try {
      reads.length = 0;
      movedTarget.dir = "ltr";
      destination.document.body.append(movedTarget);
      document.documentElement.dir = "rtl";
      await settle();
      expect(records[0]?.target).toBe(movedTarget);
      expect(records[0]?.target.ownerDocument).toBe(destination.document);
      expect(marked(original)).toBe(true);
      expect(marked(other)).toBe(false);
      expect(reads.map(({ element }) => element === original ? "original" : "other")).toEqual(["original", "other"]);
    } finally {
      probe.disconnect();
      releaseOriginal();
      releaseOther();
    }
  });
});

test("a connected host in a watched shadow tree adopted into a second document reads a dir flip inside the adopted root", async () => {
  await withPages(async ({ api, source, destination, reads }) => {
    const outer = source.document.createElement("div");
    const shadow = outer.attachShadow({ mode: "open" });
    const inner = source.document.createElement("section");
    const host = followProbe(source, api);
    inner.append(host);
    shadow.append(inner);
    source.document.body.append(outer);
    await settle();
    destination.document.body.append(outer);
    await settle();
    try {
      reads.length = 0;
      inner.dir = "rtl";
      await settle();
      expect(host.ownerDocument).toBe(destination.document);
      expect(reads.map(({ direction }) => direction)).toEqual(["rtl"]);
      expect(reads[0]?.element === host).toBe(true);
      expect(marked(host)).toBe(true);
    } finally {
      outer.remove();
      await settle();
    }
  });
});

test("a connected adopted custom host leaves the source queue on re-follow", async () => {
  await withPages(async ({ api, source, destination, reads }) => {
    const { document } = source;
    const moved = followProbe(source, api);
    document.documentElement.dir = "rtl";
    document.body.append(moved);
    destination.document.body.append(moved);
    try {
      await settle();
      expect(moved.ownerDocument).toBe(destination.document);
      expect(marked(moved)).toBe(false);
      // Neither document declares a direction: the source's rtl attribute
      // must not be read and the destination's default ltr needs no style read.
      expect(reads).toEqual([]);
    } finally {
      moved.remove();
      await settle();
    }
  });
});

test("a connect and a dir flip queued for one frame read the host once", async () => {
  await withPages(async ({ api, source, reads }) => {
    const { document } = source;
    const frames: FrameRequestCallback[] = [];
    Object.defineProperty(document, "readyState", { value: "loading" });
    source.requestAnimationFrame = (callback) => frames.push(callback);
    const host = document.createElement("div");
    document.body.append(host);
    const release = api.trackDirection(host, true);
    try {
      document.body.dir = "rtl";
      await settle();
      expect(reads).toEqual([]);
      expect(frames).toHaveLength(1);
      frames[0](0);
      expect(reads.map(({ direction }) => direction)).toEqual(["rtl"]);
      expect(reads[0]?.element === host).toBe(true);
      expect(marked(host)).toBe(true);
    } finally {
      release();
    }
  });
});

test("a held fake frame does not keep its discarded document alive", async () => {
  await withPages(async ({ api }) => {
    const frames: FrameRequestCallback[] = [];
    // The clock outlives every document that registers with it.
    const clock = { requestAnimationFrame: (callback: FrameRequestCallback) => frames.push(callback) };
    globalThis.MutationObserver = class { observe(): void {} } as unknown as typeof MutationObserver;
    const mount = (): WeakRef<object> => {
      const document = { readyState: "loading", hidden: false, defaultView: clock, documentElement: {} };
      const host = {
        ownerDocument: document,
        isConnected: true,
        getRootNode: () => document,
        classList: { toggle: () => false },
        matches: () => false,
        closest: () => null,
      };
      api.trackDirection(host as unknown as HTMLElement, true);
      return new WeakRef(document);
    };
    const documents = Array.from({ length: 40 }, mount);
    expect(frames).toHaveLength(documents.length);
    // Give the conservative collector multiple chances after the mounting task.
    for (let round = 0; round < 5; round++) {
      await settle();
      Bun.gc(true);
    }
    expect(documents.filter((document) => document.deref()).length).toBeLessThan(20);
    expect(frames).toHaveLength(documents.length);
  });
});

test("a connect after parsing can complete a pending frame's work in a microtask", async () => {
  await withPages(async ({ api, source, reads }) => {
    const { document } = source;
    const frames: FrameRequestCallback[] = [];
    Object.defineProperty(document, "readyState", { configurable: true, value: "loading" });
    source.requestAnimationFrame = (callback) => frames.push(callback);
    const first = document.createElement("div");
    const second = document.createElement("div");
    first.style.direction = second.style.direction = "rtl";
    document.body.append(first, second);
    const releaseFirst = api.trackDirection(first, true);
    expect(reads).toHaveLength(0);
    expect(frames).toHaveLength(1);

    Object.defineProperty(document, "readyState", { configurable: true, value: "complete" });
    const releaseSecond = api.trackDirection(second, true);
    try {
      await settle();
      expect(reads.map(({ direction }) => direction)).toEqual(["rtl", "rtl"]);
      expect(marked(first)).toBe(true);
      expect(marked(second)).toBe(true);
      frames[0](0);
      expect(reads).toHaveLength(2);
    } finally {
      releaseFirst();
      releaseSecond();
    }
  });
});

const scrubStack = (depth = 32): number => (depth > 0 ? scrubStack(depth - 1) + 1 : 0);

test("a document discarded while its group is indexed is collectable and pruned on a dir flip", async () => {
  await withPages(async ({ api, source, reads }) => {
    await settle();
    let index: Set<WeakRef<Set<HTMLElement>>> | undefined;
    const setAdd = Set.prototype.add;
    Set.prototype.add = function (value: unknown) {
      if (value instanceof WeakRef) {
        index = this as Set<WeakRef<Set<HTMLElement>>>;
      }
      return setAdd.call(this, value);
    };

    let observedDocElements = 0;
    let observedShadowRoots = 0;
    const origObserve = source.MutationObserver.prototype.observe;
    source.MutationObserver.prototype.observe = function (target: Node, options?: MutationObserverInit) {
      if (target.nodeType === 1 && (target as Element).tagName === "HTML") observedDocElements++;
      else if (target.nodeType === 11) observedShadowRoots++;
      return origObserve.call(this, target, options);
    };

    const live = source.document.createElement("div");
    const liveSibling = source.document.createElement("div");
    source.document.body.append(live, liveSibling);
    const releaseLive = api.trackDirection(live, true);
    const releaseSibling = api.trackDirection(liveSibling, true);
    const sizeAfterLive = index?.size;
    releaseSibling();

    const mountDiscardedBatch = async (): Promise<{
      documents: WeakRef<Document>[];
      sizeAfterMount: number | undefined;
      preGcFlipReads: number;
    }> => {
      const held: { doc: Document; host: HTMLElement }[] = [];
      const documents: WeakRef<Document>[] = [];
      for (let i = 0; i < 40; i++) {
        const doc = source.document.implementation.createHTMLDocument("");
        const outer = doc.createElement("div");
        const shadow = outer.attachShadow({ mode: "open" });
        const host = doc.createElement("div");
        shadow.append(host);
        doc.body.append(outer);
        api.trackDirection(host, true);
        held.push({ doc, host });
        documents.push(new WeakRef(doc));
      }
      const sizeAfterMount = index?.size;
      await settle();
      reads.length = 0;
      source.document.documentElement.dir = "rtl";
      await settle();
      const preGcFlipReads = reads.length;
      reads.length = 0;
      held.length = 0;
      return { documents, sizeAfterMount, preGcFlipReads };
    };

    try {
      const { documents, sizeAfterMount, preGcFlipReads } = await mountDiscardedBatch();
      expect(observedDocElements).toBe(documents.length + 1);
      expect(observedShadowRoots).toBe(documents.length);
      expect(preGcFlipReads).toBe(documents.length + 1);

      scrubStack();
      // Collect and prune until the documents are gone, not at a fixed moment:
      // under load a full GC can land after the last round, and sampling then
      // reads live documents. The poll is bounded so a real leak still fails.
      const aliveDocuments = () => documents.filter((document) => document.deref()).length;
      const deadline = performance.now() + 2000;
      while (aliveDocuments() > 0 && performance.now() < deadline) {
        scrubStack();
        await settle();
        Bun.gc(true);
      }

      const alive = aliveDocuments();
      expect(alive).toBe(0);
      expect(sizeAfterLive).toBe(1);
      expect(sizeAfterMount).toBe(documents.length + 1);
      expect(index?.size).toBe(documents.length + 1);
      expect([...index!].filter((entry) => !entry.deref())).toHaveLength(documents.length);

      reads.length = 0;
      source.document.documentElement.dir = "ltr";
      await settle();
      expect(marked(live)).toBe(false);
      expect(reads.map(({ direction }) => direction)).toEqual(["ltr"]);
      expect(reads[0]?.element === live).toBe(true);
      expect(index?.size).toBe(1);
      expect([...index!].filter((entry) => !entry.deref())).toHaveLength(0);

      let secondFlipDeadDerefs = 0;
      const origDeref = WeakRef.prototype.deref;
      WeakRef.prototype.deref = function <T extends WeakKey>(this: WeakRef<T>): T | undefined {
        const target = origDeref.call(this);
        if (!target) secondFlipDeadDerefs++;
        return target;
      };
      try {
        reads.length = 0;
        source.document.documentElement.dir = "rtl";
        await settle();
      } finally {
        WeakRef.prototype.deref = origDeref;
      }
      expect(secondFlipDeadDerefs).toBe(0);
      expect(marked(live)).toBe(true);
      expect(reads.map(({ direction }) => direction)).toEqual(["rtl"]);
      expect(reads[0]?.element === live).toBe(true);
    } finally {
      Set.prototype.add = setAdd;
      source.MutationObserver.prototype.observe = origObserve;
      releaseLive();
    }
  });
});

test("parsed 1,000 hosts defined before the parser under a stylesheet direction make zero connect-time computed reads and batch confirmation", async () => {
  await withPages(async ({ api, source, reads }) => {
    const { document } = source;
    const frames: FrameRequestCallback[] = [];
    let connecting = 0;
    let connectReads = 0;
    let batchReads = 0;
    let trackCalls = 0;
    const connectReadsByHost = new Map<Element, number>();
    const batchReadsByHost = new Map<Element, number>();
    const dirQueriesByHost = new Map<Element, number>();

    const matches = source.HTMLElement.prototype.matches;
    source.HTMLElement.prototype.matches = function (this: HTMLElement, selector: string): boolean {
      if (this.localName === "m-direction-probe" && selector.includes(":dir(")) {
        dirQueriesByHost.set(this, (dirQueriesByHost.get(this) ?? 0) + 1);
      }
      return matches.call(this, selector);
    };

    const baseGetComputedStyle = globalThis.getComputedStyle;
    globalThis.getComputedStyle = ((element: HTMLElement) => {
      if (element.localName === "m-direction-probe") {
        if (connecting > 0) {
          connectReads++;
          connectReadsByHost.set(element, (connectReadsByHost.get(element) ?? 0) + 1);
        } else {
          batchReads++;
          batchReadsByHost.set(element, (batchReadsByHost.get(element) ?? 0) + 1);
        }
      }
      return baseGetComputedStyle(element);
    }) as typeof getComputedStyle;

    class ParsedProbeHost extends source.HTMLElement {
      #stop?: () => void;

      connectedCallback(): void {
        trackCalls++;
        connecting++;
        try {
          this.#stop?.();
          this.#stop = api.trackDirection(this, true);
        } finally {
          connecting--;
        }
      }

      disconnectedCallback(): void {
        queueMicrotask(() => {
          if (!this.isConnected) this.#stop?.();
        });
      }
    }

    source.customElements.define("m-direction-probe", ParsedProbeHost);
    Object.defineProperty(document, "readyState", { configurable: true, value: "loading" });
    source.requestAnimationFrame = (callback) => frames.push(callback);

    try {
      reads.length = 0;
      document.open();
      document.write(
        '<!doctype html><meta charset="utf-8"><style>body { direction: rtl }</style><body>' +
          `<main id="bench">${'<m-direction-probe label="Name"></m-direction-probe>'.repeat(1000)}</main></body>`,
      );
      document.close();

      const hosts = Array.from(document.querySelectorAll<HTMLElement>("#bench > m-direction-probe"));
      const minConnectReadsPerHost = Math.min(...hosts.map((host) => connectReadsByHost.get(host) ?? 0));
      const maxConnectReadsPerHost = Math.max(0, ...hosts.map((host) => connectReadsByHost.get(host) ?? 0));
      const maxDirQueriesPerHost = Math.max(0, ...hosts.map((host) => dirQueriesByHost.get(host) ?? 0));

      expect(hosts).toHaveLength(1000);
      expect(trackCalls).toBe(1000);
      expect({ connectReads, minConnectReadsPerHost, maxConnectReadsPerHost }).toEqual({
        connectReads: 0,
        minConnectReadsPerHost: 0,
        maxConnectReadsPerHost: 0,
      });
      expect(maxDirQueriesPerHost).toBeLessThanOrEqual(1);
      expect(dirQueriesByHost.size).toBe(1000);
      expect(batchReads).toBe(0);
      expect(frames).toHaveLength(1);

      frames[0](0);

      const minBatchReadsPerHost = Math.min(...hosts.map((host) => batchReadsByHost.get(host) ?? 0));
      const maxBatchReadsPerHost = Math.max(...hosts.map((host) => batchReadsByHost.get(host) ?? 0));
      const corrected = document.querySelectorAll("#bench > .mtrl-rtl").length;

      expect(connectReads).toBe(0);
      expect({ batchReads, minBatchReadsPerHost, maxBatchReadsPerHost, corrected }).toEqual({
        batchReads: 1000,
        minBatchReadsPerHost: 1,
        maxBatchReadsPerHost: 1,
        corrected: 1000,
      });
    } finally {
      source.HTMLElement.prototype.matches = matches;
      globalThis.getComputedStyle = baseGetComputedStyle;
    }
  });
});
