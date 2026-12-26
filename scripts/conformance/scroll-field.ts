import type { TimePickerComponent, TimePickerConfig } from "../../src/components/timepicker/types";
import { fieldProperties, part, runFieldFixture } from "./field-fixture";
import type { Case, State } from "./measure";

type ScrollConfig = { scheme?: "light" | "dark"; seconds?: boolean; bounded?: boolean; unit: "hour" | "minute" | "second" };

const mount: Case["mount"] = async (mtrl, host, data) => {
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
  for (let attempt = 0; attempt < 500 && !picker.element.querySelector('.mtrl-time-picker__scroll-field [data-type="hour"][role="spinbutton"]'); attempt++) {
    await new Promise(resolve => setTimeout(resolve, 0));
  }
};

const dialog = ".mtrl-time-picker__dialog[open]";
const cases: Case[] = [];
function add(id: string, config: ScrollConfig, state: State = "rest") {
  const target = `${dialog} .mtrl-time-picker__scroll-field [data-type="${config.unit}"][role="spinbutton"]`;
  const selected = `${target} .mtrl-scroll-field__item[data-selected]`;
  const other = `${target} .mtrl-scroll-field__item:not([data-selected], [data-disabled])`;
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
      part("scroll-list", `${target} .mtrl-scroll-field__list`),
      part("selected-label", `${selected} .mtrl-scroll-field__label`),
      part("unselected-label", `${other} .mtrl-scroll-field__label`),
      part("disabled-label", `${target} [data-disabled] .mtrl-scroll-field__label`),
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
await runFieldFixture("timepicker", cases, id => ["container", "scroll-list", "selected-label",
  ...(id === "minute/disabled-items" ? ["disabled-label"] : []),
]);
