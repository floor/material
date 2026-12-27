import { PREFIX } from "../config";
import { shadowHost } from "./shadow-host";

export type HoldPoint = { clientX: number; clientY: number; originalEvent: PointerEvent };
export type HoldClaim = { target: HTMLElement; valid(): boolean; commit(point: HoldPoint): void; cancel(): void };
type HoldPath = readonly (EventTarget | undefined)[];
type Registration = {
  kind: "selection" | "menu" | "tooltip";
  resolve(event: PointerEvent, path: HoldPath): HoldClaim | null;
};
type Candidate = { registration: Registration; claim: HoldClaim };
type Press = {
  down: PointerEvent;
  targets: Set<HTMLElement>;
  shadows: Set<ShadowRoot>;
  winner: Candidate;
  restoreCallout?: () => void;
};
type Guard = { press: Press; release?: PointerEvent; clicked?: boolean };
const KEY = Symbol.for("mtrl.hold.v1");
const priority = { selection: 2, menu: 1, tooltip: 0 };
const distance = (a: MouseEvent, b: MouseEvent): number => Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
const asElement = (value: EventTarget | undefined): HTMLElement | undefined =>
  (value as Element | undefined)?.nodeType === 1 ? value as HTMLElement : undefined;
const parent = (node: Element): Element | null => node.assignedSlot ?? node.parentElement ?? shadowHost(node.getRootNode());
const inPath = (target: HTMLElement, path: HoldPath): boolean => {
  if (path.includes(target)) return true;
  const root = target.getRootNode() as ShadowRoot;
  const host = shadowHost(root);
  return root.mode === "closed" && host !== null && path.includes(host);
};
const depth = (node: Element): number => {
  let count = 0;
  for (let cursor: Element | null = node; cursor; cursor = parent(cursor)) count++;
  return count;
};

const isListRow = (node: Element): boolean =>
  node.classList.contains(`${PREFIX}-list__item`) || node.getAttribute("role") === "listitem";

export const holdSurface = (target: HTMLElement): Element => {
  if (target.classList.contains(`${PREFIX}-list__action`)) {
    for (let node = parent(target); node; node = parent(node)) {
      if (isListRow(node)) return node;
    }
  }
  return target;
};

export function holdContains(root: HTMLElement, target: Element): boolean {
  for (let node: Element | null = target; node; node = parent(node)) {
    if (node === root) return true;
  }
  return false;
}

/** A child control owns its own press. A list row's primary action belongs to the row. */
export function isHoldSurface(root: HTMLElement, path: HoldPath): boolean {
  for (const entry of path) {
    const node = asElement(entry);
    if (!node) continue;
    if (!node.isConnected || node.isContentEditable || node.matches(`a[href],input,textarea,select,[contenteditable]:not([contenteditable=false]),[disabled],[aria-disabled="true"],[inert],[hidden],[role="link"],[role="separator"],.${PREFIX}-list__subheader`)) return false;
    if (node === root) return true;
    if (holdSurface(node) === root) continue;
    if (node.matches('button,summary,[role="button"],[role="checkbox"],[role="radio"],[role="switch"],[role="list"],[tabindex]')) return false;
  }
  return false;
}

type DocumentHold = {
  register(root: HTMLElement | ShadowRoot, registration: Registration): () => void;
  suppresses(target: HTMLElement): boolean;
};

function createDocumentHold(doc: Document, view: Window & typeof globalThis): DocumentHold {
  const rootListeners = new WeakMap<EventTarget, Set<Registration>>();
  const downStarted = new WeakMap<PointerEvent, number | null>();
  let count = 0;
  let pending: Press | undefined;
  let guard: Guard | undefined;
  let timer: number | undefined;
  let observer: MutationObserver | undefined;
  let watching = false;

  const clearTimer = (): void => {
    view.clearTimeout(timer);
    timer = undefined;
  };

  const detachShadows = (press: Press): void => {
    for (const root of press.shadows) root.removeEventListener("scroll", cancelPending, true);
    observer?.disconnect();
    observer = undefined;
  };

  const setWatching = (on: boolean): void => {
    watching = on;
    const method = on ? "addEventListener" : "removeEventListener";
    for (const [target, type, fn, capture] of listeners) target[method](type, fn, capture);
  };

  const unwatchIfIdle = (): void => {
    if (!pending && !guard && watching) setWatching(false);
  };

  const teardownIfIdle = (): void => {
    if (count || guard) return;
    cancelPending();
    doc.removeEventListener("pointerdown", newDown, true);
    delete (doc as HoldDocument)[KEY];
  };

  const cancelPending = (): void => {
    const press = pending;
    if (!press) return;
    pending = undefined;
    downStarted.set(press.down, null);
    detachShadows(press);
    clearTimer();
    press.restoreCallout?.();
    press.winner.claim.cancel();
    unwatchIfIdle();
  };

  const clearGuard = (): void => {
    if (!guard) return;
    guard.press.restoreCallout?.();
    guard = undefined;
    clearTimer();
    unwatchIfIdle();
    teardownIfIdle();
  };

  const startGuardExpiry = (): void => {
    clearTimer();
    timer = view.setTimeout(clearGuard, 700);
  };

  const newDown = (down: PointerEvent): void => {
    const start = view.performance.now();
    cancelPending();
    clearGuard();
    downStarted.set(down, start);
  };

  const keyboard = (): void => { clearGuard(); };
  const abort = (): void => { cancelPending(); clearGuard(); };
  const visibility = (): void => { if (doc.hidden) abort(); };

  const move = (event: PointerEvent): void => {
    const down = pending?.down;
    if (down?.pointerId === event.pointerId && distance(event, down) > 8) cancelPending();
  };

  const up = (event: PointerEvent): void => {
    if (pending?.down.pointerId === event.pointerId) cancelPending();
    if (guard?.press.down.pointerId !== event.pointerId) return;
    guard.release = event;
    startGuardExpiry();
  };

  const captureLost = (event: PointerEvent): void => {
    if (pending?.down.pointerId === event.pointerId) cancelPending();
    if (guard?.press.down.pointerId === event.pointerId && !guard.release && timer === undefined) startGuardExpiry();
  };

  const context = (event: MouseEvent): void => {
    const press = guard?.press ?? pending;
    if (!press?.winner || press.winner.registration.kind === "tooltip") return;
    const pointer = event as PointerEvent;
    if (pointer.pointerType && (pointer.pointerType !== "touch" || pointer.pointerId !== press.down.pointerId)) return;
    if (!inPath(press.winner.claim.target, event.composedPath()) || (!pointer.pointerType && distance(event, press.down) > 8)) return;
    event.preventDefault();
  };

  const click = (event: MouseEvent): void => {
    if (!guard?.release || guard.clicked || event.detail <= 0) return;
    const pointer = event as PointerEvent;
    const sameTarget = inPath(guard.press.winner!.claim.target, event.composedPath()) || event.target === guard.release.target;
    const samePoint = distance(event, guard.release) <= 8;
    if (pointer.pointerType === "touch" ? pointer.pointerId !== guard.press.down.pointerId || (!sameTarget && !samePoint) : !sameTarget || !samePoint) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    guard.clicked = true;
  };

  const listeners: readonly [EventTarget, string, EventListener, boolean?][] = [
    [doc, "pointermove", move as EventListener, true],
    [doc, "pointerup", up as EventListener, true],
    [doc, "pointercancel", captureLost as EventListener, true],
    [doc, "lostpointercapture", captureLost as EventListener, true],
    [doc, "scroll", cancelPending, true],
    [doc, "visibilitychange", visibility],
    [doc, "keydown", keyboard, true],
    [doc, "contextmenu", context as EventListener, true],
    [doc, "click", click as EventListener, true],
    [view, "blur", abort],
    [view, "pagehide", abort],
  ];

  const observeValidity = (claim: HoldClaim): void => {
    if (!view.MutationObserver) return;
    observer = new view.MutationObserver(() => { if (!claim.valid()) cancelPending(); });
    const attributes = ["disabled", "aria-disabled", "inert", "hidden", "id", "data-id"];
    for (let node: Element | null = claim.target; node; node = parent(node)) {
      observer.observe(node, { childList: true, attributeFilter: attributes, subtree: node === claim.target });
      if (node.parentNode?.nodeType === 11) observer.observe(node.parentNode, { childList: true });
    }
  };

  const watchWinner = (press: Press): void => {
    observer?.disconnect();
    press.restoreCallout?.();
    press.restoreCallout = undefined;
    const { claim, registration } = press.winner;
    observeValidity(claim);
    if (registration.kind === "tooltip") return;
    const { style } = claim.target;
    const property = "-webkit-touch-callout";
    const previous = style.getPropertyValue(property);
    const previousPriority = style.getPropertyPriority(property);
    style.setProperty(property, "none");
    press.restoreCallout = () => {
      if (style.getPropertyValue(property) === "none") style.setProperty(property, previous, previousPriority);
    };
  };

  const commit = (press: Press): void => {
    const winner = press.winner;
    if (pending !== press || !winner || !winner.claim.valid()) { if (pending === press) cancelPending(); return; }
    const { clientX, clientY } = press.down;
    pending = undefined;
    detachShadows(press);
    timer = undefined;
    if (winner.registration.kind !== "tooltip") guard = { press };
    winner.claim.commit({ clientX, clientY, originalEvent: press.down });
    unwatchIfIdle();
  };

  const offer = (down: PointerEvent, candidate: Candidate): void => {
    const press = pending;
    if (!press) {
      const next: Press = { down, winner: candidate, targets: new Set([candidate.claim.target]), shadows: new Set() };
      pending = next;
      if (!watching) setWatching(true);
      watchWinner(next);
      const now = view.performance.now();
      const elapsed = now - (downStarted.get(down) ?? now);
      timer = view.setTimeout(() => commit(next), Math.max(0, 500 - elapsed));
      return;
    }

    // Native dispatch may run microtasks between listeners. Only the timer
    // commits the winner, after every capture listener has offered its claim.
    press.targets.add(candidate.claim.target);
    const previous = press.winner;
    const depthDifference = depth(holdSurface(candidate.claim.target)) - depth(holdSurface(previous.claim.target));
    if ((depthDifference || priority[candidate.registration.kind] - priority[previous.registration.kind]) <= 0) {
      candidate.claim.cancel();
      return;
    }
    press.winner = candidate;
    watchWinner(press);
    previous.claim.cancel();
  };

  const collect = (incoming: Event): void => {
    const down = incoming as PointerEvent;
    if (down.pointerType !== "touch" || !down.isPrimary || down.button !== 0 || !down.currentTarget ||
        downStarted.get(down) === null) return;

    const path = down.composedPath();
    const registrations = rootListeners.get(down.currentTarget);
    for (const registration of registrations ?? []) {
      const claim = registration.resolve(down, path);
      if (!claim) continue;
      if (downStarted.get(down) === null || !registrations?.has(registration)) {
        claim.cancel();
        continue;
      }
      offer(down, { registration, claim });
    }

    const press = pending;
    if (press?.down !== down) return;
    for (const entry of path) {
      const root = entry as ShadowRoot | undefined;
      if (root?.nodeType !== 11 || !shadowHost(root) || press.shadows.has(root)) continue;
      press.shadows.add(root);
      root.addEventListener("scroll", cancelPending, true);
    }
  };

  doc.addEventListener("pointerdown", newDown, true);

  return {
    register(root, registration) {
      let list = rootListeners.get(root);
      if (!list) {
        list = new Set();
        rootListeners.set(root, list);
        root.addEventListener("pointerdown", collect, true);
      }
      list.add(registration);
      count++;
      return () => {
        if (!list.delete(registration)) return;
        if (!list.size) {
          rootListeners.delete(root);
          root.removeEventListener("pointerdown", collect, true);
        }
        if (pending?.winner.registration === registration) cancelPending();
        count--;
        teardownIfIdle();
      };
    },
    suppresses(target) {
      const press = guard?.press ?? pending;
      return !!press && press.winner.registration.kind !== "tooltip" && press.targets.has(target);
    },
  };
}

type HoldDocument = Document & { [KEY]?: DocumentHold };

/** Registers a claim source without installing any work on module import. */
export function registerHold(root: HTMLElement | ShadowRoot, options: Registration): () => void {
  const document = root.ownerDocument as HoldDocument;
  const view = document.defaultView;
  if (!view) return () => {};
  return (document[KEY] ??= createDocumentHold(document, view)).register(root, { ...options });
}

export function holdSuppressesTooltip(target: HTMLElement): boolean {
  return (target.ownerDocument as HoldDocument)[KEY]?.suppresses(target) ?? false;
}
