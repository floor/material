// src/components/timePicker/api.ts

import { 
  TimePickerComponent, 
  ResolvedTimePickerConfig, 
  TimeValue,
  TIME_PICKER_TYPE,
  TIME_PICKER_ORIENTATION,
  TIME_FORMAT,
  TIME_PERIOD
} from './types';
import { TIMEPICKER_EVENTS as EVENTS } from './constants';
import { constrainTime, formatFormValue, limitsOf } from './utils';
import { nameTimePicker, renderTimePicker, scrollRuntimeLoaded } from './render';
import type { TimePickerEvents, TimeFormat, TimePickerType, TimePickerOrientation } from './types';
import type { EventCallback } from '../../core/state/emitter';
import type { ElementComponent } from '../../core/compose/component';
import { compat } from '../../compat/hooks';
import { setFormValue } from '../../core/dom/form-value';
import { createFocusTrap, deepActiveElement } from '../../core/dom/focus';
import { onModalEscape, type ModalEscape } from '../../core/dom/layer';

interface ApiOptions {
  events: {
    on: (event: string, handler: EventCallback) => void;
    off: (event: string, handler: EventCallback) => void;
    emit: (event: string, data?: unknown) => void;
  };
  lifecycle: {
    destroy: () => void;
  };
}

/**
 * Creates the API for TimePicker component
 * 
 * @param baseComponent - Base component with element and events
 * @param modalElement - Modal overlay element
 * @param dialogElement - Dialog content element
 * @param timeValue - Current time value
 * @param config - Component configuration
 * @param options - API options with events and lifecycle methods
 * @returns TimePicker component API
 */
export const createTimePickerAPI = (
  baseComponent: ElementComponent,
  modalElement: HTMLElement,
  dialogElement: HTMLElement,
  timeValue: TimeValue,
  config: ResolvedTimePickerConfig,
  options: ApiOptions,
  formValue: HTMLInputElement | null = null
): TimePickerComponent => {
  // A draft and a committed value. The renderer edits `timeValue`
  // in place: that is the draft, shown while the picker is open. OK commits
  // it; Cancel, Escape and the backdrop put the committed value back. M3's
  // Cancel discards, as the date picker's does; here every move of the dial
  // was the value, with a `change` each time, and Cancel kept it.
  let committed: TimeValue = { ...timeValue };
  const format = (time: TimeValue) => formatFormValue(time, config.showSeconds === true);
  const getValue = () => format(committed);
  // The committed value changed: the form, then `change`.
  const notifyChange = () => {
    const value = getValue();
    setFormValue(formValue, value);
    options.events.emit(EVENTS.CHANGE, { value });
  };
  // The draft changed: `input`, as a native input's.
  const notifyInput = () => {
    const event = { value: getValue(), draftValue: format(timeValue) };
    options.events.emit(EVENTS.INPUT, event);
  };
  compat?.dialAnchor(dialogElement, baseComponent.element);
  // Inline there is no OK: a choice that has come to rest commits.
  const inline = config.inline === true;
  const expressive = `${config.prefix}-time-picker--expressive`;
  // Ends a movement of the scroll fields, which a re-render replaces.
  let stopFields: (finish: boolean) => boolean = () => false;
  let clearActionRipples: (() => void) | undefined;
  const render = () => {
    stopFields(false);
    clearActionRipples?.();
    // The scroll picker and the input it toggles to are M3 Expressive; so is
    // the dial unless the baseline variant is asked for.
    const dialMode = config.type === TIME_PICKER_TYPE.DIAL;
    dialogElement.classList.toggle(
      expressive,
      config.alternate === TIME_PICKER_TYPE.SCROLL || (dialMode && config.variant !== "baseline")
    );
    const rendered = renderTimePicker(
      dialogElement,
      timeValue,
      config,
      notifyInput,
      inline ? commit : undefined,
      () => {
        if (config.type !== TIME_PICKER_TYPE.SCROLL) return;
        const previous = deepActiveElement();
        const wasDialog = previous === dialogElement;
        const inside = previous !== null && (dialogElement.contains(previous) || baseComponent.element.contains(previous));
        const selector = inside && !wasDialog ? focusSelector(previous) : null;
        const wasOpen = isOpen;
        render();
        if (wasDialog) {
          if (wasOpen) focusField();
        } else {
          restoreFocus(selector);
        }
      },
      () => {
        if (config.type !== TIME_PICKER_TYPE.SCROLL) return;
        const previous = deepActiveElement();
        const wasDialog = previous === dialogElement;
        const inside = previous !== null && (dialogElement.contains(previous) || baseComponent.element.contains(previous));
        const selector = inside && !wasDialog ? focusSelector(previous) : null;
        timePickerAPI.setType(TIME_PICKER_TYPE.INPUT);
        if (wasDialog && isOpen) focusField();
        else restoreFocus(selector);
      },
    );
    stopFields = rendered.stop;
    clearActionRipples = rendered.dispose;
    setFormValue(formValue, getValue());
  };
  const restoreDraft = () => {
    stopFields(false);
    Object.assign(timeValue, committed);
    render();
  };
  const commit = () => {
    const before = getValue();
    committed = { ...timeValue };
    if (getValue() !== before) notifyChange();
  };
  let disabled = config.disabled === true;
  const markDisabled = () => {
    config.disabled = disabled;
    baseComponent.element.classList.toggle(`${config.prefix}-time-picker--disabled`, disabled);
    if (disabled) baseComponent.element.setAttribute("aria-disabled", "true");
    else baseComponent.element.removeAttribute("aria-disabled");
    if (inline) render();
  };
  markDisabled();
  // Selectors from the picker's own prefix: TIMEPICKER_SELECTORS spells `.mtrl-`,
  // so with a custom prefix cancel, confirm, the toggle and setTitle found
  // nothing.
  const part = (name: string) => `.${config.prefix}-time-picker__${name}`;
  const dialog = dialogElement as HTMLDialogElement;

  /** A stable selector for a control inside the picker, to keep focus across a re-render. */
  const focusSelector = (element: Element | null): string | null => {
    if (!(element instanceof HTMLElement) || element === dialogElement) return null;
    const unit = element.getAttribute("data-type");
    if (unit) return `[data-type="${unit}"]`;
    for (const name of ["toggle-type", "cancel", "confirm", "period-am", "period-pm"]) {
      if (element.classList.contains(`${config.prefix}-time-picker__${name}`)) return part(name);
    }
    return null;
  };
  const restoreFocus = (selector: string | null): void => {
    if (selector) dialogElement.querySelector<HTMLElement>(selector)?.focus();
  };
  // Track open state
  let isOpen = false;
  const focusTrap = createFocusTrap(dialog, { initialFocus: false, wrap: !inline });

  // Cancel discards the draft. The event goes out while the picker is still
  // open, as confirm's does.
  const cancel = () => {
    restoreDraft();
    options.events.emit(EVENTS.CANCEL);
    timePickerAPI.close();
  };
  // OK commits the draft: one `change` if it differs, then `confirm`, both
  // while the picker is open; it emitted confirm after closing.
  const confirm = () => {
    // OK can come while a scroll field is still moving: it takes the value it goes to.
    stopFields(true);
    if (config.type === TIME_PICKER_TYPE.SCROLL) {
      Object.assign(timeValue, constrainTime(timeValue, limitsOf(config.minTime, config.maxTime), config.minuteStep, config.secondStep));
    }
    commit();
    options.events.emit(EVENTS.CONFIRM, { value: getValue() });
    timePickerAPI.close();
  };
  // The picker's place among the open modals, while it is open: Escape is a
  // key press handled there, for the topmost one only. It was the
  // dialog's cancel event, and before that a document listener that closed
  // every open picker.
  let escape: ModalEscape | undefined;
  // Shows the surface of an open picker. At creation (the `open` option) it
  // runs a task later: by then the caller has put the picker in the page, and
  // a modal <dialog> must not be moved once it is shown.
  const show = () => {
    if (!isOpen) return;
    // The dialog is in the component's own element; an app that
    // only calls open() never put that element in the page.
    if (!baseComponent.element.isConnected && !dialog.isConnected) document.body.append(baseComponent.element);
    compat?.dial(dialogElement, config.dialSpring, true);
    // Whatever really had focus, through any shadow roots.
    focusTrap.capture();
    // While the scroll fields load, focus the dialog itself: keeping the
    // shell inert for the showModal focus step stops it landing on the period
    // or toggle first, so the hour field is announced once when it arrives.
    const scrollLoading = config.type === TIME_PICKER_TYPE.SCROLL && !scrollRuntimeLoaded();
    const inertChildren: HTMLElement[] = [];
    if (scrollLoading) {
      dialogElement.tabIndex = -1;
      for (const child of Array.from(dialogElement.children)) {
        if (child instanceof HTMLElement) {
          child.setAttribute("inert", "");
          inertChildren.push(child);
        }
      }
    }
    try {
      // The top layer, scrim and inert page are the browser's; environments
      // without dialog methods still get the open state.
      if (typeof dialog.showModal === 'function' && dialog.isConnected) dialog.showModal();
      else dialog.setAttribute('open', '');
    } finally {
      for (const child of inertChildren) child.removeAttribute("inert");
    }
    dialogElement.classList.add('active');
    focusTrap.activate();
    if (scrollLoading) dialogElement.focus();
    else focusField();
  };
  const focusField = () => {
    const field = dialog.querySelector<HTMLElement>('[data-active="true"]') ?? dialog.querySelector<HTMLElement>('input, [role="spinbutton"], button');
    field?.focus();
  };
  
  // Create time picker API
  const timePickerAPI: TimePickerComponent = {
    element: baseComponent.element,
    modalElement,
    dialogElement,

    // A method, as on every overlay; it was a getter property.
    isOpen: () => inline || isOpen,

    
    /** @param later - At creation: the surface is shown a task later (see `show`) */
    open(later?: boolean) {
      if (inline || isOpen || disabled) return this;
      // Each opening edits a fresh draft of the committed value.
      restoreDraft();

      // Update state
      isOpen = true;
      baseComponent.element.classList.add(`${config.prefix}-time-picker--open`);
      escape?.stop();
      escape = onModalEscape(dialog, cancel);
      if (later === true) setTimeout(show, 0);
      else show();
      
      options.events.emit(EVENTS.OPEN);
      
      return this;
    },
    
    close() {
      if (!isOpen) return this;
      
      stopFields(false);
      dialogElement.classList.remove('active');
      if (typeof dialog.close === 'function' && dialog.open) dialog.close();
      else dialog.removeAttribute('open');
      focusTrap.deactivate(true);
      
      // Update state
      isOpen = false;
      escape?.stop();
      baseComponent.element.classList.remove(`${config.prefix}-time-picker--open`);
      
      options.events.emit(EVENTS.CLOSE);
      
      return this;
    },
    
    toggle() {
      return isOpen ? this.close() : this.open();
    },
    
    getValue() {
      return getValue();
    },
    
    getTimeObject() {
      return { ...committed };
    },
    
    setValue(time: string) {
      try {
        // Parse time string (throw error if invalid)
        const parsedTime = time.split(':');
        const hours = parseInt(parsedTime[0], 10);
        const minutes = parseInt(parsedTime[1], 10);
        const seconds = parsedTime[2] ? parseInt(parsedTime[2], 10) : 0;
        
        if (
          isNaN(hours) || hours < 0 || hours > 23 ||
          isNaN(minutes) || minutes < 0 || minutes > 59 ||
          isNaN(seconds) || seconds < 0 || seconds > 59
        ) {
          throw new Error('Invalid time format. Use HH:MM or HH:MM:SS (24-hour format).');
        }

        // A value an inline picker already shows, as when an app writes back
        // what `change` gave it: re-rendering would take the person's focus.
        const moved = stopFields(false);
        if (inline && !moved && hours * 3600 + minutes * 60 + seconds === committed.hours * 3600 + committed.minutes * 60 + (committed.seconds ?? 0)) return this;

        // Update time value: committed, and the draft with it
        timeValue.hours = hours;
        timeValue.minutes = minutes;
        timeValue.seconds = seconds;
        timeValue.period = hours >= 12 ? TIME_PERIOD.PM : TIME_PERIOD.AM;
        
        committed = { ...timeValue };

        // Re-render time picker, which writes the form value. Silently: a
        // value set by script emits neither `change` nor onChange, as a
        // native input's; OK does.
        render();
      } catch (error) {
        console.error('Error setting time value:', error);
      }
      
      return this;
    },
    
    setType(type: TimePickerType) {
      // M3 has no inline dial.
      if (inline && type === TIME_PICKER_TYPE.DIAL) type = TIME_PICKER_TYPE.SCROLL;
      if (config.type === type) return this;
      if (type !== TIME_PICKER_TYPE.INPUT) config.alternate = type as TIME_PICKER_TYPE;
      
      // Update config
      config.type = type;
      
      // Update class
      dialogElement.classList.remove(
        `${config.prefix}-time-picker__dialog--${TIME_PICKER_TYPE.DIAL}`,
        `${config.prefix}-time-picker__dialog--${TIME_PICKER_TYPE.INPUT}`,
        `${config.prefix}-time-picker__dialog--${TIME_PICKER_TYPE.SCROLL}`
      );
      dialogElement.classList.add(`${config.prefix}-time-picker__dialog--${type}`);
      
      // Re-render time picker
      render();
      
      return this;
    },
    
    getType() {
      // A string value is the enum's own: the same string at runtime
      return config.type as TIME_PICKER_TYPE;
    },
    
    setFormat(format: TimeFormat) {
      if (config.format === format) return this;
      
      // Update config
      config.format = format;
      
      // Update class
      dialogElement.classList.remove(
        `${config.prefix}-time-picker__dialog--${TIME_FORMAT.AMPM}`,
        `${config.prefix}-time-picker__dialog--${TIME_FORMAT.MILITARY}`
      );
      dialogElement.classList.add(`${config.prefix}-time-picker__dialog--${format}`);
      
      // Adjust time value if needed
      if (format === TIME_FORMAT.MILITARY) {
        // No need to change the hours, just ensure period is set correctly
        timeValue.period = timeValue.hours >= 12 ? TIME_PERIOD.PM : TIME_PERIOD.AM;
      } else {
        // Convert 24h to 12h display (though internally we keep 24h)
        timeValue.period = timeValue.hours >= 12 ? TIME_PERIOD.PM : TIME_PERIOD.AM;
      }
      
      // Re-render time picker. The value is 24-hour whatever the display, so a
      // format change is not a change of value, and emits nothing: it emitted
      // `change` without calling onChange.
      render();
      
      return this;
    },
    
    getFormat() {
      return config.format as TIME_FORMAT;
    },
    
    setOrientation(orientation: TimePickerOrientation) {
      if (config.orientation === orientation) return this;
      
      // Update config
      config.orientation = orientation;
      
      // Update class
      dialogElement.classList.remove(
        `${config.prefix}-time-picker__dialog--${TIME_PICKER_ORIENTATION.VERTICAL}`,
        `${config.prefix}-time-picker__dialog--${TIME_PICKER_ORIENTATION.HORIZONTAL}`
      );
      dialogElement.classList.add(`${config.prefix}-time-picker__dialog--${orientation}`);
      
      // Re-render time picker
      render();
      
      return this;
    },
    
    getOrientation() {
      return config.orientation as TIME_PICKER_ORIENTATION;
    },
    
    setTitle(title: string) {
      config.title = title;
      
      nameTimePicker(dialogElement, config);
      
      return this;
    },
    
    setAriaLabel(label: string) {
      config.ariaLabel = label;
      nameTimePicker(dialogElement, config);
      return this;
    },

    getTitle() {
      return config.title || '';
    },

    // A disabled picker does not open; disabling closes an open one.
    enable() {
      disabled = false;
      markDisabled();
      return this;
    },

    disable() {
      if (isOpen) cancel();
      disabled = true;
      markDisabled();
      return this;
    },

    isDisabled() {
      return disabled;
    },
    
    destroy() {
      if (isOpen) this.close();
      stopFields(false);
      clearActionRipples?.();
      modalElement?.remove();
      options.lifecycle.destroy();
    },
    
    on<K extends keyof TimePickerEvents>(event: K, handler: TimePickerEvents[K]) {
      options.events.on(event, handler);
      return this;
    },
    
    off<K extends keyof TimePickerEvents>(event: K, handler: TimePickerEvents[K]) {
      options.events.off(event, handler);
      return this;
    }
  };
  
  // Track input modality on the dialog so pointer-driven focus (including
  // clicking toggle-type, which programmatically focuses the hour input)
  // never paints the keyboard-only focus ring, while Tab or keyboard
  // activation of toggle-type always does.
  let pointerActive = false;
  dialogElement.addEventListener('pointerdown', () => {
    pointerActive = true;
  }, true);
  dialogElement.addEventListener('keydown', () => {
    pointerActive = false;
  }, true);
  dialogElement.addEventListener('focusout', (event) => {
    if (!dialogElement.contains(event.relatedTarget as Node | null)) pointerActive = false;
  });
  dialogElement.addEventListener('focusin', (event) => {
    if (pointerActive && event.target instanceof HTMLInputElement && event.target.type === 'text') {
      event.target.setAttribute('data-pointer', '');
    }
  });

  // Set up event handlers for the time picker dialog
  dialogElement.addEventListener('click', (event) => {
    if (event.target === dialog) {
      const box = dialog.getBoundingClientRect();
      if (event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom) cancel();
      return;
    }
    const target = event.target as HTMLElement;
    
    // Handle cancel button click
    if (target.closest(part('cancel'))) cancel();
    
    // Handle confirm button click
    if (target.closest(part('confirm'))) confirm();
    
    // Handle toggle type button click (between the input and the dial or scroll fields)
    if (target.closest(part('toggle-type'))) {
      // Capture modality before setType() re-renders: in Chromium, removing
      // the focused toggle button fires focusout with relatedTarget === null.
      const byPointer = pointerActive;
      const newType = config.type === TIME_PICKER_TYPE.INPUT
        ? config.alternate ?? TIME_PICKER_TYPE.DIAL
        : TIME_PICKER_TYPE.INPUT;
      stopFields(true);
      timePickerAPI.setType(newType);
      // The re-render replaced the toggle; keep focus where the person pressed,
      // or on the hour field when they switched to typing.
      const next = newType === TIME_PICKER_TYPE.INPUT ? dialogElement.querySelector<HTMLInputElement>(part('hours')) : dialogElement.querySelector<HTMLElement>(part('toggle-type'));
      if (byPointer && next instanceof HTMLInputElement) next.setAttribute('data-pointer', '');
      next?.focus();
      if (next instanceof HTMLInputElement) next.select();
    }
    
  });

  // The dialog is in the component's element, which can sit in a form: Enter
  // in its fields moves between them and must not submit that form.
  dialog.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && event.target instanceof HTMLInputElement) event.preventDefault();
  });

  // The initial render uses the same synchronization path as later renders.
  render();
  // A config option is the listener registered at creation, ahead of any
  // listener the caller adds afterwards.
  if (config.onChange) timePickerAPI.on(EVENTS.CHANGE, config.onChange);
  if (config.onInput) timePickerAPI.on(EVENTS.INPUT, config.onInput);
  if (config.onOpen) timePickerAPI.on(EVENTS.OPEN, config.onOpen);
  if (config.onClose) timePickerAPI.on(EVENTS.CLOSE, config.onClose);
  if (config.onCancel) timePickerAPI.on(EVENTS.CANCEL, config.onCancel);
  if (config.onConfirm) timePickerAPI.on(EVENTS.CONFIRM, config.onConfirm);
  return timePickerAPI;
};
