import { afterAll, afterEach, beforeAll, describe, expect, test } from "bun:test";
import { JSDOM } from "jsdom";
import { buttonElement, type ButtonElement } from "../../src/elements/button";
import { extendedFabElement, type ExtendedFabElement } from "../../src/elements/extended-fab";
import { checkboxElement } from "../../src/elements/checkbox";
import { switchElement } from "../../src/elements/switch";
import { createElementClass, type ElementComponent, type ElementSpec } from "../../src/elements/define";

const dom = new JSDOM("<!doctype html><body></body>", { pretendToBeVisual: true });
const globals = {
  window: dom.window,
  document: dom.window.document,
  HTMLElement: dom.window.HTMLElement,
  Element: dom.window.Element,
  Node: dom.window.Node,
  Event: dom.window.Event,
  CustomEvent: dom.window.CustomEvent,
  MutationObserver: dom.window.MutationObserver,
  getComputedStyle: dom.window.getComputedStyle.bind(dom.window),
};
const previous = new Map<string, PropertyDescriptor | undefined>();

const register = <C extends ElementComponent>(tag: string, spec: ElementSpec<C>) =>
  dom.window.customElements.define(tag, createElementClass(spec));

beforeAll(() => {
  for (const [key, value] of Object.entries(globals)) {
    previous.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
    Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
  }
  Object.defineProperty(dom.window.HTMLElement.prototype, "attachInternals", { value: undefined });
  register("pl-button", buttonElement.spec);
  register("pl-extended-fab", extendedFabElement.spec);
  register("pl-checkbox", checkboxElement.spec);
  register("pl-switch", switchElement.spec);
});

afterEach(async () => {
  dom.window.document.body.replaceChildren();
  await Promise.resolve();
});

afterAll(() => {
  for (const [key, descriptor] of previous) {
    if (descriptor) Object.defineProperty(globalThis, key, descriptor);
    else Reflect.deleteProperty(globalThis, key);
  }
  dom.window.close();
});

const ICON = '<svg data-test-icon viewBox="0 0 24 24"><circle cx="12" cy="12" r="8"/></svg>';
const flush = async () => {
  await Promise.resolve();
  await Promise.resolve();
};

type SnapshotNode = {
  tag: string;
  classes: string[];
  part: string | null;
  ariaHidden: string | null;
  text: string | null;
  children: SnapshotNode[];
};

const snapshotShadow = (root: ShadowRoot): SnapshotNode[] => {
  const walk = (el: Element): SnapshotNode => ({
    tag: el.localName,
    classes: Array.from(el.classList).sort(),
    part: el.getAttribute("part"),
    ariaHidden: el.getAttribute("aria-hidden"),
    text: el.localName === "slot" ? el.textContent : null,
    children: Array.from(el.children).map(walk),
  });
  return Array.from(root.children).map(walk);
};

const countBuilds = (host: HTMLElement): { builds: () => number } => {
  let builds = 0;
  const desc = Object.getOwnPropertyDescriptor(host, "component");
  let value: unknown = desc?.value;
  Object.defineProperty(host, "component", {
    configurable: true,
    enumerable: true,
    get: () => value,
    set: (next: unknown) => {
      if (next != null && next !== value) builds++;
      value = next;
    },
  });
  return { builds: () => builds };
};

describe("in-place slot placement for button and extended FAB", () => {
  for (const tag of ["pl-button", "pl-extended-fab"] as const) {
    test(`${tag}: late parsed text keeps first component, control and listeners in 1 build`, async () => {
      const host = document.createElement(tag) as ButtonElement | ExtendedFabElement;
      const counter = countBuilds(host);
      document.body.append(host);

      const firstComponent = host.component;
      const firstControl = host.shadowRoot!.querySelector("button")!;
      let clicks = 0;
      firstControl.addEventListener("click", () => { clicks++; });

      host.append(document.createTextNode("Save"));
      await flush();

      expect(counter.builds()).toBe(1);
      expect(host.component).toBe(firstComponent);
      expect(host.shadowRoot!.querySelector("button")).toBe(firstControl);
      firstControl.click();
      expect(clicks).toBe(1);
      expect(host.shadowRoot!.querySelector("[part~=label] slot")).not.toBeNull();
    });

    test(`${tag}: late label attribute exposes part="label" synchronously in 1 build`, () => {
      const host = document.createElement(tag) as ButtonElement | ExtendedFabElement;
      const counter = countBuilds(host);
      document.body.append(host);

      const firstComponent = host.component;
      const firstControl = host.shadowRoot!.querySelector("button")!;

      host.setAttribute("label", "Save");
      // Synchronous check before any microtask!
      const labelEl = host.shadowRoot!.querySelector("[part~=label]");
      expect(labelEl).not.toBeNull();
      expect(labelEl!.getAttribute("part")?.split(" ")).toContain("label");
      expect(labelEl!.querySelector("slot")?.textContent).toBe("Save");
      expect(counter.builds()).toBe(1);
      expect(host.component).toBe(firstComponent);
      expect(host.shadowRoot!.querySelector("button")).toBe(firstControl);
    });

    test(`${tag}: late label property exposes part="label" synchronously in 1 build`, () => {
      const host = document.createElement(tag) as ButtonElement | ExtendedFabElement;
      const counter = countBuilds(host);
      document.body.append(host);

      const firstComponent = host.component;
      host.label = "Save";

      const labelEl = host.shadowRoot!.querySelector("[part~=label]");
      expect(labelEl).not.toBeNull();
      expect(labelEl!.querySelector("slot")?.textContent).toBe("Save");
      expect(counter.builds()).toBe(1);
      expect(host.component).toBe(firstComponent);
    });
  }
});

describe("eager vs late shadow-tree equality matrix", () => {
  for (const mode of ["none", "start", "end"] as const) {
    for (const variant of ["filled", "tonal", "outlined", "text"] as const) {
      for (const size of ["xs", "s", "m"] as const) {
        test(`m-button: icon=${mode} variant=${variant} size=${size}`, async () => {
          const setupAttrs = (el: HTMLElement) => {
            el.setAttribute("variant", variant);
            el.setAttribute("size", size);
            if (mode !== "none") {
              el.setAttribute("icon", ICON);
              el.setAttribute("icon-position", mode);
            }
          };

          const eagerText = document.createElement("pl-button");
          setupAttrs(eagerText);
          eagerText.textContent = "Save";
          document.body.append(eagerText);

          const lateText = document.createElement("pl-button");
          setupAttrs(lateText);
          document.body.append(lateText);
          lateText.append(document.createTextNode("Save"));
          await flush();

          expect(snapshotShadow(lateText.shadowRoot!)).toEqual(snapshotShadow(eagerText.shadowRoot!));

          const eagerAttr = document.createElement("pl-button");
          setupAttrs(eagerAttr);
          eagerAttr.setAttribute("label", "Save");
          document.body.append(eagerAttr);

          const lateAttr = document.createElement("pl-button");
          setupAttrs(lateAttr);
          document.body.append(lateAttr);
          lateAttr.setAttribute("label", "Save");

          expect(snapshotShadow(lateAttr.shadowRoot!)).toEqual(snapshotShadow(eagerAttr.shadowRoot!));
        });
      }
    }

    for (const variant of ["primary", "secondary", "tertiary", "surface", "branded"] as const) {
      test(`m-extended-fab: icon=${mode} variant=${variant}`, async () => {
        const setupAttrs = (el: HTMLElement) => {
          el.setAttribute("variant", variant);
          if (mode !== "none") {
            el.setAttribute("icon", ICON);
            el.setAttribute("icon-position", mode);
          }
        };

        const eagerText = document.createElement("pl-extended-fab");
        setupAttrs(eagerText);
        eagerText.textContent = "Create";
        document.body.append(eagerText);

        const lateText = document.createElement("pl-extended-fab");
        setupAttrs(lateText);
        document.body.append(lateText);
        lateText.append(document.createTextNode("Create"));
        await flush();

        expect(snapshotShadow(lateText.shadowRoot!)).toEqual(snapshotShadow(eagerText.shadowRoot!));

        const eagerAttr = document.createElement("pl-extended-fab");
        setupAttrs(eagerAttr);
        eagerAttr.setAttribute("label", "Create");
        document.body.append(eagerAttr);

        const lateAttr = document.createElement("pl-extended-fab");
        setupAttrs(lateAttr);
        document.body.append(lateAttr);
        lateAttr.setAttribute("label", "Create");

        expect(snapshotShadow(lateAttr.shadowRoot!)).toEqual(snapshotShadow(eagerAttr.shadowRoot!));
      });
    }
  }
});

describe("Zeus's four cases", () => {
  for (const tag of ["pl-button", "pl-extended-fab"] as const) {
    test(`${tag} (a): text arriving in two chunks builds once`, async () => {
      const host = document.createElement(tag) as ButtonElement | ExtendedFabElement;
      const counter = countBuilds(host);
      document.body.append(host);

      const text = document.createTextNode("Save");
      host.append(text);
      await flush();
      const slot = host.shadowRoot!.querySelector("slot");
      expect(slot).not.toBeNull();
      expect(counter.builds()).toBe(1);

      text.appendData(" now");
      await flush();
      expect(counter.builds()).toBe(1);
      expect(host.shadowRoot!.querySelector("slot")).toBe(slot);
      expect(host.textContent).toBe("Save now");
    });

    test(`${tag} (b1): whitespace text followed by a second text node places slot in 1 build`, async () => {
      const host = document.createElement(tag) as ButtonElement | ExtendedFabElement;
      const counter = countBuilds(host);
      host.append(document.createTextNode("   "));
      document.body.append(host);
      expect(host.shadowRoot!.querySelector("slot")).toBeNull();

      host.append(document.createTextNode("Save"));
      await flush();
      expect(counter.builds()).toBe(1);
      expect(host.shadowRoot!.querySelector("[part~=label] slot")).not.toBeNull();
    });

    test(`${tag} (b2): whitespace text extended in place via characterData places slot in 1 build`, async () => {
      const host = document.createElement(tag) as ButtonElement | ExtendedFabElement;
      const counter = countBuilds(host);
      const ws = document.createTextNode("   ");
      host.append(ws);
      document.body.append(host);
      expect(host.shadowRoot!.querySelector("slot")).toBeNull();

      ws.appendData("Save");
      await flush();
      expect(counter.builds()).toBe(1);
      expect(host.shadowRoot!.querySelector("[part~=label] slot")).not.toBeNull();
    });

    test(`${tag} (c): icon child arriving before text builds once and updates icon decoration`, async () => {
      const host = document.createElement(tag) as ButtonElement | ExtendedFabElement;
      host.setAttribute("icon", ICON);
      const counter = countBuilds(host);
      document.body.append(host);

      const iconChild = document.createElement("span");
      iconChild.setAttribute("aria-hidden", "true");
      host.append(iconChild);
      await flush();
      const slot = host.shadowRoot!.querySelector("slot");
      expect(slot).not.toBeNull();
      expect(counter.builds()).toBe(1);
      expect(host.shadowRoot!.querySelector("[part~=icon]")?.getAttribute("aria-hidden")).toBeNull();

      host.append(document.createTextNode("Save"));
      await flush();
      expect(counter.builds()).toBe(1);
      expect(host.shadowRoot!.querySelector("slot")).toBe(slot);
      expect(host.shadowRoot!.querySelector("[part~=icon]")?.getAttribute("aria-hidden")).toBe("true");
    });

    test(`${tag} (d): removing host text keeps slot and component, preserves fallback and re-syncs icon`, async () => {
      const host = document.createElement(tag) as ButtonElement | ExtendedFabElement;
      host.setAttribute("icon", ICON);
      const counter = countBuilds(host);
      document.body.append(host);

      const text = document.createTextNode("Save");
      host.append(text);
      await flush();
      const component = host.component;
      const slot = host.shadowRoot!.querySelector("slot");
      expect(host.shadowRoot!.querySelector("[part~=icon]")?.getAttribute("aria-hidden")).toBe("true");

      text.remove();
      await flush();
      expect(counter.builds()).toBe(1);
      expect(host.component).toBe(component);
      expect(host.shadowRoot!.querySelector("slot")).toBe(slot);
      expect(host.shadowRoot!.querySelector("[part~=icon]")?.getAttribute("aria-hidden")).toBeNull();

      host.setAttribute("label", "Fallback");
      expect(slot!.textContent).toBe("Fallback");
      expect(host.shadowRoot!.querySelector("[part~=icon]")?.getAttribute("aria-hidden")).toBe("true");
    });
  }

  for (const tag of ["pl-checkbox", "pl-switch"] as const) {
    test(`${tag}: late parsed text and late label attribute/property build once and expose part="label" synchronously`, async () => {
      const host = document.createElement(tag);
      const counter = countBuilds(host);
      document.body.append(host);
      const firstComponent = (host as unknown as { component: unknown }).component;
      const firstInput = host.shadowRoot!.querySelector("input")!;

      host.append(document.createTextNode("Accept"));
      await flush();

      expect(counter.builds()).toBe(1);
      expect((host as unknown as { component: unknown }).component).toBe(firstComponent);
      expect(host.shadowRoot!.querySelector("input")).toBe(firstInput);
      const labelEl = host.shadowRoot!.querySelector("label")!;
      expect(labelEl.htmlFor).toBe(firstInput.id);
      expect(labelEl.getAttribute("part")?.split(" ")).toContain("label");

      const hostAttr = document.createElement(tag);
      const attrCounter = countBuilds(hostAttr);
      document.body.append(hostAttr);
      hostAttr.setAttribute("label", "Accept");
      expect(attrCounter.builds()).toBe(1);
      expect(hostAttr.shadowRoot!.querySelector("[part~=label] slot")?.textContent).toBe("Accept");
    });

    test(`${tag} (b2): whitespace text extended in place via characterData places label in 1 build`, async () => {
      const host = document.createElement(tag);
      const counter = countBuilds(host);
      const ws = document.createTextNode("   ");
      host.append(ws);
      document.body.append(host);
      expect(host.shadowRoot!.querySelector("slot")).toBeNull();

      ws.appendData("Accept");
      await flush();
      expect(counter.builds()).toBe(1);
      expect(host.shadowRoot!.querySelector("[part~=label] slot")).not.toBeNull();
    });
  }

  test("pl-switch with supporting-text places late label inside __content before __helper", async () => {
    const eager = document.createElement("pl-switch");
    eager.setAttribute("supporting-text", "Helper");
    eager.textContent = "Notifications";
    document.body.append(eager);

    const late = document.createElement("pl-switch");
    late.setAttribute("supporting-text", "Helper");
    const counter = countBuilds(late);
    document.body.append(late);
    late.append(document.createTextNode("Notifications"));
    await flush();

    expect(counter.builds()).toBe(1);
    const content = late.shadowRoot!.querySelector(".mtrl-switch__content")!;
    expect(content.firstElementChild?.localName).toBe("label");
    expect(content.lastElementChild?.classList.contains("mtrl-switch__helper")).toBe(true);
  });
});

describe("guardrails: empty host, unrelated rebuilds, and third-party specs without place", () => {
  test("a genuinely empty button retains its slotless shape", () => {
    const host = document.createElement("pl-button");
    host.setAttribute("icon", ICON);
    document.body.append(host);
    const btn = host.shadowRoot!.querySelector("button")!;
    expect(btn.querySelector("slot")).toBeNull();
    expect(btn.querySelector(".mtrl-button__text")).toBeNull();
    expect(btn.classList.contains("mtrl-button--icon")).toBe(false);
  });

  test("unrelated attribute without update still rebuilds", () => {
    const host = document.createElement("pl-button");
    host.setAttribute("icon", ICON);
    host.textContent = "Save";
    const counter = countBuilds(host);
    document.body.append(host);
    expect(counter.builds()).toBe(1);

    host.setAttribute("icon-position", "end");
    expect(counter.builds()).toBe(2);
  });

  test("third-party spec with slot.config='text' and no place keeps rebuild fallback", async () => {
    const spec: ElementSpec<{ element: HTMLElement; destroy: () => void }> = {
      name: "third-party-text",
      create: (config) => {
        const el = document.createElement("div");
        if (config.text instanceof Node) el.append(config.text);
        return { element: el, destroy: () => {} };
      },
      styles: [],
      slot: { attribute: "label", config: "text" },
    };
    register("pl-third-party-text", spec);
    const host = document.createElement("pl-third-party-text");
    const counter = countBuilds(host);
    document.body.append(host);
    expect(counter.builds()).toBe(1);

    host.append(document.createTextNode("Hello"));
    await flush();
    expect(counter.builds()).toBe(2);
    expect(host.shadowRoot!.querySelector("slot")).not.toBeNull();
  });
});
