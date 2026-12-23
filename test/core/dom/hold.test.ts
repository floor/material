import { describe, expect, test } from "bun:test";
import { JSDOM } from "jsdom";
import { holdSuppressesTooltip, isHoldSurface, registerHold, type HoldClaim } from "../../../src/core/dom/hold";

function fixture() {
  const view = new JSDOM('<div id="root"><button id="target">Item</button></div><button id="outside">Outside</button>', { pretendToBeVisual: true }).window;
  const doc = view.document;
  const root = doc.getElementById("root")!;
  const target = doc.getElementById("target")!;
  const outside = doc.getElementById("outside")!;
  let now = 0;
  let timer = 0;
  const timers = new Map<number, { at: number; work: () => void }>();
  Object.defineProperty(view.performance, "now", { value: () => now });
  view.setTimeout = ((work: () => void, delay = 0) => {
    timers.set(++timer, { at: now + delay, work });
    return timer;
  }) as typeof view.setTimeout;
  view.clearTimeout = id => { if (id !== undefined) timers.delete(Number(id)); };
  const advance = (ms: number) => {
    now += ms;
    for (const [id, task] of timers) if (task.at <= now) { timers.delete(id); task.work(); }
  };
  const fire = (type: string, receiver: EventTarget = target, data: MouseEventInit & Partial<Pick<PointerEvent, "pointerType" | "pointerId" | "isPrimary">> = {}) => {
    const { pointerType = "touch", pointerId = 9, isPrimary = true, ...options } = data;
    const event = new view.MouseEvent(type, { bubbles: true, cancelable: true, composed: true, clientX: 100, clientY: 100, ...options });
    Object.assign(event, { pointerType, pointerId, isPrimary });
    receiver.dispatchEvent(event);
    return event;
  };
  const down = async () => { const event = fire("pointerdown"); await Promise.resolve(); return event; };
  const calls: string[] = [];
  const claim = (name: string, owner = target, valid = () => true): HoldClaim => ({
    target: owner, valid, commit: point => { calls.push(`${name}:${point.clientX},${point.clientY}`); }, cancel: () => { calls.push(`cancel ${name}`); },
  });
  return { view, doc, root, target, outside, timers, advance, fire, down, calls, claim };
}

describe("document holds", () => {
  for (const order of [["tooltip", "menu", "selection"], ["selection", "menu", "tooltip"]] as const) {
    test(`arbitrates one 500 ms deadline in ${order.join("/")} registration order`, async () => {
      const f = fixture();
      const dispose = order.map(kind => registerHold(f.root, { kind, resolve: () => f.claim(kind) }));
      try {
        await f.down();
        expect(f.timers.size).toBe(1);
        expect(holdSuppressesTooltip(f.target)).toBe(true);
        f.advance(499);
        expect([...f.calls].sort()).toEqual(["cancel menu", "cancel tooltip"]);
        f.fire("pointermove", f.target, { clientX: 108 });
        f.advance(1);
        expect(f.calls.at(-1)).toBe("selection:100,100");
        expect(f.calls).toHaveLength(3);
        expect(f.fire("contextmenu").defaultPrevented).toBe(true);
        f.fire("pointerup");
        expect(f.fire("click", f.target, { detail: 0 }).defaultPrevented).toBe(false);
        expect(f.fire("click", f.target, { detail: 1 }).defaultPrevented).toBe(true);
        expect(f.fire("click", f.target, { detail: 1 }).defaultPrevented).toBe(false);
        expect(f.fire("contextmenu").defaultPrevented).toBe(true);
        f.advance(700);
        expect(holdSuppressesTooltip(f.target)).toBe(false);
      } finally { dispose.forEach(run => run()); f.view.close(); }
    });
  }

  test("scrolling in the shadow that slots the target cancels its hold", async () => {
    const f = fixture();
    const host = f.doc.createElement("div");
    const shadow = host.attachShadow({ mode: "open" });
    shadow.innerHTML = "<div><slot></slot></div>";
    host.append(f.target);
    f.doc.body.append(host);
    const dispose = registerHold(f.target, { kind: "menu", resolve: () => f.claim("menu") });
    try {
      await f.down();
      shadow.firstElementChild!.dispatchEvent(new f.view.Event("scroll"));
      expect(f.timers.size).toBe(0);
      expect(f.calls).toEqual(["cancel menu"]);
    } finally { dispose(); f.view.close(); }
  });

  test("the innermost surface owns the hold even at lower priority", async () => {
    const f = fixture();
    const outer = registerHold(f.root, { kind: "selection", resolve: () => f.claim("outer", f.root) });
    const inner = registerHold(f.target, { kind: "menu", resolve: () => f.claim("inner") });
    try {
      await f.down();
      expect(f.fire("contextmenu").defaultPrevented).toBe(true);
      f.advance(500);
      expect(f.calls).toEqual(["cancel outer", "inner:100,100"]);
      f.fire("pointerup", f.outside);
      expect(f.fire("click", f.outside, { detail: 1, pointerType: "mouse", pointerId: 1 }).defaultPrevented).toBe(true);
    } finally { inner(); outer(); f.view.close(); }
  });

  for (const reason of ["up", "move", "scroll", "second pointer", "cancel", "lost capture", "blur", "hidden", "disabled", "replacement", "disposal"] as const) {
    test(`cancels a pending hold on ${reason} and permits an ordinary click`, async () => {
      const f = fixture();
      const dispose = registerHold(f.target, { kind: "menu", resolve: () => f.claim("menu", f.target, () => f.target.isConnected && !f.target.hasAttribute("disabled")) });
      try {
        await f.down();
        switch (reason) {
          case "up": f.fire("pointerup"); break;
          case "move": f.fire("pointermove", f.target, { clientX: 109 }); break;
          case "scroll": f.fire("scroll", f.root); break;
          case "second pointer": f.fire("pointerdown", f.outside, { pointerId: 10, isPrimary: false }); break;
          case "cancel": f.fire("pointercancel"); break;
          case "lost capture": f.fire("lostpointercapture"); break;
          case "blur": f.fire("blur", f.view); break;
          case "hidden": Object.defineProperty(f.doc, "hidden", { value: true }); f.fire("visibilitychange", f.doc); break;
          case "disabled": f.target.setAttribute("disabled", ""); break;
          case "replacement": f.target.replaceWith(f.target.cloneNode(true)); break;
          case "disposal": dispose(); break;
        }
        await Promise.resolve();
        expect(f.timers.size).toBe(0);
        f.advance(500);
        expect(f.calls).toEqual(["cancel menu"]);
        expect(f.fire("click", f.target, { detail: 1 }).defaultPrevented).toBe(false);
        expect(f.timers.size).toBe(0);
      } finally { dispose(); f.view.close(); }
    });
  }

  test("a committed hold survives removal and disposal without consuming the next tap", async () => {
    const f = fixture();
    let dispose: () => void;
    dispose = registerHold(f.target, { kind: "menu", resolve: () => ({ ...f.claim("menu"), commit() { f.target.remove(); dispose(); } }) });
    try {
      await f.down();
      f.advance(500);
      f.fire("lostpointercapture", f.outside);
      f.fire("pointerup", f.outside);
      expect(f.fire("click", f.outside, { detail: 1, pointerType: "mouse" }).defaultPrevented).toBe(true);
      f.fire("pointerdown", f.outside, { pointerId: 11 });
      expect(f.fire("click", f.outside, { detail: 1 }).defaultPrevented).toBe(false);
    } finally { dispose(); f.view.close(); }
  });

  test("only the row action shares a list row's hold surface", () => {
    const f = fixture();
    try {
      f.root.setAttribute("role", "listitem");
      expect(isHoldSurface(f.root, [f.target, f.root])).toBe(false);
      f.target.className = "mtrl-list__action";
      expect(isHoldSurface(f.root, [f.target, f.root])).toBe(true);
      f.target.hidden = true;
      expect(isHoldSurface(f.root, [f.target, f.root])).toBe(false);
      f.target.hidden = false;
      f.target.setAttribute("disabled", "");
      expect(isHoldSurface(f.root, [f.target, f.root])).toBe(false);
      f.target.removeAttribute("disabled");
      f.target.remove();
      expect(isHoldSurface(f.root, [f.target, f.root])).toBe(false);
    } finally { f.view.close(); }
  });

  test("separate modules share one hold across a shadow boundary", async () => {
    const f = fixture();
    const shadow = f.root.attachShadow({ mode: "closed" });
    shadow.append(f.target);
    const url = new URL("../../../src/core/dom/hold.ts?separate-entry", import.meta.url);
    const second: typeof import("../../../src/core/dom/hold") = await import(url.href);
    const outer = registerHold(f.root, { kind: "selection", resolve: () => f.claim("outer", f.root) });
    const inner = second.registerHold(shadow, { kind: "menu", resolve: () => f.claim("shadow") });
    try {
      await f.down();
      expect(f.timers.size).toBe(1);
      expect(f.fire("contextmenu").defaultPrevented).toBe(true);
      f.advance(500);
      expect(f.calls).toEqual(["cancel outer", "shadow:100,100"]);
      f.fire("pointerup");
      f.advance(700);
    } finally { inner(); outer(); f.view.close(); }
  });
});
