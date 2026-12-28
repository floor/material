// test/components/datepicker/input.test.ts
//
// The real datepicker in a JSDOM document. The datepicker suite builds a mock
// picker, so the input the component creates is pinned here.
import { describe, test, expect, beforeEach } from 'bun:test';
import { JSDOM } from 'jsdom';

const dom = new JSDOM('<!DOCTYPE html><html><body></body></html>', { url: 'http://localhost/', pretendToBeVisual: true });
const g = globalThis as any;
g.window = dom.window;
g.document = dom.window.document;
g.HTMLElement = dom.window.HTMLElement;
g.Element = dom.window.Element;
g.Node = dom.window.Node;
g.Event = dom.window.Event;
g.MouseEvent = dom.window.MouseEvent;
g.KeyboardEvent = dom.window.KeyboardEvent;
g.CustomEvent = dom.window.CustomEvent;
g.getComputedStyle = dom.window.getComputedStyle.bind(dom.window);

import createDatePicker from '../../../src/components/datepicker';

beforeEach(() => {
  document.body.innerHTML = '';
});

describe('datepicker input', () => {
  test('the input is the INPUT element inside the picker', () => {
    const picker = createDatePicker();
    document.body.appendChild(picker.element);
    expect(picker.input.tagName).toBe('INPUT');
    expect(picker.element.querySelector('input')).toBe(picker.input);
    picker.destroy();
  });

  test('setting a date writes it into the input', () => {
    const picker = createDatePicker();
    document.body.appendChild(picker.element);
    picker.setValue(new Date(2026, 8, 15));
    expect(picker.input.value).toBe('09/15/2026');
    picker.destroy();
  });
});

// The field's read-only, required and supporting-text states.
describe('datepicker field states', () => {
  const mount = (config: Parameters<typeof createDatePicker>[0] = {}) => {
    const picker = createDatePicker(config);
    document.body.appendChild(picker.element);
    return picker;
  };
  const help = (picker: ReturnType<typeof createDatePicker>) => picker.element.querySelector('.mtrl-datepicker__help')!.textContent;
  const error = (picker: ReturnType<typeof createDatePicker>) => picker.element.querySelector('.mtrl-datepicker__error')!.textContent;
  const trigger = (picker: ReturnType<typeof createDatePicker>) => picker.element.querySelector<HTMLButtonElement>('[data-action="open"]')!;

  test('read-only keeps the value and the calendar closed', () => {
    const picker = mount({ readOnly: true, value: new Date(2026, 8, 15) });
    let opened = 0;
    picker.on('open', () => opened++);
    expect(picker.isReadOnly()).toBe(true);
    expect(picker.input.readOnly).toBe(true);
    expect(trigger(picker).disabled).toBe(true);
    expect(picker.element.classList.contains('mtrl-datepicker--readonly')).toBe(true);
    picker.open();
    expect(opened).toBe(0);
    expect(picker.input.value).toBe('09/15/2026');
    picker.setReadOnly(false).open();
    expect(opened).toBe(1);
    expect(picker.input.readOnly).toBe(false);
    expect(trigger(picker).disabled).toBe(false);
    picker.destroy();
  });

  test('read-only closes an open calendar', () => {
    const picker = mount();
    let closed = 0;
    picker.on('close', () => closed++);
    picker.open().setReadOnly(true);
    expect(closed).toBe(1);
    picker.destroy();
  });

  test('required: checkValidity says whether a date is missing, reportValidity shows it', () => {
    const picker = mount({ required: true, selectionMode: 'range' });
    expect(picker.input.required).toBe(true);
    expect(picker.checkValidity()).toBe(false);
    // checkValidity is pure: nothing is shown.
    expect(picker.input.hasAttribute('aria-invalid')).toBe(false);
    expect(picker.reportValidity()).toBe(false);
    expect(picker.input.getAttribute('aria-invalid')).toBe('true');
    expect(error(picker)).toBe('Select a date range.');
    picker.setValue(new Date(2026, 8, 15));
    expect(picker.checkValidity()).toBe(true);
    expect(picker.input.hasAttribute('aria-invalid')).toBe(false);
    picker.clear().setRequired(false);
    expect(picker.checkValidity()).toBe(true);
    expect(picker.reportValidity()).toBe(true);
    picker.destroy();
  });

  test('supporting text replaces the format hint, which returns without it', () => {
    const picker = mount({ supportingText: 'Departure' });
    expect(help(picker)).toBe('Departure');
    picker.setSupportingText('Return');
    expect(help(picker)).toBe('Return');
    picker.setSupportingText(null);
    expect(help(picker)).toBe('MM/DD/YYYY');
    expect(help(mount())).toBe('MM/DD/YYYY');
  });

  test('error region takes role=alert while shown and drops it when cleared', () => {
    const picker = mount({ required: true });
    const errorEl = picker.element.querySelector<HTMLElement>('.mtrl-datepicker__error')!;
    expect(errorEl.getAttribute('role')).toBeNull();

    expect(picker.reportValidity()).toBe(false);
    expect(errorEl.getAttribute('role')).toBe('alert');

    picker.setValue(new Date(2026, 8, 15));
    expect(errorEl.getAttribute('role')).toBeNull();

    picker.input.value = 'not-a-date';
    picker.input.dispatchEvent(new Event('change'));
    expect(errorEl.getAttribute('role')).toBe('alert');

    picker.clear();
    expect(errorEl.getAttribute('role')).toBeNull();
    picker.destroy();

    const modal = mount({ variant: 'modal-input' });
    modal.open();
    const entry = modal.element.querySelector<HTMLInputElement>('[data-entry="start"]')!;
    const entryError = modal.element.querySelector<HTMLElement>(`#${entry.id}-error`)!;
    expect(entryError.getAttribute('role')).toBeNull();

    entry.value = 'bad';
    entry.dispatchEvent(new Event('input', { bubbles: true }));
    expect(entryError.getAttribute('role')).toBe('alert');

    entry.value = '09/15/2026';
    entry.dispatchEvent(new Event('input', { bubbles: true }));
    expect(entryError.getAttribute('role')).toBeNull();
    modal.destroy();
  });

  test('error id is added and removed via addIdRef/removeIdRef so caller aria-describedby ids survive', () => {
    const idsOf = (el: Element) => (el.getAttribute('aria-describedby') ?? '').split(/\s+/).filter(Boolean);
    const picker = mount({ required: true });
    const helpEl = picker.element.querySelector<HTMLElement>('.mtrl-datepicker__help')!;
    const errorEl = picker.element.querySelector<HTMLElement>('.mtrl-datepicker__error')!;

    expect(idsOf(picker.input)).toContain(helpEl.id);
    expect(idsOf(picker.input)).not.toContain(errorEl.id);

    picker.input.setAttribute('aria-describedby', `${picker.input.getAttribute('aria-describedby')} caller-note`);
    expect(picker.reportValidity()).toBe(false);
    expect(idsOf(picker.input)).toContain(helpEl.id);
    expect(idsOf(picker.input)).toContain('caller-note');
    expect(idsOf(picker.input)).toContain(errorEl.id);

    picker.setValue(new Date(2026, 8, 15));
    expect(idsOf(picker.input)).toContain(helpEl.id);
    expect(idsOf(picker.input)).toContain('caller-note');
    expect(idsOf(picker.input)).not.toContain(errorEl.id);
    picker.destroy();

    const modal = mount({ variant: 'modal-input' });
    modal.open();
    const entry = modal.element.querySelector<HTMLInputElement>('[data-entry="start"]')!;
    const entryHelp = modal.element.querySelector<HTMLElement>(`#${entry.id}-help`)!;
    const entryError = modal.element.querySelector<HTMLElement>(`#${entry.id}-error`)!;
    expect(idsOf(entry)).toContain(entryHelp.id);
    expect(idsOf(entry)).not.toContain(entryError.id);

    entry.setAttribute('aria-describedby', `${entry.getAttribute('aria-describedby')} modal-caller-note`);
    entry.value = 'bad';
    entry.dispatchEvent(new Event('input', { bubbles: true }));
    expect(idsOf(entry)).toContain(entryHelp.id);
    expect(idsOf(entry)).toContain('modal-caller-note');
    expect(idsOf(entry)).toContain(entryError.id);

    entry.value = '09/15/2026';
    entry.dispatchEvent(new Event('input', { bubbles: true }));
    expect(idsOf(entry)).toContain(entryHelp.id);
    expect(idsOf(entry)).toContain('modal-caller-note');
    expect(idsOf(entry)).not.toContain(entryError.id);
    modal.destroy();
  });

  test('docked Enter followed by ArrowDown keeps calendar open without duplicate change (#2340)', () => {
    const picker = mount({ variant: 'docked', animate: false });
    const events: string[] = [];
    picker.on('open', () => events.push('open'));
    picker.on('close', () => events.push('close'));
    picker.on('change', (v) => events.push(`change:${v.iso}`));

    picker.input.focus();
    picker.input.value = '03/15/2026';
    picker.input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    expect(events).toEqual(['change:2026-03-15']);

    // Simulate real browser order when focus moves from dirty input to day button:
    // native `change` fires synchronously before `focusout`.
    picker.input.addEventListener('blur', () => {
      const target = picker.element.querySelector<HTMLElement>('[data-date="2026-03-15"]');
      picker.input.dispatchEvent(new Event('change', { bubbles: true }));
      picker.input.dispatchEvent(new window.FocusEvent('focusout', { bubbles: true, relatedTarget: target }));
    }, { once: true });

    picker.input.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }));
    expect(picker.isOpen()).toBe(true);
    expect(picker.element.querySelector('dialog')?.hasAttribute('open')).toBe(true);
    expect(events).toEqual(['change:2026-03-15', 'open']);

    // Also typing a new date without Enter and pressing ArrowDown commits once and stays open.
    picker.close();
    events.length = 0;
    picker.input.focus();
    picker.input.value = '03/16/2026';
    picker.input.addEventListener('blur', () => {
      const target = picker.element.querySelector<HTMLElement>('[data-date="2026-03-16"]');
      picker.input.dispatchEvent(new Event('change', { bubbles: true }));
      picker.input.dispatchEvent(new window.FocusEvent('focusout', { bubbles: true, relatedTarget: target }));
    }, { once: true });

    picker.input.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }));
    expect(picker.isOpen()).toBe(true);
    expect(events).toEqual(['change:2026-03-16', 'open']);
    picker.destroy();
  });
});
