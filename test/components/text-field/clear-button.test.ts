// test/components/text-field/clear-button.test.ts
//
// The cancel (clear) icon button (#2067) in a JSDOM document: shown only while
// the field is focused and has a value; activating it clears the value, keeps
// focus, and fires the same `input` event typing would; it sits before any app
// trailing icon, which keeps its slot.
import { describe, test, expect, beforeEach } from 'bun:test';
import { JSDOM } from 'jsdom';
const dom = new JSDOM('<!DOCTYPE html><html><body></body></html>', { url: 'http://localhost/', pretendToBeVisual: true });
const g = globalThis as any;
g.window = dom.window;
g.document = dom.window.document;
g.navigator = dom.window.navigator;
g.HTMLElement = dom.window.HTMLElement;
g.HTMLInputElement = dom.window.HTMLInputElement;
g.Element = dom.window.Element;
g.Node = dom.window.Node;
g.Event = dom.window.Event;
g.MouseEvent = dom.window.MouseEvent;
g.KeyboardEvent = dom.window.KeyboardEvent;
g.CustomEvent = dom.window.CustomEvent;
g.MutationObserver = dom.window.MutationObserver;
g.getComputedStyle = dom.window.getComputedStyle.bind(dom.window);
g.requestAnimationFrame = (cb: FrameRequestCallback) => setTimeout(() => cb(Date.now()), 0);
g.ResizeObserver = class { observe() {} disconnect() {} unobserve() {} };

import createTextField from '../../../src/components/text-field';

beforeEach(() => {
  document.body.innerHTML = '';
});

const mount = (config: Record<string, unknown>) => {
  const field = createTextField({ label: 'Search', ...config } as never);
  document.body.appendChild(field.element);
  return field;
};

const buttonOf = (field: ReturnType<typeof createTextField>): HTMLButtonElement | null =>
  field.element.querySelector('.mtrl-text-field__clear-button');

const focusInput = (field: ReturnType<typeof createTextField>): void => {
  const input = field.element.querySelector('input')!;
  input.dispatchEvent(new dom.window.Event('focus'));
};
const blurInput = (field: ReturnType<typeof createTextField>): void => {
  const input = field.element.querySelector('input')!;
  input.dispatchEvent(new dom.window.Event('blur'));
};
const type = (field: ReturnType<typeof createTextField>, value: string): void => {
  const input = field.element.querySelector('input')!;
  input.value = value;
  input.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
};

describe('text-field clear button (#2067)', () => {
  test('off by default: no button without the option', () => {
    const field = mount({});
    expect(buttonOf(field)).toBeNull();
    expect(field.element.classList.contains('mtrl-text-field--with-clear-button')).toBe(false);
  });

  test('hidden until focused with a value; click clears, keeps focus, fires input', () => {
    const field = mount({ clearButton: true, value: 'Ada' });
    const button = buttonOf(field);
    expect(button).not.toBeNull();
    expect(button!.getAttribute('aria-label')).toBe('Clear text');
    // In the tab order like other icon buttons.
    expect(button!.tabIndex).toBe(0);
    expect(button!.getAttribute('tabindex')).toBeNull();
    // Not focused yet: hidden despite the value.
    expect(button!.hidden).toBe(true);

    const inputs: unknown[] = [];
    field.on('input', (e) => inputs.push(e));
    focusInput(field);
    expect(button!.hidden).toBe(false);

    button!.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true }));
    const input = field.element.querySelector('input')!;
    expect(input.value).toBe('');
    expect(field.getValue()).toBe('');
    expect(inputs).toHaveLength(1);
    expect((inputs[0] as { value: string }).value).toBe('');
    expect(button!.hidden).toBe(true);
    expect(document.activeElement).toBe(input);
  });

  test('typing shows it while focused; blur hides it even with a value', () => {
    const field = mount({ clearButton: true });
    const button = buttonOf(field)!;
    focusInput(field);
    expect(button.hidden).toBe(true); // empty
    type(field, 'hello');
    expect(button.hidden).toBe(false);
    blurInput(field);
    expect(button.hidden).toBe(true);
    focusInput(field);
    expect(button.hidden).toBe(false);
  });

  test('setValue (silent) still moves the button; setClearButton toggles after creation', () => {
    const field = mount({ clearButton: true });
    const button = buttonOf(field)!;
    focusInput(field);
    field.setValue('programmatic');
    expect(button.hidden).toBe(false);
    field.setValue('');
    expect(button.hidden).toBe(true);

    field.setClearButton(false);
    expect(buttonOf(field)).toBeNull();
    expect(field.clearButton).toBeNull();
    field.setClearButton(true);
    expect(buttonOf(field)).not.toBeNull();
  });

  test('the clear button sits before an app trailing icon, which keeps its slot', () => {
    const field = mount({
      clearButton: true,
      trailingIcon: '<svg></svg>',
      trailingIconLabel: 'Show password',
    });
    const fieldEl = field.element.querySelector('.mtrl-text-field__field')!;
    const icons = Array.from(fieldEl.children).filter((el) =>
      el.classList.contains('mtrl-text-field__clear-button') || el.classList.contains('mtrl-text-field__trailing-icon'));
    expect(icons.map((el) => el.className)).toEqual([
      'mtrl-text-field__clear-button',
      'mtrl-text-field__trailing-icon mtrl-text-field__trailing-icon--button',
    ]);
    // the app icon keeps its button role and label
    const trailing = fieldEl.querySelector('.mtrl-text-field__trailing-icon')!;
    expect(trailing.getAttribute('aria-label')).toBe('Show password');
  });

  test('a disabled field disables the button and ignores clicks', () => {
    const field = mount({ clearButton: true, disabled: true, value: 'x' });
    const button = buttonOf(field)!;
    expect(button.disabled).toBe(true);
    const inputs: unknown[] = [];
    field.on('input', (e) => inputs.push(e));
    button.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true }));
    expect(field.getValue()).toBe('x');
    expect(inputs).toHaveLength(0);
  });
});

describe('text-field clear button readonly parity (#2094 review)', () => {
  test('a readonly field hides the button and does not clear', () => {
    const field = mount({ clearButton: true, value: 'Ada', readonly: true });
    const button = buttonOf(field);
    expect(button).not.toBeNull();
    focusInput(field);
    expect(button!.hidden).toBe(true);
    const inputs: unknown[] = [];
    field.on('input', (e) => inputs.push(e));
    button!.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true }));
    expect(field.getValue()).toBe('Ada');
    expect(inputs).toEqual([]);
  });

  test('the button stays visible while it itself is focused and during input-to-button blur transition', () => {
    const field = mount({ clearButton: true, value: 'Ada' });
    const button = buttonOf(field)!;
    focusInput(field);
    expect(button.hidden).toBe(false);
    // Simulate HTML focus update steps: input blurs with relatedTarget = clear button before button receives focus.
    field.element.classList.remove('mtrl-text-field--focused');
    field.input.dispatchEvent(new dom.window.FocusEvent('blur', { relatedTarget: button }));
    expect(button.hidden).toBe(false);
    (button as HTMLElement).focus();
    expect(button.hidden).toBe(false);
    // Blurring away from the button to outside hides it.
    (button as HTMLElement).blur();
    button.dispatchEvent(new dom.window.FocusEvent('blur', { relatedTarget: null }));
    expect(button.hidden).toBe(true);
  });
});
