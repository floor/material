// test/components/text-field/text-field.test.ts
//
// The real text field in a JSDOM document: its labelled input and attributes,
// value and events, variant and density, supporting text and error state, the
// icon, prefix and suffix slots, and disabled state. The spawned lifecycle
// fixture beside this file covers observers and teardown.
//
// This replaces test/components/text-field.test.ts, which asserted against a
// mock defined in its own file. Porting it found two defects fixed here:
// readonly was documented and never applied to the input, and setError(false)
// left the error message on screen as ordinary helper text instead of restoring
// what it had replaced.
//
// Deliberately not asserted, because each is open: the input is never marked
// aria-invalid nor tied to its helper by aria-describedby (F8); and the icon,
// prefix and suffix setters do nothing on a field created without that slot, or
// after the slot is removed.
import { describe, test, expect, beforeEach, mock } from 'bun:test';
import { JSDOM } from 'jsdom';
const dom = new JSDOM('<!DOCTYPE html><html><body></body></html>', { url: 'http://localhost/', pretendToBeVisual: true });
const g = globalThis as any;
g.window = dom.window;
g.document = dom.window.document;
g.navigator = dom.window.navigator;
g.HTMLElement = dom.window.HTMLElement;
g.HTMLInputElement = dom.window.HTMLInputElement;
g.HTMLTextAreaElement = dom.window.HTMLTextAreaElement;
g.Element = dom.window.Element;
g.Node = dom.window.Node;
g.Event = dom.window.Event;
g.MouseEvent = dom.window.MouseEvent;
g.KeyboardEvent = dom.window.KeyboardEvent;
g.FocusEvent = dom.window.FocusEvent;
g.CustomEvent = dom.window.CustomEvent;
g.MutationObserver = dom.window.MutationObserver;
g.getComputedStyle = dom.window.getComputedStyle.bind(dom.window);
g.requestAnimationFrame = (cb: FrameRequestCallback) => setTimeout(() => cb(Date.now()), 0);
g.cancelAnimationFrame = () => {};
g.ResizeObserver = class { observe() {} disconnect() {} unobserve() {} };

import createTextField, { type TextFieldValuePayload, type TextFieldFocusPayload } from '../../../src/components/text-field';
import { textFieldElement } from '../../../src/elements/text-field';

const ICON = '<svg viewBox="0 0 24 24"><path d="M0 0h24v24H0z"/></svg>';

beforeEach(() => { document.body.innerHTML = ''; });

const mount = (config: Parameters<typeof createTextField>[0] = {}) => {
  const field = createTextField(config);
  document.body.append(field.element);
  return field;
};
const helper = (field: { element: HTMLElement }) => field.element.querySelector('.mtrl-text-field__helper');
const type = (field: { input: HTMLInputElement | HTMLTextAreaElement }, text: string) => {
  field.input.value = text;
  field.input.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
};

describe('text-field', () => {
  test('its label is associated with the input', () => {
    const field = mount({ label: 'Email' });
    const label = field.element.querySelector('label')!;
    expect(label.textContent).toBe('Email');
    expect(field.input.id).not.toBe('');
    expect(label.htmlFor).toBe(field.input.id);
  });

  test('form attributes from config reach the input, including readonly', () => {
    const field = mount({ label: 'Email', name: 'email', type: 'email', required: true, maxLength: 40, placeholder: 'you@example.com', readonly: true });
    const input = field.input as HTMLInputElement;
    expect([input.name, input.type, input.required, input.maxLength, input.placeholder]).toEqual(['email', 'email', true, 40, 'you@example.com']);
    expect(input.readOnly).toBe(true);
    expect(mount({ label: 'x' }).input.readOnly).toBe(false);
  });

  test('a multiline field is a textarea', () => {
    expect(mount({ label: 'Notes', type: 'multiline' }).input.tagName).toBe('TEXTAREA');
  });

  test('an accessible name reaches the native control without drawing a label', () => {
    for (const type of ['text', 'multiline']) {
      const field = mount({ type, ariaLabel: 'Email address' });
      expect(field.input.getAttribute('aria-label')).toBe('Email address');
      expect(field.element.querySelector('label')).toBeNull();
      field.destroy();
    }
  });

  // A text input strips newlines, so the live value of 'a\nb' is 'ab' while
  // the default stays 'a\nb'. A textarea keeps the newline. Both reset to
  // the value they had at creation.
  const configured = 'a\nb';
  const classesExceptMultiline = (element: HTMLElement) =>
    [...element.classList].filter((name) => name !== 'mtrl-text-field--multiline').sort();

  test('a single-line field keeps a configured value as its default', () => {
    const field = mount({ label: 'Edit', value: configured });
    expect(field.getValue()).toBe('ab');
    expect(field.input.value).toBe('ab');
    expect(field.input.defaultValue).toBe(configured);
    expect(field.input.getAttribute('value')).toBe(configured);
    expect(field.element.classList.contains('mtrl-text-field--empty')).toBe(false);
    const form = document.createElement('form');
    form.append(field.element);
    field.input.value = 'changed';
    form.reset();
    expect(field.getValue()).toBe('ab');
    expect(field.input.defaultValue).toBe(configured);
  });

  test('a multiline field returns its configured value', () => {
    const field = mount({ label: 'Edit', type: 'multiline', value: configured });
    expect(field.getValue()).toBe(configured);
    expect(field.input.value).toBe(configured);
  });

  test('a multiline field does not carry a value attribute', () => {
    const field = mount({ label: 'Edit', type: 'multiline', value: configured });
    expect(field.input.hasAttribute('value')).toBe(false);
  });

  test('a multiline field with a value is populated as a single-line field is', () => {
    const single = mount({ label: 'Edit', value: configured });
    const field = mount({ label: 'Edit', type: 'multiline', value: configured });
    expect(field.element.classList.contains('mtrl-text-field--empty')).toBe(false);
    expect(classesExceptMultiline(field.element)).toEqual(classesExceptMultiline(single.element));
  });

  test('a multiline field defaults and resets as a single-line field does', () => {
    const single = mount({ label: 'Edit', value: configured });
    const field = mount({ label: 'Edit', type: 'multiline', value: configured });
    expect(field.input.defaultValue).toBe(single.input.defaultValue);
    const form = document.createElement('form');
    form.append(single.element, field.element);
    single.input.value = 'changed';
    field.input.value = 'changed';
    form.reset();
    expect(single.getValue()).toBe('ab');
    expect(field.getValue()).toBe(configured);
    expect(field.input.value).toBe(configured);
  });

  test('typing updates the value and emits input; setValue updates the input', () => {
    const field = mount({ label: 'Name' });
    const inputs = mock((_event: unknown) => {});
    field.on('input', inputs);
    type(field, 'Ada');
    expect(field.getValue()).toBe('Ada');
    expect(inputs).toHaveBeenCalledTimes(1);
    field.setValue('Grace');
    expect(field.input.value).toBe('Grace');
  });

  test('an empty field is marked empty, and a value clears the mark', () => {
    const field = mount({ label: 'Name' });
    expect(field.element.classList.contains('mtrl-text-field--empty')).toBe(true);
    type(field, 'x');
    expect(field.element.classList.contains('mtrl-text-field--empty')).toBe(false);
  });

  test('setLabel replaces the label', () => {
    const field = mount({ label: 'Email' });
    field.setLabel('Work email');
    expect(field.getLabel()).toBe('Work email');
    expect(field.element.querySelector('label')?.textContent).toBe('Work email');
  });

  test('filled by default, outlined or baseline by config or setVariant', () => {
    const field = mount({ label: 'x' });
    expect(field.getVariant()).toBe('filled');
    expect(field.element.classList.contains('mtrl-text-field--filled')).toBe(true);
    field.setVariant('outlined');
    expect(field.element.classList.contains('mtrl-text-field--outlined')).toBe(true);
    expect(field.element.classList.contains('mtrl-text-field--filled')).toBe(false);
    field.setVariant('baseline');
    expect(field.getVariant()).toBe('baseline');
    expect(field.element.classList.contains('mtrl-text-field--baseline')).toBe(true);
    expect(field.element.classList.contains('mtrl-text-field--outlined')).toBe(false);
    expect(field.element.classList.contains('mtrl-text-field--filled')).toBe(false);
    expect(mount({ label: 'x', variant: 'outlined' }).getVariant()).toBe('outlined');
    expect(mount({ label: 'x', variant: 'baseline' }).getVariant()).toBe('baseline');
    expect(field.getDensity()).toBe('default');
  });

  test('variant and empty-state classes stay in sync after API updates', () => {
    const field = mount({ label: 'Email' });
    // JSDOM does not model autofill; hold it absent for this state transition.
    field.input.matches = () => false;
    field.setVariant('outlined').updatePositions();
    expect(field.getVariant()).toBe('outlined');
    expect(field.element.classList.contains('mtrl-text-field--outlined')).toBe(true);
    expect(field.element.classList.contains('mtrl-text-field--empty')).toBe(true);
    expect(field.element.classList.contains('mtrl-text-field--filled')).toBe(false);
    field.setValue('hello').updatePositions().setVariant('filled');
    expect(field.getVariant()).toBe('filled');
    expect(field.element.classList.contains('mtrl-text-field--filled')).toBe(true);
    expect(field.element.classList.contains('mtrl-text-field--outlined')).toBe(false);
    expect(field.element.classList.contains('mtrl-text-field--empty')).toBe(false);
  });

  test('the element variant attribute accepts baseline', () => {
    const field = mount({ label: 'x' });
    const update = (textFieldElement.spec.attributes.variant as unknown as { update: (c: never, v: unknown) => void }).update;
    update(field as never, 'baseline');
    expect(field.getVariant()).toBe('baseline');
    expect(field.element.classList.contains('mtrl-text-field--baseline')).toBe(true);
    update(field as never, 'outlined');
    expect(field.getVariant()).toBe('outlined');
    update(field as never, null);
    expect(field.getVariant()).toBe('filled');
    expect(field.element.classList.contains('mtrl-text-field--baseline')).toBe(false);
  });

  test('setAttribute, getAttribute and removeAttribute act on the input', () => {
    const field = mount({ label: 'x' });
    field.setAttribute('autocomplete', 'email');
    expect(field.input.getAttribute('autocomplete')).toBe('email');
    expect(field.getAttribute('autocomplete')).toBe('email');
    field.removeAttribute('autocomplete');
    expect(field.input.hasAttribute('autocomplete')).toBe(false);
  });

  test('inputMode and enterKeyHint reach the input from config, and the element attributes move it', () => {
    const created = mount({ label: 'Phone', type: 'tel', inputMode: 'tel', enterKeyHint: 'next' });
    expect(created.input.getAttribute('inputmode')).toBe('tel');
    expect(created.input.getAttribute('enterkeyhint')).toBe('next');

    // <m-text-field>'s attribute callbacks, applied to a field created without
    // them: the host attribute writes the native one on the input, and a
    // removal removes it.
    const field = mount({ label: 'Phone' });
    const update = (name: 'inputmode' | 'enterkeyhint'): ((c: never, v: unknown) => void) =>
      (textFieldElement.spec.attributes as unknown as Record<string, { update: (c: never, v: unknown) => void }>)[name].update;
    update('inputmode')(field as never, 'decimal');
    update('enterkeyhint')(field as never, 'go');
    expect(field.input.getAttribute('inputmode')).toBe('decimal');
    expect(field.input.getAttribute('enterkeyhint')).toBe('go');
    update('inputmode')(field as never, null);
    expect(field.input.hasAttribute('inputmode')).toBe(false);
  });

  test('keyboard hints coexist with control-only labels and retain a focused input', () => {
    for (const variant of ['filled', 'outlined'] as const) for (const type of ['text', 'multiline'] as const) {
      for (const controlLabelOnly of [undefined, false, true]) {
        const field = mount({ variant, type, ariaLabel: 'Code', value: '1234', inputMode: 'numeric', enterKeyHint: 'done', ...(controlLabelOnly === undefined ? {} : { controlLabelOnly }) });
        const input = field.input;
        expect(field.element.getAttribute('aria-label')).toBe(controlLabelOnly ? null : 'Code');
        expect(input.getAttribute('aria-label')).toBe('Code');
        expect(input.getAttribute('inputmode')).toBe('numeric');
        expect(input.getAttribute('enterkeyhint')).toBe('done');
        input.focus();
        const update = (name: 'inputmode' | 'enterkeyhint', value: string | null) =>
          (textFieldElement.spec.attributes[name].update as (component: never, value: string | null) => void)(field as never, value);
        update('inputmode', 'decimal'); update('enterkeyhint', 'next');
        expect(field.input).toBe(input);
        expect(document.activeElement).toBe(input);
        expect(input.value).toBe('1234');
        expect(input.getAttribute('inputmode')).toBe('decimal');
        expect(input.getAttribute('enterkeyhint')).toBe('next');
        update('inputmode', null); update('enterkeyhint', null);
        expect(input.hasAttribute('inputmode')).toBe(false);
        expect(input.hasAttribute('enterkeyhint')).toBe(false);
        expect(document.activeElement).toBe(input);
        field.destroy();
      }
    }
  });

  test('supporting text from config, set later, and removed', () => {
    expect(helper(mount({ label: 'x', supportingText: 'We never share it' }))?.textContent).toBe('We never share it');
    const field = mount({ label: 'x' });
    field.setSupportingText('Helper');
    expect(helper(field)?.textContent).toBe('Helper');
    field.removeSupportingText();
    expect(helper(field)).toBeNull();
  });

  test('setError shows its message as an error, and ending it restores the helper text', () => {
    const field = mount({ label: 'Email', supportingText: 'We never share it' });
    field.setError(true, 'Invalid email');
    expect(field.isError()).toBe(true);
    expect(field.element.classList.contains('mtrl-text-field--error')).toBe(true);
    expect(helper(field)?.textContent).toBe('Invalid email');
    expect(helper(field)?.classList.contains('mtrl-text-field__helper--error')).toBe(true);

    field.setError(false);
    expect(field.isError()).toBe(false);
    expect(field.element.classList.contains('mtrl-text-field--error')).toBe(false);
    expect(helper(field)?.textContent).toBe('We never share it');
    expect(helper(field)?.classList.contains('mtrl-text-field__helper--error')).toBe(false);
  });

  test('ending an error on a field that had no helper text removes the message', () => {
    const field = mount({ label: 'Email' });
    field.setError(true, 'Invalid email');
    field.setError(false);
    expect(helper(field)?.textContent ?? '').toBe('');
  });

  test('an error from config is applied', () => {
    const field = mount({ label: 'x', error: true, supportingText: 'Required' });
    expect(field.isError()).toBe(true);
    expect(field.element.classList.contains('mtrl-text-field--error')).toBe(true);
  });

  // F8: the supporting text and the error were only seen. Nothing tied the
  // text to the input or marked the input invalid, so a screen reader heard
  // neither the hint nor the validation
  test('supporting text describes the input, and stops once removed', () => {
    const field = mount({ label: 'Email', supportingText: 'We never share it' });
    const describedBy = () => (field.input.getAttribute('aria-describedby') || '').split(' ').filter(Boolean);
    expect(describedBy()).toHaveLength(1);
    expect(document.getElementById(describedBy()[0])?.textContent).toBe('We never share it');

    field.setSupportingText('Work address');
    expect(document.getElementById(describedBy()[0])?.textContent).toBe('Work address');

    field.removeSupportingText();
    expect(field.input.hasAttribute('aria-describedby')).toBe(false);
  });

  test('a description set by the page survives the supporting text coming and going', () => {
    const field = mount({ label: 'Email' });
    field.input.setAttribute('aria-describedby', 'page-hint');
    field.setSupportingText('Helper');
    expect(field.input.getAttribute('aria-describedby')?.split(' ')).toContain('page-hint');
    field.removeSupportingText();
    expect(field.input.getAttribute('aria-describedby')).toBe('page-hint');
  });

  test('an error marks the input invalid and its message describes it; ending it clears both', () => {
    const field = mount({ label: 'Email', supportingText: 'We never share it' });
    expect(field.input.hasAttribute('aria-invalid')).toBe(false);

    field.setError(true, 'Invalid email');
    expect(field.input.getAttribute('aria-invalid')).toBe('true');
    const id = field.input.getAttribute('aria-describedby')!;
    expect(document.getElementById(id)?.textContent).toBe('Invalid email');

    field.setError(false);
    expect(field.input.hasAttribute('aria-invalid')).toBe(false);
    expect(document.getElementById(field.input.getAttribute('aria-describedby')!)?.textContent).toBe('We never share it');
  });

  test('an error from config marks the input invalid', () => {
    const field = mount({ label: 'x', error: true, supportingText: 'Required' });
    expect(field.input.getAttribute('aria-invalid')).toBe('true');
    expect(document.getElementById(field.input.getAttribute('aria-describedby')!)?.textContent).toBe('Required');
  });

  test('two fields describe themselves with their own text', () => {
    const a = mount({ label: 'A', supportingText: 'First' });
    const b = mount({ label: 'B', supportingText: 'Second' });
    expect(a.input.getAttribute('aria-describedby')).not.toBe(b.input.getAttribute('aria-describedby'));
    expect(document.getElementById(b.input.getAttribute('aria-describedby')!)?.textContent).toBe('Second');
  });

  test('icon, prefix and suffix slots from config render, and can be removed', () => {
    const field = mount({ label: 'Price', leadingIcon: ICON, trailingIcon: ICON, prefixText: '$', suffixText: 'kg' });
    const slot = (name: string) => field.element.querySelector(`.mtrl-text-field__${name}`);
    expect(slot('leading-icon')).not.toBeNull();
    expect(slot('trailing-icon')).not.toBeNull();
    expect(slot('prefix')?.textContent).toBe('$');
    expect(slot('suffix')?.textContent).toBe('kg');
    expect(field.element.classList.contains('mtrl-text-field--with-leading-icon')).toBe(true);

    field.setPrefixText('€');
    expect(slot('prefix')?.textContent).toBe('€');

    field.removeLeadingIcon();
    field.removeTrailingIcon();
    field.removePrefixText();
    field.removeSuffixText();
    expect([slot('leading-icon'), slot('trailing-icon'), slot('prefix'), slot('suffix')]).toEqual([null, null, null, null]);
    expect(field.element.classList.contains('mtrl-text-field--with-leading-icon')).toBe(false);
  });

  test('disabled from config, and disable and enable, reach the input', () => {
    expect(mount({ label: 'x', disabled: true }).input.disabled).toBe(true);
    const field = mount({ label: 'x' });
    field.disable();
    expect(field.input.disabled).toBe(true);
    expect(field.element.classList.contains('mtrl-text-field--disabled')).toBe(true);
    field.enable();
    expect(field.input.disabled).toBe(false);
  });

  test('off() removes a handler', () => {
    const field = mount({ label: 'x' });
    const inputs = mock(() => {});
    field.on('input', inputs);
    field.off('input', inputs);
    type(field, 'z');
    expect(inputs).not.toHaveBeenCalled();
  });

  test('destroy removes the element', () => {
    const field = mount({ label: 'x' });
    field.destroy();
    expect(document.body.contains(field.element)).toBe(false);
  });

  // — the icon, prefix and suffix setters used to do nothing unless the
  // slot had been configured at creation, and after a remove they wrote into a
  // node that was no longer in the document. Both were silent: no error, no
  // element, nothing to tell a caller their code had not worked.

  const SLOTS = [
    { name: 'leading icon', set: 'setLeadingIcon', remove: 'removeLeadingIcon', prop: 'leadingIcon', selector: '__leading-icon', value: ICON, read: (el: HTMLElement) => el.innerHTML },
    { name: 'trailing icon', set: 'setTrailingIcon', remove: 'removeTrailingIcon', prop: 'trailingIcon', selector: '__trailing-icon', value: ICON, read: (el: HTMLElement) => el.innerHTML },
    { name: 'prefix', set: 'setPrefixText', remove: 'removePrefixText', prop: 'prefixTextElement', selector: '__prefix', value: '$', read: (el: HTMLElement) => el.textContent },
    { name: 'suffix', set: 'setSuffixText', remove: 'removeSuffixText', prop: 'suffixTextElement', selector: '__suffix', value: 'kg', read: (el: HTMLElement) => el.textContent },
  ] as const;

  // The input carries `…-input--with-leading-icon`, which contains the slot
  // name as a substring, so a loose [class*=] match picks the input instead of
  // the slot. Match the slot's own class, which has no modifier in it.
  // The slots live in the field, the container under the root.
  const slotEl = (field: { field: HTMLElement }, selector: string) =>
    ([...field.field.children] as HTMLElement[]).find(
      (el) => el.className.endsWith(selector) && !el.className.includes('--'),
    ) ?? null;

  for (const slot of SLOTS) {
    test(`${slot.set} creates the ${slot.name} on a field that never configured one`, () => {
      const field = mount({ label: 'Plain' }) as any;
      expect(slotEl(field, slot.selector)).toBeNull();

      const returned = field[slot.set](slot.value);

      const el = slotEl(field, slot.selector);
      expect(el).not.toBeNull();
      expect(slot.read(el!)).toContain(typeof slot.value === 'string' && slot.value.startsWith('<') ? 'svg' : slot.value);
      // The setters chain, like every other setter on this component.
      expect(returned).toBe(field);
    });

    test(`${slot.set} works again after ${slot.remove}`, () => {
      const configured = slot.set === 'setLeadingIcon' ? { leadingIcon: ICON }
        : slot.set === 'setTrailingIcon' ? { trailingIcon: ICON }
        : slot.set === 'setPrefixText' ? { prefixText: 'a' }
        : { suffixText: 'a' };
      const field = mount({ label: 'Configured', ...configured }) as any;
      expect(slotEl(field, slot.selector)).not.toBeNull();

      field[slot.remove]();
      expect(slotEl(field, slot.selector)).toBeNull();
      expect(field[slot.prop]).toBeNull();

      field[slot.set](slot.value);
      const el = slotEl(field, slot.selector);
      expect(el).not.toBeNull();
      // Not merely present: the element in the document is the one written to.
      expect(field[slot.prop]).toBe(el);
    });
  }

  test('a removed slot drops its modifier class, and setting it again restores it', () => {
    const field = mount({ label: 'x', leadingIcon: ICON }) as any;
    const withIcon = [...field.element.classList].find((c) => c.endsWith('--with-leading-icon'));
    expect(withIcon).toBeDefined();

    field.removeLeadingIcon();
    expect([...field.element.classList].some((c) => c.endsWith('--with-leading-icon'))).toBe(false);

    field.setLeadingIcon(ICON);
    expect([...field.element.classList].some((c) => c.endsWith('--with-leading-icon'))).toBe(true);
  });

  test('the four slots coexist on one field created without any of them', () => {
    const field = mount({ label: 'x' }) as any;
    field.setLeadingIcon(ICON).setTrailingIcon(ICON).setPrefixText('$').setSuffixText('kg');
    for (const slot of SLOTS) {
      expect(slotEl(field, slot.selector)).not.toBeNull();
    }
  });
});

// #234: the outlined variant draws its outline in three segments and opens a
// notch for the floated label, instead of painting the label with a copied
// background. JSDOM has no layout, so the label's width is stubbed; the
// browser check in scripts/check-elements.ts proves the geometry.
describe('text field outline notch', () => {
  const settle = () => new Promise((resolve) => setTimeout(resolve, 30));
  const part = (field: { element: HTMLElement }, name: string) =>
    field.element.querySelector(`.mtrl-text-field__outline-${name}`) as HTMLElement | null;
  const outline = (field: { element: HTMLElement }) =>
    field.element.querySelector('.mtrl-text-field__outline') as HTMLElement | null;
  const notched = (field: { element: HTMLElement }) =>
    outline(field)?.classList.contains('mtrl-text-field__outline--notched');
  // The baseline notched outline (3.16 compatibility opt-in and Select); the
  // Expressive default uses the continuous ring without a notch gap.
  const legacy = (field: { element: HTMLElement }) =>
    field.element.style.setProperty('--mtrl-text-field-outlined-legacy', '1');
  // 10px per character of the text copy. The label box is the room, so the
  // notch must not read it.
  const measureLabel = (field: { element: HTMLElement }) => {
    const sizer = field.element.querySelector('.mtrl-text-field__sizer') as HTMLElement;
    Object.defineProperty(sizer, 'offsetWidth', { configurable: true, get: () => (sizer.textContent || '').length * 10 });
  };

  test('outlined has a leading, notch and trailing segment after the input, hidden from assistive technology', () => {
    const field = mount({ label: 'Name', variant: 'outlined' });
    const el = outline(field) as HTMLElement;
    expect(el).not.toBeNull();
    expect(el.getAttribute('aria-hidden')).toBe('true');
    expect(Array.from(el.children).map((child) => child.className)).toEqual([
      'mtrl-text-field__outline-leading',
      'mtrl-text-field__outline-notch',
      'mtrl-text-field__outline-trailing',
    ]);
    expect(field.input.parentElement?.nextElementSibling === el).toBe(true);
    expect(outline(mount({ label: 'Name' }))).toBeNull();
    field.destroy();
  });

  test('expressive outlined keeps the notch segment as the continuous ring, never sized or opened', async () => {
    const field = mount({ label: 'Name', variant: 'outlined' });
    measureLabel(field);
    Object.defineProperty(field.input, 'matches', { value: () => false });
    await settle();
    expect(part(field, 'notch')?.style.width).toBe('');
    expect(notched(field)).toBe(false);
    field.input.focus();
    await settle();
    expect(notched(field)).toBe(false);
    field.setValue('Ada');
    await settle();
    expect(part(field, 'notch')?.style.width).toBe('');
    expect(notched(field)).toBe(false);
    field.destroy();
  });

  test('the baseline notch follows the text copy when the label box is the room', async () => {
    const field = mount({ label: 'Name', variant: 'outlined', value: 'Ada' });
    legacy(field);
    const label = field.element.querySelector('label') as HTMLElement;
    const sizer = field.element.querySelector('.mtrl-text-field__sizer') as HTMLElement;
    Object.defineProperty(label, 'offsetWidth', { configurable: true, get: () => 400 });
    Object.defineProperty(sizer, 'offsetWidth', { configurable: true, get: () => 40 });
    await settle();
    expect(part(field, 'notch')?.style.width).toBe(`${40 * 0.75 + 8}px`);
    field.destroy();
  });

  test('the baseline notch is the floated label width (0.75) plus 4px on each side', async () => {
    const field = mount({ label: 'Name', variant: 'outlined', value: 'Ada' });
    legacy(field);
    measureLabel(field);
    await settle();
    expect(part(field, 'notch')?.style.width).toBe(`${40 * 0.75 + 8}px`);
    field.setLabel('Full name');
    await settle();
    expect(part(field, 'notch')?.style.width).toBe(`${90 * 0.75 + 8}px`);
    field.destroy();
  });

  test('the baseline notch opens while the label floats and closes at rest', async () => {
    const field = mount({ label: 'Name', variant: 'outlined' });
    legacy(field);
    measureLabel(field);
    // This JSDOM matches :-webkit-autofill, which the autofill check reads as
    // a value and clears the empty mark with
    Object.defineProperty(field.input, 'matches', { value: () => false });
    await settle();
    expect(notched(field)).toBe(false);
    field.input.focus();
    await settle();
    expect(notched(field)).toBe(true);
    field.input.blur();
    await settle();
    expect(notched(field)).toBe(false);
    field.setValue('Ada');
    await settle();
    expect(notched(field)).toBe(true);
    field.setValue('');
    await settle();
    expect(notched(field)).toBe(false);
    field.destroy();
  });

  test('nothing is painted behind the label', async () => {
    const field = mount({ label: 'Name', variant: 'outlined', value: 'Ada' });
    field.input.focus();
    await settle();
    const label = field.element.querySelector('label') as HTMLElement;
    expect(label.style.backgroundColor).toBe('');
    expect(label.style.paddingLeft).toBe('');
    expect(label.style.paddingRight).toBe('');
    field.destroy();
  });

  test('a baseline field switched to outlined gets the outline; switched back, it is left closed', async () => {
    const field = mount({ label: 'Name', value: 'Ada' });
    legacy(field);
    measureLabel(field);
    field.setVariant('outlined');
    await settle();
    expect(outline(field)).not.toBeNull();
    expect(notched(field)).toBe(true);
    field.setVariant('filled');
    await settle();
    expect(notched(field)).toBe(false);
    field.destroy();
  });

  test('without a label the notch never opens', async () => {
    const field = mount({ variant: 'outlined', value: 'Ada' });
    legacy(field);
    await settle();
    expect(notched(field)).toBe(false);
    expect(part(field, 'notch')?.style.width).toBe('');
    field.destroy();
  });
});


// Exercise the actual emitter for both input elements supported by the factory.
for (const inputType of ['text', 'multiline'] as const) {
  describe(`text field ${inputType} event contract`, () => {
    test('native input and change report the value, empty state and autofill flag', () => {
      const field = mount({ type: inputType });
      const inputs = mock((_payload: TextFieldValuePayload) => {});
      const changes = mock((_payload: TextFieldValuePayload) => {});
      try {
        expect(field.on('input', inputs).on('change', changes)).toBe(field);
        type(field, 'Ada');
        field.input.dispatchEvent(new dom.window.Event('change', { bubbles: true }));
        expect(inputs.mock.calls).toEqual([[{ value: 'Ada', isEmpty: false, isAutofilled: false }]]);
        // JSDOM can match the autofill pseudo-class without browser autofill.
        const autofilled = field.input.matches(':-webkit-autofill');
        expect(changes.mock.calls).toEqual([[{ value: 'Ada', isEmpty: false, isAutofilled: autofilled }]]);
        type(field, '');
        expect(inputs.mock.calls[1]).toEqual([{ value: '', isEmpty: true, isAutofilled: false }]);
        field.setValue('Grace');
        expect(field.getValue()).toBe('Grace');
        expect(inputs).toHaveBeenCalledTimes(2);
        expect(changes).toHaveBeenCalledTimes(1);
        expect(field.off('input', inputs).off('change', changes)).toBe(field);
        type(field, 'unsubscribed');
        field.input.dispatchEvent(new dom.window.Event('change'));
        expect(inputs).toHaveBeenCalledTimes(2);
        expect(changes).toHaveBeenCalledTimes(1);
      } finally { field.destroy(); }
    });

    test('focus and blur report only the empty state and can be unsubscribed', () => {
      const field = mount({ type: inputType });
      const focus = mock((_payload: TextFieldFocusPayload) => {});
      const blur = mock((_payload: TextFieldFocusPayload) => {});
      try {
        field.on('focus', focus).on('blur', blur);
        field.input.focus();
        field.setValue('Ada');
        field.input.blur();
        expect(focus.mock.calls).toEqual([[{ isEmpty: true }]]);
        expect(blur.mock.calls).toEqual([[{ isEmpty: false }]]);
        field.off('focus', focus).off('blur', blur);
        field.input.focus();
        field.input.blur();
        expect(focus).toHaveBeenCalledTimes(1);
        expect(blur).toHaveBeenCalledTimes(1);
      } finally { field.destroy(); }
    });

    test('autofill detection emits the same value payload with isAutofilled true', () => {
      const field = mount({ type: inputType });
      const inputs = mock((_payload: TextFieldValuePayload) => {});
      try {
        field.on('input', inputs);
        field.input.value = 'Autofilled';
        // Exercise the existing computed-background detection with a DOM animation event.
        field.input.style.backgroundColor = 'rgb(250, 255, 189)';
        const animation = new dom.window.Event('animationstart');
        Object.defineProperty(animation, 'animationName', { value: 'onAutoFillStart' });
        field.input.dispatchEvent(animation);
        expect(inputs.mock.calls).toEqual([[{ value: 'Autofilled', isEmpty: false, isAutofilled: true }]]);
      } finally { field.destroy(); }
    });

    test('destroy clears emitter subscriptions even on a retained input', () => {
      const field = mount({ type: inputType });
      const handler = mock(() => {});
      field.on('input', handler).on('change', handler).on('focus', handler).on('blur', handler);
      const input = field.input;
      field.destroy();
      for (const name of ['input', 'change', 'focus', 'blur']) {
        input.dispatchEvent(new dom.window.Event(name));
      }
      expect(handler).not.toHaveBeenCalled();
    });
  });
}
