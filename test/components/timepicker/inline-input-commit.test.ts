import { describe, expect, test } from "bun:test";
import createTimePicker from "../../../src/components/timepicker";
import { TIME_FORMAT, TIME_PICKER_TYPE, type TimePickerConfig } from "../../../src/components/timepicker/types";
import { defineTimepicker, type TimepickerElement } from "../../../src/elements/timepicker";
import { registerStyles } from "../../../src/elements/styles";
import { callbacksFixture } from "../callbacks.fixture";

const mount = callbacksFixture();

type Snapshot = {
  event: "input" | "change" | "confirm" | "cancel";
  source: "listener" | "callback";
  value: string;
  draftValue?: string;
  getter: string;
  formValue: FormDataEntryValue | null;
};

const setupFactory = (config: TimePickerConfig = {}) => {
  const log: Snapshot[] = [];
  const form = document.createElement("form");
  document.body.append(form);
  let picker!: ReturnType<typeof createTimePicker>;
  const submitted = () => new window.FormData(form).get("appointment");

  picker = mount(createTimePicker({
    inline: true,
    value: "09:30",
    name: "appointment",
    type: TIME_PICKER_TYPE.INPUT,
    format: TIME_FORMAT.AMPM,
    ...config,
    onInput: ({ value, draftValue }) => {
      log.push({ event: "input", source: "callback", value, draftValue, getter: picker.getValue(), formValue: submitted() });
    },
    onChange: ({ value }) => {
      log.push({ event: "change", source: "callback", value, getter: picker.getValue(), formValue: submitted() });
    },
    onConfirm: ({ value }) => {
      log.push({ event: "confirm", source: "callback", value, getter: picker.getValue(), formValue: submitted() });
    },
  }));
  form.append(picker.element);

  picker.on("input", ({ value, draftValue }) => {
    log.push({ event: "input", source: "listener", value, draftValue, getter: picker.getValue(), formValue: submitted() });
  });
  picker.on("change", ({ value }) => {
    log.push({ event: "change", source: "listener", value, getter: picker.getValue(), formValue: submitted() });
  });
  picker.on("confirm", ({ value }) => {
    log.push({ event: "confirm", source: "listener", value, getter: picker.getValue(), formValue: submitted() });
  });
  picker.on("cancel", () => {
    log.push({ event: "cancel", source: "listener", value: picker.getValue(), getter: picker.getValue(), formValue: submitted() });
  });

  const period = (name: "am" | "pm") =>
    picker.dialogElement.querySelector<HTMLElement>(`.mtrl-time-picker__period-${name}`)!;
  const field = (unit: "hour" | "minute" | "second") =>
    picker.dialogElement.querySelector<HTMLInputElement>(`[data-type="${unit}"]`)!;
  const spin = (label: string) =>
    picker.dialogElement.querySelector<HTMLElement>(`[role="spinbutton"][aria-label="${label}"]`)!;

  return { picker, form, log, submitted, period, field, spin };
};

describe("inline time picker commits before input (#2336)", () => {
  test("factory inline AM/PM click commits before input, then emits one change", () => {
    const p = setupFactory();
    p.period("pm").click();

    const listenerEvents = p.log.filter((e) => e.source === "listener");
    const callbackEvents = p.log.filter((e) => e.source === "callback");
    expect(listenerEvents).toEqual([
      { event: "input", source: "listener", value: "21:30", draftValue: "21:30", getter: "21:30", formValue: "21:30" },
      { event: "change", source: "listener", value: "21:30", getter: "21:30", formValue: "21:30" },
    ]);
    expect(callbackEvents).toEqual([
      { event: "input", source: "callback", value: "21:30", draftValue: "21:30", getter: "21:30", formValue: "21:30" },
      { event: "change", source: "callback", value: "21:30", getter: "21:30", formValue: "21:30" },
    ]);

    // Re-selecting the same period emits nothing.
    p.log.length = 0;
    p.period("pm").click();
    expect(p.log).toEqual([]);
  });

  test("factory inline AM/PM keyboard selection (ArrowRight, Space, Enter) commits before input", () => {
    const p = setupFactory({ value: "09:30" });
    p.period("am").dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true, cancelable: true }));
    expect(p.log.filter((e) => e.source === "listener")).toEqual([
      { event: "input", source: "listener", value: "21:30", draftValue: "21:30", getter: "21:30", formValue: "21:30" },
      { event: "change", source: "listener", value: "21:30", getter: "21:30", formValue: "21:30" },
    ]);

    p.log.length = 0;
    p.period("am").dispatchEvent(new KeyboardEvent("keydown", { key: " ", bubbles: true, cancelable: true }));
    expect(p.log.filter((e) => e.source === "listener")).toEqual([
      { event: "input", source: "listener", value: "09:30", draftValue: "09:30", getter: "09:30", formValue: "09:30" },
      { event: "change", source: "listener", value: "09:30", getter: "09:30", formValue: "09:30" },
    ]);

    p.log.length = 0;
    p.period("pm").dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
    expect(p.log.filter((e) => e.source === "listener")).toEqual([
      { event: "input", source: "listener", value: "21:30", draftValue: "21:30", getter: "21:30", formValue: "21:30" },
      { event: "change", source: "listener", value: "21:30", getter: "21:30", formValue: "21:30" },
    ]);
  });

  test("factory inline arrow step in input mode commits before input, then emits one change", () => {
    const p = setupFactory({ value: "09:30" });
    p.field("minute").dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowUp", bubbles: true, cancelable: true }));
    expect(p.log.filter((e) => e.source === "listener")).toEqual([
      { event: "input", source: "listener", value: "09:31", draftValue: "09:31", getter: "09:31", formValue: "09:31" },
      { event: "change", source: "listener", value: "09:31", getter: "09:31", formValue: "09:31" },
    ]);
  });

  test("factory inline typed input stays a draft while typing and commits once on change", () => {
    const p = setupFactory({ value: "09:30" });
    const hour = p.field("hour");
    hour.value = "11";
    hour.dispatchEvent(new Event("input", { bubbles: true }));
    expect(p.log.filter((e) => e.source === "listener")).toEqual([
      { event: "input", source: "listener", value: "09:30", draftValue: "11:30", getter: "09:30", formValue: "09:30" },
    ]);

    p.log.length = 0;
    hour.dispatchEvent(new Event("change", { bubbles: true }));
    expect(p.log.filter((e) => e.source === "listener")).toEqual([
      { event: "change", source: "listener", value: "11:30", getter: "11:30", formValue: "11:30" },
    ]);

    // Direct change without prior input commits before input, then one change.
    p.log.length = 0;
    hour.value = "08";
    hour.dispatchEvent(new Event("change", { bubbles: true }));
    expect(p.log.filter((e) => e.source === "listener")).toEqual([
      { event: "input", source: "listener", value: "08:30", draftValue: "08:30", getter: "08:30", formValue: "08:30" },
      { event: "change", source: "listener", value: "08:30", getter: "08:30", formValue: "08:30" },
    ]);
  });

  test("setValue of the committed time discards a pending inline draft silently", () => {
    const p = setupFactory();
    const minute = p.field("minute");
    minute.value = "45";
    minute.dispatchEvent(new Event("input", { bubbles: true }));
    expect(p.log.filter(e => e.source === "listener").map(e => e.draftValue)).toEqual(["09:45"]);
    expect(p.picker.getValue()).toBe("09:30");

    p.log.length = 0;
    p.picker.setValue("09:30");
    expect(p.field("minute").value).toBe("30");
    expect(p.field("minute").getAttribute("aria-valuenow")).toBe("30");
    p.field("minute").dispatchEvent(new Event("change", { bubbles: true }));
    expect([p.picker.getValue(), p.submitted(), p.log]).toEqual(["09:30", "09:30", []]);

    const restored = p.field("minute");
    restored.focus();
    p.picker.setValue("09:30");
    expect(document.activeElement).toBe(restored);
  });

  test("a replacement value written inside inline input wins without a stale change", () => {
    const p = setupFactory();
    p.picker.on("input", () => { p.picker.setValue("12:45"); });
    p.period("pm").click();
    expect(p.log.map(e => [e.source, e.event, e.value])).toEqual([
      ["callback", "input", "21:30"],
      ["listener", "input", "21:30"],
    ]);
    expect([p.picker.getValue(), p.submitted()]).toEqual(["12:45", "12:45"]);
    expect([p.field("hour").value, p.field("minute").value]).toEqual(["12", "45"]);
  });

  test("factory inline scroll field at rest commits before input, then emits one change", () => {
    const origMatchMedia = window.matchMedia;
    (window as unknown as { matchMedia: (q: string) => unknown }).matchMedia = (q: string) => ({
      matches: q.includes("prefers-reduced-motion"),
      media: q,
      addEventListener() {},
      removeEventListener() {},
    });
    try {
      const p = setupFactory({ type: TIME_PICKER_TYPE.SCROLL, value: "09:30" });
      p.spin("Minute").dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true, cancelable: true }));
      expect(p.log.filter((e) => e.source === "listener")).toEqual([
        { event: "input", source: "listener", value: "09:31", draftValue: "09:31", getter: "09:31", formValue: "09:31" },
        { event: "change", source: "listener", value: "09:31", getter: "09:31", formValue: "09:31" },
      ]);
    } finally {
      (window as unknown as { matchMedia: typeof origMatchMedia }).matchMedia = origMatchMedia;
    }
  });

  test("factory inline minTime/maxTime clamps before input and emits nothing when unchanged", () => {
    const p = setupFactory({ value: "09:30", minTime: "08:00", maxTime: "20:00" });
    // Switching AM -> PM (21:30) clamps to maxTime 20:00 before input.
    p.period("pm").click();
    expect(p.log.filter((e) => e.source === "listener")).toEqual([
      { event: "input", source: "listener", value: "20:00", draftValue: "20:00", getter: "20:00", formValue: "20:00" },
      { event: "change", source: "listener", value: "20:00", getter: "20:00", formValue: "20:00" },
    ]);

    // Typing an out-of-range hour that clamps back to 20:00 emits nothing on direct change.
    p.log.length = 0;
    const hour = p.field("hour");
    hour.value = "11";
    hour.dispatchEvent(new Event("change", { bubbles: true }));
    expect(p.log).toEqual([]);

    // Disallowed period emits nothing.
    const restricted = setupFactory({ value: "09:30", minTime: "08:00", maxTime: "11:00" });
    restricted.period("pm").click();
    expect(restricted.log).toEqual([]);
  });

  test("dialog mode (dial and AM/PM) keeps committed value until OK and Cancel discards", () => {
    const p = setupFactory({ inline: false, type: TIME_PICKER_TYPE.DIAL, value: "09:30" });
    p.period("pm").click();
    expect(p.log.filter((e) => e.source === "listener")).toEqual([
      { event: "input", source: "listener", value: "09:30", draftValue: "21:30", getter: "09:30", formValue: "09:30" },
    ]);

    // Dial keyboard step in dialog mode also stays draft.
    p.log.length = 0;
    const dial = p.picker.dialogElement.querySelector<HTMLElement>("[role='listbox']")!;
    const currentOpt = dial.querySelector<HTMLElement>('[role="option"][tabindex="0"]')!;
    currentOpt.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true, cancelable: true }));
    const nextOpt = dial.querySelector<HTMLElement>('[role="option"][tabindex="0"]')!;
    nextOpt.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
    expect(p.log.filter((e) => e.source === "listener")).toEqual([
      { event: "input", source: "listener", value: "09:30", draftValue: "22:30", getter: "09:30", formValue: "09:30" },
    ]);

    // Cancel discards draft without emitting change.
    p.log.length = 0;
    p.picker.dialogElement.querySelector<HTMLButtonElement>(".mtrl-time-picker__cancel")!.click();
    expect(p.log.filter((e) => e.source === "listener")).toEqual([
      { event: "cancel", source: "listener", value: "09:30", getter: "09:30", formValue: "09:30" },
    ]);
    expect(p.picker.getValue()).toBe("09:30");

    // Re-pick PM and press OK -> one change then confirm.
    p.log.length = 0;
    p.period("pm").click();
    p.picker.dialogElement.querySelector<HTMLButtonElement>(".mtrl-time-picker__confirm")!.click();
    expect(p.log.filter((e) => e.source === "listener")).toEqual([
      { event: "input", source: "listener", value: "09:30", draftValue: "21:30", getter: "09:30", formValue: "09:30" },
      { event: "change", source: "listener", value: "21:30", getter: "21:30", formValue: "21:30" },
      { event: "confirm", source: "listener", value: "21:30", getter: "21:30", formValue: "21:30" },
    ]);
  });

  test("silent programmatic setValue emits neither input nor change", () => {
    const p = setupFactory({ value: "09:30" });
    p.picker.setValue("14:15");
    expect(p.log).toEqual([]);
    expect(p.picker.getValue()).toBe("14:15");
    expect(p.submitted()).toBe("14:15");
  });

  test("<m-timepicker inline> reports committed value, form value, and validity inside input (incl. empty, cases 2/4/5)", async () => {
    const origAttach = HTMLElement.prototype.attachInternals;
    const origCustomElements = (globalThis as { customElements?: CustomElementRegistry }).customElements;
    (globalThis as { customElements?: CustomElementRegistry }).customElements = window.customElements;
    const formValues = new WeakMap<HTMLElement, unknown>();
    const validState = new WeakMap<HTMLElement, boolean>();
    Object.defineProperty(HTMLElement.prototype, "attachInternals", {
      configurable: true,
      value: function attachInternals(this: HTMLElement) {
        const host = this;
        return {
          setFormValue: (v: unknown) => { formValues.set(host, v); },
          setValidity: (flags: ValidityStateFlags) => { validState.set(host, !flags.valueMissing); },
          get validity() {
            const valid = validState.get(host) ?? true;
            return { valid, valueMissing: !valid, customError: false };
          },
        };
      },
    });
    try {
      registerStyles({ timepicker: "", "scroll-field": "", button: "", ripple: "", progress: "", "icon-button": "" });
      defineTimepicker();

      // 1. Pre-filled inline element: 09:30 -> PM gives 21:30 in input + form value, then one change.
      const el = document.createElement("m-timepicker") as TimepickerElement;
      el.setAttribute("inline", "");
      el.setAttribute("type", "input");
      el.setAttribute("value", "09:30");
      document.body.append(el);
      const events: Array<{ type: string; value: string; draftValue?: string; prop: string; form: unknown }> = [];
      el.addEventListener("input", (e) => {
        const detail = (e as CustomEvent<{ value: string; draftValue: string }>).detail;
        events.push({ type: "input", value: detail.value, draftValue: detail.draftValue, prop: el.value, form: formValues.get(el) });
      });
      el.addEventListener("change", (e) => {
        const detail = (e as CustomEvent<{ value: string }>).detail;
        events.push({ type: "change", value: detail.value, prop: el.value, form: formValues.get(el) });
      });
      el.shadowRoot!.querySelector<HTMLElement>(".mtrl-time-picker__period-pm")!.click();
      expect(events).toEqual([
        { type: "input", value: "21:30", draftValue: "21:30", prop: "21:30", form: "21:30" },
        { type: "change", value: "21:30", prop: "21:30", form: "21:30" },
      ]);
      el.remove();

      // 2. Empty inline element: first commit commits before input, unfinished typing stays empty.
      const emptyEl = document.createElement("m-timepicker") as TimepickerElement;
      emptyEl.setAttribute("inline", "");
      emptyEl.setAttribute("type", "input");
      document.body.append(emptyEl);
      expect(emptyEl.value).toBe("");
      const emptyEvents: Array<{ type: string; value: string; draftValue?: string; prop: string; form: unknown }> = [];
      emptyEl.addEventListener("input", (e) => {
        const detail = (e as CustomEvent<{ value: string; draftValue: string }>).detail;
        emptyEvents.push({ type: "input", value: detail.value, draftValue: detail.draftValue, prop: emptyEl.value, form: formValues.get(emptyEl) });
      });
      emptyEl.addEventListener("change", (e) => {
        const detail = (e as CustomEvent<{ value: string }>).detail;
        emptyEvents.push({ type: "change", value: detail.value, prop: emptyEl.value, form: formValues.get(emptyEl) });
      });

      const hourInput = emptyEl.shadowRoot!.querySelector<HTMLInputElement>('[data-type="hour"]')!;
      const minuteInput = emptyEl.shadowRoot!.querySelector<HTMLInputElement>('[data-type="minute"]')!;
      const amBtn = emptyEl.shadowRoot!.querySelector<HTMLElement>(".mtrl-time-picker__period-am")!;
      const pmBtn = emptyEl.shadowRoot!.querySelector<HTMLElement>(".mtrl-time-picker__period-pm")!;
      const isPm = pmBtn.getAttribute("aria-checked") === "true";
      const nextHour = hourInput.value === "05" ? "06" : "05";
      const expectedDraftHour = String(Number(nextHour) + (isPm ? 12 : 0)).padStart(2, "0");
      hourInput.value = nextHour;
      hourInput.dispatchEvent(new Event("input", { bubbles: true }));
      expect(emptyEvents).toEqual([
        { type: "input", value: "", draftValue: `${expectedDraftHour}:${minuteInput.value}`, prop: "", form: "" },
      ]);

      emptyEl.value = "";
      emptyEvents.length = 0;
      const otherBtn = isPm ? amBtn : pmBtn;
      const expectedCommittedHour = String(Number(nextHour) + (isPm ? 0 : 12)).padStart(2, "0");
      const expectedCommitted = `${expectedCommittedHour}:${minuteInput.value}`;
      otherBtn.click();
      expect(emptyEvents).toEqual([
        { type: "input", value: expectedCommitted, draftValue: expectedCommitted, prop: expectedCommitted, form: expectedCommitted },
        { type: "change", value: expectedCommitted, prop: expectedCommitted, form: expectedCommitted },
      ]);
      emptyEl.remove();

      // Case 2: empty element with 09:30 behind it, minute draft 29, ArrowUp to 30 commits 09:30.
      const c2 = document.createElement("m-timepicker") as TimepickerElement;
      c2.setAttribute("inline", "");
      c2.setAttribute("type", "input");
      c2.setAttribute("value", "09:30");
      document.body.append(c2);
      c2.value = "";
      const c2Events: Array<{ type: string; value: string; draftValue?: string; prop: string; form: unknown }> = [];
      c2.addEventListener("input", (e) => {
        const detail = (e as CustomEvent<{ value: string; draftValue: string }>).detail;
        c2Events.push({ type: "input", value: detail.value, draftValue: detail.draftValue, prop: c2.value, form: formValues.get(c2) });
      });
      c2.addEventListener("change", (e) => {
        const detail = (e as CustomEvent<{ value: string }>).detail;
        c2Events.push({ type: "change", value: detail.value, prop: c2.value, form: formValues.get(c2) });
      });
      const c2Min = c2.shadowRoot!.querySelector<HTMLInputElement>('[data-type="minute"]')!;
      c2Min.value = "29";
      c2Min.dispatchEvent(new Event("input", { bubbles: true }));
      c2Events.length = 0;
      c2Min.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowUp", bubbles: true, cancelable: true }));
      expect(c2Events).toEqual([
        { type: "input", value: "09:30", draftValue: "09:30", prop: "09:30", form: "09:30" },
        { type: "change", value: "09:30", prop: "09:30", form: "09:30" },
      ]);
      c2.remove();

      // Case 4: an input listener clearing el.value is not overwritten by change.
      const c4 = document.createElement("m-timepicker") as TimepickerElement;
      c4.setAttribute("inline", "");
      c4.setAttribute("type", "input");
      c4.setAttribute("value", "09:30");
      document.body.append(c4);
      const c4Events: string[] = [];
      c4.addEventListener("input", () => {
        c4Events.push("input");
        c4.value = "";
      });
      c4.addEventListener("change", () => {
        c4Events.push("change");
      });
      c4.shadowRoot!.querySelector<HTMLElement>(".mtrl-time-picker__period-pm")!.click();
      expect(c4Events).toEqual(["input"]);
      expect(c4.value).toBe("");
      expect(formValues.get(c4)).toBe("");
      c4.remove();

      // A replacement in an input listener must win on the host and in the form too.
      const replacement = document.createElement("m-timepicker") as TimepickerElement;
      replacement.setAttribute("inline", "");
      replacement.setAttribute("type", "input");
      replacement.setAttribute("value", "09:30");
      document.body.append(replacement);
      const seen: string[] = [];
      replacement.addEventListener("input", () => {
        seen.push("input");
        replacement.value = "12:45";
      });
      replacement.addEventListener("change", () => seen.push("change"));
      replacement.shadowRoot!.querySelector<HTMLElement>(".mtrl-time-picker__period-pm")!.click();
      expect(seen).toEqual(["input"]);
      expect([replacement.value, formValues.get(replacement)]).toEqual(["12:45", "12:45"]);
      replacement.remove();

      // Case 5: validity is updated before input and change listeners run on a required empty element.
      const c5 = document.createElement("m-timepicker") as TimepickerElement;
      c5.setAttribute("inline", "");
      c5.setAttribute("type", "input");
      c5.setAttribute("required", "");
      document.body.append(c5);
      expect(validState.get(c5)).toBe(false);
      const c5Seen: Array<{ type: string; valid: boolean | undefined }> = [];
      c5.addEventListener("input", () => c5Seen.push({ type: "input", valid: validState.get(c5) }));
      c5.addEventListener("change", () => c5Seen.push({ type: "change", valid: validState.get(c5) }));
      const c5Pm = c5.shadowRoot!.querySelector<HTMLElement>(".mtrl-time-picker__period-pm")!;
      const c5Am = c5.shadowRoot!.querySelector<HTMLElement>(".mtrl-time-picker__period-am")!;
      (c5Pm.getAttribute("aria-checked") === "true" ? c5Am : c5Pm).click();
      expect(c5Seen).toEqual([
        { type: "input", valid: true },
        { type: "change", valid: true },
      ]);
      c5.remove();
      await Promise.resolve();
    } finally {
      Object.defineProperty(HTMLElement.prototype, "attachInternals", { configurable: true, value: origAttach });
      (globalThis as { customElements?: CustomElementRegistry }).customElements = origCustomElements;
    }
  });

  test("case 1: echoing setValue(event.value) inside input after minuteStep+maxTime clamp keeps change", () => {
    const p = setupFactory({ value: "09:30", minuteStep: 15, maxTime: "20:13" });
    p.picker.on("input", ({ value }) => {
      p.picker.setValue(value);
    });
    p.period("pm").click();
    expect(p.log.filter((e) => e.source === "listener")).toEqual([
      { event: "input", source: "listener", value: "20:00", draftValue: "20:00", getter: "20:00", formValue: "20:00" },
      { event: "change", source: "listener", value: "20:00", getter: "20:00", formValue: "20:00" },
    ]);

    // A nested unfinished draft typed inside input is not committed by the outer commit.
    const p2 = setupFactory({ value: "09:30" });
    let typed = false;
    p2.picker.on("input", () => {
      if (typed) return;
      typed = true;
      const min = p2.field("minute");
      min.value = "45";
      min.dispatchEvent(new Event("input", { bubbles: true }));
    });
    p2.period("pm").click();
    expect(p2.picker.getValue()).toBe("21:30");
    expect(p2.log.filter((e) => e.source === "listener")).toEqual([
      { event: "input", source: "listener", value: "21:30", draftValue: "21:30", getter: "21:30", formValue: "21:30" },
      { event: "input", source: "listener", value: "21:30", draftValue: "21:45", getter: "21:30", formValue: "21:30" },
      { event: "change", source: "listener", value: "21:30", getter: "21:30", formValue: "21:30" },
    ]);
  });

  test.each(["inline", "inline echo", "dialog"])("PM during minute motion sends no duplicate input at rest (%s)", mode => {
    const origMatchMedia = window.matchMedia;
    const origRaf = window.requestAnimationFrame;
    const origCaf = window.cancelAnimationFrame;
    let now = 0;
    const origPerfNow = window.performance.now.bind(window.performance);
    const rafQueue: Array<{ id: number; cb: FrameRequestCallback }> = [];
    let nextRaf = 1;
    const fakeRaf = (cb: FrameRequestCallback) => {
      const id = nextRaf++;
      rafQueue.push({ id, cb });
      return id;
    };
    const fakeCaf = (id: number) => {
      const idx = rafQueue.findIndex((r) => r.id === id);
      if (idx >= 0) rafQueue.splice(idx, 1);
    };
    (window as unknown as { matchMedia: (q: string) => unknown }).matchMedia = (q: string) => ({
      matches: false,
      media: q,
      addEventListener() {},
      removeEventListener() {},
    });
    window.requestAnimationFrame = fakeRaf;
    window.cancelAnimationFrame = fakeCaf;
    (globalThis as unknown as { requestAnimationFrame: typeof fakeRaf }).requestAnimationFrame = fakeRaf;
    (globalThis as unknown as { cancelAnimationFrame: typeof fakeCaf }).cancelAnimationFrame = fakeCaf;
    window.performance.now = () => now;
    try {
      const inline = mode !== "dialog";
      const p = setupFactory({ inline, type: TIME_PICKER_TYPE.SCROLL });
      if (!inline) p.picker.open();
      if (mode === "inline echo") p.picker.on("input", ({ value }) => { p.picker.setValue(value); });
      p.spin("Minute").dispatchEvent(new window.WheelEvent("wheel", { deltaY: 48, bubbles: true, cancelable: true }));
      expect(rafQueue.length).toBeGreaterThan(0);
      // Advance frames until Minute crosses 31 while still moving (before rest).
      for (let i = 0; i < 30 && rafQueue.length > 0 && p.spin("Minute").getAttribute("aria-valuenow") === "30"; i++) {
        now += 16;
        for (const f of rafQueue.splice(0)) f.cb(now);
      }
      expect(p.spin("Minute").getAttribute("aria-valuenow")).toBe("31");
      expect(rafQueue.length).toBeGreaterThan(0);
      p.period("pm").click();
      for (let i = 0; i < 80 && rafQueue.length > 0; i++) {
        now += 50;
        for (const f of rafQueue.splice(0)) f.cb(now);
      }
      expect(rafQueue).toHaveLength(0);
      const value = inline ? "21:31" : "09:30";
      const input = { event: "input", value, draftValue: "21:31", getter: value, formValue: value } as const;
      const change = { event: "change", value, getter: value, formValue: value } as const;
      for (const source of ["callback", "listener"] as const) {
        expect(p.log.filter(e => e.source === source)).toEqual(
          inline ? [{ ...input, source }, { ...change, source }] : [{ ...input, source }],
        );
      }
      if (!inline) {
        p.picker.dialogElement.querySelector<HTMLButtonElement>(".mtrl-time-picker__confirm")!.click();
        expect(p.log.filter(e => e.source === "listener").map(e => e.event)).toEqual(["input", "change", "confirm"]);
        expect([p.picker.getValue(), p.submitted()]).toEqual(["21:31", "21:31"]);
      }
    } finally {
      (window as unknown as { matchMedia: typeof origMatchMedia }).matchMedia = origMatchMedia;
      window.requestAnimationFrame = origRaf;
      window.cancelAnimationFrame = origCaf;
      (globalThis as unknown as { requestAnimationFrame: typeof origRaf }).requestAnimationFrame = origRaf;
      (globalThis as unknown as { cancelAnimationFrame: typeof origCaf }).cancelAnimationFrame = origCaf;
      window.performance.now = origPerfNow;
    }
  });
});
