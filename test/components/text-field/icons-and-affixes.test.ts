// test/components/text-field/icons-and-affixes.test.ts
//
// The four decorating features — leading icon, trailing icon, prefix text and
// suffix text — had no real coverage at all. They came up because each
// returned `C & Partial<XComponent>`, and `Partial` widened the element
// property to include undefined, which put each setter's `this` at odds with
// the property it assigns once `noImplicitThis` was on. Each now returns the
// slice it actually installs.
//
// That change is type-only, so these tests are not proving it. They are here
// because four public features with no tests is how the `Partial` went
// unnoticed in the first place, and because the thing the types were confused
// about — that the property and the setters stay in step — is worth pinning.

import { describe, test, expect, beforeEach, afterAll } from "bun:test";
import { JSDOM } from "jsdom";

const dom = new JSDOM("<!DOCTYPE html><html><body></body></html>", {
  url: "http://localhost/",
  pretendToBeVisual: true,
});
const g = globalThis as any;
for (const key of [
  "window", "document", "navigator", "HTMLElement", "HTMLInputElement",
  "HTMLTextAreaElement", "Element", "Node", "Event", "MouseEvent",
  "KeyboardEvent", "FocusEvent", "CustomEvent", "MutationObserver",
]) {
  g[key] = (dom.window as any)[key];
}
g.getComputedStyle = dom.window.getComputedStyle.bind(dom.window);
g.requestAnimationFrame = (cb: FrameRequestCallback) => setTimeout(() => cb(Date.now()), 0);
g.cancelAnimationFrame = () => {};
g.ResizeObserver = class { observe() {} disconnect() {} unobserve() {} };

import createTextField from "../../../src/components/text-field";
import { createBase, withElement } from "../../../src/core/compose/component";
import { withField } from "../../../src/components/text-field/features/field";
import { withPrefixText } from "../../../src/components/text-field/features/prefix-text";
import { withSuffixText } from "../../../src/components/text-field/features/suffix-text";

const ICON = '<svg viewBox="0 0 24 24"><path d="M0 0h24v24H0z"/></svg>';

const mount = (config: Record<string, unknown> = {}) => {
  const field = createTextField({ label: "Name", ...config } as never);
  document.body.append(field.element);
  return field;
};

beforeEach(() => { document.body.innerHTML = ""; });
afterAll(() => { dom.window.close(); });

describe("a decoration given in the config is there at creation", () => {
  const cases: Array<[string, string, string]> = [
    ["leadingIcon", "leadingIcon", "text-field__leading-icon"],
    ["trailingIcon", "trailingIcon", "text-field__trailing-icon"],
  ];

  for (const [option, member, className] of cases) {
    test(`${option} is rendered and reported`, () => {
      const field = mount({ [option]: ICON }) as never as Record<string, HTMLElement | null>;

      expect(field[member]).not.toBeNull();
      expect(field.element.querySelector(`.mtrl-${className}`)).not.toBeNull();
    });
  }

  test("prefixText is rendered and reported", () => {
    const field = mount({ prefixText: "$" }) as never as Record<string, HTMLElement | null>;

    expect(field.prefixTextElement).not.toBeNull();
    expect(field.prefixTextElement?.textContent).toBe("$");
  });

  test("suffixText is rendered and reported", () => {
    const field = mount({ suffixText: "kg" }) as never as Record<string, HTMLElement | null>;

    expect(field.suffixTextElement).not.toBeNull();
    expect(field.suffixTextElement?.textContent).toBe("kg");
  });
});

// The property and the setters have to stay in step: the property is plain
// (an accessor would be flattened by the next feature's spread) and each
// setter keeps it current through `this`. If they drift, the component reports
// one thing and renders another.
describe("the setters keep the reported element in step with the DOM", () => {
  test("setLeadingIcon adds one to a field that had none", () => {
    const field = mount() as never as Record<string, any>;
    expect(field.leadingIcon).toBeNull();

    field.setLeadingIcon(ICON);

    expect(field.leadingIcon).not.toBeNull();
    expect(field.element.contains(field.leadingIcon)).toBe(true);
  });

  test("removeLeadingIcon clears both the element and the report", () => {
    const field = mount({ leadingIcon: ICON }) as never as Record<string, any>;
    const icon = field.leadingIcon;
    expect(icon).not.toBeNull();

    field.removeLeadingIcon();

    expect(field.leadingIcon).toBeNull();
    expect(field.element.contains(icon)).toBe(false);
  });

  test("setPrefixText replaces the text and reports the same node", () => {
    const field = mount({ prefixText: "$" }) as never as Record<string, any>;

    field.setPrefixText("€");

    expect(field.prefixTextElement.textContent).toBe("€");
    expect(field.element.contains(field.prefixTextElement)).toBe(true);
  });

  test("removeSuffixText clears both", () => {
    const field = mount({ suffixText: "kg" }) as never as Record<string, any>;
    const node = field.suffixTextElement;

    field.removeSuffixText();

    expect(field.suffixTextElement).toBeNull();
    expect(field.element.contains(node)).toBe(false);
  });
});

describe("the setters return the field, so they chain", () => {
  test("each one hands back something carrying the field's own API", () => {
    const field = mount() as never as Record<string, any>;

    const chained = field
      .setLeadingIcon(ICON)
      .setTrailingIcon(ICON)
      .setPrefixText("$")
      .setSuffixText("kg");

    expect(typeof chained.setValue).toBe("function");
    expect(chained.leadingIcon).not.toBeNull();
    expect(chained.suffixTextElement?.textContent).toBe("kg");
  });
});

for (const variant of ["filled", "outlined"] as const) {
  test(`${variant} affixes stay independent through detachment, empty text and teardown`, () => {
    const field = mount({ variant, prefixText: "", suffixText: "" }) as never as Record<string, any>;
    const input = field.input;
    field.setValue("42");
    input.focus();
    expect(field.prefixTextElement).toBeNull();
    expect(field.suffixTextElement).toBeNull();

    expect(field.setPrefixText("$").setSuffixText("kg")).toBe(field);
    const prefix = field.prefixTextElement;
    const suffix = field.suffixTextElement;
    prefix.remove();
    expect(field.setPrefixText("€")).toBe(field);
    expect(field.prefixTextElement).not.toBe(prefix);
    expect(field.suffixTextElement).toBe(suffix);
    expect(field.prefixTextElement.parentNode).toBe(field.field);
    expect(field.removePrefixText().setPrefixText("")).toBe(field);
    expect(field.prefixTextElement.textContent).toBe("");
    expect(field.suffixTextElement.textContent).toBe("kg");
    expect(field.input).toBe(input);
    expect(input.value).toBe("42");
    expect(document.activeElement).toBe(input);
    const lastPrefix = field.prefixTextElement;
    field.destroy();
    expect(lastPrefix.parentNode).toBeNull();
    expect(suffix.parentNode).toBeNull();
  });
}

for (const configured of [true, false]) {
  test(`destroy removes ${configured ? "configured" : "later-added"} decorations in reverse feature order`, () => {
    const field = mount(configured
      ? { leadingIcon: ICON, trailingIcon: ICON, prefixText: "$", suffixText: "kg" }
      : {});
    if (!configured) {
      field.setSuffixText("kg").setLeadingIcon(ICON).setTrailingIcon(ICON).setPrefixText("$");
    }

    const expected = [field.suffixTextElement!, field.prefixTextElement!, field.trailingIcon!, field.leadingIcon!];
    const observer = new MutationObserver(() => {});
    observer.observe(field.field, { childList: true });
    try {
      field.destroy();
      const removed = observer.takeRecords().flatMap(({ removedNodes }) => Array.from(removedNodes));
      expect(removed.filter(node => expected.some(slot => slot === node))).toEqual(expected);
      expect(field.element.isConnected).toBe(false);
    } finally {
      observer.disconnect();
    }
  });
}

test("affix features keep plain properties through composition and the lifecycle receiver", () => {
  const config = { prefix: "site", componentName: "cash" };
  let receiver: unknown;
  const lifecycle = { destroy() { receiver = this; } };
  const element = { ...withElement()(createBase(config)), lifecycle };
  const base = withField(config)(element);
  const decorated = withSuffixText(config)(withPrefixText(config)(base));
  expect(Object.getOwnPropertyDescriptor(decorated, "prefixTextElement")?.get).toBeUndefined();
  expect(Object.getOwnPropertyDescriptor(decorated, "suffixTextElement")?.get).toBeUndefined();
  const finished = { ...decorated };
  expect(finished.setPrefixText("$")).toBe(finished);
  expect(finished.setSuffixText("kg")).toBe(finished);
  const prefix = finished.prefixTextElement!;
  const suffix = finished.suffixTextElement!;
  expect(prefix.className).toBe("site-cash__prefix");
  expect(suffix.className).toBe("site-cash__suffix");
  expect(prefix.parentNode).toBe(base.field);
  expect(suffix.parentNode).toBe(base.field);
  lifecycle.destroy();
  expect(receiver).toBe(lifecycle);
  expect(prefix.parentNode).toBeNull();
  expect(suffix.parentNode).toBeNull();
});

describe("placement is batched", () => {
  test("fields created together are all measured before any is written", async () => {
    const log: string[] = [];
    const fields = [0, 1, 2].map((i) => {
      const field = mount({ prefixText: "$", suffixText: "kg", variant: "outlined" });
      const prefix = field.element.querySelector<HTMLElement>(".mtrl-text-field__prefix")!;
      prefix.getBoundingClientRect = () => { log.push(`read ${i}`); return { width: 10 } as DOMRect; };
      // The write is the prefix's width, as a custom property on the root
      const style = field.element.style;
      const setProperty = style.setProperty.bind(style);
      style.setProperty = (name: string, value: string | null) => {
        if (name === "--mtrl-text-field-prefix-width") log.push(`write ${i}`);
        setProperty(name, value);
      };
      return field;
    });
    await new Promise((r) => setTimeout(r, 0));
    expect(log).toEqual(["read 0", "read 1", "read 2", "write 0", "write 1", "write 2"]);
    for (const field of fields) field.destroy();
  });

  test("a field destroyed before the batch runs is neither measured nor written", async () => {
    const log: string[] = [];
    const field = mount({ prefixText: "$" });
    const prefix = field.element.querySelector<HTMLElement>(".mtrl-text-field__prefix")!;
    prefix.getBoundingClientRect = () => { log.push("read"); return { width: 10 } as DOMRect; };
    field.destroy();
    await new Promise((r) => setTimeout(r, 0));
    expect(log).toEqual([]);
  });
});

// The script sized the input's padding from the affix alone, so beside
// an icon the value was drawn under the icon. It now hands the stylesheet each
// affix's width, and the stylesheet adds what else stands on that side.
describe("the affix widths go to the stylesheet", () => {
  const widths = (el: HTMLElement) => ["prefix", "suffix"].map((affix) => el.style.getPropertyValue(`--mtrl-text-field-${affix}-width`));
  const measured = (field: { element: HTMLElement }, part: string, width: number) => {
    field.element.querySelector<HTMLElement>(`.mtrl-text-field__${part}`)!.getBoundingClientRect = () => ({ width }) as DOMRect;
  };

  test("each affix's measured width is a custom property on the root", async () => {
    const field = mount({ prefixText: "$", suffixText: "kg", leadingIcon: ICON });
    measured(field, "prefix", 9.5);
    measured(field, "suffix", 18);
    await new Promise((r) => setTimeout(r, 0));
    expect(widths(field.element)).toEqual(["9.5px", "18px"]);
    field.destroy();
  });

  test("a field with one affix writes only that one", async () => {
    const field = mount({ suffixText: "kg" });
    measured(field, "suffix", 18);
    await new Promise((r) => setTimeout(r, 0));
    expect(widths(field.element)).toEqual(["", "18px"]);
    field.destroy();
  });

  test("nothing is written on the input or the label: the stylesheet places both", async () => {
    for (const variant of ["filled", "outlined"]) {
      const field = mount({ variant, prefixText: "$", suffixText: "kg", leadingIcon: ICON });
      await new Promise((r) => setTimeout(r, 0));
      field.setValue("12");
      await new Promise((r) => setTimeout(r, 0));
      const label = field.element.querySelector("label") as HTMLElement;
      expect([field.input.style.paddingLeft, field.input.style.paddingRight, label.style.left]).toEqual(["", "", ""]);
      field.destroy();
    }
  });
});
