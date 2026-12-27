import { expect, setSystemTime, test } from "bun:test";
import { timepickerElement } from "../../../src/elements/timepicker";
import { callbacksFixture } from "../callbacks.fixture";

const mount = callbacksFixture();

function setup(value?: string, inline = false) {
  const component = mount(timepickerElement.spec.create({ value, inline, type: "input", format: "12h", showSeconds: true }));
  const dialog = component.picker.dialogElement;
  const click = (part: string) => dialog.querySelector<HTMLElement>(`.mtrl-time-picker__${part}`)!.click();
  const events: string[] = [];
  component.on("input", e => events.push(`input:${e.value}/${e.draftValue}`));
  component.on("change", e => events.push(`change:${e.value}`));
  component.on("confirm", e => events.push(`confirm:${e.value}`));
  component.on("cancel", () => events.push("cancel"));
  component.on("close", () => events.push("close"));
  return { component, click, events };
}

test("dialog OK preserves input, change, confirm and close order", () => {
  const { component, events, click } = setup("09:30:15");
  component.show();
  click("period-pm");
  click("confirm");
  expect(events).toEqual(["input:09:30:15/21:30:15", "change:21:30:15", "confirm:21:30:15", "close"]);
  expect(component.getValue()).toBe("21:30:15");
});

test.each(["dialog", "inline"])("a change listener can clear the time once (%s, #2337)", mode => {
  const inline = mode === "inline";
  const { component, events, click } = setup("09:30:15", inline);
  const clear = () => {
    component.off("change", clear);
    component.setValue("");
  };
  component.on("change", clear);
  component.show();
  click("period-pm");
  if (!inline) click("confirm");
  expect(events).toEqual(inline
    ? ["input:21:30:15/21:30:15", "change:21:30:15"]
    : ["input:09:30:15/21:30:15", "change:21:30:15", "confirm:", "close"]);
  expect(component.getValue()).toBe("");
});

test.each(["input", "script", "fresh"])("an empty dialog opens with a current-time draft (%s, #2338)", source => {
  try {
    setSystemTime(new Date(2026, 11, 27, 8, 1, 2));
    const { component, events, click } = setup(source === "fresh" ? undefined : "09:30:15");
    if (source === "input") {
      component.on("input", () => component.setValue(""));
      component.show();
      click("period-pm");
      click("cancel");
      expect(events.splice(0)).toEqual(["input:09:30:15/21:30:15", "cancel", "close"]);
    } else if (source === "script") component.setValue("");

    setSystemTime(new Date(2026, 11, 27, 14, 7, 18));
    component.show();
    expect(component.getValue()).toBe("");
    const dialog = component.picker.dialogElement;
    const field = (unit: string) => dialog.querySelector<HTMLInputElement>(`[data-type="${unit}"]`)!.value;
    expect([field("hour"), field("minute"), field("second")]).toEqual(["02", "07", "18"]);
    expect(dialog.querySelector(".mtrl-time-picker__period-pm")!.getAttribute("aria-checked")).toBe("true");
    click("confirm");
    expect(events.splice(0)).toEqual(["change:14:07:18", "confirm:14:07:18", "close"]);
    component.show();
    click("confirm");
    expect(events).toEqual(["confirm:14:07:18", "close"]);
  } finally {
    setSystemTime();
  }
});

test("only an empty dialog starts on a selectable step", () => {
  try {
    setSystemTime(new Date(2026, 11, 27, 8, 0));
    const create = (options: Record<string, unknown> = {}) => mount(timepickerElement.spec.create({
      type: "input", format: "24h", minTime: "12:00", maxTime: "14:00", ...options,
    }));
    const dialog = create();
    const draft = (c: typeof dialog) => Array.from(c.picker.dialogElement.querySelectorAll<HTMLInputElement>(
      "input[data-type]",
    ), field => field.value).join(":");
    expect(draft(dialog)).toBe("12:00");
    dialog.show();
    expect(draft(dialog)).toBe("12:00");
    expect(dialog.getValue()).toBe("");
    expect(draft(create({ minTime: "12:57", minuteStep: 7 }))).toBe("13:00");
    expect(draft(create({ inline: true }))).toBe("08:00");
    expect(draft(create({ value: "06:30" }))).toBe("06:30");

    setSystemTime(new Date(2026, 11, 27, 14, 7, 18));
    dialog.close();
    dialog.show();
    expect(draft(dialog)).toBe("14:00");
    expect(draft(create({ maxTime: "18:00", minuteStep: 15 }))).toBe("14:00");
    expect(draft(create({ maxTime: "18:00", showSeconds: true, secondStep: 15 }))).toBe("14:07:15");
    expect(draft(create({ maxTime: "18:00", minTime: "14:07:15" }))).toBe("14:08");
  } finally {
    setSystemTime();
  }
});
