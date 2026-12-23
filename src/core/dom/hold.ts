import { PREFIX } from "../config";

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
  deadline: number;
  candidates: Candidate[];
  shadows: Set<ShadowRoot>;
  winner?: Candidate;
  restoreCallout?: () => void;
};
type Guard = { press: Press; release?: PointerEvent; clicked?: boolean };
const KEY = Symbol.for("mtrl.hold.v1");
const priority = { selection: 2, menu: 1, tooltip: 0 };
const distance = (a: MouseEvent, b: MouseEvent): number => Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
const asElement = (value: EventTarget | undefined): HTMLElement | undefined =>
  (value as Element | undefined)?.nodeType === 1 ? value as HTMLElement : undefined;
const parent = (node: Element): Element | null => node.assignedSlot ?? node.parentElement ?? (node.getRootNode() as ShadowRoot).host ?? null;
const inPath = (target: HTMLElement, path: HoldPath): boolean => {
  if (path.includes(target)) return true;
  const root = target.getRootNode() as ShadowRoot;
  return root.mode === "closed" && path.includes(root.host);
};
const depth = (node: Element): number => {
  let count = 0;
  for (let cursor: Element | null = node; cursor; cursor = parent(cursor)) count++;
  return count;
};

/** A child control owns its own press. A list row's primary action belongs to the row. */
export function isHoldSurface(root: HTMLElement, path: HoldPath): boolean {
  const row = root.classList.contains(`${PREFIX}-list__item`) || root.getAttribute("role") === "listitem";
  for (const entry of path) {
    const node = asElement(entry);
    if (!node) continue;
    if (node.isContentEditable || node.matches(`a[href],input,textarea,select,[contenteditable]:not([contenteditable=false]),[disabled],[aria-disabled="true"],[inert],[role="link"],[role="separator"],.${PREFIX}-list__subheader`)) return false;
    if (node === root) return true;
    if (row && node.classList.contains(`${PREFIX}-list__action`)) continue;
    if (node.matches('button,summary,[role="button"],[role="checkbox"],[role="radio"],[role="switch"],[role="list"],[tabindex]')) return false;
  }
  return false;
}

class DocumentHold {
  private rootListeners = new WeakMap<EventTarget, Set<Registration>>();
  private count = 0;
  private pending?: Press;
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
      if (this.pending?.winner?.registration === registration) this.cancelPending();
      else if (this.pending && !this.pending.winner) {
        const cancelled = this.pending.candidates.filter(candidate => candidate.registration === registration);
        this.pending.candidates = this.pending.candidates.filter(candidate => candidate.registration !== registration);
        cancelled.forEach(candidate => candidate.claim.cancel());
      }
      this.count--;
      this.teardownIfIdle();
    };
  }

  suppresses(target: HTMLElement): boolean {
    const press = this.guard?.press ?? this.pending;
    return !!press?.winner && press.winner.registration.kind !== "tooltip" &&
      (press.winner.claim.target === target || press.candidates.some(candidate => candidate.claim.target === target));
  }

  private collect = (incoming: Event): void => {
    const down = incoming as PointerEvent;
    if (down.pointerType !== "touch" || !down.isPrimary || down.button !== 0 || !down.currentTarget) return;
    if (this.pending?.down !== down) {
      const press: Press = { down, deadline: this.view.performance.now() + 500, candidates: [], shadows: new Set() };
      this.pending = press;
      this.watch();
      this.view.queueMicrotask(() => this.arbitrate(press));
    }
    const path = down.composedPath();
    for (const entry of path) {
      const root = entry as ShadowRoot | undefined;
      if (root?.nodeType !== 11 || !root.host || this.pending.shadows.has(root)) continue;
      this.pending.shadows.add(root);
      root.addEventListener("scroll", this.cancelPending, true);
    }
    for (const registration of this.rootListeners.get(down.currentTarget) ?? []) {
      const claim = registration.resolve(down, path);
      if (claim) this.pending.candidates.push({ registration, claim });
    }
  };

  private arbitrate(press: Press): void {
    if (this.pending !== press) return;
    press.candidates.sort((a, b) => depth(b.claim.target) - depth(a.claim.target) || priority[b.registration.kind] - priority[a.registration.kind]);
    press.winner = press.candidates[0];
    for (const candidate of press.candidates.slice(1)) candidate.claim.cancel();
    if (this.pending !== press) return;
    if (!press.winner) { this.cancelPending(); return; }
    this.observeValidity(press.winner.claim);
    if (press.winner.registration.kind !== "tooltip") {
      const style = press.winner.claim.target.style;
      const property = "-webkit-touch-callout";
      const previous = style.getPropertyValue(property);
      const previousPriority = style.getPropertyPriority(property);
      style.setProperty(property, "none");
      press.restoreCallout = () => {
        if (style.getPropertyValue(property) === "none") style.setProperty(property, previous, previousPriority);
      };
    }
    this.timer = this.view.setTimeout(() => this.commit(press), Math.max(0, press.deadline - this.view.performance.now()));
  }

  private observeValidity(claim: HoldClaim): void {
    if (!this.view.MutationObserver) return;
    const observer = new this.view.MutationObserver(() => { if (!claim.valid()) this.cancelPending(); });
    this.observer = observer;
    const attributes = ["disabled", "aria-disabled", "inert", "hidden", "id", "data-id"];
    for (let node: Element | null = claim.target; node; node = parent(node)) {
      observer.observe(node, { childList: true, attributeFilter: attributes });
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
    this.detachShadows(press);
    this.clearTimer();
    press.restoreCallout?.();
    if (press.winner) press.winner.claim.cancel();
    else for (const candidate of press.candidates) candidate.claim.cancel();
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
  private newDown = (): void => { this.cancelPending(); this.clearGuard(); };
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
