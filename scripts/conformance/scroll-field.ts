import type { ScrollFieldComponent, ScrollFieldConfig } from "../../src/components/scroll-field/types";
import type { TimePickerComponent, TimePickerConfig } from "../../src/components/timepicker/types";
import { fieldProperties, part, runFieldFixture } from "./field-fixture";
import type { Case, State } from "./measure";

type StandaloneConfig = {
  scheme?: "light" | "dark";
  size: "small" | "medium" | "large";
  mode?: "scroll" | "input";
  disabled?: boolean;
  disabledItems?: boolean;
};

const mountStandalone: Case["mount"] = (mtrl, host, data) => {
  const { size, mode = "scroll", disabled = false, disabledItems = false } = data as StandaloneConfig;
  const page = window as Window & { fixtureStandaloneScrollField?: ScrollFieldComponent };
  page.fixtureStandaloneScrollField?.destroy();
  const create = mtrl.createScrollField as unknown as (settings: ScrollFieldConfig) => ScrollFieldComponent;
  const values = size === "large"
    ? [1000, 1200, 1400, 1600, 1800]
    : size === "medium"
      ? [100, 120, 140, 160, 180]
      : disabledItems
        ? [10, { value: 11, disabled: true }, 12, { value: 13, disabled: true }, 14]
        : [10, 11, 12, 13, 14];
  const sf = create({
    values,
    value: size === "large" ? 1400 : size === "medium" ? 140 : 12,
    size,
    mode,
    disabled,
    ariaLabel: `Scroll field (${size})`,
  });
  page.fixtureStandaloneScrollField = sf;
  host.append(sf.element);
};

export const standaloneScrollFieldCases: Case[] = [
  { id: "small/rest/light", config: { size: "small", scheme: "light" }, state: "rest" as State },
  { id: "medium/rest/light", config: { size: "medium", scheme: "light" }, state: "rest" as State },
  { id: "large/rest/light", config: { size: "large", scheme: "light" }, state: "rest" as State },
  { id: "small/hover/light", config: { size: "small", scheme: "light" }, state: "hover" as State },
  { id: "small/focus-visible/light", config: { size: "small", scheme: "light" }, state: "focus-visible" as State },
  { id: "small/disabled/light", config: { size: "small", scheme: "light", disabled: true }, state: "rest" as State },
  { id: "small/disabled-items/light", config: { size: "small", scheme: "light", disabledItems: true }, state: "rest" as State },
  { id: "active/rest/light", config: { size: "small", scheme: "light", mode: "input" }, state: "rest" as State },
  { id: "active/disabled/light", config: { size: "small", scheme: "light", mode: "input", disabled: true }, state: "rest" as State },
].map(({ id, config, state }) => {
  const target = ".mtrl-scroll-field";
  const selected = `${target} .mtrl-scroll-field__item[data-selected]`;
  const other = `${target} .mtrl-scroll-field__item:not([data-selected], [data-disabled])`;
  return {
    id,
    mount: mountStandalone,
    config,
    scheme: config.scheme,
    state,
    before: 180,
    parts: [
      part("container", target),
      part("active-container", `${target}[data-active]`),
      part("scroll-list", `${target} .mtrl-scroll-field__list`),
      part("selected-label", `${selected} .mtrl-scroll-field__label`),
      part("unselected-label", `${other} .mtrl-scroll-field__label`),
      part("disabled-label", `${target} [data-disabled] .mtrl-scroll-field__label`),
      part("input", `${target} .mtrl-scroll-field__input`),
    ],
    properties: [...fieldProperties, "caretColor", "outlineOffset", "transform"],
    stateProbe: { target: { selector: target, document: true } },
  };
});

type ScrollConfig = { scheme?: "light" | "dark"; seconds?: boolean; bounded?: boolean; unit: "hour" | "minute" | "second" };

const mount: Case["mount"] = (mtrl, host, data) => {
  const { seconds, bounded } = data as ScrollConfig;
  const page = window as Window & { fixtureScrollPicker?: TimePickerComponent };
  page.fixtureScrollPicker?.destroy();
  const create = mtrl.createTimePicker as unknown as (settings: TimePickerConfig) => TimePickerComponent;
  const picker = create({
    type: "scroll", format: "24h", title: "Select time", value: seconds ? "14:30:25" : "14:30",
    showSeconds: seconds,
    ...(bounded && { minTime: "14:30", maxTime: "14:35" }),
  });
  page.fixtureScrollPicker = picker;
  host.append(picker.element);
  picker.open();
};

const dialog = ".mtrl-time-picker__dialog[open]";
const cases: Case[] = [];
function add(id: string, config: ScrollConfig, state: State = "rest") {
  const target = `${dialog} .mtrl-time-picker__scroll-field[data-type="${config.unit}"][role="spinbutton"]`;
  const selected = `${target} .mtrl-time-picker__scroll-item[data-selected]`;
  const other = `${target} .mtrl-time-picker__scroll-item:not([data-selected], [data-disabled])`;
  const marker = state === "dragged" ? { selector: target + "[data-dragging]", document: true }
    : state === "rest" ? { selector: selected, document: true } : undefined;
  const readsComposite = config.unit === "hour" && (state === "rest" || state === "hover");
  cases.push({
    id, mount, config, scheme: config.scheme, state, before: 180,
    // The audited token is unqualified (rest). The actual hover paint is a
    // colour mix on the container, with no independent state-layer box.
    ...(readsComposite && state === "rest" && {
      declaredGaps: [{
        part: "state-layer",
        reason: "Scroll Field mixes hover colour into the container background; no independent state layer is painted.",
        disposition: "literal" as const,
      }],
    }),
    parts: [
      part("container", target),
      ...(readsComposite ? [part("state-layer composite", target)] : []),
      part("scroll-list", `${target} .mtrl-time-picker__scroll-list`),
      part("selected-label", `${selected} .mtrl-time-picker__scroll-label`),
      part("unselected-label", `${other} .mtrl-time-picker__scroll-label`),
      part("disabled-label", `${target} [data-disabled] .mtrl-time-picker__scroll-label`),
    ],
    properties: [...fieldProperties, "backgroundImage", "boxShadow", "outlineOffset", "transitionDuration", "transform"],
    stateProbe: {
      target: { selector: target, document: true }, marker,
      ...(state === "dragged" && { drag: { x: 0, y: 28 } }),
    },
  });
}
for (const state of ["rest", "hover", "focus-visible", "pressed", "dragged"] as const) {
  for (const scheme of ["light", "dark"] as const) add(`hour/${state}/${scheme}`, { unit: "hour", scheme }, state);
}
add("minute/rest", { unit: "minute" });
add("second/rest", { unit: "second", seconds: true });
add("minute/disabled-items", { unit: "minute", bounded: true });
await runFieldFixture("scroll-field", [...standaloneScrollFieldCases, ...cases], id => {
  if (id.startsWith("active/")) return ["container", "active-container", "input"];
  if (id.startsWith("small/") || id.startsWith("medium/") || id.startsWith("large/")) {
    return ["container", "scroll-list", "selected-label", ...(id === "small/disabled-items/light" ? ["disabled-label"] : [])];
  }
  return ["container", "scroll-list", "selected-label", ...(id === "minute/disabled-items" ? ["disabled-label"] : [])];
}, true);
