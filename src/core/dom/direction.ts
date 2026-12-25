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
// callback, and both are named where they live: up to sixteen liveness checks
// while factory roots that were created detached stay detached past their
// task (`waiting`; the rest of them are checked after the callback, off the
// change's own path), and, when content changes inside a `dir="auto"`
// element, a read of the element hosts under one. A factory root is marked on the
// element itself: past the task that creates it, nothing here keeps a
// component alive, destroyed or not.
import { isServerDocument } from "./server-document";
import { PREFIX } from "../config";
import { shadowHost } from "./shadow-host";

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
  /** Zero while queued, a positive direction marker during the write pass. */
  _v?: number;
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
 * so these are checked on the observer's callbacks until they connect. The
 * entries are weak: a component that is dropped without being mounted is
 * collected. A root that is mounted or destroyed in the task that creates it
 * never has one, and one that was mounted once never has one again.
 */
const waiting = new Set<WeakRef<Seen>>();

/**
 * How many waiting roots one callback checks. A pool of components kept
 * detached then costs a callback this much whatever its size: checked whole
 * on every callback, 1,000 of them cost one DOM change more than twice what
 * the scan this module replaced did.
 */
const WAITING_CHECKS = 16;

/** How many a step checks after the callback, between tasks. */
const WAITING_STEP = 256;

/** Where the pass over the waiting roots stands; none when the last one finished. */
let waitingPass: IterableIterator<WeakRef<Seen>> | undefined;

/**
 * A change came while a pass was under way. A root the pass had already
 * checked may have connected since, so that pass is followed by another:
 * every change is followed by a whole pass that started after it.
 */
let waitingAgain = false;

/** The chain of steps between tasks is running. */
let finishing = false;

/** Carries the pass on by up to `limit` roots: a connected one is read, a read or destroyed one dropped. */
const checkWaiting = (limit: number): void => {
  while (limit--) {
    if (!waitingPass) {
      if (!waitingAgain) return;
      waitingAgain = false;
      if (!waiting.size) return;
      waitingPass = waiting.values();
    }
    const next = waitingPass.next();
    if (next.done) {
      waitingPass = undefined;
      continue;
    }
    const element = next.value.deref();
    if (element?._m === 1 && element.isConnected) readFactory(element);
    if (element?._m !== 1) waiting.delete(next.value);
  }
};

/**
 * Finishes what the callbacks leave: a root that connected where no record
 * reports it must not wait for the application to change the document sixty
 * more times, or for ever on a page that has gone idle. The steps run between
 * tasks, one chain at a time, until no pass is under way and none is owed.
 *
 * A message channel carries them, not a timer: a test that counts its pending
 * timers, or holds them with a fake clock, must not find the library's among
 * them. The channel is closed when the chain ends, so nothing is left open.
 * Without one, the passes go on with the callbacks alone.
 */
const finishWaiting = (): void => {
  if (finishing || typeof MessageChannel !== "function") return;
  finishing = true;
  const { port1, port2 } = new MessageChannel();
  port1.onmessage = () => {
    checkWaiting(WAITING_STEP);
    if (waitingPass || waitingAgain) port2.postMessage(0);
    else {
      finishing = false;
      port1.close();
      port2.close();
    }
  };
  port2.postMessage(0);
};

/** The roots the running callback has to read: each once, wherever its records name it. */
const found = new Set<Seen>();

// Two parts only some pages use add themselves here on first use, so a bundle
// that has no element host, or no listener, carries neither.

/** Reads the element hosts a batch of records may have changed the direction of. */
let readHosts: ((records: MutationRecord[], flipped: boolean) => void) | undefined;

/** Tells a root’s listeners its location or resolved direction. */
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
  let root = element.getRootNode();
  for (let host = shadowHost(root); host; host = shadowHost(root)) {
    if (!observers.has(root) && !(host as Seen)._h) {
      observers.set(root, observer);
      observer.observe(root, WATCH);
    }
    root = host.getRootNode();
  }
};

let locations: WeakMap<Element, () => void> | undefined;

/** Let a factory consumer check its owner when the existing DOM walk finds it. */
export const onFactoryLocation = (element: Element, callback: () => void): (() => void) => {
  const listeners = locations ??= new WeakMap();
  listeners.set(element, callback);
  report = tell;
  return () => { listeners.delete(element); };
};

const readFactory = (element: Seen): void => {
  // Where it is followed comes first: a listener that moves the root while it
  // is told leaves a removal record behind, and that record's callback reads
  // the tree it landed in.
  watch(element);
  const nearest = element.closest("[dir]");
  const dir = nearest?.getAttribute("dir");
  element._m = 2;
  reflect(element, dir === "rtl", dir === "ltr" && !!nearest?.closest("[dir=rtl]"));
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
  if (waiting.size) {
    // A pass starts with this change, or the one under way is owed another.
    waitingAgain = true;
    checkWaiting(WAITING_CHECKS);
    // More than a callback checks: the rest follows after it.
    if (waitingPass || waitingAgain) finishWaiting();
  }
  settle(records[0].target.ownerDocument as Document);
  readHosts?.(records, flipped);
}

type Group = Set<Seen> & {
  owner: Document;
  ref?: WeakRef<Group>;
  pending?: Set<Seen>;
  frame?: boolean;
};

const hosts = /* @__PURE__ */ new WeakMap<Document, Group>();
const groups = /* @__PURE__ */ new Set<WeakRef<Group>>();

const groupFor = (owner: Document): Group => {
  const existing = hosts.get(owner);
  if (existing) return existing;
  const group: Group = Object.assign(new Set<Seen>(), { owner });
  groups.add(group.ref = new WeakRef(group));
  hosts.set(owner, group);
  return group;
};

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

const readHost = (element: Seen, rtl?: boolean): number => {
  if (rtl === undefined) {
    rtl = typeof getComputedStyle === "function" && getComputedStyle(element).direction === "rtl";
    let auto = false;
    for (let node: Element | null = element; node && !auto; node = shadowHost(node.getRootNode())) {
      auto = !!node.closest(AUTO);
    }
    underAuto(element, auto);
  }
  return rtl ? 2 : element.closest("[dir=rtl]") ? 3 : 1;
};

type DirectionRuleSheet = CSSStyleSheet;
type DirectionRuleCache = { count: number; rules: readonly string[] | null };

/**
 * Rules that declare the CSS `direction` property, in one stylesheet. `null`
 * when the rules cannot be read (for example a cross-origin sheet), which
 * makes every host in that tree fall back to the computed read. The cache is
 * keyed on the sheet's live rule count, so a rule inserted later is seen.
 */
const sheetDirectionRules = /* @__PURE__ */ new WeakMap<DirectionRuleSheet, DirectionRuleCache>();

const directionRulesInSheet = (sheet: DirectionRuleSheet): readonly string[] | null => {
  let list: CSSRuleList;
  try {
    list = sheet.cssRules;
  } catch {
    return null;
  }
  const cached = sheetDirectionRules.get(sheet);
  if (cached && cached.count === list.length) return cached.rules;
  const found: string[] = [];
  const visit = (rules: CSSRuleList): boolean => {
    for (let index = 0; index < rules.length; index++) {
      const rule = rules[index] as CSSRule & { selectorText?: string; style?: CSSStyleDeclaration; cssRules?: CSSRuleList };
      if (rule.style && rule.style.getPropertyValue("direction") !== "") {
        if (!rule.selectorText) return false;
        found.push(rule.selectorText);
      }
      if (rule.cssRules && !visit(rule.cssRules)) return false;
    }
    return true;
  };
  const rules: readonly string[] | null = visit(list) ? found : null;
  sheetDirectionRules.set(sheet, { count: list.length, rules });
  return rules;
};

const rootDirectionRules = (root: Document | ShadowRoot): readonly string[] | null => {
  const sheets = new Set<CSSStyleSheet>();
  for (const sheet of Array.from((root as Document).styleSheets ?? [])) sheets.add(sheet);
  for (const sheet of (root as ShadowRoot).adoptedStyleSheets ?? []) sheets.add(sheet);
  const rules: string[] = [];
  for (const sheet of sheets) {
    const found = directionRulesInSheet(sheet);
    if (found === null) return null;
    for (const selector of found) rules.push(selector);
  }
  return rules;
};

const ruleMatches = (node: Element, selector: string): boolean | undefined => {
  try {
    return typeof node.matches === "function" ? node.matches(selector) : undefined;
  } catch {
    return undefined;
  }
};

/**
 * The marker for a plain element host that needs no computed style read: its
 * flattened direction comes from the nearest `[dir]` attribute (default ltr)
 * and no stylesheet rule or inline style can change it. `undefined` asks for
 * the computed read: `dir="auto"`, inline styles, stylesheets that declare
 * `direction` or cannot be read, `:host` and `::slotted` direction rules.
 */
const markupDirection = (element: Seen): number | undefined => {
  let nearest: "ltr" | "rtl" | undefined;
  let rtlAbove = false;
  for (let node: Element | null = element; node;) {
    // SVG carries direction as a presentation attribute (also around foreignObject):
    // leave that subtree to the computed read.
    if (node.namespaceURI === "http://www.w3.org/2000/svg"
      || (typeof node.localName === "string" && node.localName.toLowerCase() === "foreignobject")) return undefined;
    const inline = (node as HTMLElement).style;
    if (inline && inline.direction) return undefined;
    const raw = typeof node.getAttribute === "function" ? node.getAttribute("dir") : null;
    if (raw !== null) {
      const value = raw.toLowerCase();
      if (value !== "ltr" && value !== "rtl") return undefined;
      if (nearest === undefined) nearest = value;
      if (value === "rtl") rtlAbove = true;
    }
    const root = node.getRootNode();
    const rules = root === element.ownerDocument
      ? rootDirectionRules(element.ownerDocument)
      : root.nodeType === 11 ? rootDirectionRules(root as ShadowRoot) : null;
    if (rules === null) return undefined;
    for (const selector of rules) {
      const matched = ruleMatches(node, selector);
      if (matched === undefined || matched) return undefined;
    }
    // A shadow root's own stylesheet can set the host's direction on :host.
    if (node.shadowRoot) {
      const ownRules = rootDirectionRules(node.shadowRoot);
      if (ownRules === null) return undefined;
      for (const selector of ownRules) if (selector.includes(":host")) return undefined;
    }
    // A slotted light element can be styled by its slot's shadow root.
    const slot: HTMLSlotElement | null = (node as HTMLElement).assignedSlot;
    if (slot) {
      const slotRoot = slot.getRootNode();
      if (slotRoot.nodeType === 11) {
        const slotRules = rootDirectionRules(slotRoot as ShadowRoot);
        if (slotRules === null) return undefined;
        for (const selector of slotRules) if (selector.includes("::slotted")) return undefined;
      }
    }
    if (slot) {
      const slotRoot = slot.getRootNode();
      node = slot.parentElement ?? (slotRoot.nodeType === 11 ? (slotRoot as ShadowRoot).host : null);
    } else if (node.parentElement) node = node.parentElement;
    else {
      const parentRoot = node.getRootNode();
      node = parentRoot.nodeType === 11 ? (parentRoot as ShadowRoot).host : null;
    }
  }
  return nearest === "rtl" ? 2 : nearest === "ltr" && rtlAbove ? 3 : 1;
};

const flush = (ref: WeakRef<Group>, frame: boolean): void => {
  const group = ref.deref();
  if (!group || group.frame !== frame || !group.pending) return;
  const { owner, pending } = group;
  group.pending = undefined;
  // A listener can re-follow a host while this pass writes. Any new work is
  // queued in the next collection, and the old marker is invalidated.
  for (const host of pending) {
    if (host._v === 0 && host.ownerDocument === owner) host._v = host.isConnected ? readHost(host) : undefined;
  }
  for (const host of pending) {
    const value = host._v;
    if (value && host.ownerDocument === owner) {
      host._v = undefined;
      if (host.isConnected) reflect(host, value === 2, value === 3);
    }
  }
};

const schedule = (group: Group): void => {
  const { owner } = group;
  const view = owner.defaultView;
  const frame = owner.readyState === "loading" && !owner.hidden && view?.requestAnimationFrame;
  if (group.pending) {
    if (!group.frame || frame) return;
  } else group.pending = new Set();
  group.frame = !!frame;
  const run = flush.bind(null, group.ref!, !!frame);
  if (frame) frame.call(view, run);
  else queueMicrotask(run);
};

const readChangedHosts = (records: MutationRecord[], flipped: boolean): void => {
  if (!flipped && !(autoHosts && records.some(record => (record.target as Element).closest?.(AUTO)))) return;
  for (const ref of groups) {
    const group = ref.deref();
    if (!group) {
      groups.delete(ref);
      continue;
    }
    for (const host of group) {
      if (!host.isConnected || (!flipped && !host._a)) continue;
      const owner = host.ownerDocument;
      const current: Group = owner === group.owner ? group : groupFor(owner);
      if (!current.pending || current.frame && current !== group) schedule(current);
      host._v = 0;
      current.pending!.add(host);
    }
    if (group.frame && group.pending) schedule(group);
  }
};

/** Follows an element host and returns a function that stops following it. */
export function trackDirection(element: Seen, semantic: true): () => void;
export function trackDirection(element: Seen): () => void;
export function trackDirection(element: Seen, semantic?: true): () => void {
  element._h = true;
  if (typeof MutationObserver !== "function" || !element.isConnected) return noop;
  const owner = element.ownerDocument;
  let group: Group | undefined = groupFor(owner);
  group.add(element);
  readHosts = readChangedHosts;
  watch(element);

  let rtl: boolean | undefined;
  if (semantic === true && owner.readyState) {
    try { rtl = element.matches(":dir(rtl)"); }
    catch { /* Older engines keep the synchronous computed read. */ }
  }
  // On plain markup the attribute answer is final: write it without a
  // computed style read. Positive markers let flush write the classes and
  // report listeners without re-reading the style.
  const markup = rtl === undefined ? undefined : markupDirection(element);
  const value = markup ?? readHost(element, rtl);
  if (rtl === undefined) reflect(element, value === 2, value === 3);
  else {
    element.classList.toggle(PREFIX + "-rtl", value === 2);
    element.classList.toggle(PREFIX + "-ltr", value === 3);
    if (!group.pending || group.frame && (owner.hidden || owner.readyState !== "loading")) schedule(group);
    element._v = markup ?? 0;
    group.pending!.add(element);
  }

  return () => {
    if (!group) return;
    group.delete(element);
    group.pending?.delete(element);
    group = undefined;
    element._v = undefined;
    underAuto(element, false);
  };
}

/**
 * Follows a factory root by the nearest `[dir]` attribute, with no style read:
 * its markup is light DOM, where the attribute fallback applies. A connected
 * root is read now; one created detached is read by the mutation that inserts
 * it, and any root again when it is moved or a `dir` attribute above it
 * changes. The function returned stops following it: a destroyed component's
 * element is never read again.
 */
export const trackFactoryDirection = (element: Seen): (() => void) => {
  if (typeof MutationObserver !== "function" || isServerDocument(element.ownerDocument)) return noop;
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

// Report a listener’s exception without interrupting the remaining listeners
// or roots. Older documents without reportError report it from a microtask.
const callListener = (callback: (rtl: boolean) => void, rtl: boolean): void => {
  try {
    callback(rtl);
  } catch (error) {
    if (typeof reportError === "function") reportError(error);
    else queueMicrotask(() => { throw error; });
  }
};

const tell = (element: Seen, rtl: boolean): void => {
  const location = locations?.get(element);
  if (location) callListener(location, rtl);
  if (!element._c || rtl === element._r) return;
  element._r = rtl;
  element._c.forEach((callback) => callListener(callback, rtl));
  // A listener may have mounted a waiting root where no record reports it.
  // The pass starts even when the callback that delivered is not the
  // observer's own (the settle microtask, a host read), so the root is not
  // left for the next document change.
  if (waiting.size) {
    waitingAgain = true;
    finishWaiting();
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
