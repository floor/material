// src/core/dom/direction.ts
//
// The direction a component reads is the one it inherits: `direction` is
// inherited, so the browser's computed value for the element is the nearest
// `[dir]` ancestor's direction (or a stylesheet's), through the flattened
// tree. An attribute selector cannot express "nearest": `[dir='rtl'] &`
// matches any right-to-left ancestor, so markup in a `dir="ltr"` subtree of an
// RTL page still mirrors by the page root. Every root the library manages
// carries the direction it resolved as a class, so a sheet can match the
// nearest boundary; the attribute fallback for markup the runtime does not
// manage is cut at a nearer `dir="ltr"`:
//
// - `mtrl-rtl` on the root when the nearest direction is right-to-left; the
//   part rules match it with `:where(.mtrl-rtl) &` in the light DOM and
//   `:where(:host(.mtrl-rtl)) &` inside the root's own shadow tree.
// - `mtrl-ltr` on a left-to-right root while an RTL `dir` attribute is an
//   ancestor: only the attribute fallback can be wrong without it, so an
//   ordinary left-to-right host keeps its class attribute as authored, and
//   the fallback's `:not(:where(.mtrl-ltr, .mtrl-ltr *))` guard cuts it inside
//   the nearer subtree.
//
// A factory's markup is light DOM, where the attribute fallback already
// reaches, so its roots resolve from the nearest `[dir]` attribute with no
// style read (a plain field must not pay one). An element host's parts are in
// its shadow tree, where no attribute selector crosses, so the host reads its
// computed direction: the same nearest boundary, including a stylesheet's.
//
// What a DOM change costs is sized by the change, not by the mounted
// components: an inserted or moved subtree is walked for the roots in it, a
// `dir` change for the roots under the element that carries it, and a change
// anywhere else reads no direction at all. Two things are still paid on a
// callback, and both are named where they live: while factory roots that were
// created detached stay detached past their task (`waiting`), one message that
// has them checked after the callback, off the change's own path; and, when
// content changes inside a `dir="auto"` element, a read of the element hosts
// under one. A factory root is marked on the element itself: past the task
// that creates it, nothing here keeps a component alive, destroyed or not.
import { PREFIX } from "../config";

/** A followed root. Its marks live on the element, so they are as weak as it is. */
type Seen = HTMLElement & {
  /**
   * A followed factory root: 1 until it is first read while connected, 2 from
   * then on, 0 once its component is destroyed.
   */
  _m?: number;
  /** Its entry in `waiting`, while it has one. */
  _p?: WeakRef<Seen>;
  /** An element host: its own shadow root is the library's, and is not watched. */
  _h?: boolean;
  /** An element host under a `dir="auto"` ancestor, whose content resolves its direction. */
  _a?: boolean;
  /** Where someone listens: the direction last reported, and who asked. */
  _r?: boolean;
  _c?: Set<(rtl: boolean) => void>;
};

/**
 * A document's one direction observer, under the document and under each
 * shadow root it watches; and, per document, the factory roots created
 * detached in the running task. Both are keyed weakly, so they last no longer
 * than the document does. Neither is a property of the document: a document
 * answers for the names of its forms, images and embeds ahead of anything a
 * script stored on it, so a page could take any property name (a form named
 * `_f` made every detached creation throw in 3.16.12).
 */
const observers = new WeakMap<Node, MutationObserver>();
const created = new WeakMap<Document, Seen[]>();

const WATCH: MutationObserverInit = {
  attributes: true,
  attributeFilter: ["dir"],
  childList: true,
  subtree: true,
};

const noop = (): void => {};

/**
 * Factory roots that stayed detached past the task that created them. No
 * record reports an insertion into a shadow tree the observer does not watch,
 * so these are checked after the observer's callbacks until they connect. The
 * entries are weak: a component that is dropped without being mounted is
 * collected. A root that is mounted or destroyed in the task that creates it
 * never has one, and one that was mounted once never has one again.
 */
const waiting = new Set<WeakRef<Seen>>();

/** When the pass that is on its way was posted, by the clock; 0 when none is. */
let posted = 0;

/**
 * How long a posted pass may take to come, in milliseconds, before a callback
 * does it itself. A message normally arrives within the turn; one this late
 * was lost, or is held up behind long tasks.
 */
const LATE = 200;

/**
 * Checks the waiting roots: a connected one is read, a read or destroyed one
 * dropped. A listener told of a root's direction may mount another root the
 * pass has already checked, in a tree no record comes from: the pass goes
 * round again until it reads nothing, so that root does not wait for a change
 * from outside.
 */
const checkWaiting = (): void => {
  posted = 0;
  for (let read = true; read; ) {
    read = false;
    waiting.forEach((entry) => {
      const element = entry.deref();
      if (element?._m === 1 && element.isConnected) {
        readFactory(element);
        read = true;
      }
      if (element?._m !== 1) waiting.delete(entry);
    });
  }
};

/**
 * Has the waiting roots checked after a callback, between tasks: a root that
 * connected where no record reports it must not wait for the application to
 * change the document again, or for ever on a page that has gone idle. One
 * pass follows a burst of changes, whatever their number, so a pool of
 * components kept detached costs a callback one message and no check; a
 * change that comes after the pass starts the next. A root that connects
 * before the pass runs is read by it.
 *
 * A message channel carries the pass, not a timer: a test that counts its
 * pending timers, or holds them with a fake clock, must not find the
 * library's among them. It is closed when the pass runs, so nothing is left
 * open. Without one, the callback checks the roots itself; and so does a
 * callback that finds the posted pass late, so one lost message cannot hold
 * back every pass after it. A message that still comes after that finds
 * nothing to read.
 */
const finishWaiting = (): void => {
  const now = Date.now();
  if (posted && now - posted < LATE) return;
  if (posted || typeof MessageChannel !== "function") return checkWaiting();
  posted = now;
  const { port1, port2 } = new MessageChannel();
  port1.onmessage = () => {
    port1.close();
    checkWaiting();
  };
  port2.postMessage(0);
};

/** The roots the running callback has to read: each once, wherever its records name it. */
const found = new Set<Seen>();

// Two parts only some pages use add themselves here on first use, so a bundle
// that has no element host, or no listener, carries neither.

/** Reads the element hosts a batch of records may have changed the direction of. */
let readHosts: ((records: MutationRecord[], flipped: boolean) => void) | undefined;

/** Tells a root's listeners the direction it resolved. */
let report: ((element: Seen, rtl: boolean) => void) | undefined;

const reflect = (element: Seen, rtl: boolean, ltr: boolean): void => {
  element.classList.toggle(PREFIX + "-rtl", rtl);
  element.classList.toggle(PREFIX + "-ltr", ltr);
  report?.(element, rtl);
};

/**
 * Watches the element's document and, for a root inside shadow trees, every
 * shadow root above it. An element host's own shadow root is left alone:
 * nothing in the library's own tree moves or changes direction.
 */
const watch = (element: Seen): void => {
  const owner = element.ownerDocument;
  let observer = observers.get(owner);
  if (!observer) {
    observers.set(owner, (observer = new MutationObserver(onRecords)));
    observer.observe(owner.documentElement, WATCH);
  }
  let root = element.getRootNode() as ShadowRoot;
  for (; root.host; root = root.host.getRootNode() as ShadowRoot) {
    if (!observers.has(root) && !(root.host as Seen)._h) {
      observers.set(root, observer);
      observer.observe(root, WATCH);
    }
  }
};

const readFactory = (element: Seen): void => {
  const nearest = element.closest("[dir]");
  const dir = nearest?.getAttribute("dir");
  element._m = 2;
  reflect(element, dir === "rtl", dir === "ltr" && !!nearest?.closest("[dir=rtl]"));
  // Where it was read is where it is followed: a root may have reached a
  // shadow tree no record came from.
  watch(element);
};

/**
 * Sorts out the roots a task created detached, in a microtask at its end. A
 * component created and mounted, or created and destroyed, in one task
 * allocates nothing for it. Where scheduling is inert (a server render, a
 * test's fake clock) the microtask never comes: the list then goes with its
 * document, or is emptied by the observer's next callback.
 */
const settle = (owner: Document): void => {
  const fresh = created.get(owner);
  created.delete(owner);
  fresh?.forEach((element) => {
    // Read already (the observer's callback came first), or destroyed.
    if (element._m !== 1) return;
    if (!element.isConnected) waiting.add((element._p = new WeakRef(element)));
    // Connected where the observer watches, a record is on its way and its
    // callback reads the root; anywhere else nothing would.
    else if (!observers.has(element.getRootNode())) readFactory(element);
  });
};

/**
 * Finds the followed factory roots of a connected subtree, the node itself
 * included. A tree walker, not a live collection: a collection that is still
 * alive slows every later change to the tree it covers.
 */
const sweep = (node: Node): void => {
  if (node.nodeType !== 1 || !node.isConnected) return;
  if ((node as Seen)._m) found.add(node as Seen);
  if (!(node as Element).firstElementChild) return;
  const walker = (node.ownerDocument as Document).createTreeWalker(node, 1);
  for (let current = walker.nextNode(); current; current = walker.nextNode()) {
    if ((current as Seen)._m) found.add(current as Seen);
  }
};

function onRecords(records: MutationRecord[]): void {
  let flipped = false;
  for (const record of records) {
    if (record.type === "attributes") {
      flipped = true;
      sweep(record.target);
    } else {
      // Indexed loops: a callback per node costs more than the walk it starts.
      const added = record.addedNodes;
      for (let index = 0; index < added.length; index++) sweep(added[index]);
      // A node that was only removed is not connected. One that is was moved,
      // and a move into a tree this observer does not watch yet is reported
      // as this removal only.
      const removed = record.removedNodes;
      for (let index = 0; index < removed.length; index++) sweep(removed[index]);
    }
  }
  // Read after the walks: a listener may change the tree it is told about.
  found.forEach((element) => element._m && readFactory(element));
  found.clear();
  if (waiting.size) finishWaiting();
  settle(records[0].target.ownerDocument as Document);
  readHosts?.(records, flipped);
}

/**
 * The connected element hosts, read again when a `dir` attribute changes: a
 * host's direction is inherited through every shadow boundary, where no walk
 * from the changed element reaches. A host leaves when it is torn down.
 */
const hosts = new Set<Seen>();

const AUTO = "[dir=auto i]";

/**
 * How many followed hosts stand under a `dir="auto"` ancestor. There the
 * direction is resolved from the content, with no attribute changing: while
 * this is zero, a change of content reads no host.
 */
let autoHosts = 0;

const underAuto = (element: Seen, auto: boolean): void => {
  if (auto !== !!element._a) {
    element._a = auto;
    autoHosts += auto ? 1 : -1;
  }
};

const readHost = (element: Seen): void => {
  const rtl = typeof getComputedStyle === "function" && getComputedStyle(element).direction === "rtl";
  reflect(element, rtl, !rtl && !!element.closest("[dir=rtl]"));
  // The direction is inherited through shadow hosts, so the ancestor may be
  // above any of them.
  let auto = false;
  for (let node: Element | undefined = element; node && !auto; node = (node.getRootNode() as ShadowRoot).host) {
    auto = !!node.closest(AUTO);
  }
  underAuto(element, auto);
};

/**
 * After a `dir` attribute changed, every host. After content changed inside a
 * `dir="auto"` element (the text that decides its direction was replaced), the
 * hosts that stand under one.
 */
const readChangedHosts = (records: MutationRecord[], flipped: boolean): void => {
  if (flipped) hosts.forEach(readHost);
  else if (autoHosts && records.some((record) => (record.target as Element).closest?.(AUTO))) {
    hosts.forEach((host) => host._a && readHost(host));
  }
};

/**
 * Follows an element host. A connected host is read now, again after a `dir`
 * attribute changes (a page switching direction at runtime), and, under a
 * `dir="auto"` ancestor, after the content that resolves it changes.
 * The host calls this when it is built and each time it is connected, which
 * is how a move is read; the function returned stops following it.
 */
export const trackDirection = (element: Seen): (() => void) => {
  element._h = true;
  if (typeof MutationObserver !== "function" || !element.isConnected) return noop;
  readHosts = readChangedHosts;
  readHost(element);
  hosts.add(element);
  watch(element);
  return () => {
    hosts.delete(element);
    underAuto(element, false);
  };
};

/**
 * Follows a factory root by the nearest `[dir]` attribute, with no style read:
 * its markup is light DOM, where the attribute fallback applies. A connected
 * root is read now; one created detached is read by the mutation that inserts
 * it, and any root again when it is moved or a `dir` attribute above it
 * changes. The function returned stops following it: a destroyed component's
 * element is never read again.
 */
export const trackFactoryDirection = (element: Seen): (() => void) => {
  if (typeof MutationObserver !== "function") return noop;
  element._m = 1;
  if (element.isConnected) readFactory(element);
  else {
    watch(element);
    const owner = element.ownerDocument;
    let fresh = created.get(owner);
    if (!fresh) {
      created.set(owner, (fresh = []));
      queueMicrotask(() => settle(owner));
    }
    fresh.push(element);
  }
  return () => {
    element._m = 0;
    waiting.delete(element._p as WeakRef<Seen>);
  };
};

const tell = (element: Seen, rtl: boolean): void => {
  if (element._c && rtl !== element._r) {
    element._r = rtl;
    element._c.forEach((callback) => callback(rtl));
  }
};

/**
 * Calls back when the direction a followed root resolves changes, with whether
 * it is now right-to-left. A root that has not been read yet counts as
 * left-to-right. The function returned removes the callback.
 */
export const onDirectionChange = (element: Seen, callback: (rtl: boolean) => void): (() => void) => {
  report = tell;
  if (!element._c) element._r = element.classList.contains(PREFIX + "-rtl");
  const callbacks = element._c || (element._c = new Set());
  callbacks.add(callback);
  return () => callbacks.delete(callback);
};
