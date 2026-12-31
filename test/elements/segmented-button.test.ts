// test/elements/segmented-button.test.ts
// <m-segmented-button>: the declared segments become the factory's config,
// the `value` property and `change` take the mode's shape, and a changed
// `disabled` applies in place.
import { afterEach, expect, test } from "bun:test";
import { clearGlobalDefaults, setComponentDefaults } from "../../src/core/config/global";
import type { SegmentedButtonComponent } from "../../src/components/segmented-button/types";
import { createElementClass, type ElementHost } from "../../src/elements/define";
import { segmentedButtonElement, type SegmentedButtonElement } from "../../src/components/segmented-button/element";
import { registerStyles } from "../../src/elements/styles";
import { callbacksFixture } from "../components/callbacks.fixture";

afterEach(clearGlobalDefaults);
const mount = callbacksFixture();
const spec = segmentedButtonElement.spec;
type Host = ElementHost<SegmentedButtonComponent>;

const host = (attributes: Record<string, string>, children: string): Host => {
  const element = document.createElement("m-segmented-button");
  for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, value);
  element.innerHTML = children;
  return element as unknown as Host;
};

const create = (element: HTMLElement): SegmentedButtonComponent => {
  const config = { ...spec.config(element) } as Record<string, unknown>;
  for (const [name, attribute] of Object.entries(spec.attributes)) {
    if (!("config" in attribute) || !element.hasAttribute(name)) continue;
    config[attribute.config] = attribute.type === "boolean" ? true : element.getAttribute(name);
  }
  return mount(spec.create(config));
};

const SEGMENTS = '<m-segment value="day">Day</m-segment><m-segment value="week" selected>Week</m-segment><m-segment label="Month"></m-segment>';

const setDefaults = setComponentDefaults as (name: string, config: Record<string, unknown>) => void;
const group = (disabled: boolean): SegmentedButtonElement => {
  if (disabled) setDefaults("segmented-button", { disabled: true });
  registerStyles({ ripple: "", "segmented-button": "" });
  document.defaultView!.customElements.define("m-segmented-button", createElementClass(spec));
  const element = document.createElement("m-segmented-button");
  element.innerHTML = '<m-segment value="a">A</m-segment><m-segment value="b" disabled>B</m-segment>';
  return element;
};

const expectDisabled = (element: SegmentedButtonElement, disabled: boolean) => {
  expect(element.hasAttribute("disabled")).toBe(false);
  expect(element.disabled).toBe(disabled);
  expect(element.component!.isDisabled()).toBe(disabled);
  expect(element.component!.segments.map(segment => segment.isDisabled())).toEqual([disabled, true]);
};

test("a disabled default survives an in-place segment change", async () => {
  const element = group(true);
  document.body.append(element);
  expectDisabled(element, true);
  element.firstElementChild!.setAttribute("label", "First");
  await Promise.resolve();
  expectDisabled(element, true);
});

test("clearing an explicit false restores the disabled default", () => {
  const element = group(true);
  document.body.append(element);
  element.disabled = false;
  expectDisabled(element, false);
  element.disabled = undefined;
  expectDisabled(element, true);
});

test("an explicit false survives a segment edit and a rebuild", async () => {
  const element = group(true);
  element.disabled = false;
  document.body.append(element);
  expectDisabled(element, false);
  element.firstElementChild!.setAttribute("label", "First");
  await Promise.resolve();
  expectDisabled(element, false);
  element.append(document.createElement("m-segment"));
  await Promise.resolve();
  expect(element.component!.segments.map(segment => segment.isDisabled())).toEqual([false, true, false]);
});

test("segment disabled changes made under a disabled group take effect when it is enabled", async () => {
  const element = group(true);
  document.body.append(element);
  element.firstElementChild!.setAttribute("disabled", "");
  element.lastElementChild!.removeAttribute("disabled");
  await Promise.resolve();
  expectDisabled(element, true);
  element.disabled = false;
  expect(element.component!.isDisabled()).toBe(false);
  expect(element.component!.segments.map(segment => segment.isDisabled())).toEqual([true, false]);
});

test("a segment edit restores the disabled attribute after component.enable()", async () => {
  const element = group(false);
  element.setAttribute("disabled", "");
  document.body.append(element);
  const component = element.component!;
  component.enable();
  expect(component.isDisabled()).toBe(false);
  element.firstElementChild!.setAttribute("label", "First");
  await Promise.resolve();
  expect(element.component).toBe(component);
  expect(component.isDisabled()).toBe(true);
  expect(component.segments.map(segment => segment.isDisabled())).toEqual([true, true]);
});

test("a label edit after component.disable() leaves only declared disabled segments off", async () => {
  const element = group(false);
  document.body.append(element);
  const component = element.component!;
  component.disable();
  element.firstElementChild!.setAttribute("label", "First");
  await Promise.resolve();
  expect(element.component).toBe(component);
  component.enable();
  expectDisabled(element, false);
});

for (const disabled of [true, false]) {
  test(`a fieldset leaves the non-form-associated group's own disabled state intact (default: ${disabled})`, () => {
    const element = group(disabled);
    const fieldset = document.createElement("fieldset");
    fieldset.append(element);
    document.body.append(fieldset);
    expectDisabled(element, disabled);
    fieldset.disabled = true;
    expectDisabled(element, disabled);
    fieldset.disabled = false;
    expectDisabled(element, disabled);
  });
}

test("segments read their value, label and selection; the host's value wins over selected", () => {
  expect(spec.config(host({}, SEGMENTS))).toMatchObject({
    segments: [
      { value: "day", text: "Day", selected: false },
      { value: "week", text: "Week", selected: true },
      { value: "Month", text: "Month", selected: false },
    ],
  });
  const chosen = spec.config(host({ value: "day" }, SEGMENTS)) as { segments: { selected: boolean }[] };
  expect(chosen.segments.map((segment) => segment.selected)).toEqual([true, false, false]);
  const multi = spec.config(host({ mode: "multi", value: "day, Month" }, SEGMENTS)) as { segments: { selected: boolean }[] };
  expect(multi.segments.map((segment) => segment.selected)).toEqual([true, false, true]);
});

test("an icon-only segment forwards aria-label, updates it in place, and falls back to its value when absent or blank", () => {
  const el = host(
    { "aria-label": "Price" },
    '<m-segment icon="<svg></svg>" value="p1" aria-label="Inexpensive"></m-segment>'
    + '<m-segment icon="<svg></svg>"></m-segment>'
    + '<m-segment icon="<svg></svg>" value="b" aria-label="   "></m-segment>'
    + '<m-segment value="all">All</m-segment>',
  );
  const config = spec.config(el);
  expect(config).toMatchObject({
    segments: [
      { value: "p1", icon: "<svg></svg>", ariaLabel: "Inexpensive" },
      { value: "1", icon: "<svg></svg>" },
      { value: "b", icon: "<svg></svg>" },
      { value: "all", text: "All" },
    ],
  });
  expect((config as { segments: object[] }).segments[0]).not.toHaveProperty("text");
  expect((config as { segments: object[] }).segments[1]).not.toHaveProperty("ariaLabel");
  expect((config as { segments: object[] }).segments[2]).not.toHaveProperty("ariaLabel");

  const component = create(el);
  expect(component.segments.map((s) => s.element.getAttribute("aria-label"))).toEqual(["Inexpensive", "1", "b", null]);

  const update = spec.observeChildren as (host: Host, component: SegmentedButtonComponent) => boolean;
  const first = el.querySelector('m-segment[value="p1"]')!;
  first.setAttribute("aria-label", "Budget");
  expect(update(el, component)).toBe(true);
  expect(component.segments[0].element.getAttribute("aria-label")).toBe("Budget");

  first.removeAttribute("aria-label");
  expect(update(el, component)).toBe(true);
  expect(component.segments[0].element.getAttribute("aria-label")).toBe("p1");
  expect(component.segments[3].element.getAttribute("aria-label")).toBeNull();
});

test("the value is a string in single mode and an array in multi mode, in the property and in change", () => {
  const single = create(host({ value: "week", "aria-label": "View" }, SEGMENTS));
  expect(single.element.getAttribute("aria-label")).toBe("View");
  expect(spec.properties.value.get(single)).toBe("week");
  const details: unknown[] = [];
  single.on("change", (payload) => details.push(spec.events.change.detail(payload)));
  single.segments[0].element.click();
  expect(details).toEqual([{ value: "day" }]);
  spec.properties.value.set(single, "Month");
  expect(spec.properties.value.get(single)).toBe("Month");
  expect(details).toHaveLength(1);

  const multi = create(host({ mode: "multi" }, SEGMENTS));
  expect(spec.properties.value.get(multi)).toEqual(["week"]);
  const changes: unknown[] = [];
  multi.on("change", (payload) => changes.push(spec.events.change.detail(payload)));
  multi.segments[1].element.click();
  expect(changes).toEqual([{ value: [] }]);
  spec.properties.value.set(multi, ["day", "Month"]);
  expect(spec.properties.value.get(multi)).toEqual(["day", "Month"]);
});

test("off removes a listener added through the element's wrapper", () => {
  const component = create(host({}, SEGMENTS));
  let calls = 0;
  const listener = (): void => void calls++;
  component.on("change", listener);
  component.off("change", listener);
  component.segments[0].element.click();
  expect(calls).toBe(0);
});

test("changed disabled, value, and text apply in place; structural changes rebuild", () => {
  const element = host({}, SEGMENTS);
  const component = create(element);
  const update = spec.observeChildren as (host: Host, component: SegmentedButtonComponent) => boolean;
  element.querySelector('m-segment[value="day"]')!.setAttribute("disabled", "");
  expect(update(element, component)).toBe(true);
  expect(component.segments[0].isDisabled()).toBe(true);
  element.querySelector('m-segment[value="day"]')!.removeAttribute("disabled");
  expect(update(element, component)).toBe(true);
  expect(component.segments[0].isDisabled()).toBe(false);
  element.querySelector('m-segment[value="day"]')!.setAttribute("value", "daily");
  expect(update(element, component)).toBe(true);
  expect(component.segments[0].value).toBe("daily");
  element.querySelector('m-segment[value="daily"]')!.textContent = "Today";
  expect(update(element, component)).toBe(true);
  expect(component.segments[0].element.textContent?.trim()).toBe("Today");
  element.querySelector('m-segment[value="daily"]')!.setAttribute("icon", "<svg></svg>");
  expect(update(element, component)).toBe(false);
});

test("selection semantics map both modes and follow the live value", () => {
  for (const [mode, group, role, value, checked] of [
    ["single", "radiogroup", "radio", "day", ["true", "false", "false"]],
    ["multi", "group", "checkbox", ["day", "Month"], ["true", "false", "true"]],
  ] as const) {
    const component = create(host({ mode, "selection-semantics": "" }, SEGMENTS));
    expect(component.element.getAttribute("role")).toBe(group);
    expect(component.segments.map(({ element }) => element.getAttribute("role"))).toEqual([role, role, role]);
    expect(component.segments.map(({ element }) => element.getAttribute("aria-checked"))).toEqual(["false", "true", "false"]);
    spec.properties.value.set(component, value);
    expect(component.segments.map(({ element }) => element.getAttribute("aria-checked"))).toEqual([...checked]);
    expect(component.segments.every(({ element }) => !element.hasAttribute("aria-pressed"))).toBe(true);
  }
  const legacy = create(host({}, SEGMENTS));
  expect(legacy.element.getAttribute("role")).toBe("group");
  expect(legacy.segments[1].element.getAttribute("aria-pressed")).toBe("true");
  expect(legacy.segments[1].element.hasAttribute("aria-checked")).toBe(false);
});
