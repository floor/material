// src/components/timepicker/render.ts

import { compat } from "../../compat/hooks";
import {
  ResolvedTimePickerConfig,
  TimeValue,
  TIME_PICKER_TYPE,
  TIME_FORMAT,
  TIME_PERIOD,
} from "./types";
import { TIMEPICKER_ICONS } from "./constants";
import { isImeComposing } from "../../core/dom/ime";
import { padZero, convertTo12Hour, limitsOf, reachable, constrainTime, secondsOfTime, timeStep, roundToStep } from "./utils";
import { createDial, timeText, type DialSelector } from "./dial";
import { createScrollField, type ScrollFieldComponent } from "../scroll-field";
import { scrollValues } from "./scroll";

/** An hour, minute or second box: a radio in dial mode, a number input in input mode, a spinbutton in scroll mode. */
type TimeField = HTMLInputElement | HTMLButtonElement | HTMLDivElement;

let fieldIds = 0;

import { createRipple } from "../../core/compose/features/ripple";
import { setHTML } from "../../core/dom/html";
import { stylePickerButton } from "../../core/dom/picker-buttons";

interface PreservedRender {
  inline: boolean;
  actions: HTMLDivElement;
  toggleTypeButton: HTMLButtonElement;
  cancelButton: HTMLButtonElement;
  confirmButton: HTMLButtonElement;
  ripple: ReturnType<typeof createRipple>;
  content?: HTMLDivElement;
  inputContainer?: HTMLDivElement;
  side?: HTMLDivElement;
}

const preservedRenders = new WeakMap<HTMLElement, PreservedRender>();

const removeChildrenExcept = (parent: HTMLElement, keep: Node): void => {
  for (const child of Array.from(parent.childNodes)) {
    if (child !== keep) child.remove();
  }
};
/** Keep the heading and dialog name in sync without replacing focused controls. */
export const nameTimePicker = (container: HTMLElement, config: ResolvedTimePickerConfig): void => {
  let title = container.querySelector<HTMLElement>(`.${config.prefix}-time-picker__title`);
  if (config.title) {
    if (!title) {
      title = container.ownerDocument.createElement("div");
      title.className = `${config.prefix}-time-picker__title`;
      title.id = config.titleId ?? `${config.prefix}-time-picker__title`;
      container.prepend(title);
    }
    title.textContent = config.title;
  } else title?.remove();
  const explicit = config.ariaLabel?.trim();
  if (!explicit && config.title?.trim() && title) {
    container.removeAttribute("aria-label");
    container.setAttribute("aria-labelledby", title.id);
  } else {
    container.removeAttribute("aria-labelledby");
    container.setAttribute("aria-label", explicit || "Select time");
  }
};

/**
 * Renders the time picker dialog
 * @param {HTMLElement} container - Dialog container element
 * @param {TimeValue} timeValue - Current time value
 * @param {TimePickerConfig} config - Time picker configuration
 * @param {Function} onTimeChange - Optional callback when time changes
 * @param {Function} onSettled - Called when a choice is final, for an inline picker to commit
 */
/** What a render leaves behind: a stop for the scroll fields and a cleanup. */
export interface RenderedTimePicker {
  /** Ends a movement of the scroll fields; reports whether one was running. */
  stop: (finish: boolean) => boolean;
  /** Releases what the render attached to its action buttons. */
  dispose: (keepActions?: boolean) => void;
}

export const renderTimePicker = (
  container: HTMLElement,
  timeValue: TimeValue,
  config: ResolvedTimePickerConfig,
  onTimeChange?: (key: "hours" | "minutes" | "seconds", value: number) => void,
  onSettled?: (draftMoved: boolean) => void
): RenderedTimePicker => {
  const existing = preservedRenders.get(container);
  const reuseInline = Boolean(
    config.inline &&
    existing?.inline &&
    existing.content?.parentElement === container &&
    existing.inputContainer?.parentElement === existing.content &&
    existing.side?.parentElement === existing.inputContainer &&
    existing.toggleTypeButton.parentElement === existing.side
  );
  const reuseDialog = Boolean(
    !config.inline &&
    existing &&
    !existing.inline &&
    existing.actions.parentElement === container
  );
  const reused = reuseInline || reuseDialog ? existing : undefined;
  if (existing && !reused) {
    for (const control of [existing.toggleTypeButton, existing.cancelButton, existing.confirmButton]) {
      existing.ripple.unmount(control);
    }
    preservedRenders.delete(container);
  }

  let content: HTMLDivElement;
  let inputContainer: HTMLDivElement;
  if (reuseInline && reused?.content && reused.inputContainer && reused.side) {
    removeChildrenExcept(container, reused.content);
    nameTimePicker(container, config);
    content = reused.content;
    inputContainer = reused.inputContainer;
    removeChildrenExcept(content, inputContainer);
    removeChildrenExcept(inputContainer, reused.side);
    removeChildrenExcept(reused.side, reused.toggleTypeButton);
  } else if (reuseDialog && reused) {
    removeChildrenExcept(container, reused.actions);
    nameTimePicker(container, config);
    content = document.createElement("div");
    content.className = `${config.prefix}-time-picker__content`;
    container.insertBefore(content, reused.actions);
    inputContainer = document.createElement("div");
    inputContainer.className = `${config.prefix}-time-picker__input-container`;
    content.appendChild(inputContainer);
  } else {
    // Clear container content
    container.replaceChildren();

    nameTimePicker(container, config);

    // Create content container
    content = document.createElement("div");
    content.className = `${config.prefix}-time-picker__content`;
    container.appendChild(content);

    // Create time input container (same for both modes)
    inputContainer = document.createElement("div");
    inputContainer.className = `${config.prefix}-time-picker__input-container`;
    content.appendChild(inputContainer);
  }

  // Determine display hours based on format
  const { hours: displayHours } =
    config.format === TIME_FORMAT.MILITARY
      ? { hours: timeValue.hours }
      : convertTo12Hour(timeValue.hours);

  // In dial mode the hour and minute boxes choose which part the dial sets, so
  // they are radios, "Select hour" and "Select minutes", as in Compose; typing
  // a time is the input mode's. They were number fields in both modes.
  const dialMode = config.type === TIME_PICKER_TYPE.DIAL;
  const scrollMode = config.type === TIME_PICKER_TYPE.SCROLL;
  const expressive = config.alternate === TIME_PICKER_TYPE.SCROLL || (dialMode && config.variant !== "baseline");
  const disabled = config.disabled === true;
  const scrolls: Partial<Record<DialSelector, ScrollFieldComponent>> = {};
  // The fields and their separators: a box of their own, kept left to right in
  // any direction, as a time is written (Compose); the AM/PM selector follows the
  // page's direction beside it.
  const selectors = document.createElement("div");
  selectors.className = `${config.prefix}-time-picker__selectors`;
  if (dialMode) {
    selectors.setAttribute("role", "radiogroup");
    selectors.setAttribute("aria-label", config.timeGroupLabel || "Time");
  }
  if (reuseInline && reused?.side) inputContainer.insertBefore(selectors, reused.side);
  else inputContainer.appendChild(selectors);

  const SELECT = {
    hour: config.format === TIME_FORMAT.MILITARY ? config.hour24SelectorLabel || "Select hour: {value} hours"
      : config.hour12SelectorLabel || "Select hour: {value} o'clock",
    minute: config.minuteSelectorLabel || "Select minutes: {value} minutes",
    second: config.secondSelectorLabel || "Select seconds: {value} seconds",
  };
  const SCROLL = {
    hour: config.format === TIME_FORMAT.MILITARY ? config.hour24ScrollLabel || "{value} hours"
      : config.hour12ScrollLabel || "{value} o'clock",
    minute: config.minuteScrollLabel || "{value} minutes",
    second: config.secondScrollLabel || "{value} seconds",
  };
  const NAME: Record<DialSelector, string> = {
    hour: config.hourLabel || "Hour",
    minute: config.minuteLabel || "Minute",
    second: config.secondLabel || "Second",
  };
  const CLASS: Record<DialSelector, string> = { hour: "hours", minute: "minutes", second: "seconds" };

  /** Shows a value in a field: the text of a radio, with its name, or an input's value. */
  const show = (field: TimeField | undefined, value: number): void => {
    if (!field) return;
    const unit = field.getAttribute("data-type") as DialSelector;
    if (dialMode) {
      field.textContent = padZero(value);
      field.setAttribute("aria-label", timeText(SELECT[unit], value));
    } else if (scrollMode) {
      scrolls[unit]?.syncBounds();
      scrolls[unit]?.update(value);
    } else {
      (field as HTMLInputElement).value = padZero(value);
      field.setAttribute("aria-valuenow", String(value));
    }
  };

  /** One field: a radio in dial mode, a number input in input mode. */
  const createField = (unit: DialSelector, min: number, max: number, value: number): TimeField => {
    const wrapper = document.createElement("div");
    wrapper.className = `${config.prefix}-time-picker__time-input-field`;
    let field: TimeField;
    if (scrollMode) {
      const values = scrollValues(min, max, value, unit === "minute" ? minuteStep : unit === "second" ? secondStep : 1);
      const scroll = scrolls[unit] = createScrollField({
        prefix: config.prefix,
        ariaLabel: NAME[unit],
        values,
        value,
        loop: true,
        textInput: false,
        disabled,
        sizing: config.inline ? "fill" : "hug",
        format: item => padZero(Number(item)),
        text: item => timeText(SCROLL[unit], Number(item)),
        allowed: item => canReach(unit, Number(item)),
        onSelect: (item, final) => selectFromScroll(unit, Number(item), final),
        onLost: () => { stopFields(false); refresh(); },
        onTyped: () => fields()[fields().findIndex(([type]) => type === unit) + 1]?.[1].focus(),
        class: `${config.prefix}-time-picker__scroll-field ${config.prefix}-time-picker__${CLASS[unit]}`,
      });
      const spinbutton = (scroll.element.querySelector('[role="spinbutton"]') ?? scroll.element) as HTMLDivElement;
      spinbutton.setAttribute("data-type", unit);
      wrapper.appendChild(scroll.element);
      selectors.appendChild(wrapper);
      return spinbutton;
    }
    if (dialMode) {
      const radio = document.createElement("button");
      field = radio;
      radio.type = "button";
      field.setAttribute("role", "radio");
      const active = unit === "hour";
      field.setAttribute("aria-checked", String(active));
      field.setAttribute("data-active", String(active));
      field.tabIndex = active ? 0 : -1;
    } else {
      const input = document.createElement("input");
      input.type = "text";
      input.setAttribute("role", "spinbutton");
      input.setAttribute("aria-valuemin", String(min));
      input.setAttribute("aria-valuemax", String(max));
      input.setAttribute("aria-valuenow", String(value));
      // M3 names these fields "Hour" and "Minute" for assistive technology.
      input.setAttribute("aria-label", NAME[unit]);
      input.setAttribute("inputmode", "numeric");
      input.setAttribute("pattern", "[0-9]*");
      input.setAttribute("autocomplete", "off");
      input.disabled = disabled;
      field = input;
    }
    field.className = `${config.prefix}-time-picker__${CLASS[unit]}`;
    field.setAttribute("data-type", unit);
    show(field, value);
    wrapper.appendChild(field);
    // Input mode labels its fields below them: Hour, Minute (M3's supporting
    // text). Only a seconds field had one, in both modes.
    if (!dialMode && !expressive) {
      field.id = `${config.prefix}-time-picker-${unit}-${++fieldIds}`;
      const label = document.createElement("label");
      label.className = `${config.prefix}-time-picker__input-label`;
      label.htmlFor = field.id;
      label.textContent = NAME[unit];
      wrapper.appendChild(label);
    }
    selectors.appendChild(wrapper);
    return field;
  };

  const createSeparator = (): void => {
    const separator = document.createElement("div");
    separator.className = `${config.prefix}-time-picker__separator`;
    separator.textContent = ":";
    selectors.appendChild(separator);
  };

  // minTime, maxTime, minuteStep and secondStep, which were accepted and never
  // applied. A dial number or AM/PM that cannot be reached is disabled,
  // a pick lands on the step, and a time outside the limits moves to the nearest
  // one inside.
  const limits = limitsOf(config.minTime, config.maxTime);
  const minuteStep = timeStep(config.minuteStep);
  const secondStep = timeStep(config.secondStep);

  const HALF_DAY = 12 * 3600;
  const to24 = (hour: number): number =>
    config.format === TIME_FORMAT.MILITARY ? hour : (hour % 12) + (timeValue.period === TIME_PERIOD.PM ? 12 : 0);
  /** Whether a value is inside the limits, given the rest of the time. */
  function canReach(unit: DialSelector, value: number): boolean {
    if (unit === "hour") {
      const start = to24(value) * 3600;
      return reachable(limits, start, start + 3599);
    }
    const hour = timeValue.hours * 3600;
    if (unit === "minute") return reachable(limits, hour + value * 60, hour + value * 60 + 59);
    return reachable(limits, hour + timeValue.minutes * 60 + value);
  }

  const military = config.format === TIME_FORMAT.MILITARY;
  const hoursInput = createField("hour", military ? 0 : 1, military ? 23 : 12, displayHours);
  createSeparator();
  const minutesInput = createField("minute", 0, 59, timeValue.minutes);

  // Seconds if enabled. Undefined when they are off, which every reader below
  // checks for.
  let secondsInput: TimeField | undefined;
  if (config.showSeconds) {
    createSeparator();
    secondsInput = createField("second", 0, 59, timeValue.seconds || 0);
  }

  // Inline, AM/PM and the toggle share a column beside the fields.
  let side: HTMLDivElement = inputContainer;
  if (config.inline) {
    if (reuseInline && reused?.side) {
      side = reused.side;
    } else {
      side = document.createElement("div");
      side.className = `${config.prefix}-time-picker__side`;
      inputContainer.appendChild(side);
    }
  }

  // Add period selector for 12-hour format
  if (config.format === TIME_FORMAT.AMPM) {
    // AM and PM are one choice with two options, so M3 gives them the radio
    // role in a list rather than two independent toggle buttons. The practical
    // difference is what a person is told: "AM, radio button, 1 of 2,
    // selected" rather than "AM, button, pressed", and one tab stop with
    // arrows rather than two tab stops.
    const periodContainer = document.createElement("div");
    periodContainer.className = `${config.prefix}-time-picker__period`;
    periodContainer.setAttribute("role", "radiogroup");
    periodContainer.setAttribute("aria-label", config.periodGroupLabel || "AM or PM");

    /** One option. Only the selected one is in the tab order. */
    const createPeriodOption = (period: TIME_PERIOD): HTMLElement => {
      const selected = timeValue.period === period;
      const option = document.createElement("div");
      option.className = `${config.prefix}-time-picker__period-${period.toLowerCase()} ${
        selected ? `${config.prefix}-time-picker__period--selected` : ""
      }`;
      option.textContent = period === TIME_PERIOD.AM ? config.amText || "AM" : config.pmText || "PM";
      option.setAttribute("role", "radio");
      option.setAttribute("aria-checked", selected ? "true" : "false");
      option.setAttribute("tabindex", selected && !disabled ? "0" : "-1");
      return option;
    };

    const amPeriod = createPeriodOption(TIME_PERIOD.AM);
    const pmPeriod = createPeriodOption(TIME_PERIOD.PM);

    periodContainer.appendChild(amPeriod);
    periodContainer.appendChild(pmPeriod);
    if (disabled) periodContainer.setAttribute("aria-disabled", "true");
    if (reuseInline && reused) side.insertBefore(periodContainer, reused.toggleTypeButton);
    else side.appendChild(periodContainer);
  }

  // The dial's container (hidden in the other modes; the scroll picker has none)
  const dialContainer = document.createElement("div");
  dialContainer.className = `${config.prefix}-time-picker__dial`;
  dialContainer.style.display = dialMode ? "block" : "none";
  if (!expressive || dialMode) content.appendChild(dialContainer);

  // The dial, in the DOM: a listbox of its numbers, operable by pointer and by
  // keyboard, with a hand that springs between values. It was a canvas hidden
  // from assistive tech.
  const dial = createDial({
    config,
    prefix: config.prefix,
    format: config.format,
    names: NAME,
    onSelect: (value, final, pointer) => selectFromDial(value, final, pointer),
    allowed: (unit, value) => allowed(unit, value),
  });
  dialContainer.appendChild(dial.element);

  const toggleAriaLabel = config.type !== TIME_PICKER_TYPE.INPUT
    ? config.toggleInputLabel || "Toggle input picker"
    : config.alternate === TIME_PICKER_TYPE.SCROLL ? config.toggleScrollLabel || "Toggle scroll picker"
    : config.toggleDialLabel || "Toggle dial picker";
  const toggleIcon = config.type !== TIME_PICKER_TYPE.INPUT
    ? config.keyboardIcon || TIMEPICKER_ICONS.KEYBOARD
    : config.alternate === TIME_PICKER_TYPE.SCROLL
      ? config.scrollIcon || TIMEPICKER_ICONS.SCROLL
      : config.clockIcon || TIMEPICKER_ICONS.CLOCK;

  let actions: HTMLDivElement;
  let toggleTypeButton: HTMLButtonElement;
  let cancelButton: HTMLButtonElement;
  let confirmButton: HTMLButtonElement;
  let ripple: ReturnType<typeof createRipple>;
  let actionControls: HTMLButtonElement[];

  if (reused) {
    actions = reused.actions;
    toggleTypeButton = reused.toggleTypeButton;
    cancelButton = reused.cancelButton;
    confirmButton = reused.confirmButton;
    ripple = reused.ripple;
    actionControls = [toggleTypeButton, cancelButton, confirmButton];

    toggleTypeButton.setAttribute("aria-label", toggleAriaLabel);
    toggleTypeButton.disabled = disabled;
    const iconEl = toggleTypeButton.querySelector<HTMLElement>(`.${config.prefix}-icon`);
    if (iconEl) setHTML(iconEl, toggleIcon);

    const cancelText = cancelButton.querySelector<HTMLElement>(`.${config.prefix}-button__text`);
    if (cancelText) cancelText.textContent = config.cancelText || "Cancel";
    const confirmText = confirmButton.querySelector<HTMLElement>(`.${config.prefix}-button__text`);
    if (confirmText) confirmText.textContent = config.confirmText || "OK";
  } else {
    // Create actions container
    actions = document.createElement("div");
    actions.className = `${config.prefix}-time-picker__actions`;
    if (!config.inline) container.appendChild(actions);

    // Create type toggle button
    toggleTypeButton = document.createElement("button");
    toggleTypeButton.className = `${config.prefix}-time-picker__toggle-type`;
    // Without this a button defaults to type="submit", and this one sits inside
    // whatever form the picker was placed in. Cancel and confirm already set it.
    toggleTypeButton.setAttribute("type", "button");
    toggleTypeButton.setAttribute("aria-label", toggleAriaLabel);
    toggleTypeButton.disabled = disabled;
    stylePickerButton(toggleTypeButton, config.prefix, { icon: toggleIcon });
    (config.inline ? side : actions).appendChild(toggleTypeButton);

    // Create action buttons container
    const actionButtons = document.createElement("div");
    actionButtons.className = `${config.prefix}-time-picker__action-buttons`;
    actions.appendChild(actionButtons);

    // Create cancel button
    cancelButton = document.createElement("button");
    cancelButton.className = `${config.prefix}-time-picker__cancel`;
    stylePickerButton(cancelButton, config.prefix, { text: config.cancelText || "Cancel" });
    cancelButton.setAttribute("type", "button");
    actionButtons.appendChild(cancelButton);

    // Create confirm button
    confirmButton = document.createElement("button");
    confirmButton.className = `${config.prefix}-time-picker__confirm`;
    stylePickerButton(confirmButton, config.prefix, { text: config.confirmText || "OK" });
    confirmButton.setAttribute("type", "button");
    actionButtons.appendChild(confirmButton);

    ripple = createRipple();
    actionControls = [toggleTypeButton, cancelButton, confirmButton];
    for (const control of actionControls) ripple.mount(control);

    preservedRenders.set(container, {
      inline: config.inline === true,
      actions,
      toggleTypeButton,
      cancelButton,
      confirmButton,
      ripple,
      ...(config.inline ? { content, inputContainer, side } : {}),
    });
  }


  // Track active selector for clock dial
  let activeSelector: DialSelector = "hour";
  let advance: ReturnType<typeof setTimeout>;

  const fields = (): Array<[DialSelector, TimeField]> =>
    ([["hour", hoursInput], ["minute", minutesInput], ["second", secondsInput]] as Array<[DialSelector, TimeField | undefined]>)
      .filter((entry): entry is [DialSelector, TimeField] => entry[1] !== undefined);

  /** Makes one part the active one: the filled box, the checked radio, the dial's face. */
  const setActive = (unit: DialSelector): void => {
    clearTimeout(advance);
    activeSelector = unit;
    for (const [type, field] of fields()) {
      field.setAttribute("data-active", String(type === unit));
      if (dialMode) {
        field.setAttribute("aria-checked", String(type === unit));
        field.tabIndex = type === unit ? 0 : -1;
      }
    }
    dial.update(timeValue, activeSelector);
  };

  const periodAllowed = (period: TIME_PERIOD): boolean =>
    period === TIME_PERIOD.AM ? reachable(limits, 0, HALF_DAY - 1) : reachable(limits, HALF_DAY, 2 * HALF_DAY - 1);
  /** Whether a dial value can be picked, given the rest of the time. */
  function allowed(unit: DialSelector, value: number): boolean {
    const step = unit === "minute" ? minuteStep : unit === "second" ? secondStep : 1;
    return value % step === 0 && canReach(unit, value);
  }

  /** Shows the time everywhere: the fields, AM/PM and the dial. */
  const refresh = (animate = false): void => {
    show(hoursInput, config.format === TIME_FORMAT.MILITARY ? timeValue.hours : timeValue.hours % 12 || 12);
    show(minutesInput, timeValue.minutes);
    show(secondsInput, timeValue.seconds ?? 0);
    markPeriod();
    compat?.dial(container, config.dialSpring, animate);
    dial.update(timeValue, activeSelector, animate);
  };

  /** Moves the time inside the limits, then shows it. */
  const settle = (animate = false): void => {
    Object.assign(timeValue, constrainTime(timeValue, limits, minuteStep, secondStep));
    refresh(animate);
  };

  /** Notifies once, and only when the time differs from `before`. */
  const notify = (before: TimeValue, settled = false): void => {
    const edited = secondsOfTime(before) !== secondsOfTime(timeValue);
    if (settled && onSettled) onSettled(edited);
    else if (edited) onTimeChange?.("hours", timeValue.hours);
  };

  /** AM and PM: which is selected, and which cannot be reached. */
  function markPeriod(): void {
    for (const period of [TIME_PERIOD.AM, TIME_PERIOD.PM]) {
      const element = container.querySelector<HTMLElement>(`.${config.prefix}-time-picker__period-${period.toLowerCase()}`);
      if (!element) continue;
      const selected = timeValue.period === period;
      element.classList.toggle(`${config.prefix}-time-picker__period--selected`, selected);
      element.setAttribute("aria-checked", String(selected));
      // Out of the tab order: a radiogroup is one stop, and the selected
      // option is the one Tab reaches.
      element.setAttribute("tabindex", selected && !disabled ? "0" : "-1");
      if (periodAllowed(period)) element.removeAttribute("aria-disabled");
      else element.setAttribute("aria-disabled", "true");
    }
  }

  // Initial renders (including setValue) retain their hand animation.
  // Field changes jump; a DOM-only server has no computed styles.
  compat?.dial(container, config.dialSpring, typeof getComputedStyle === "function");
  dial.update(timeValue, activeSelector, typeof getComputedStyle === "function");

  // The mode toggle is handled once, by the API, which re-renders the picker and
  // keeps focus on the toggle. This listener switched the view in place as well,
  // and its delayed focus landed on nodes the re-render had replaced.

  // Handle input time changes
  const handleInputChange = (e: Event) => {
    const target = e.target as HTMLInputElement;
    const type = target.getAttribute("data-type");
    const value = target.value;
    // Typing is not held to the limits and steps until it is committed (change,
    // or Enter): a first digit is rarely a valid time on its own.
    const commit = e.type !== "input";
    if (value !== "" && !/^-?\d+$/.test(value)) {
      refresh();
      return;
    }
    const numValue = parseInt(value, 10);

    // An empty field may be mid-typing; committed empty, it shows the time again.
    if (isNaN(numValue)) {
      if (commit) refresh();
      return;
    }

    const previousValue = { ...timeValue };

    if (type === "hour") {
      let newHours = numValue;

      // Handle hour constraints
      if (config.format === TIME_FORMAT.AMPM) {
        // Special handling for 12-hour format
        if (numValue < 1) newHours = 12;
        if (numValue > 12) newHours = 1;

        // Convert to 24h format internally
        if (timeValue.period === TIME_PERIOD.PM && newHours !== 12) {
          newHours += 12;
        } else if (timeValue.period === TIME_PERIOD.AM && newHours === 12) {
          newHours = 0;
        }
      } else {
        // 24-hour format validation
        if (numValue < 0) newHours = 0;
        if (numValue > 23) newHours = 23;
      }

      timeValue.hours = newHours;
      timeValue.period = newHours >= 12 ? TIME_PERIOD.PM : TIME_PERIOD.AM;

      // Set this field as active for the dial
      setActive("hour");
    } else if (type === "minute") {
      let newMinutes = numValue;

      // Handle minute constraints
      if (numValue < 0) newMinutes = 0;
      if (numValue > 59) newMinutes = 59;

      timeValue.minutes = commit ? roundToStep(newMinutes, minuteStep) : newMinutes;

      // Set this field as active for the dial
      setActive("minute");
    } else if (type === "second") {
      let newSeconds = numValue;

      // Handle second constraints
      if (numValue < 0) newSeconds = 0;
      if (numValue > 59) newSeconds = 59;

      timeValue.seconds = commit ? roundToStep(newSeconds, secondStep) : newSeconds;

      // Set this field as active for the dial
      setActive("second");
    }

    if (commit) settle();
    else target.setAttribute("aria-valuenow", String(
      type === "hour"
        ? (config.format === TIME_FORMAT.MILITARY ? timeValue.hours : timeValue.hours % 12 || 12)
        : type === "minute" ? timeValue.minutes : (timeValue.seconds ?? 0),
    ));
    notify(previousValue, commit);
  };

  // Native input keeps the form current while typing. Also accept change
  // for integrations that commit directly; unchanged values do not notify twice.
  const isInput = (field: TimeField | undefined): field is HTMLInputElement => field?.tagName === "INPUT";
  const inputOrder = [hoursInput, minutesInput, secondsInput].filter(isInput);
  // Enter acts on keyup, after a composition has already ended; carry the
  // keydown's verdict to the keyup of the same field so a composing Enter's
  // keyup is not mistaken for a normal one.
  const normalEnterKeydown = new WeakMap<HTMLInputElement, boolean>();
  const enterKeyupDecision = new WeakMap<KeyboardEvent, boolean>();
  const isNormalEnterKeyup = (input: HTMLInputElement, event: KeyboardEvent): boolean => {
    if (event.key !== "Enter") return false;
    const decided = enterKeyupDecision.get(event);
    if (decided !== undefined) return decided;
    const normal = !isImeComposing(event) && normalEnterKeydown.get(input) === true;
    enterKeyupDecision.set(event, normal);
    normalEnterKeydown.delete(input);
    return normal;
  };
  const inputDirection = (input: HTMLInputElement): "ltr" | "rtl" =>
    typeof getComputedStyle === "function" && getComputedStyle(input).direction === "rtl" ? "rtl" : "ltr";
  const visualInputs = (): HTMLInputElement[] => {
    const rects = inputOrder.map(input => ({ input, left: input.getBoundingClientRect().left }));
    const distinct = new Set(rects.map(r => Math.round(r.left))).size > 1;
    return distinct ? rects.sort((a, b) => a.left - b.left).map(r => r.input) : inputOrder;
  };
  const stepInput = (input: HTMLInputElement, delta: 1 | -1): void => {
    const unit = input.getAttribute("data-type") as DialSelector;
    const min = unit === "hour" ? (military ? 0 : 1) : 0;
    const max = unit === "hour" ? (military ? 23 : 12) : 59;
    const step = unit === "minute" ? minuteStep : unit === "second" ? secondStep : 1;
    const fallback = unit === "hour"
      ? (military ? timeValue.hours : timeValue.hours % 12 || 12)
      : unit === "minute" ? timeValue.minutes : (timeValue.seconds ?? 0);
    const parsed = parseInt(input.value, 10);
    const current = isNaN(parsed) ? fallback : parsed;
    let next: number | undefined;
    for (let candidate = current + delta * step; candidate >= min && candidate <= max; candidate += delta * step) {
      if (canReach(unit, candidate)) {
        next = candidate;
        break;
      }
    }
    if (next === undefined) {
      const clamped = Math.min(max, Math.max(min, current + delta * step));
      if (canReach(unit, clamped)) next = clamped;
    }
    if (next === undefined) return;
    const previousValue = { ...timeValue };
    if (unit === "hour") {
      timeValue.hours = to24(next);
      timeValue.period = timeValue.hours >= 12 ? TIME_PERIOD.PM : TIME_PERIOD.AM;
      setActive("hour");
    } else if (unit === "minute") {
      timeValue.minutes = next;
      setActive("minute");
    } else {
      timeValue.seconds = next;
      setActive("second");
    }
    settle();
    notify(previousValue, true);
  };

  // A clicked text input matches :focus-visible. Mark pointer focus on the
  // field so the ring stays off for that focus, including a typed digit.
  // Blur clears the mark. Tab lands on another field, which has none.
  // Listeners stay on these inputs.
  for (const input of inputOrder) {
    input.addEventListener("pointerdown", () => {
      input.setAttribute("data-pointer", "");
    });
    input.addEventListener("blur", () => {
      input.removeAttribute("data-pointer");
    });
    input.addEventListener("input", handleInputChange);
    input.addEventListener("change", handleInputChange);
    // Two digits, padded. Refuse an insert that would add a third.
    // Replacing a selection that stays within two digits is allowed.
    // Paste carries its text on the clipboard event, which beforeinput
    // does not always see, so both listeners use the same limit.
    const nextValue = (data: string): string => {
      const start = input.selectionStart ?? input.value.length;
      const end = input.selectionEnd ?? start;
      return input.value.slice(0, start) + data + input.value.slice(end);
    };
    input.addEventListener("beforeinput", (event) => {
      const e = event as InputEvent;
      if (!e.inputType.startsWith("insert")) return;
      const data = e.data ?? e.dataTransfer?.getData("text/plain") ?? "";
      if (data.length > 0 && !/^\d+$/.test(data)) {
        e.preventDefault();
        return;
      }
      if (nextValue(data).length > 2) e.preventDefault();
    });
    input.addEventListener("paste", (event) => {
      const text = (event as ClipboardEvent).clipboardData?.getData("text/plain") ?? "";
      if (!/^\d+$/.test(text) || nextValue(text).length > 2) event.preventDefault();
    });
    input.addEventListener("keydown", (event) => {
      const e = event as KeyboardEvent;
      if (e.key === "Enter") normalEnterKeydown.set(input, !isImeComposing(e));
      else normalEnterKeydown.delete(input);
      if (isImeComposing(e)) return;
      if (e.altKey || e.ctrlKey || e.metaKey) return;
      if (e.key === "ArrowUp" || e.key === "ArrowDown") {
        if (e.shiftKey) return;
        e.preventDefault();
        stepInput(input, e.key === "ArrowUp" ? 1 : -1);
        return;
      }
      if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
        if (e.shiftKey) return;
        const start = input.selectionStart;
        const end = input.selectionEnd;
        // Only cross when the caret is collapsed at the visual edge; a full
        // selection (e.g. after Tab) collapses natively on the first press.
        if (start === null || end === null || start !== end) return;
        const rtl = inputDirection(input) === "rtl";
        const atEdge = e.key === "ArrowRight"
          ? (rtl ? start === 0 : start === input.value.length)
          : (rtl ? start === input.value.length : start === 0);
        if (!atEdge) return;
        const visual = visualInputs();
        const pos = visual.indexOf(input);
        const target = visual[pos + (e.key === "ArrowRight" ? 1 : -1)];
        if (!target) return;
        e.preventDefault();
        target.focus();
        const targetRtl = inputDirection(target) === "rtl";
        const entry = e.key === "ArrowRight"
          ? (targetRtl ? target.value.length : 0)
          : (targetRtl ? 0 : target.value.length);
        target.setSelectionRange(entry, entry);
        return;
      }
      if (e.key.length === 1 && !/^\d$/.test(e.key)) {
        e.preventDefault();
      }
    });
    input.addEventListener("keyup", event => {
      if (isNormalEnterKeyup(input, event)) handleInputChange(event);
    });
  }

  // Input mode: Enter moves on to the next field, then to OK.
  if (isInput(hoursInput) && isInput(minutesInput)) {
    const hours = hoursInput, minutes = minutesInput;
    hours.addEventListener("keyup", (e) => {
      if (!isNormalEnterKeyup(hours, e)) return;
      minutes.focus();
      minutes.select();
    });

    minutes.addEventListener("keyup", (e) => {
      if (!isNormalEnterKeyup(minutes, e)) return;
      if (config.showSeconds && isInput(secondsInput)) {
        secondsInput.focus();
        secondsInput.select();
      } else {
        confirmButton.focus();
      }
    });

    if (isInput(secondsInput)) {
      secondsInput.addEventListener("keyup", (e) => {
        if (!isNormalEnterKeyup(secondsInput, e)) return;
        confirmButton.focus();
      });
    }
  }

  // Handle period selection (AM/PM)
  const handlePeriodChange = (period: TIME_PERIOD) => {
    if (disabled || timeValue.period === period || !periodAllowed(period)) return;
    const previousValue = { ...timeValue };
    // The period change reports the current scroll position in either mode.
    // Only further movement should send another input when the fields settle.
    if (scrollMode) started = null;
    timeValue.period = period;
    // The same hour on the other half of the day.
    timeValue.hours = (timeValue.hours % 12) + (period === TIME_PERIOD.PM ? 12 : 0);
    settle();
    notify(previousValue, true);
  };

  // Add event listeners for period selectors
  if (config.format === TIME_FORMAT.AMPM) {
    const amPeriodElement = container.querySelector(
      `.${config.prefix}-time-picker__period-am`
    );
    const pmPeriodElement = container.querySelector(
      `.${config.prefix}-time-picker__period-pm`
    );

    /**
     * Wires one option of the radiogroup.
     *
     * Enter and Space still select it, because they were wired in #97 and
     * people press them whatever the role says. The arrows are what the radio
     * role adds: in a group they move the selection, and the focus goes with
     * it. With two options every arrow lands on the other one.
     */
    const wirePeriod = (
      element: Element | null,
      period: (typeof TIME_PERIOD)[keyof typeof TIME_PERIOD],
      other: (typeof TIME_PERIOD)[keyof typeof TIME_PERIOD],
    ): void => {
      if (!element) return;

      element.addEventListener("click", () => handlePeriodChange(period));

      element.addEventListener("keydown", (event) => {
        const key = (event as KeyboardEvent).key;

        if (key === "Enter" || key === " " || key === "Spacebar") {
          // Space would otherwise scroll the page out from under the picker.
          event.preventDefault();
          handlePeriodChange(period);
          return;
        }

        if (
          key === "ArrowLeft" ||
          key === "ArrowRight" ||
          key === "ArrowUp" ||
          key === "ArrowDown"
        ) {
          event.preventDefault();
          // A period outside minTime and maxTime is skipped: with two, the
          // selection stays.
          if (!periodAllowed(other)) return;
          handlePeriodChange(other);
          // The selection carries focus with it, which is what makes the group
          // a single tab stop rather than a trap.
          const moved = container.querySelector(
            `.${config.prefix}-time-picker__period-${other.toLowerCase()}`,
          );
          if (moved instanceof HTMLElement) moved.focus();
        }
      });
    };

    wirePeriod(amPeriodElement, TIME_PERIOD.AM, TIME_PERIOD.PM);
    wirePeriod(pmPeriodElement, TIME_PERIOD.PM, TIME_PERIOD.AM);
  }

  // A value picked on the dial: by pointer (dragging updates the fields and the
  // dial as it goes, and notifies on release) or by keyboard. After a pointer
  // picks an hour, the dial moves on to minutes once the hand has landed, as in
  // Compose; not from the keyboard.
  // The value before a drag began: what a release compares against to notify.
  let started: TimeValue | null = null;
  function selectFromDial(value: number, final: boolean, pointer: boolean): void {
    clearTimeout(advance);
    if (!final && !started) started = { ...timeValue };
    const previousValue = started ?? { ...timeValue };
    // A pointer lands between labels; it picks the nearest step.
    if (activeSelector !== "hour") value = roundToStep(value, activeSelector === "minute" ? minuteStep : secondStep);
    const picked = allowed(activeSelector, value);
    if (picked) {
      if (activeSelector === "hour") {
        timeValue.hours = to24(value);
        timeValue.period = timeValue.hours >= 12 ? TIME_PERIOD.PM : TIME_PERIOD.AM;
      } else if (activeSelector === "minute") {
        timeValue.minutes = value;
      } else if (secondsInput) {
        timeValue.seconds = value;
      }
      settle(true);
    }
    if (!final) return;
    started = null;
    notify(previousValue);
    if (picked && pointer && activeSelector === "hour") {
      advance = setTimeout(() => { if (dial.element.isConnected && activeSelector === "hour") minutesInput.click(); }, parseFloat(getComputedStyle(dial.element).transitionDuration) * 1000);
    }
  }

  // A value that reaches the centre of a scroll field. The time follows as it
  // goes, so OK takes what is shown; the limits are applied, and `input` goes
  // out, once the field has come to rest, as a drag on the dial does.
  function selectFromScroll(unit: DialSelector, value: number, final: boolean): void {
    started ??= { ...timeValue };
    if (unit === "hour") {
      timeValue.hours = to24(value);
      timeValue.period = timeValue.hours >= 12 ? TIME_PERIOD.PM : TIME_PERIOD.AM;
    } else if (unit === "minute") {
      timeValue.minutes = value;
    } else {
      timeValue.seconds = value;
    }
    // Another field still moves: the time is whole when both have come to rest.
    if (!final || Object.entries(scrolls).some(([other, field]) => other !== unit && field.isMoving())) return;
    const previousValue = started;
    started = null;
    if (secondsOfTime(previousValue) === secondsOfTime(timeValue)) return;
    settle();
    notify(previousValue, true);
  }

  // Scroll mode: Left and Right move between the fields, which read left to
  // right in any direction; Enter and Space confirm one and move on.
  if (scrollMode) {
    const order = fields().map(([, field]) => field);
    order.forEach((field, index) => field.addEventListener("keydown", event => {
      const e = event as KeyboardEvent;
      if (e.altKey || e.ctrlKey || e.metaKey) return;
      const key = e.key;
      if (key === "ArrowLeft" || key === "ArrowRight") {
        event.preventDefault();
        order[index + (key === "ArrowRight" ? 1 : -1)]?.focus();
        return;
      }
      if (key !== "Enter" && key !== " " && key !== "Spacebar") return;
      event.preventDefault();
      (order[index + 1] ?? (config.inline ? field : confirmButton)).focus();
    }));
  }

  markPeriod();

  // Dial mode: the boxes are a radiogroup. A click or Enter or Space checks one
  // and turns the dial to it; the arrows move the check and the focus, as in a
  // radiogroup, and Tab reaches only the checked one.
  if (dialMode) {
    for (const [unit, field] of fields()) {
      field.addEventListener("click", () => setActive(unit));
      field.addEventListener("keydown", event => {
        const key = (event as KeyboardEvent).key;
        const step = key === "ArrowRight" || key === "ArrowDown" ? 1
          : key === "ArrowLeft" || key === "ArrowUp" ? -1 : 0;
        if (!step) return;
        event.preventDefault();
        const all = fields();
        const [next, target] = all[(all.findIndex(([type]) => type === unit) + step + all.length) % all.length];
        setActive(next);
        target.focus();
      });
    }
  }

  // Ends what the scroll fields are doing. `finish` lands them and reports the
  // time; otherwise the time is what it was before they moved.
  function stopFields(finish: boolean): boolean {
    const all = Object.values(scrolls);
    const moved = all.some(field => field.isMoving()) || started !== null;
    for (const field of all) field.stop(finish);
    if (!finish && scrollMode && started) Object.assign(timeValue, started);
    if (scrollMode) started = null;
    return moved;
  }
  return {
    stop: stopFields,
    dispose: (keepActions = false) => {
      for (const field of Object.values(scrolls)) field.destroy();
      if (!keepActions) {
        for (const control of actionControls) ripple.unmount(control);
        preservedRenders.delete(container);
      }
    },
  };
};
