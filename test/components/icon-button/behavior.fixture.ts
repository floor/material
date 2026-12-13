import { installGlobals } from '../../dom-globals';
import { afterEach, beforeEach, expect, test } from 'bun:test';
import { JSDOM } from 'jsdom';
import createIconButton from '../../../src/components/icon-button';

let dom: JSDOM;
let buttons: ReturnType<typeof createIconButton>[];
const icon = '<svg data-icon="unselected" viewBox="0 0 24 24"><path d="M4 4h16v16H4z"/></svg>';
const selectedIcon = '<svg data-icon="selected" viewBox="0 0 24 24"><circle cx="12" cy="12" r="8"/></svg>';
const root = 'mtrl-icon-button';

let restoreDOM: (() => void) | undefined;
beforeEach(() => {
  dom = new JSDOM('<!doctype html><body></body>', { pretendToBeVisual: true });
  restoreDOM = installGlobals({
    window: dom.window,
    document: dom.window.document,
    HTMLElement: dom.window.HTMLElement,
    HTMLButtonElement: dom.window.HTMLButtonElement,
    Element: dom.window.Element,
    Node: dom.window.Node,
    Event: dom.window.Event,
    CustomEvent: dom.window.CustomEvent,
    MouseEvent: dom.window.MouseEvent,
    KeyboardEvent: dom.window.KeyboardEvent,
    requestAnimationFrame: dom.window.requestAnimationFrame.bind(dom.window),
    cancelAnimationFrame: dom.window.cancelAnimationFrame.bind(dom.window),
  }, () => dom.window.close());
  buttons = [];
});

afterEach(() => {
  try {
    buttons.forEach(button => button.destroy());
  } finally {
    restoreDOM?.();
  }
});

// Partial: the helper already supplies icon and ariaLabel, so a caller
// overriding one option should not have to repeat the label. It is required
// on the component's own config.
const make = (config: Partial<Parameters<typeof createIconButton>[0]> = {}) => {
  const button = createIconButton({ icon, ariaLabel: 'Favorite', ...config });
  document.body.append(button.element);
  buttons.push(button);
  return button;
};
const assertSelected = (button: ReturnType<typeof createIconButton>, selected: boolean) => {
  expect(button.isSelected()).toBe(selected);
  expect(button.element.getAttribute('aria-pressed')).toBe(String(selected));
  expect(button.element.classList.contains(`${root}--selected`)).toBe(selected);
};

for (const variant of ['standard', 'filled', 'tonal', 'outlined'] as const) {
  test(`${variant} variant class`, () => {
    const button = make({ variant });
    expect(button.element).toBeInstanceOf(HTMLButtonElement);
    expect(button.element.classList.contains(root)).toBe(true);
    expect(button.element.classList.contains(`${root}--${variant}`)).toBe(true);
    expect(button.getVariant()).toBe(variant);
  });
}
for (const size of ['xs', 's', 'm', 'l', 'xl'] as const) {
  test(`${size} size class`, () => {
    const button = make({ size });
    expect(button.element.classList.contains(`${root}--${size}`)).toBe(true);
    expect(button.getSize()).toBe(size);
  });
}
for (const shape of ['round', 'square'] as const) {
  test(`${shape} shape class`, () => {
    const button = make({ shape });
    expect(button.element.classList.contains(`${root}--square`)).toBe(shape === 'square');
    expect(button.element.classList.contains(`${root}--round`)).toBe(shape === 'round');
    expect(button.getShape()).toBe(shape);
  });
}
for (const width of ['narrow', 'default', 'wide'] as const) {
  test(`${width} width class or base style`, () => {
    const button = make({ width });
    expect(button.element.classList.contains(`${root}--narrow`)).toBe(width === 'narrow');
    expect(button.element.classList.contains(`${root}--wide`)).toBe(width === 'wide');
    expect(button.getWidth()).toBe(width);
  });
}

test('a plain button has no pressed state and clicking does not select it', () => {
  const button = make();
  expect(button.isToggle()).toBe(false);
  expect(button.element.hasAttribute('aria-pressed')).toBe(false);
  button.element.click();
  expect(button.isSelected()).toBe(false);
  expect(button.element.hasAttribute('aria-pressed')).toBe(false);
});

test('toggle clicks flip aria-pressed and the selected class, and emit change', () => {
  const button = make({ toggle: true });
  const states: boolean[] = [];
  let emitterToggles = 0;
  // 3.0.0 has no toggle event, on the emitter or on the element: change reports the state.
  Reflect.apply(Reflect.get(button, 'on'), button, ['toggle', () => emitterToggles++]);
  button.element.addEventListener('toggle', () => emitterToggles++);
  button.on('change', payload => states.push(payload.selected));
  expect(button.isToggle()).toBe(true);
  expect(button.element.classList.contains(`${root}--toggle`)).toBe(true);
  assertSelected(button, false);
  button.element.click();
  assertSelected(button, true);
  button.element.click();
  assertSelected(button, false);
  expect(states).toEqual([true, false]);
  expect(emitterToggles).toBe(0);
});

test('mapped events carry the original native event and button root, and off removes them', () => {
  const button = make();
  const seen: Array<{ event: Event; originalEvent: Event; element: HTMLElement }> = [];
  const record = (payload: { event: Event; originalEvent: Event; element: HTMLElement }) => {
    seen.push(payload);
  };
  const events = [
    new dom.window.MouseEvent('click'),
    new dom.window.FocusEvent('focus'),
    new dom.window.FocusEvent('blur'),
  ];
  expect(button.on('click', record)).toBe(button);
  expect(button.on('focus', record)).toBe(button);
  expect(button.on('blur', record)).toBe(button);
  events.forEach(event => button.element.dispatchEvent(event));
  expect(seen).toHaveLength(3);
  seen.forEach((payload, index) => {
    expect(payload.event).toBe(events[index]);
    expect(payload.originalEvent).toBe(events[index]);
    expect(payload.element).toBe(button.element);
  });
  expect(button.off('click', record)).toBe(button);
  expect(button.off('focus', record)).toBe(button);
  expect(button.off('blur', record)).toBe(button);
  events.forEach(event => button.element.dispatchEvent(event));
  expect(seen).toHaveLength(3);
});

test('disabled clicks are not forwarded, and enable restores forwarding', () => {
  const button = make({ disabled: true });
  let clicks = 0;
  button.on('click', () => clicks++);
  button.element.dispatchEvent(new dom.window.MouseEvent('click'));
  expect(clicks).toBe(0);
  button.enable();
  button.element.click();
  expect(clicks).toBe(1);
});

test('selectedIcon swaps into the real DOM and deselection restores the original', () => {
  const button = make({ toggle: true, selectedIcon });
  expect(button.element.querySelector('[data-icon="unselected"]')).not.toBeNull();
  button.element.click();
  expect(button.element.querySelector('[data-icon="selected"]')).not.toBeNull();
  expect(button.element.querySelector('[data-icon="unselected"]')).toBeNull();
  button.element.click();
  expect(button.element.querySelector('[data-icon="unselected"]')).not.toBeNull();
  expect(button.element.querySelector('[data-icon="selected"]')).toBeNull();
});

test('initial selected state initializes the selected icon and aria-pressed', () => {
  const button = make({ toggle: true, selected: true, selectedIcon });
  assertSelected(button, true);
  expect(button.element.querySelector('[data-icon="selected"]')).not.toBeNull();
});

test('select, deselect and toggleSelected keep DOM state synchronized and are chainable', () => {
  const button = make({ toggle: true, selectedIcon });
  expect(button.select()).toBe(button);
  assertSelected(button, true);
  expect(button.select()).toBe(button);
  assertSelected(button, true);
  expect(button.deselect()).toBe(button);
  assertSelected(button, false);
  expect(button.deselect()).toBe(button);
  assertSelected(button, false);
  expect(button.toggleSelected()).toBe(button);
  assertSelected(button, true);
  expect(button.toggleSelected()).toBe(button);
  assertSelected(button, false);
});

test('toggleOnClick false leaves selection under programmatic control', () => {
  const button = make({ toggle: true, toggleOnClick: false });
  button.element.click();
  assertSelected(button, false);
  button.select();
  assertSelected(button, true);
});

for (const selected of [false, true]) {
  test(`disabled native clicks preserve selected=${selected}; enabling restores clicks`, () => {
    const button = make({ toggle: true, disabled: true, selected });
    let events = 0;
    button.on('change', () => events++);
    expect(button.element.disabled).toBe(true);
    button.element.click();
    assertSelected(button, selected);
    expect(events).toBe(0);
    button.enable();
    button.element.click();
    assertSelected(button, !selected);
    expect(events).toBe(1);
    button.disable();
    button.element.click();
    assertSelected(button, !selected);
    expect(events).toBe(1);
  });
}

test('destroy removes the toggle click listener from a retained element', () => {
  const button = make({ toggle: true });
  const element = button.element;
  let clicks = 0;
  let toggles = 0;
  button.on('click', () => clicks++);
  button.on('change', () => toggles++);
  element.click();
  assertSelected(button, true);
  expect(clicks).toBe(1);
  expect(toggles).toBe(1);
  button.destroy();
  expect(element.isConnected).toBe(false);
  element.click();
  expect(clicks).toBe(1);
  expect(toggles).toBe(1);
  assertSelected(button, true);
});

test('a default button carries the round class so the selected morph applies to it', () => {
  const button = make({ toggle: true });
  expect(button.element.classList.contains(`${root}--round`)).toBe(true);
  expect(button.element.classList.contains(`${root}--square`)).toBe(false);
  button.select();
  expect(button.element.matches(`.${root}--selected.${root}--round`)).toBe(true);
});

test('a round button that goes square and back keeps the round class', () => {
  const button = make();
  button.setShape('square');
  expect(button.element.classList.contains(`${root}--square`)).toBe(true);
  expect(button.element.classList.contains(`${root}--round`)).toBe(false);
  expect(button.getShape()).toBe('square');
  expect(button.setShape('round')).toBe(button);
  expect(button.element.classList.contains(`${root}--round`)).toBe(true);
  expect(button.element.classList.contains(`${root}--square`)).toBe(false);
  expect(button.getShape()).toBe('round');
});

const tooltip = () => document.querySelector<HTMLElement>('.mtrl-tooltip');
const enter = (button: ReturnType<typeof createIconButton>) =>
  button.element.dispatchEvent(new dom.window.MouseEvent('mouseenter'));

const waitForTooltip = async () => {
  const deadline = Date.now() + 1_000;
  while (!tooltip() && Date.now() < deadline) await new Promise(resolve => setTimeout(resolve, 10));
  const result = tooltip();
  expect(result, 'An opted-in button should create its tooltip on hover').not.toBeNull();
  return result!;
};

test('omitted, false and blank-label tooltips stay absent after a trigger', async () => {
  for (const button of [make(), make({ tooltip: false }), make({ tooltip: true, ariaLabel: '  ' })]) {
    enter(button);
    button.element.focus();
  }
  await new Promise(resolve => setTimeout(resolve, 50));
  expect(tooltip()).toBeNull();
});

test('opt-in lazily uses the current name and preserves authored descriptions', async () => {
  const button = make({ tooltip: true });
  button.element.setAttribute('aria-describedby', 'hint');
  expect(tooltip()).toBeNull();
  enter(button);
  button.setAriaLabel('  Save  ');
  const tip = await waitForTooltip();
  expect(tip.textContent).toBe('Save');
  expect(button.element.getAttribute('aria-describedby')).toBe('hint');
  expect(tip.hasAttribute('aria-live')).toBe(false);
  button.setAriaLabel('Bookmark');
  expect(tip.textContent).toBe('Bookmark');
  button.setAriaLabel(' ');
  expect(tooltip()).toBeNull();
  button.setAriaLabel('Favorite again');
  enter(button);
  expect((await waitForTooltip()).textContent).toBe('Favorite again');
});

test('destroy removes a loaded tooltip and releases its listeners', async () => {
  const prototype = dom.window.EventTarget.prototype;
  const add = prototype.addEventListener;
  const remove = prototype.removeEventListener;
  const tracked = new Map<EventListenerOrEventListenerObject, EventTarget>();
  let button: ReturnType<typeof createIconButton> | undefined;
  const watch = (target: EventTarget, name: string) =>
    (target === document && ['keydown', 'pointerup', 'pointercancel', 'pointermove'].includes(name)) ||
    (target instanceof HTMLButtonElement && ['mouseenter', 'mouseleave', 'blur'].includes(name));
  try {
    prototype.addEventListener = function (this: EventTarget, name, listener, options) {
      if (listener && watch(this, name)) tracked.set(listener, this);
      add.call(this, name, listener, options);
    };
    prototype.removeEventListener = function (this: EventTarget, name, listener, options) {
      if (listener && watch(this, name)) tracked.delete(listener);
      remove.call(this, name, listener, options);
    };
    button = make({ tooltip: true });
    enter(button);
    await waitForTooltip();
    expect(tracked.size).toBeGreaterThan(0);
    button.destroy();
    expect(tooltip()).toBeNull();
    expect(tracked.size).toBe(0);
    const fresh = make({ tooltip: true });
    enter(fresh);
    fresh.destroy();
    await new Promise(resolve => setTimeout(resolve, 50));
    expect(tooltip()).toBeNull();
  } finally {
    button?.destroy();
    prototype.addEventListener = add;
    prototype.removeEventListener = remove;
  }
});
