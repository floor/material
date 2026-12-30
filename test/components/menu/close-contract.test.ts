// test/components/menu/close-contract.test.ts
//
// The overlays' open / close contract, for the menu and the two
// components that hold one (select, split button): when open() or close()
// returns, isOpen() has changed and the event has been emitted. The class,
// the fade and the removal follow. Open on an open menu and close on a closed
// one do nothing and emit nothing; the later call wins. An open menu can be
// dismissed at once, but never by the event that opened it.
import { beforeEach, describe, expect, test } from "bun:test";
import createMenu from "../../../src/components/menu";
import { innerMenu } from "../../../src/components/menu/inner";
import createSelect from "../../../src/components/select";
import createSplitButton from "../../../src/components/split-button";
import { callbacksFixture, wait } from "../callbacks.fixture";

const mount = callbacksFixture();

// JSDOM has no popovers, and without them `layer: "top"` falls back to the
// default layer (menu/config.ts): stubbed on each test's window as in
// layer.test.ts, a flag and a queued toggle event, so the top-layer tests
// below run the top layer's code.
beforeEach(() => {
  const proto = HTMLElement.prototype as unknown as Record<string, unknown>;
  const shown = new WeakSet<Element>();
  const matches = Element.prototype.matches;
  const toggle = (element: HTMLElement, newState: string) =>
    setTimeout(() => element.dispatchEvent(Object.assign(new Event("toggle"), { newState })), 0);
  proto.showPopover = function (this: HTMLElement) {
    if (!this.isConnected) throw new Error("InvalidStateError: not connected");
    shown.add(this);
    toggle(this, "open");
  };
  proto.hidePopover = function (this: HTMLElement) {
    shown.delete(this);
    toggle(this, "closed");
  };
  // Removing a popover hides it, without an event
  Element.prototype.matches = function (this: Element, selector: string) {
    return selector === ":popover-open" ? shown.has(this) && this.isConnected : matches.call(this, selector);
  };
});

const ITEMS = [{ id: "copy", text: "Copy" }, { id: "paste", text: "Paste" }];
const VISIBLE = "mtrl-menu--visible";
/** A bounded observation window for a reveal cancelled by dismissal. */
const NO_REVEAL = 160;
/**
 * A bounded observation window for a close a later open cancels: past the
 * 50 ms the class waits and the 300 ms the removal waits.
 */
const CLOSE_WINDOW = 420;
/** A bounded observation window for focus that must stay on the reopened menu's item. */
const FOCUS_WINDOW = 160;
const LAYERS = [undefined, "top"] as const;
const named = (layer: typeof LAYERS[number]): string => (layer ? "top layer" : "default layer");

/** A menu on a button, and the names of the events it has emitted, in order */
const make = (config: Record<string, unknown> = {}) => {
  const opener = document.createElement("button");
  opener.textContent = "More";
  document.body.append(opener);
  const menu = mount(createMenu({ opener, items: ITEMS, ...config } as never));
  const seen: string[] = [];
  menu.on("open", () => { seen.push("open"); });
  menu.on("close", () => { seen.push("close"); });
  return { menu, opener, seen };
};

/** Wait for the surface being asserted, with a deadline only to fail a stuck reveal. */
const shown = (element: HTMLElement): Promise<void> => {
  if (element.classList.contains(VISIBLE)) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const observer = new MutationObserver(() => {
      if (!element.classList.contains(VISIBLE)) return;
      clearTimeout(deadline);
      observer.disconnect();
      resolve();
    });
    const deadline = setTimeout(() => {
      observer.disconnect();
      reject(new Error(`Menu did not reveal: ${element.className}, connected=${element.isConnected}`));
    }, 2000);
    observer.observe(element, { attributes: true, attributeFilter: ["class"] });
  });
};

/** Wait for the surface being asserted to leave the document, with a deadline only to fail a stuck close. */
const gone = (element: HTMLElement): Promise<void> => {
  if (!element.isConnected) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const observer = new MutationObserver(() => {
      if (element.isConnected) return;
      clearTimeout(deadline);
      observer.disconnect();
      resolve();
    });
    const deadline = setTimeout(() => {
      observer.disconnect();
      reject(new Error(`Menu did not leave the document: ${element.className}, connected=${element.isConnected}`));
    }, 2000);
    observer.observe(document.body, { childList: true, subtree: true });
  });
};

/** Wait for a state the component reaches on its own timers, with a deadline only to fail a stuck transition. */
const until = async (what: string, ready: () => boolean): Promise<void> => {
  const deadline = Date.now() + 2000;
  while (!ready()) {
    if (Date.now() > deadline) throw new Error(`Still waiting for ${what}`);
    await wait(5);
  }
};

/**
 * The select and the split button load their menu as a chunk on the first
 * open(): until it arrives, innerMenu is the stand-in and its element is a
 * placeholder, not the surface these tests observe. Wait for the menu itself,
 * then for its reveal.
 */
const shownMenu = async (component: object): Promise<void> => {
  for (let attempt = 0; attempt < 200; attempt += 1) {
    const element = innerMenu(component)!.element;
    if (element.isConnected) return shown(element);
    await wait(10);
  }
  throw new Error("the menu chunk did not arrive");
};

/** Observe the whole window, including a reveal that is removed again before it ends. */const staysHidden = async (element: HTMLElement): Promise<void> => {
  let revealed = element.classList.contains(VISIBLE);
  const observer = new MutationObserver((records) => {
    revealed ||= element.classList.contains(VISIBLE) || records.some((record) => record.oldValue?.split(/\s+/).includes(VISIBLE));
  });
  observer.observe(element, { attributes: true, attributeFilter: ["class"], attributeOldValue: true });
  try {
    await wait(NO_REVEAL);
    expect(revealed).toBe(false);
  } finally {
    observer.disconnect();
  }
};

/**
 * Observe a surface for the whole time a cancelled close would have taken: it
 * must stay in the document and visible. Nothing is expected to change, so
 * like staysHidden this is a bounded observation window, not a wait for a
 * transition.
 */
const staysShown = async (element: HTMLElement): Promise<void> => {
  let changed = !element.isConnected || !element.classList.contains(VISIBLE);
  const observer = new MutationObserver(() => {
    if (!element.isConnected || !element.classList.contains(VISIBLE)) changed = true;
  });
  observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["class"] });
  try {
    await wait(CLOSE_WINDOW);
    expect(changed).toBe(false);
    expect(element.isConnected).toBe(true);
    expect(element.classList.contains(VISIBLE)).toBe(true);
  } finally {
    observer.disconnect();
  }
};

/**
 * Observe focus for a bounded window: it must stay on an element with this
 * role. `tick` runs inside the window, so work that arrives just after focus
 * is caught as a loss.
 */
const staysFocused = async (role: string, tick?: () => void): Promise<void> => {
  const focused = () => document.activeElement?.getAttribute("role") === role;
  let lost = !focused();
  const onFocusChange = () => { if (!focused()) lost = true; };
  document.addEventListener("focusin", onFocusChange, true);
  document.addEventListener("focusout", onFocusChange, true);
  try {
    tick?.();
    await wait(FOCUS_WINDOW);
    expect(lost).toBe(false);
    expect(focused()).toBe(true);
  } finally {
    document.removeEventListener("focusin", onFocusChange, true);
    document.removeEventListener("focusout", onFocusChange, true);
  }
};

for (const layer of LAYERS) {
  describe(`menu close(), ${named(layer)}: the state and the event are there when it returns`, () => {
    test("isOpen() is false and close has been emitted", async () => {
      const { menu, seen } = make({ layer });
      await wait();
      menu.open();
      await shown(menu.element);
      expect(menu.isOpen()).toBe(true);
      expect(menu.element.getAttribute("popover")).toBe(layer ? "manual" : null);
      expect(menu.close()).toBe(menu);
      expect(menu.isOpen()).toBe(false);
      expect(seen).toEqual(["open", "close"]);
    });

    test("a close listener reads the menu as closed", async () => {
      const { menu } = make({ layer });
      await wait();
      const read: boolean[] = [];
      menu.on("close", () => { read.push(menu.isOpen()); });
      menu.open();
      menu.close();
      expect(read).toEqual([false]);
    });

    test("the surface follows: the class goes after the close, the element after the fade", async () => {
      const { menu } = make({ layer });
      await wait();
      menu.open();
      await shown(menu.element);
      expect(menu.element.classList.contains(VISIBLE)).toBe(true);
      menu.close();
      expect(menu.element.isConnected).toBe(true);
      await gone(menu.element);
      expect(menu.element.classList.contains(VISIBLE)).toBe(false);
      expect(menu.element.getAttribute("aria-hidden")).toBe("true");
      expect(menu.element.isConnected).toBe(false);
    });

    test("repeat calls do nothing and emit nothing", async () => {
      const { menu, seen } = make({ layer });
      await wait();
      menu.close();
      expect(seen).toEqual([]);
      menu.open();
      menu.open();
      expect(seen).toEqual(["open"]);
      await shown(menu.element);
      menu.open();
      expect(seen).toEqual(["open"]);
      menu.close();
      menu.close();
      expect(seen).toEqual(["open", "close"]);
      await gone(menu.element);
      menu.close();
      expect(seen).toEqual(["open", "close"]);
    });

    test("toggle() follows the state at once", async () => {
      const { menu, seen } = make({ layer });
      await wait();
      menu.toggle();
      expect(menu.isOpen()).toBe(true);
      menu.toggle();
      expect(menu.isOpen()).toBe(false);
      menu.toggle();
      expect(menu.isOpen()).toBe(true);
      expect(seen).toEqual(["open", "close", "open"]);
    });
  });

  describe(`menu open and close in one task, ${named(layer)}: the later call wins`, () => {
    test("close() then open() ends open: one close and one open, shown, still in the document", async () => {
      const { menu, seen } = make({ layer });
      await wait();
      menu.open();
      await shown(menu.element);
      menu.close();
      menu.open();
      expect(menu.isOpen()).toBe(true);
      expect(seen).toEqual(["open", "close", "open"]);
      await staysShown(menu.element);
      expect(menu.isOpen()).toBe(true);
      expect(menu.element.isConnected).toBe(true);
      await shown(menu.element);
      expect(menu.element.classList.contains(VISIBLE)).toBe(true);
      expect(menu.element.getAttribute("aria-hidden")).toBe("false");
      expect(seen).toEqual(["open", "close", "open"]);
    });

    test("open() then close() ends closed: one open and one close, never shown, out of the document", async () => {
      const { menu, seen } = make({ layer });
      await wait();
      menu.open();
      menu.close();
      expect(menu.isOpen()).toBe(false);
      expect(seen).toEqual(["open", "close"]);
      await wait(NO_REVEAL);
      expect(menu.element.classList.contains(VISIBLE)).toBe(false);
      expect(menu.element.getAttribute("aria-hidden")).toBe("true");
      await gone(menu.element);
      expect(menu.isOpen()).toBe(false);
      expect(menu.element.isConnected).toBe(false);
      expect(seen).toEqual(["open", "close"]);
    });

    test("a close listener that opens it again: it ends open", async () => {
      const { menu, seen } = make({ layer });
      await wait();
      let once = true;
      menu.on("close", () => { if (once) { once = false; menu.open(); } });
      menu.open();
      await shown(menu.element);
      menu.close();
      expect(menu.isOpen()).toBe(true);
      await staysShown(menu.element);
      expect(menu.isOpen()).toBe(true);
      expect(menu.element.isConnected).toBe(true);
      await shown(menu.element);
      expect(menu.element.classList.contains(VISIBLE)).toBe(true);
      expect(seen).toEqual(["open", "close", "open"]);
    });
  });

  describe(`menu, ${named(layer)}: open means it can be dismissed, but not by the event that opened it`, () => {
    const escape = () => new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true });
    const click = () => new MouseEvent("click", { bubbles: true, cancelable: true });

    test("a click outside before the surface is shown closes it", async () => {
      const { menu, seen } = make({ layer });
      await wait();
      menu.open();
      // Observe and dismiss in open()'s task, before a queued reveal can run.
      expect(menu.element.classList.contains(VISIBLE)).toBe(false);
      document.body.dispatchEvent(click());
      expect(menu.isOpen()).toBe(false);
      expect(seen).toEqual(["open", "close"]);
      await staysHidden(menu.element);
    });

    test("Escape before the surface is shown closes it", async () => {
      const { menu, seen } = make({ layer });
      await wait();
      menu.open();
      expect(menu.element.classList.contains(VISIBLE)).toBe(false);
      document.body.dispatchEvent(escape());
      expect(menu.isOpen()).toBe(false);
      expect(seen).toEqual(["open", "close"]);
      await staysHidden(menu.element);
    });

    // The pin the task flag failed: a real click or key press can be delivered
    // before any timer has run. Only the event on its way when open() ran is
    // ignored.
    test("a click outside, and Escape, in the same task as open() close it", async () => {
      const first = make({ layer });
      await wait();
      first.menu.open();
      document.body.dispatchEvent(click());
      expect(first.menu.isOpen()).toBe(false);

      const second = make({ layer });
      await wait();
      second.menu.open();
      document.body.dispatchEvent(escape());
      expect(second.menu.isOpen()).toBe(false);
      expect(second.seen).toEqual(["open", "close"]);
    });

    test("the click that opened it does not close it; the next one outside does", async () => {
      const { menu, seen } = make({ layer });
      await wait();
      // Not the menu's opener: a button of the page that opens it by code
      const other = document.createElement("button");
      document.body.append(other);
      other.addEventListener("click", () => { menu.open(); });
      other.dispatchEvent(click());
      expect(menu.isOpen()).toBe(true);
      expect(seen).toEqual(["open"]);
      await shown(menu.element);
      expect(menu.isOpen()).toBe(true);
      other.dispatchEvent(click());
      expect(menu.isOpen()).toBe(false);
      expect(seen).toEqual(["open", "close"]);
    });

    test("the key press that opened it is not handled by it: Escape does not close, Enter does not select", async () => {
      const { menu, seen } = make({ layer });
      await wait();
      const selected: string[] = [];
      menu.on("select", () => { selected.push("select"); });
      const other = document.createElement("button");
      document.body.append(other);
      other.addEventListener("keydown", (event) => { menu.open(event); });
      other.dispatchEvent(escape());
      expect(menu.isOpen()).toBe(true);
      menu.close();
      await gone(menu.element);
      other.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
      expect(menu.isOpen()).toBe(true);
      await shown(menu.element);
      expect(menu.isOpen()).toBe(true);
      expect(selected).toEqual([]);
      expect(seen).toEqual(["open", "close", "open"]);
    });

    test("close() and destroy() before the surface is shown leave no document listener behind", async () => {
      const held = new Map<string, Set<unknown>>();
      const add = document.addEventListener.bind(document);
      const remove = document.removeEventListener.bind(document);
      document.addEventListener = ((type: string, listener: EventListener, options?: AddEventListenerOptions) => {
        if (!held.has(type)) held.set(type, new Set());
        held.get(type)!.add(listener);
        add(type, listener, options);
      }) as typeof document.addEventListener;
      document.removeEventListener = ((type: string, listener: EventListener, options?: EventListenerOptions) => {
        held.get(type)?.delete(listener);
        remove(type, listener, options);
      }) as typeof document.removeEventListener;
      const count = (type: string): number => held.get(type)?.size ?? 0;
      try {
        const closed = make({ layer }).menu;
        await wait();
        held.clear();
        closed.open();
        expect([count("click"), count("keydown")]).toEqual([1, 1]);
        closed.close();
        expect([count("click"), count("keydown")]).toEqual([0, 0]);
        await wait(NO_REVEAL);
        expect([count("click"), count("keydown")]).toEqual([0, 0]);

        const destroyed = make({ layer }).menu;
        await wait();
        held.clear();
        destroyed.open();
        expect([count("click"), count("keydown")]).toEqual([1, 1]);
        destroyed.destroy();
        expect([count("click"), count("keydown")]).toEqual([0, 0]);
        await wait(NO_REVEAL);
        expect([count("click"), count("keydown")]).toEqual([0, 0]);
      } finally {
        document.addEventListener = add;
        document.removeEventListener = remove;
      }
    });
  });
}

describe("a menu with a submenu open", () => {
  const nested = [{ id: "share", text: "Share", hasSubmenu: true, submenu: [{ id: "link", text: "Copy link" }] }, { id: "copy", text: "Copy" }];

  for (const layer of LAYERS) {
    test(`${named(layer)}: close() closes both in the call, with one close; the submenu's item closes both too`, async () => {
      const { menu, seen } = make({ layer, items: nested });
      // The submenu feature is a lazy chunk, loaded when the menu is created
      await import("../../../src/components/menu/features/submenu");
      await wait();
      const submenu = (): HTMLElement | null => document.querySelector(".mtrl-menu--submenu");

      menu.open();
      await shown(menu.element);
      menu.element.querySelector<HTMLElement>('[data-id="share"]')!.click();
      await until("the submenu to open", () => submenu() !== null);
      expect(submenu()).not.toBeNull();
      menu.close();
      expect(menu.isOpen()).toBe(false);
      expect(seen).toEqual(["open", "close"]);
      await gone(menu.element);
      expect(submenu()).toBeNull();
      expect(menu.element.isConnected).toBe(false);

      menu.open();
      await shown(menu.element);
      menu.element.querySelector<HTMLElement>('[data-id="share"]')!.click();
      await until("the submenu's link to be there", () => submenu()?.querySelector('[data-id="link"]') != null);
      submenu()!.querySelector<HTMLElement>('[data-id="link"]')!.click();
      expect(menu.isOpen()).toBe(false);
      expect(seen).toEqual(["open", "close", "open", "close"]);
      await gone(menu.element);
      expect(submenu()).toBeNull();
    });
  }
});

// open and close cannot be cancelled, and their payloads no longer pretend
// otherwise: no preventDefault, no defaultPrevented. They did nothing. A
// leftover call throws, where it used to do nothing in silence.
describe("payloads: only what can be cancelled carries preventDefault", () => {
  const cancellers = (payload: object): string[] =>
    ["preventDefault", "defaultPrevented"].filter(name => name in payload);

  test("the menu's open and close carry neither; its select carries both, and preventing it keeps the menu open", async () => {
    const { menu } = make();
    await wait();
    const payloads: Record<string, object> = {};
    for (const name of ["open", "close"] as const) menu.on(name, (event) => { payloads[name] = event; });
    menu.on("select", (event) => { payloads.select = event; event.preventDefault(); });
    menu.open();
    await shown(menu.element);
    menu.element.querySelector<HTMLElement>('[data-id="copy"]')!.click();
    expect(menu.isOpen()).toBe(true);
    menu.close();
    expect(cancellers(payloads.open)).toEqual([]);
    expect(cancellers(payloads.close)).toEqual([]);
    expect(cancellers(payloads.select)).toEqual(["preventDefault", "defaultPrevented"]);
    expect("menu" in payloads.open && "menu" in payloads.close).toBe(true);
  });

  test("the select's open, close and change carry neither", async () => {
    const component = mount(createSelect({ label: "Size", options: [{ id: "s", text: "Small" }, { id: "m", text: "Medium" }], value: "s" }));
    await wait();
    const payloads: Record<string, object> = {};
    for (const name of ["open", "close", "change"] as const) component.on(name, (event) => { payloads[name] = event; });
    component.open();
    await shownMenu(component);
    document.querySelector<HTMLElement>('[data-id="m"]')!.click();
    expect(component.getValue()).toBe("m");
    expect(component.isOpen()).toBe(false);
    expect(Object.keys(payloads).sort()).toEqual(["change", "close", "open"]);
    expect(cancellers(payloads.open)).toEqual([]);
    expect(cancellers(payloads.close)).toEqual([]);
    expect(cancellers(payloads.change)).toEqual([]);
    expect("select" in payloads.open && "select" in payloads.close && "select" in payloads.change).toBe(true);
  });
});

describe("one menu open at a time", () => {
  test("opening a second menu closes the first in that call: its close comes before the second's open", async () => {
    const first = make();
    const second = make();
    await wait();
    const order: string[] = [];
    first.menu.on("close", () => { order.push("first closed"); });
    second.menu.on("open", () => { order.push("second opened"); });
    first.menu.open();
    await shown(first.menu.element);
    second.menu.open();
    expect(first.menu.isOpen()).toBe(false);
    expect(second.menu.isOpen()).toBe(true);
    expect(order).toEqual(["first closed", "second opened"]);
  });
});

describe("select follows the menu", () => {
  const options = [{ id: "s", text: "Small" }, { id: "m", text: "Medium" }];
  const select = () => {
    const component = mount(createSelect({ label: "Size", options, value: "s" }));
    const seen: string[] = [];
    component.on("open", () => { seen.push("open"); });
    component.on("close", () => { seen.push("close"); });
    return { component, seen, input: component.element.querySelector("input")! };
  };

  test("isOpen(), aria-expanded and the close event are there when close() returns", async () => {
    const { component, seen, input } = select();
    await wait();
    component.open();
    await shownMenu(component);
    expect(component.close()).toBe(component);
    expect(component.isOpen()).toBe(false);
    expect(input.getAttribute("aria-expanded")).toBe("false");
    expect(seen).toEqual(["open", "close"]);
    component.close();
    expect(seen).toEqual(["open", "close"]);
  });

  test("close() then open() at once reopens it", async () => {
    const { component, seen, input } = select();
    await wait();
    component.open();
    await shownMenu(component);
    component.close();
    component.open();
    expect(component.isOpen()).toBe(true);
    await staysShown(innerMenu(component)!.element);
    expect(component.isOpen()).toBe(true);
    expect(input.getAttribute("aria-expanded")).toBe("true");
    expect(seen).toEqual(["open", "close", "open"]);
  });

  test("Escape on the field closes it in that key press", async () => {
    const { component, seen, input } = select();
    await wait();
    component.open();
    await shownMenu(component);
    input.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
    expect(component.isOpen()).toBe(false);
    expect(seen).toEqual(["open", "close"]);
  });
});

describe("split button follows the menu", () => {
  const items = [{ id: "pdf", text: "PDF" }, { id: "csv", text: "CSV" }];
  const split = () => {
    const component = mount(createSplitButton({ text: "Export", items }));
    const seen: string[] = [];
    for (const name of ["expand", "collapse"] as const) component.on(name, () => { seen.push(name); });
    return { component, seen };
  };

  // The split button loads its menu as a chunk on the first expand(): shownMenu
  // waits for the menu itself rather than the stand-in's placeholder.

  test("dismissed by the user: isExpanded() is false and collapse is emitted in the same task", async () => {
    const { component, seen } = split();
    await wait();
    component.expand();
    await shownMenu(component);
    document.body.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    expect(component.isExpanded()).toBe(false);
    expect(component.trailingElement.getAttribute("aria-expanded")).toBe("false");
    expect(seen).toEqual(["expand", "collapse"]);
  });

  test("collapse() then expand() at once ends expanded, and stays so", async () => {
    const { component, seen } = split();
    await wait();
    component.expand();
    await shownMenu(component);
    component.collapse();
    component.expand();
    expect(component.isExpanded()).toBe(true);
    await staysShown(innerMenu(component)!.element);
    expect(component.isExpanded()).toBe(true);
    expect(component.trailingElement.getAttribute("aria-expanded")).toBe("true");
    expect(seen).toEqual(["expand", "collapse", "expand"]);
  });
});

describe("reopen cancels stale opener timers", () => {
  test("a delayed restoreFocusToOpener animation frame from a prior close does not steal focus from the reopened menu", async () => {
    const origRaf = window.requestAnimationFrame;
    const origCancel = window.cancelAnimationFrame;
    const queued = new Map<number, FrameRequestCallback>();
    let nextId = 1;
    window.requestAnimationFrame = ((cb: FrameRequestCallback) => {
      const id = nextId++;
      queued.set(id, cb);
      return id;
    }) as typeof window.requestAnimationFrame;
    window.cancelAnimationFrame = ((id: number) => {
      queued.delete(id);
    }) as typeof window.cancelAnimationFrame;

    try {
      const { menu, opener } = make();
      opener.focus();
      menu.open(new MouseEvent("click", { bubbles: true }), "mouse");
      await shown(menu.element);

      // Escape before the 100 ms focus timer fires: schedules restoreFocusToOpener rAF.
      menu.close(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }), true);
      expect(menu.isOpen()).toBe(false);
      expect(queued.size).toBeGreaterThan(0);

      // Reopen via keyboard before that rAF has fired.
      opener.focus();
      menu.open(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }), "keyboard");
      expect(menu.isOpen()).toBe(true);

      // Wait for showTimer (20 ms) + focusTimer (100 ms) to focus the first menuitem.
      await until("the reopened menu to focus its first menuitem", () => document.activeElement?.getAttribute("role") === "menuitem");

      // Now flush any stale rAF callbacks that survived from the prior close,
      // and watch that focus stays on the menu item over a bounded window.
      await staysFocused("menuitem", () => {
        for (const [id, cb] of [...queued]) {
          queued.delete(id);
          cb(performance.now());
        }
      });

      expect(menu.isOpen()).toBe(true);
      expect(document.activeElement?.getAttribute("role")).toBe("menuitem");
    } finally {
      window.requestAnimationFrame = origRaf;
      window.cancelAnimationFrame = origCancel;
    }
  });

  test("a stale handleOpenerBlur timeout from a prior open does not close a menu reopened within 50 ms", async () => {
    const { menu, opener, seen } = make();
    opener.focus();
    menu.open(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }), "keyboard");
    expect(menu.isOpen()).toBe(true);

    // Opener blurs while menu is open -> schedules 50 ms handleOpenerBlur timer.
    opener.dispatchEvent(new FocusEvent("blur", { relatedTarget: null }));

    // Menu closes and reopens 10 ms later (within the 50 ms blur timeout).
    await wait(10);
    menu.close(undefined, false);
    opener.focus();
    menu.open(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }), "keyboard");
    expect(menu.isOpen()).toBe(true);

    // The new open focuses its first menuitem after 20 ms + 100 ms, past the
    // old 50 ms blur timer: if that stale timer had closed the reopened menu,
    // the focus would never arrive. Then watch that focus stays there.
    await until("the reopened menu to focus its first menuitem", () => document.activeElement?.getAttribute("role") === "menuitem");
    await staysFocused("menuitem");
    expect(menu.isOpen()).toBe(true);
    expect(seen).toEqual(["open", "close", "open"]);
  });
});
