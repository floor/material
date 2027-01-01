// test/elements/form-state.test.ts
//
// The form restoration envelope in elements/define: states written by the
// elements are tagged with their host's real localName; only an envelope for
// this host (or a raw untagged browser state) may restore; refused states do
// not queue, dirty or sync; a state delivered before build is decoded and
// queued, then re-checked by acceptsState at build time.
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { JSDOM } from "jsdom";
import { elements } from "../../src/elements";
import { describe as describeAdapter } from "../../src/elements/adapter";
import {
  createElementClass, type ElementComponent, type ElementSpec, type FormSpec,
} from "../../src/elements/define";
import { sliderElement, type SliderElement } from "../../src/elements/slider";
import { scrollFieldElement, type ScrollFieldElement } from "../../src/elements/scroll-field";
import { textFieldElement, type TextFieldElement } from "../../src/elements/text-field";
import { clearGlobalDefaults, setComponentDefaults } from "../../src/core/config/global";
import { registerStyles } from "../../src/elements/styles";
import { installGlobals } from "../dom-globals";

const PREFIX = "\x1em1:";
const SEP = "\x1f";
const tagState = (tag: string, raw: string): string => `${PREFIX}${tag}${SEP}${raw}`;

type Write = { host: HTMLElement; args: unknown[] };
type ProbeComponent = ElementComponent & { value: string; restored: string[]; disabled: boolean };
type ProbeElement = HTMLElement & {
  component: ProbeComponent | null;
  dirty: boolean;
  value: string;
  formStateRestoreCallback(state: unknown): void;
  formDisabledCallback(disabled: boolean): void;
  formResetCallback(): void;
};

let dom: JSDOM;
let restore: () => void;
let writes: Write[] = [];
const validity = new WeakMap<HTMLElement, ValidityStateFlags>();
let tagSeq = 0;

beforeAll(() => {
  dom = new JSDOM("<!doctype html><body></body>", { url: "http://localhost/", pretendToBeVisual: true });
  const w = dom.window;
  restore = installGlobals({
    window: w,
    document: w.document,
    customElements: w.customElements,
    HTMLElement: w.HTMLElement,
    Element: w.Element,
    Node: w.Node,
    Event: w.Event,
    CustomEvent: w.CustomEvent,
    MutationObserver: w.MutationObserver,
    getComputedStyle: w.getComputedStyle.bind(w),
    requestAnimationFrame: w.requestAnimationFrame.bind(w),
    cancelAnimationFrame: w.cancelAnimationFrame.bind(w),
  });
  // JSDOM exposes attachInternals without implementing setFormValue; record
  // the writes each element sends to it.
  Object.defineProperty(w.HTMLElement.prototype, "attachInternals", {
    configurable: true,
    value: function (this: HTMLElement) {
      const host = this;
      return {
        setFormValue(...args: unknown[]) { writes.push({ host, args }); },
        setValidity(flags: ValidityStateFlags) { validity.set(host, flags); },
        validity: { valid: true, customError: false },
      };
    },
  });
  registerStyles({ ripple: "", slider: "", "scroll-field": "", "text-field": "" });
  w.customElements.define("fs-scroll-field", createElementClass(scrollFieldElement.spec));
  w.customElements.define("fs-text-field", createElementClass(textFieldElement.spec));
  const SliderClass = createElementClass(sliderElement.spec);
  w.customElements.define("fs-slider", SliderClass);
});

const flush = async (): Promise<void> => {
  await Promise.resolve();
  await Promise.resolve();
};

afterAll(() => {
  restore();
  dom.window.close();
});

afterEach(async () => {
  clearGlobalDefaults();
  document.body.replaceChildren();
  await flush();
});

beforeEach(async () => {
  document.body.replaceChildren();
  await flush();
  writes = [];
});

type ProbeOptions = {
  value?: (value: string) => string | FormData | null;
  state?: (value: string) => string | null;
  omitState?: boolean;
  acceptsState?: (host: HTMLElement, component: ProbeComponent | null, state?: string) => boolean;
};

function defineProbe(options: ProbeOptions = {}): string {
  const tag = `fs-probe-${++tagSeq}`;
  const form: FormSpec<ProbeComponent> = {
    value: (c) => (options.value ? options.value(c.value) : c.value),
    restore: (c, state) => {
      c.restored.push(state);
      c.value = state;
    },
    disable: (c, disabled) => { c.disabled = disabled; },
  };
  if (!options.omitState) form.state = (c) => (options.state ? options.state(c.value) : c.value);
  if (options.acceptsState) form.acceptsState = options.acceptsState;
  const spec: ElementSpec<ProbeComponent> = {
    name: "probe",
    create: (config) => {
      const element = document.createElement("div");
      return {
        element,
        destroy: () => {},
        value: String(config.seed ?? ""),
        restored: [],
        disabled: false,
      };
    },
    styles: [],
    attributes: { seed: { type: "string", config: "seed" } },
    properties: { value: { get: (c) => c.value, set: (c, value) => { c.value = String(value); } } },
    form,
  };
  dom.window.customElements.define(tag, createElementClass(spec));
  return tag;
}

const create = (tag: string, seed = "seed", extra: Record<string, string> = {}): ProbeElement => {
  const host = document.createElement(tag) as ProbeElement;
  host.setAttribute("seed", seed);
  for (const [name, value] of Object.entries(extra)) host.setAttribute(name, value);
  return host;
};

const mount = (tag: string, seed = "seed", extra: Record<string, string> = {}): ProbeElement => {
  const host = create(tag, seed, extra);
  document.body.append(host);
  return host;
};

const writesFor = (host: HTMLElement): unknown[][] => writes.filter((write) => write.host === host).map((write) => write.args);
const lastWrite = (host: HTMLElement): unknown[] | undefined => writesFor(host).at(-1);

const sliderHost = (attrs: Record<string, string>): SliderElement & ProbeElement => {
  const host = document.createElement("fs-slider") as SliderElement & ProbeElement;
  host.setAttribute("aria-label", "Volume");
  for (const [name, value] of Object.entries(attrs)) host.setAttribute(name, value);
  return host;
};

const slider = (attrs: Record<string, string>): SliderElement & ProbeElement => {
  const host = sliderHost(attrs);
  document.body.append(host);
  return host;
};

test("the scroll field keeps its adapter names and live disabled property", () => {
  const { attributes, properties, events, writeOrder, shadowedBy } = describeAdapter(scrollFieldElement.spec);
  expect([...attributes.keys()]).toEqual([
    "defaultValues", "defaultValue", "loop", "size", "sizing", "defaultMode", "inputMode", "label",
    "defaultLabelPosition", "defaultLabelAlign", "ariaLabel", "allowTextInput", "defaultDisabled", "required", "error",
  ]);
  expect(properties).toEqual(["value", "values", "mode", "disabled", "labelPosition", "labelAlign"]);
  expect(writeOrder).toEqual(["values", "value", "mode", "disabled", "labelPosition", "labelAlign"]);
  expect(events).toEqual(["change", "input", "mode"]);
  expect([...shadowedBy.keys()]).toEqual(["values", "value", "mode", "label-position", "label-align", "disabled"]);
});

describe("scroll field disabled before connection", () => {
  test.each([true, false])("a later disabled attribute change to %p wins over a pending property", disabled => {
    const host = document.createElement("fs-scroll-field") as ScrollFieldElement;
    expect(host.disabled).toBeUndefined();
    host.disabled = !disabled;
    expect(host.disabled).toBe(!disabled);
    host.setAttribute("disabled", "");
    if (!disabled) host.removeAttribute("disabled");
    document.body.append(host);
    expect(host.hasAttribute("disabled")).toBe(disabled);
    expect(host.disabled).toBe(disabled);
    expect(host.isDisabled()).toBe(disabled);
  });

  test("a disabled property set before registration wins over the markup on upgrade", () => {
    const tag = "fs-scroll-before-definition";
    document.body.innerHTML = `<${tag} disabled></${tag}>`;
    const host = document.body.firstElementChild as ScrollFieldElement;
    host.disabled = false;
    customElements.define(tag, createElementClass(scrollFieldElement.spec));
    expect(host.hasAttribute("disabled")).toBe(false);
    expect(host.disabled).toBe(false);
    expect(host.isDisabled()).toBe(false);
  });

  test("a pre-upgrade disabled property survives later attribute changes while disconnected", () => {
    const tag = "fs-scroll-detached-upgrade";
    const host = document.createElement(tag) as ScrollFieldElement;
    host.setAttribute("disabled", "");
    host.disabled = false;
    customElements.define(tag, createElementClass(scrollFieldElement.spec));
    customElements.upgrade(host);
    expect(host).toBeInstanceOf(customElements.get(tag)!);
    expect(Object.hasOwn(host, "disabled")).toBe(true);
    expect(host.component).toBeNull();
    host.removeAttribute("disabled");
    host.setAttribute("disabled", "");
    document.body.append(host);
    expect(host.hasAttribute("disabled")).toBe(false);
    expect(host.disabled).toBe(false);
    expect(host.isDisabled()).toBe(false);
  });

  test.each([true, false])("a detached rebuild respects a later disabled attribute change to %p", disabled => {
    const form = document.body.appendChild(document.createElement("form"));
    const host = document.createElement("fs-scroll-field") as ScrollFieldElement;
    host.toggleAttribute("disabled", !disabled);
    form.append(host);
    expect(host.isDisabled()).toBe(!disabled);
    const previous = host.component;
    host.remove();
    host.setAttribute("size", "large");
    host.toggleAttribute("disabled", disabled);
    form.append(host);
    expect(host.component).not.toBe(previous);
    expect(host.hasAttribute("disabled")).toBe(disabled);
    expect(host.disabled).toBe(disabled);
    expect(host.isDisabled()).toBe(disabled);
  });

  test.each([
    ["mode", "input", "mode", "input"],
    ["values", "3,4", "values", [{ value: 3 }, { value: 4 }]],
    ["label-position", "bottom", "labelPosition", "bottom"],
    ["label-align", "end", "labelAlign", "end"],
  ] as const)("a detached rebuild respects a later %s attribute change", (attribute, value, property, expected) => {
    const host = document.createElement("fs-scroll-field") as ScrollFieldElement;
    host.setAttribute("values", "1,2");
    host.setAttribute("label", "Quantity");
    document.body.append(host);
    const previous = host.component;
    host.remove();
    host.setAttribute("size", "large");
    host.setAttribute(attribute, value);
    document.body.append(host);
    expect(host.component).not.toBe(previous);
    expect(host[property]).toEqual(expected);
  });

  test.each([true, false])("the last detached mode write wins, property last: %p", propertyLast => {
    const host = document.createElement("fs-scroll-field") as ScrollFieldElement;
    host.setAttribute("values", "1,2");
    document.body.append(host);
    host.remove();
    host.setAttribute("size", "large");
    expect(host.component).toBeNull();
    if (!propertyLast) host.mode = "scroll";
    host.setAttribute("mode", "input");
    if (propertyLast) host.mode = "scroll";
    document.body.append(host);
    expect(host.getMode()).toBe(propertyLast ? "scroll" : "input");
  });

  test("disabled set before connection reflects on connection and survives a size rebuild", () => {
    const host = document.createElement("fs-scroll-field") as ScrollFieldElement;
    host.disabled = true;
    expect(host.disabled).toBe(true);
    document.body.append(host);
    expect(host.hasAttribute("disabled")).toBe(true);
    expect(host.disabled).toBe(true);
    expect(host.isDisabled()).toBe(true);
    const previous = host.component;
    host.setAttribute("size", "large");
    expect(host.component).not.toBe(previous);
    expect(host.isDisabled()).toBe(true);
  });

  test("clearing disabled before connection removes the attribute on connection", () => {
    const host = document.createElement("fs-scroll-field") as ScrollFieldElement;
    host.setAttribute("disabled", "");
    host.disabled = false;
    expect(host.disabled).toBe(false);
    document.body.append(host);
    expect(host.hasAttribute("disabled")).toBe(false);
    expect(host.disabled).toBe(false);
    expect(host.isDisabled()).toBe(false);
  });
});

test("an actual input edit survives a detached rebuild and a new default", () => {
  const form = document.body.appendChild(document.createElement("form"));
  const host = document.createElement("fs-text-field") as TextFieldElement;
  host.setAttribute("value", "initial");
  form.append(host);
  const input = host.component!.input;
  input.value = "edited";
  input.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
  expect(host.dirty).toBe(true);
  host.remove();
  host.setAttribute("type", "multiline");
  expect(host.component).toBeNull();
  host.setAttribute("value", "new default");
  form.append(host);
  expect(host.component!.input.value).toBe("edited");
  expect(lastWrite(host)?.[0]).toBe("edited");
});

describe("disabled fieldsets", () => {
  test("every form-associated element has a disable hook", () => {
    for (const { spec } of Object.values(elements)) {
      if ("form" in spec && spec.form) expect(typeof spec.form.disable).toBe("function");
    }
  });

  // JSDOM does not match :disabled on form-associated custom elements.
  const inFieldset = (host: HTMLElement) => {
    const fieldset = document.createElement("fieldset");
    fieldset.disabled = true;
    fieldset.append(host);
    const matches = host.matches.bind(host);
    host.matches = selector => selector === ":disabled"
      ? fieldset.disabled || host.hasAttribute("disabled")
      : matches(selector);
    document.body.append(fieldset);
    return fieldset;
  };

  const release = (fieldset: HTMLFieldSetElement, host: HTMLElement): void => {
    fieldset.disabled = false;
    // The browser only reports a change when the effective state changes.
    if (!host.matches(":disabled")) (host as ProbeElement).formDisabledCallback(false);
  };

  test("release restores required validity without an edit", () => {
    const host = document.createElement("fs-text-field") as TextFieldElement;
    host.setAttribute("required", "");
    const fieldset = inFieldset(host);
    expect(host.component!.input.disabled).toBe(true);
    release(fieldset, host);
    expect(host.component!.input.disabled).toBe(false);
    expect(validity.get(host)?.valueMissing).toBe(true);
  });

  test("release restores the scroll field's entry without an edit", () => {
    const host = document.createElement("fs-scroll-field") as ScrollFieldElement;
    host.setAttribute("values", "1,2");
    host.setAttribute("value", "1");
    const fieldset = inFieldset(host);
    expect(lastWrite(host)?.[0]).toBeNull();
    const events: string[] = [];
    for (const type of ["input", "change"]) host.addEventListener(type, event => events.push(event.type));
    const count = writesFor(host).length;
    release(fieldset, host);
    expect(lastWrite(host)?.[0]).toBe("1");
    expect(writesFor(host)).toHaveLength(count + 1);
    expect(events).toEqual([]);
    expect(host.dirty).toBe(false);
  });

  test.each([false, true])("clearing scroll field disabled under a fieldset, own attribute %p", own => {
    const host = document.createElement("fs-scroll-field") as ScrollFieldElement;
    host.toggleAttribute("disabled", own);
    const fieldset = inFieldset(host);
    host.disabled = false;
    expect(host.hasAttribute("disabled")).toBe(false);
    expect(host.component!.isDisabled()).toBe(true);
    release(fieldset, host);
    expect(host.disabled).toBe(false);
  });

  test.each([false, true])("setting scroll field disabled through the component to %p", disabled => {
    const host = document.createElement("fs-scroll-field") as ScrollFieldElement;
    host.setAttribute("values", "1,2");
    host.setAttribute("value", "1");
    const fieldset = inFieldset(host);
    host.component!.setDisabled(disabled);
    expect(host.component!.isDisabled()).toBe(true);
    expect(host.hasAttribute("disabled")).toBe(disabled);
    release(fieldset, host);
    expect(host.component!.isDisabled()).toBe(disabled);
    expect(lastWrite(host)?.[0]).toBe(disabled ? null : "1");
  });

  test.each([false, true])("a rebuilt slider follows fieldset release with default %p", disabled => {
    if (disabled) setComponentDefaults("slider", { disabled: true });
    const host = sliderHost({ value: "30" });
    const fieldset = inFieldset(host);
    const events: string[] = [];
    for (const type of ["input", "change"]) host.addEventListener(type, event => events.push(event.type));
    const previous = host.component;
    host.setAttribute("orientation", "vertical");
    expect(host.component).not.toBe(previous);
    expect(host.component!.isDisabled()).toBe(true);
    expect(host.disabled).toBe(disabled);
    host.formDisabledCallback(true);
    expect(host.component!.isDisabled()).toBe(true);
    release(fieldset, host);
    expect(host.component!.isDisabled()).toBe(disabled);
    expect(host.disabled).toBe(disabled);
    expect(events).toEqual([]);
  });

  test.each(["attribute", "fieldset"])("removing only the %s keeps the slider disabled", removed => {
    const host = sliderHost({ disabled: "" });
    const fieldset = inFieldset(host);
    host.formDisabledCallback(true);
    if (removed === "attribute") host.removeAttribute("disabled");
    else fieldset.disabled = false;
    expect(host.matches(":disabled")).toBe(true);
    expect(host.component!.isDisabled()).toBe(true);
    expect(host.disabled).toBe(removed === "fieldset");
  });

  test("writing back the scroll field's own disabled state does not carry the fieldset's state", () => {
    const host = document.createElement("fs-scroll-field") as ScrollFieldElement;
    const fieldset = inFieldset(host);
    expect(host.isDisabled()).toBe(true);
    host.disabled = host.disabled;
    expect(host.disabled).toBe(false);
    expect(host.isDisabled()).toBe(true);
    release(fieldset, host);
    expect(host.isDisabled()).toBe(false);
    expect(host.hasAttribute("disabled")).toBe(false);
    expect(host.disabled).toBe(false);
  });
});

describe("form state envelope", () => {
  test("sync wraps only a non-null state, including empty, and keeps value/null/1-arg calls", () => {
    const rawTag = defineProbe({ state: () => "raw", value: () => "value" });
    const rawHost = mount(rawTag);
    expect(lastWrite(rawHost)).toEqual(["value", tagState(rawTag, "raw")]);

    const emptyTag = defineProbe({ state: () => "", value: () => "value" });
    const emptyHost = mount(emptyTag);
    expect(lastWrite(emptyHost)).toEqual(["value", tagState(emptyTag, "")]);

    const nullTag = defineProbe({ state: () => null, value: () => "value" });
    const nullHost = mount(nullTag);
    expect(lastWrite(nullHost)).toEqual(["value", null]);
    expect(lastWrite(nullHost)).toHaveLength(2);

    const oneArgTag = defineProbe({ omitState: true, value: () => "value" });
    const oneArgHost = mount(oneArgTag);
    expect(lastWrite(oneArgHost)).toEqual(["value"]);
    expect(lastWrite(oneArgHost)).toHaveLength(1);

    const nullValueTag = defineProbe({ state: () => "raw", value: () => null });
    const nullValueHost = mount(nullValueTag);
    expect(lastWrite(nullValueHost)).toEqual([null, tagState(nullValueTag, "raw")]);
    expect(lastWrite(nullValueHost)).toHaveLength(2);
  });

  test("a tagged own state restores its raw string and resyncs tagged", () => {
    const tag = defineProbe();
    const host = mount(tag, "seed");
    expect(lastWrite(host)).toEqual(["seed", tagState(tag, "seed")]);
    host.formStateRestoreCallback(tagState(tag, "restored"));
    expect(host.component?.restored).toEqual(["restored"]);
    expect(host.value).toBe("restored");
    expect(host.dirty).toBe(true);
    expect(lastWrite(host)).toEqual(["restored", tagState(tag, "restored")]);
  });

  test("foreign and malformed envelopes are refused before dirty, queue or sync", () => {
    const tag = defineProbe({ acceptsState: () => true });
    const bad = [
      tagState("fs-other", "other-state"),
      `${PREFIX}${tag}`,
      `${PREFIX}${SEP}other-state`,
      `${PREFIX}${tag}-x${SEP}other-state`,
      PREFIX,
      `${PREFIX}${tag}${SEP}other-state`.replace(SEP, ""),
    ];
    for (const state of bad) {
      const host = mount(tag, "seed");
      const count = writesFor(host).length;
      host.formStateRestoreCallback(state);
      expect(host.component?.restored, JSON.stringify(state)).toEqual([]);
      expect(host.value, JSON.stringify(state)).toBe("seed");
      expect(host.dirty, JSON.stringify(state)).toBe(false);
      expect(writesFor(host).length, JSON.stringify(state)).toBe(count);
      expect(lastWrite(host), JSON.stringify(state)).toEqual(["seed", tagState(tag, "seed")]);
    }
  });

  test("raw untagged strings, including empty and legacy keep-checked values, stay raw", () => {
    const tag = defineProbe();
    for (const raw of [
      "Browser value",
      "",
      "checked",
      "unchecked",
      "beta",
      "line\nbreak",
      "\x1eplain",
      `${PREFIX.slice(0, -2)}m2:${tag}${SEP}other-state`,
      `\x1e${tag}${SEP}other-state`,
      `foo${PREFIX}bar${SEP}x`,
    ]) {
      const host = mount(tag, "seed");
      host.formStateRestoreCallback(raw);
      expect(host.component?.restored, JSON.stringify(raw)).toEqual([raw]);
      expect(host.value, JSON.stringify(raw)).toBe(raw);
      expect(host.dirty, JSON.stringify(raw)).toBe(true);
      expect(lastWrite(host), JSON.stringify(raw)).toEqual([raw, tagState(tag, raw)]);
    }
  });

  test("delivery before build refuses foreign states and queues/runs an own state at build", () => {
    const tag = defineProbe({ state: (value) => value });
    const own = create(tag, "seed");
    own.formStateRestoreCallback(tagState(tag, "queued"));
    expect(own.dirty).toBe(false);
    expect(writesFor(own)).toEqual([]);
    document.body.append(own);
    expect(own.component?.restored).toEqual(["queued"]);
    expect(own.value).toBe("queued");
    expect(own.dirty).toBe(true);
    expect(lastWrite(own)).toEqual(["queued", tagState(tag, "queued")]);

    const foreign = create(tag, "seed");
    foreign.formStateRestoreCallback(tagState("fs-other", "foreign"));
    expect(foreign.dirty).toBe(false);
    document.body.append(foreign);
    expect(foreign.component?.restored).toEqual([]);
    expect(foreign.value).toBe("seed");
    expect(foreign.dirty).toBe(false);
    expect(lastWrite(foreign)).toEqual(["seed", tagState(tag, "seed")]);
  });

  test("acceptsState is checked again at build time with the component", () => {
    const calls: Array<{ component: ProbeComponent | null; state: string | undefined }> = [];
    const tag = defineProbe({
      state: (value) => value,
      acceptsState: (host, component, state) => {
        calls.push({ component, state });
        return host.hasAttribute("accept");
      },
    });
    const host = create(tag, "seed", { accept: "" });
    host.formStateRestoreCallback(tagState(tag, "queued"));
    expect(host.dirty).toBe(false);
    host.removeAttribute("accept");
    document.body.append(host);
    expect(calls.some((call) => call.component === null && call.state === "queued")).toBe(true);
    expect(calls.some((call) => call.component !== null && call.state === "queued")).toBe(true);
    expect(host.component?.restored).toEqual([]);
    expect(host.value).toBe("seed");
    expect(host.dirty).toBe(false);
    expect(lastWrite(host)).toEqual(["seed", tagState(tag, "seed")]);

    const retained = defineProbe({
      state: (value) => value,
      acceptsState: (host) => host.hasAttribute("accept"),
    });
    const kept = create(retained, "seed", { accept: "" });
    kept.formStateRestoreCallback(tagState(retained, "kept"));
    document.body.append(kept);
    expect(kept.component?.restored).toEqual(["kept"]);
    expect(kept.value).toBe("kept");
    expect(kept.dirty).toBe(true);
    expect(lastWrite(kept)).toEqual(["kept", tagState(retained, "kept")]);
  });

  test("range slider restores exactly two finite numbers or nothing, never half", () => {
    const initial = slider({ range: "", value: "20", "second-value": "80" });
    expect([initial.value, initial.secondValue]).toEqual([20, 80]);
    for (const raw of ["50", "50 ", " 50", "50 NaN", "NaN 80", "50 80 90", "50  80", "50 80x", "50 Infinity", "\t 70", "50\t 70", "50\t 70 "]) {
      const host = slider({ range: "", value: "20", "second-value": "80" });
      host.formStateRestoreCallback(tagState("fs-slider", raw));
      expect([host.value, host.secondValue], raw).toEqual([20, 80]);
    }
    for (const raw of ["30 70", "\t", "70 ", " 70"]) {
      const host = slider({ value: "20" });
      host.formStateRestoreCallback(tagState("fs-slider", raw));
      expect(Number(host.value), raw).toBe(20);
    }
    const valid = slider({ range: "", value: "20", "second-value": "80" });
    valid.formStateRestoreCallback(tagState("fs-slider", "30 70"));
    expect([valid.value, valid.secondValue]).toEqual([30, 70]);
    const raw = slider({ range: "", value: "20", "second-value": "80" });
    raw.formStateRestoreCallback("30 70");
    expect([raw.value, raw.secondValue]).toEqual([30, 70]);
  });
  test("a refused restoration does not dirty a slider before or after mount and later attributes still apply", () => {
    const mounted = slider({ range: "", value: "20", "second-value": "80" });
    const writesBefore = writesFor(mounted).length;
    mounted.formStateRestoreCallback(tagState("fs-slider", "50"));
    expect([mounted.value, mounted.secondValue]).toEqual([20, 80]);
    expect(mounted.dirty).toBe(false);
    expect(writesFor(mounted).length).toBe(writesBefore);
    mounted.setAttribute("value", "25");
    mounted.setAttribute("second-value", "75");
    expect([mounted.value, mounted.secondValue]).toEqual([25, 75]);

    const beforeMount = sliderHost({ range: "", value: "20", "second-value": "80" });
    beforeMount.formStateRestoreCallback(tagState("fs-slider", "50"));
    document.body.append(beforeMount);
    expect([beforeMount.value, beforeMount.secondValue]).toEqual([20, 80]);
    expect(beforeMount.dirty).toBe(false);
    beforeMount.setAttribute("value", "25");
    beforeMount.setAttribute("second-value", "75");
    expect([beforeMount.value, beforeMount.secondValue]).toEqual([25, 75]);
  });

  test("restore return value is ignored: a custom checkbox returning false for unchecked still restores and dirties before and after mount", () => {
    type CheckComponent = ElementComponent & { checked: boolean };
    type CheckElement = HTMLElement & {
      component: CheckComponent | null;
      dirty: boolean;
      formStateRestoreCallback(state: unknown): void;
    };
    const tag = `fs-check-${++tagSeq}`;
    const spec: ElementSpec<CheckComponent> = {
      name: "check",
      create: () => ({ element: document.createElement("div"), destroy: () => {}, checked: true }),
      styles: [],
      form: {
        value: (c) => (c.checked ? "yes" : null),
        state: (c) => (c.checked ? "checked" : "unchecked"),
        restore: (c, s) => (c.checked = s === "checked"),
      },
    };
    customElements.define(tag, createElementClass(spec));

    // After mount: starts checked ("yes"), restores "unchecked" -> submits null and dirties
    const mounted = document.createElement(tag) as CheckElement;
    document.body.append(mounted);
    expect(lastWrite(mounted)).toEqual(["yes", tagState(tag, "checked")]);
    mounted.formStateRestoreCallback(tagState(tag, "unchecked"));
    expect(mounted.component?.checked).toBe(false);
    expect(mounted.dirty).toBe(true);
    expect(lastWrite(mounted)).toEqual([null, tagState(tag, "unchecked")]);

    // Before mount: restores "unchecked" before append -> submits null and dirties on build
    const beforeMount = document.createElement(tag) as CheckElement;
    beforeMount.formStateRestoreCallback(tagState(tag, "unchecked"));
    expect(beforeMount.dirty).toBe(false);
    document.body.append(beforeMount);
    expect(beforeMount.component?.checked).toBe(false);
    expect(beforeMount.dirty).toBe(true);
    expect(lastWrite(beforeMount)).toEqual([null, tagState(tag, "unchecked")]);
  });

});
