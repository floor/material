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

class DocumentHold {
  private rootListeners = new WeakMap<EventTarget, Set<Registration>>();
  private count = 0;
  private pending?: Press;
  private downStarted = new WeakMap<PointerEvent, number | null>();
  private guard?: Guard;
  private timer?: number;
  private observer?: MutationObserver;
  private watching = false;
  private readonly view: Window & typeof globalThis;

  constructor(private readonly doc: Document, view: Window & typeof globalThis) {
    this.view = view;
    doc.addEventListener("pointerdown", this.newDown, true);
  }

  private watch(): void {
    if (this.watching) return;
    this.watching = true;
    const { doc, view } = this;
    doc.addEventListener("pointermove", this.move, true);
    doc.addEventListener("pointerup", this.up, true);
    doc.addEventListener("pointercancel", this.captureLost, true);
    doc.addEventListener("lostpointercapture", this.captureLost, true);
    doc.addEventListener("scroll", this.cancelPending, true);
    doc.addEventListener("visibilitychange", this.visibility);
    doc.addEventListener("keydown", this.keyboard, true);
    doc.addEventListener("contextmenu", this.context, true);
    doc.addEventListener("click", this.click, true);
    view.addEventListener("blur", this.abort);
    view.addEventListener("pagehide", this.abort);
  }

  register(root: HTMLElement | ShadowRoot, registration: Registration): () => void {
    let list = this.rootListeners.get(root);
    if (!list) {
      list = new Set();
      this.rootListeners.set(root, list);
      root.addEventListener("pointerdown", this.collect, true);
    }
    list.add(registration);
    this.count++;
    return () => {
      if (!list.delete(registration)) return;
      if (!list.size) {
        this.rootListeners.delete(root);
        root.removeEventListener("pointerdown", this.collect, true);
      }
      if (this.pending?.winner.registration === registration) this.cancelPending();
      this.count--;
      this.teardownIfIdle();
    };
  }

  suppresses(target: HTMLElement): boolean {
    const press = this.guard?.press ?? this.pending;
    return !!press && press.winner.registration.kind !== "tooltip" && press.targets.has(target);
  }

  private collect = (incoming: Event): void => {
    const down = incoming as PointerEvent;
    if (down.pointerType !== "touch" || !down.isPrimary || down.button !== 0 || !down.currentTarget ||
        this.downStarted.get(down) === null) return;

    const path = down.composedPath();
    const registrations = this.rootListeners.get(down.currentTarget);
    for (const registration of registrations ?? []) {
      const claim = registration.resolve(down, path);
      if (!claim) continue;
      if (this.downStarted.get(down) === null || !registrations?.has(registration)) {
        claim.cancel();
        continue;
      }
      this.offer(down, { registration, claim });
    }

    const press = this.pending;
    if (press?.down !== down) return;
    for (const entry of path) {
      const root = entry as ShadowRoot | undefined;
      if (root?.nodeType !== 11 || !shadowHost(root) || press.shadows.has(root)) continue;
      press.shadows.add(root);
      root.addEventListener("scroll", this.cancelPending, true);
    }
  };

  private offer(down: PointerEvent, candidate: Candidate): void {
    const press = this.pending;
    if (!press) {
      const pending = { down, winner: candidate, targets: new Set([candidate.claim.target]), shadows: new Set<ShadowRoot>() };
      this.pending = pending;
      this.watch();
      this.watchWinner(pending);
      const now = this.view.performance.now();
      const elapsed = now - (this.downStarted.get(down) ?? now);
      this.timer = this.view.setTimeout(() => this.commit(pending), Math.max(0, 500 - elapsed));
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
    this.watchWinner(press);
    previous.claim.cancel();
  }

  private watchWinner(press: Press): void {
    this.observer?.disconnect();
    press.restoreCallout?.();
    press.restoreCallout = undefined;
    const { claim, registration } = press.winner;
    this.observeValidity(claim);
    if (registration.kind === "tooltip") return;
    const { style } = claim.target;
    const property = "-webkit-touch-callout";
    const previous = style.getPropertyValue(property);
    const previousPriority = style.getPropertyPriority(property);
    style.setProperty(property, "none");
    press.restoreCallout = () => {
      if (style.getPropertyValue(property) === "none") style.setProperty(property, previous, previousPriority);
    };
  }

  private observeValidity(claim: HoldClaim): void {
    if (!this.view.MutationObserver) return;
    const observer = new this.view.MutationObserver(() => { if (!claim.valid()) this.cancelPending(); });
    this.observer = observer;
    const attributes = ["disabled", "aria-disabled", "inert", "hidden", "id", "data-id"];
    for (let node: Element | null = claim.target; node; node = parent(node)) {
      observer.observe(node, { childList: true, attributeFilter: attributes, subtree: node === claim.target });
      if (node.parentNode?.nodeType === 11) observer.observe(node.parentNode, { childList: true });
    }
  }

  private commit(press: Press): void {
    const winner = press.winner;
    if (this.pending !== press || !winner || !winner.claim.valid()) { if (this.pending === press) this.cancelPending(); return; }
    const { clientX, clientY } = press.down;
    this.pending = undefined;
    this.detachShadows(press);
    this.timer = undefined;
    if (winner.registration.kind !== "tooltip") this.guard = { press };
    winner.claim.commit({ clientX, clientY, originalEvent: press.down });
    this.unwatchIfIdle();
  }

  private cancelPending = (): void => {
    const press = this.pending;
    if (!press) return;
    this.pending = undefined;
    this.downStarted.set(press.down, null);
    this.detachShadows(press);
    this.clearTimer();
    press.restoreCallout?.();
    press.winner.claim.cancel();
    this.unwatchIfIdle();
  };
  private detachShadows(press: Press): void {
    for (const root of press.shadows) root.removeEventListener("scroll", this.cancelPending, true);
    this.observer?.disconnect();
    this.observer = undefined;
  }
  private clearTimer(): void {
    this.view.clearTimeout(this.timer);
    this.timer = undefined;
  }
  private clearGuard(): void {
    if (!this.guard) return;
    this.guard.press.restoreCallout?.();
    this.guard = undefined;
    this.clearTimer();
    this.unwatchIfIdle();
    this.teardownIfIdle();
  }
  private newDown = (down: PointerEvent): void => {
    const start = this.view.performance.now();
    this.cancelPending();
    this.clearGuard();
    this.downStarted.set(down, start);
  };
  private keyboard = (): void => { this.clearGuard(); };
  private abort = (): void => { this.cancelPending(); this.clearGuard(); };
  private visibility = (): void => { if (this.doc.hidden) this.abort(); };
  private move = (event: PointerEvent): void => {
    const down = this.pending?.down;
    if (down?.pointerId === event.pointerId && distance(event, down) > 8) this.cancelPending();
  };
  private up = (event: PointerEvent): void => {
    if (this.pending?.down.pointerId === event.pointerId) this.cancelPending();
    if (this.guard?.press.down.pointerId !== event.pointerId) return;
    this.guard.release = event;
    this.startGuardExpiry();
  };
  private captureLost = (event: PointerEvent): void => {
    if (this.pending?.down.pointerId === event.pointerId) this.cancelPending();
    if (this.guard?.press.down.pointerId === event.pointerId && !this.guard.release && this.timer === undefined) this.startGuardExpiry();
  };
  private startGuardExpiry(): void {
    this.clearTimer();
    this.timer = this.view.setTimeout(() => this.clearGuard(), 700);
  }
  private context = (event: MouseEvent): void => {
    const press = this.guard?.press ?? this.pending;
    if (!press?.winner || press.winner.registration.kind === "tooltip") return;
    const pointer = event as PointerEvent;
    if (pointer.pointerType && (pointer.pointerType !== "touch" || pointer.pointerId !== press.down.pointerId)) return;
    if (!inPath(press.winner.claim.target, event.composedPath()) || (!pointer.pointerType && distance(event, press.down) > 8)) return;
    event.preventDefault();
  };
  private click = (event: MouseEvent): void => {
    const guard = this.guard;
    if (!guard?.release || guard.clicked || event.detail <= 0) return;
    const pointer = event as PointerEvent;
    const sameTarget = inPath(guard.press.winner!.claim.target, event.composedPath()) || event.target === guard.release.target;
    const samePoint = distance(event, guard.release) <= 8;
    if (pointer.pointerType === "touch" ? pointer.pointerId !== guard.press.down.pointerId || (!sameTarget && !samePoint) : !sameTarget || !samePoint) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    guard.clicked = true;
  };

  private unwatchIfIdle(): void {
    if (this.pending || this.guard || !this.watching) return;
    this.watching = false;
    const { doc, view } = this;
    doc.removeEventListener("pointermove", this.move, true);
    doc.removeEventListener("pointerup", this.up, true);
    doc.removeEventListener("pointercancel", this.captureLost, true);
    doc.removeEventListener("lostpointercapture", this.captureLost, true);
    doc.removeEventListener("scroll", this.cancelPending, true);
    doc.removeEventListener("visibilitychange", this.visibility);
    doc.removeEventListener("keydown", this.keyboard, true);
    doc.removeEventListener("contextmenu", this.context, true);
    doc.removeEventListener("click", this.click, true);
    view.removeEventListener("blur", this.abort);
    view.removeEventListener("pagehide", this.abort);
  }

  private teardownIfIdle(): void {
    if (this.count || this.guard) return;
    this.cancelPending();
    const doc = this.doc;
    doc.removeEventListener("pointerdown", this.newDown, true);
    delete (doc as HoldDocument)[KEY];
  }
}

type HoldDocument = Document & { [KEY]?: DocumentHold };

/** Registers a claim source without installing any work on module import. */
export function registerHold(root: HTMLElement | ShadowRoot, options: Registration): () => void {
  const document = root.ownerDocument as HoldDocument;
  const view = document.defaultView;
  if (!view) return () => {};
  return (document[KEY] ??= new DocumentHold(document, view)).register(root, { ...options });
}

export function holdSuppressesTooltip(target: HTMLElement): boolean {
  return (target.ownerDocument as HoldDocument)[KEY]?.suppresses(target) ?? false;
}
