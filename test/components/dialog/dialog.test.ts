// test/components/dialog/dialog.test.ts
//
// The real component in a JSDOM document: what it renders, how it is named,
// where focus goes, and what it does to the page behind it.
import { describe, test, expect, beforeEach, afterEach, jest } from 'bun:test';
import { advanceTimersByTime } from '../../utils/fake-clock';
import { JSDOM } from 'jsdom';

const dom = new JSDOM('<!DOCTYPE html><html><body></body></html>', { url: 'http://localhost/', pretendToBeVisual: true });
const g = globalThis as any;
g.window = dom.window;
g.document = dom.window.document;
g.HTMLElement = dom.window.HTMLElement;
g.Element = dom.window.Element;
g.Node = dom.window.Node;
g.Event = dom.window.Event;
g.KeyboardEvent = dom.window.KeyboardEvent;
g.MouseEvent = dom.window.MouseEvent;
g.CustomEvent = dom.window.CustomEvent;
g.getComputedStyle = dom.window.getComputedStyle.bind(dom.window);
g.requestAnimationFrame = (cb: FrameRequestCallback) => setTimeout(() => cb(Date.now()), 0);

// JSDOM lays nothing out, so every element would look invisible to the
// focusable filter
Object.defineProperty(dom.window.HTMLElement.prototype, 'offsetWidth', { get: () => 40, configurable: true });
Object.defineProperty(dom.window.HTMLElement.prototype, 'offsetHeight', { get: () => 40, configurable: true });

import createDialog from '../../../src/components/dialog';
import { setIcons } from '../../../src/core/icons/registry';

const after = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
/** open() shows the dialog on a 10ms timer */
const opened = async (dialog: { open: () => unknown }) => {
  dialog.open();
  await after(30);
};

const buttons = [
  { text: 'Cancel', variant: 'text' },
  { text: 'Delete', variant: 'text' },
];

let trigger: HTMLButtonElement;

beforeEach(() => {
  document.body.innerHTML = '';
  document.body.style.overflow = '';
  trigger = document.createElement('button');
  trigger.textContent = 'Open';
  document.body.appendChild(trigger);
  trigger.focus();
});

afterEach(() => {
  document.body.innerHTML = '';
  document.body.style.overflow = '';
});

describe('dialog', () => {
  // JSDOM has no `inert` reflection, so the attribute is asserted in the
  // Chromium check; the aria half of the closed pair is testable here.
  test('a never-opened dialog is aria-hidden, and open/close swap it', () => {
    const dialog = createDialog({ title: 'Rest dialog', buttons });
    expect(dialog.element.getAttribute('aria-hidden')).toBe('true');
    dialog.open();
    expect(dialog.element.hasAttribute('aria-hidden')).toBe(false);
    dialog.close();
    expect(dialog.element.getAttribute('aria-hidden')).toBe('true');
  });

  test('a dialog created open carries no aria-hidden, and a close adds it', () => {
    const dialog = createDialog({ title: 'Already open', open: true, buttons });
    expect(dialog.element.hasAttribute('aria-hidden')).toBe(false);
    dialog.close();
    expect(dialog.element.getAttribute('aria-hidden')).toBe('true');
  });

  test('the dialog carries the role and the modal flag, not the scrim behind it', () => {
    const dialog = createDialog({ title: 'Delete file?', content: 'This cannot be undone.', buttons });
    const el = dialog.element;
    expect(el.getAttribute('role')).toBe('alertdialog');
    expect(el.getAttribute('aria-modal')).toBe('true');
    expect(el.getAttribute('tabindex')).toBe('-1');

    const overlay = el.parentElement!;
    expect(overlay.classList.contains('mtrl-dialog__overlay')).toBe(true);
    expect(overlay.hasAttribute('role')).toBe(false);
    expect(overlay.hasAttribute('aria-modal')).toBe(false);
  });

  test('the headline names the dialog and the supporting text describes it', () => {
    const dialog = createDialog({ title: 'Delete file?', content: 'This cannot be undone.' });
    const el = dialog.element;
    const titleId = el.getAttribute('aria-labelledby')!;
    const contentId = el.getAttribute('aria-describedby')!;
    expect(el.querySelector(`#${titleId}`)!.textContent).toBe('Delete file?');
    expect(el.querySelector(`#${contentId}`)!.textContent).toBe('This cannot be undone.');
    // two dialogs do not share ids
    const other = createDialog({ title: 'Another', content: 'Body' });
    expect(other.element.getAttribute('aria-labelledby')).not.toBe(titleId);
    // without a headline the name can be given directly
    const unnamed = createDialog({ content: 'Body', ariaLabel: 'Choose a colour' });
    expect(unnamed.element.getAttribute('aria-label')).toBe('Choose a colour');
  });

  test('confirm names a dialog created without a title', () => {
    const dialog = createDialog();
    void dialog.confirm({ title: 'Delete file?', message: 'Continue?' });
    const heading = dialog.element.querySelector('h2')!;
    expect(heading.id).not.toBe('');
    expect(dialog.element.getAttribute('aria-labelledby')).toBe(heading.id);
    dialog.destroy();
  });

  test('a late title keeps its id through updates and clearing', () => {
    const dialog = createDialog({ size: 'fullscreen' });
    const el = dialog.element;
    expect(el.hasAttribute('aria-labelledby')).toBe(false);
    dialog.setTitle('First');
    const heading = el.querySelector('h2')!;
    const id = heading.id;
    expect(id).not.toBe('');
    expect(el.getAttribute('aria-labelledby')).toBe(id);
    dialog.setTitle('Second');
    expect(heading.textContent).toBe('Second');
    expect(el.getAttribute('aria-labelledby')).toBe(id);
    dialog.setTitle('');
    expect(el.hasAttribute('aria-labelledby')).toBe(false);
    expect(el.hasAttribute('aria-label')).toBe(false);
    dialog.setTitle('Third');
    expect(el.getAttribute('aria-labelledby')).toBe(id);
    dialog.destroy();
  });

  test('clearing the title restores the configured label', () => {
    const dialog = createDialog({ title: 'Original', ariaLabel: 'Fallback' });
    const el = dialog.element;
    const id = el.querySelector('h2')!.id;
    expect(el.getAttribute('aria-labelledby')).toBe(id);
    expect(el.getAttribute('aria-label')).toBe('Fallback');
    dialog.setTitle('');
    expect(el.hasAttribute('aria-labelledby')).toBe(false);
    expect(el.getAttribute('aria-label')).toBe('Fallback');
    dialog.setTitle('New');
    expect(el.getAttribute('aria-labelledby')).toBe(id);
    expect(el.getAttribute('aria-label')).toBe('Fallback');
    dialog.destroy();
  });

  test('a late title names the dialog after the app removes its label', () => {
    const dialog = createDialog({ ariaLabel: 'Fallback' });
    const el = dialog.element;
    el.setAttribute('aria-label', 'Custom');
    el.removeAttribute('aria-label');
    dialog.setTitle('First');
    expect(el.getAttribute('aria-labelledby')).toBeTruthy();
    expect(el.getAttribute('aria-labelledby')).toBe(el.querySelector('h2')!.id);
    dialog.setTitle('');
    expect(el.getAttribute('aria-label')).toBe('Fallback');
    dialog.destroy();
  });

  test('clearing the title leaves the app label as the name', () => {
    const dialog = createDialog({ title: 'Original', ariaLabel: 'Fallback' });
    const el = dialog.element;
    el.setAttribute('aria-label', 'Custom');
    dialog.setTitle('');
    expect(el.hasAttribute('aria-labelledby')).toBe(false);
    expect(el.getAttribute('aria-label')).toBe('Custom');
    dialog.destroy();
  });

  test('title changes preserve a name supplied by the app', () => {
    const dialog = createDialog({ ariaLabel: 'Fallback' });
    const el = dialog.element;
    el.setAttribute('aria-label', 'Custom');
    dialog.setTitle('First');
    expect(el.hasAttribute('aria-labelledby')).toBe(false);
    el.setAttribute('aria-labelledby', 'external');
    dialog.setTitle('Second');
    dialog.setTitle('');
    expect(el.getAttribute('aria-label')).toBe('Custom');
    expect(el.getAttribute('aria-labelledby')).toBe('external');
    dialog.destroy();
  });

  test('a full-screen dialog is a plain dialog and keeps a close affordance', () => {
    const basic = createDialog({ title: 'Basic' });
    expect(basic.element.querySelector('.mtrl-dialog__header-close')).toBeNull();

    const full = createDialog({ title: 'New event', size: 'fullscreen' });
    expect(full.element.getAttribute('role')).toBe('dialog');
    const close = full.element.querySelector('.mtrl-dialog__header-close');
    expect(close).not.toBeNull();
    expect(close!.getAttribute('aria-label')).toBe('Close dialog');
    // and a basic dialog can still ask for one
    expect(createDialog({ title: 'x', closeButton: true }).element.querySelector('.mtrl-dialog__header-close')).not.toBeNull();
  });

  test('footerAlignment sets the footer modifier at creation and omits it by default', () => {
    const centered = createDialog({ footerAlignment: 'center', buttons: [{ text: 'OK' }] });
    const centeredFooter = centered.element.querySelector('.mtrl-dialog__footer')!;
    expect(centeredFooter.classList.contains('mtrl-dialog__footer--center')).toBe(true);

    const defaulted = createDialog({ buttons: [{ text: 'OK' }] });
    const defaultFooter = defaulted.element.querySelector('.mtrl-dialog__footer')!;
    const modifiers = Array.from(defaultFooter.classList).filter((c) =>
      c.startsWith('mtrl-dialog__footer--')
    );
    expect(modifiers).toEqual([]);
  });

  test('opening moves focus to the first action and closing gives it back', async () => {
    const dialog = createDialog({ title: 'Delete file?', buttons });
    expect(document.activeElement).toBe(trigger);
    await opened(dialog);
    const first = dialog.element.querySelector('button')!;
    expect(document.activeElement).toBe(first);
    dialog.close();
    expect(document.activeElement).toBe(trigger);
  });

  test('focus comes back even when the trap is off', async () => {
    const dialog = createDialog({ title: 'Delete file?', buttons, trapFocus: false });
    await opened(dialog);
    dialog.close();
    expect(document.activeElement).toBe(trigger);
  });

  test('a dialog with nothing to focus takes focus itself', async () => {
    const dialog = createDialog({ title: 'Saving', content: 'One moment.' });
    await opened(dialog);
    expect(document.activeElement).toBe(dialog.element);
  });

  test('Tab cycles inside the dialog', async () => {
    const dialog = createDialog({ title: 'Delete file?', buttons });
    await opened(dialog);
    const [first, last] = Array.from(dialog.element.querySelectorAll('button')) as HTMLButtonElement[];
    last.focus();
    last.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true }));
    expect(document.activeElement).toBe(first);
    first.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'Tab', shiftKey: true, bubbles: true, cancelable: true }));
    expect(document.activeElement).toBe(last);
  });

  test('the Tab handler is taken off on close, so it does not pile up', async () => {
    const dialog = createDialog({ title: 'Delete file?', buttons });
    let handled = 0;
    const el = dialog.element;
    const originalAdd = el.addEventListener.bind(el);
    const originalRemove = el.removeEventListener.bind(el);
    const listeners = new Set<EventListenerOrEventListenerObject>();
    el.addEventListener = ((type: string, fn: EventListenerOrEventListenerObject, opts?: unknown) => {
      if (type === 'keydown') { listeners.add(fn); handled++; }
      return originalAdd(type, fn as EventListener, opts as boolean);
    }) as typeof el.addEventListener;
    el.removeEventListener = ((type: string, fn: EventListenerOrEventListenerObject, opts?: unknown) => {
      if (type === 'keydown') listeners.delete(fn);
      return originalRemove(type, fn as EventListener, opts as boolean);
    }) as typeof el.removeEventListener;

    for (let i = 0; i < 3; i++) {
      await opened(dialog);
      dialog.close();
      await after(20);
    }
    expect(handled).toBe(3);
    expect(listeners.size).toBe(0);
  });

  test('the page behind is taken out of reach while the dialog is open', async () => {
    const dialog = createDialog({ title: 'Delete file?', buttons });
    await opened(dialog);
    expect(trigger.hasAttribute('inert')).toBe(true);
    expect(document.body.style.overflow).toBe('hidden');
    expect(dialog.element.parentElement!.hasAttribute('inert')).toBe(false);
    dialog.close();
    expect(trigger.hasAttribute('inert')).toBe(false);
    expect(document.body.style.overflow).toBe('');
  });

  test('a dialog that is not modal leaves the page alone', async () => {
    const dialog = createDialog({ title: 'Notes', buttons, modal: false });
    await opened(dialog);
    expect(dialog.element.hasAttribute('aria-modal')).toBe(false);
    expect(trigger.hasAttribute('inert')).toBe(false);
    expect(document.body.style.overflow).toBe('');
    dialog.close();
  });

  test('Escape closes it, and the close event says so', async () => {
    const dialog = createDialog({ title: 'Delete file?', buttons });
    const closes: string[] = [];
    dialog.on('close', () => closes.push('close'));
    await opened(dialog);
    expect(dialog.isOpen()).toBe(true);
    document.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(dialog.isOpen()).toBe(false);
    expect(closes).toEqual(['close']);
  });

  test('the actions are text buttons in the footer, confirmation last', async () => {
    const dialog = createDialog({ title: 'Delete file?', buttons });
    const footer = dialog.element.querySelector('.mtrl-dialog__footer')!;
    const rendered = Array.from(footer.querySelectorAll('button'));
    expect(rendered.length).toBe(2);
    expect(rendered[0]!.textContent).toContain('Cancel');
    expect(rendered[1]!.textContent).toContain('Delete');
    expect(rendered[0]!.classList.contains('mtrl-button--text')).toBe(true);
  });

  test('destroy takes the dialog and its scrim off the page', async () => {
    const dialog = createDialog({ title: 'Delete file?', buttons });
    await opened(dialog);
    const overlay = dialog.element.parentElement!;
    dialog.destroy();
    await after(20);
    expect(document.body.contains(overlay)).toBe(false);
    expect(document.body.style.overflow).toBe('');
  });

  // The stylesheet fades the overlay out over 200ms and grows the dialog on
  // the default spatial spring (450ms); see test/styles/sheet-motion.test.ts
  test('a closing dialog stays on the page until its fade has finished', async () => {
    const dialog = createDialog({ title: 'Delete file?', buttons });
    await opened(dialog);
    const overlay = dialog.element.parentElement!;
    const seen: string[] = [];
    dialog.on('afterclose', () => seen.push('afterclose'));
    dialog.close();
    await after(120);
    expect(document.body.contains(overlay)).toBe(true);
    expect(seen).toEqual([]);
    await after(60);
    expect(document.body.contains(overlay)).toBe(false);
    expect(seen).toEqual(['afterclose']);
  });

  // `afteropen` is on a timer that starts only when the 10ms show timer has
  // run. Waiting on the wall clock for it (400ms: not yet, 560ms: by now) failed
  // on a busy runner: the show timer ran late and the 500ms started from there
  // The clock is the test's own here, so the rule is stated to the
  // millisecond: the surface is shown 10ms after open(), and `afteropen`
  // follows 500ms after that, the default spatial spring's settle.
  test('afteropen waits for the surface to finish growing', () => {
    jest.useFakeTimers();
    try {
      const dialog = createDialog({ title: 'Delete file?', buttons });
      const seen: string[] = [];
      dialog.on('afteropen', () => seen.push('afteropen'));
      dialog.open();
      advanceTimersByTime(9);
      expect(dialog.element.classList.contains('mtrl-dialog--visible')).toBe(false);
      advanceTimersByTime(1);
      expect(dialog.element.classList.contains('mtrl-dialog--visible')).toBe(true);
      advanceTimersByTime(499);
      expect(seen).toEqual([]);
      advanceTimersByTime(1);
      expect(seen).toEqual(['afteropen']);
      dialog.close();
      advanceTimersByTime(150);
    } finally {
      jest.useRealTimers();
    }
  });

  test('a configured animationDuration still sets both waits', () => {
    jest.useFakeTimers();
    try {
      const dialog = createDialog({ title: 'Delete file?', buttons, animationDuration: 40 });
      const seen: string[] = [];
      dialog.on('afteropen', () => seen.push('afteropen'));
      dialog.on('afterclose', () => seen.push('afterclose'));
      dialog.open();
      // 10ms to show, then the configured 40ms
      advanceTimersByTime(49);
      expect(seen).toEqual([]);
      advanceTimersByTime(1);
      expect(seen).toEqual(['afteropen']);
      dialog.close();
      advanceTimersByTime(39);
      expect(seen).toEqual(['afteropen']);
      advanceTimersByTime(1);
      expect(seen).toEqual(['afteropen', 'afterclose']);
    } finally {
      jest.useRealTimers();
    }
  });
});

// A handler can refuse a close by calling preventDefault on beforeclose. That
// is the documented way to hold a dialog open for a validation or an "are you
// sure", and nothing covered it -- which is also how a console.log sat on the
// path, printing on an ordinary refusal, until the file was typed.
// `DialogButton.onClick` is declared `(event: MouseEvent, dialog) => ...`.
// It was handed the button's forwarded payload object instead, because the
// handler inside features.ts read its argument as the DOM event. Third
// instance of the same defect, all found by typing button's event map
// -- see also the button-group and split-button suites.
describe('a dialog button hands its onClick a real MouseEvent', () => {
  test('the first argument is the DOM event, not the forwarded payload', async () => {
    let seen: any;
    const dialog = createDialog({
      title: 'Edit',
      content: 'Body',
      buttons: [{ text: 'Save', onClick: (event: unknown) => { seen = event; } }],
    });
    await opened(dialog);

    const save = Array.from(dialog.element.querySelectorAll('button'))
      .find((b) => b.textContent?.includes('Save')) as HTMLElement;
    save.click();

    expect(seen instanceof Event).toBe(true);
    expect(seen.type).toBe('click');
    expect(seen.originalEvent).toBeUndefined();
  });
});

describe('refusing a close', () => {
  test('preventDefault on beforeclose keeps the dialog open', async () => {
    const dialog = createDialog({ title: 'Edit', content: 'Body' });
    await opened(dialog);

    dialog.on('beforeclose', (event: { preventDefault: () => void }) => {
      event.preventDefault();
    });
    dialog.close();
    await after(400);

    expect(dialog.isOpen()).toBe(true);
    expect(document.body.contains(dialog.element)).toBe(true);
  });

  test('and no close event follows, since it did not close', async () => {
    const dialog = createDialog({ title: 'Edit', content: 'Body' });
    await opened(dialog);
    const closes: unknown[] = [];
    dialog.on('close', (event: unknown) => closes.push(event));

    dialog.on('beforeclose', (event: { preventDefault: () => void }) => {
      event.preventDefault();
    });
    dialog.close();
    await after(400);

    expect(closes).toHaveLength(0);
  });

  test('a handler that does not refuse lets it close as usual', async () => {
    const dialog = createDialog({ title: 'Edit', content: 'Body' });
    await opened(dialog);
    let sawBeforeClose = false;
    dialog.on('beforeclose', () => { sawBeforeClose = true; });

    dialog.close();
    await after(400);

    expect(sawBeforeClose).toBe(true);
    expect(dialog.isOpen()).toBe(false);
  });

  test('and a refusal can be lifted, so the next close goes through', async () => {
    const dialog = createDialog({ title: 'Edit', content: 'Body' });
    await opened(dialog);
    let refuse = true;
    dialog.on('beforeclose', (event: { preventDefault: () => void }) => {
      if (refuse) event.preventDefault();
    });

    dialog.close();
    await after(400);
    expect(dialog.isOpen()).toBe(true);

    refuse = false;
    dialog.close();
    await after(400);
    expect(dialog.isOpen()).toBe(false);
  });
});

// A dialog button's size was accepted and dropped.
describe('dialog button options', () => {
  test('size reaches the button', () => {
    const dialog = createDialog({ buttons: [{ text: 'Later', size: 'small' }, { text: 'Now', size: 'large' }] });
    const [later, now] = Array.from(dialog.element.querySelectorAll<HTMLButtonElement>('.mtrl-dialog__footer button'));
    expect(later!.className).toContain('mtrl-button--small');
    expect(now!.className).toContain('mtrl-button--large');
    dialog.destroy();
  });
});

// Confirm() resolved only through its two buttons, so closing the
// dialog any other way left the promise hanging; its confirming button came
// first; and the message went into innerHTML.
describe('dialog confirm()', () => {
  const footerButtons = (dialog: ReturnType<typeof createDialog>) =>
    Array.from(dialog.element.querySelectorAll<HTMLButtonElement>('.mtrl-dialog__footer button'));

  test('the confirming action comes last', async () => {
    const dialog = createDialog({});
    void dialog.confirm({ message: 'Delete?', confirmText: 'Delete', cancelText: 'Cancel' });
    expect(footerButtons(dialog).map((button) => button.textContent?.trim())).toEqual(['Cancel', 'Delete']);
    dialog.destroy();
  });

  test('the confirming button resolves true, the other false', async () => {
    const yes = createDialog({});
    const answer = yes.confirm({ message: 'Delete?', confirmText: 'Delete', cancelText: 'Cancel' });
    footerButtons(yes)[1]!.click();
    expect(await answer).toBe(true);
    yes.destroy();
    const no = createDialog({});
    const declined = no.confirm({ message: 'Delete?', confirmText: 'Delete', cancelText: 'Cancel' });
    footerButtons(no)[0]!.click();
    expect(await declined).toBe(false);
    no.destroy();
  });

  test('closing it any other way resolves false: close() and Escape', async () => {
    const closed = createDialog({});
    const byClose = closed.confirm({ message: 'Delete?' });
    closed.close();
    expect(await byClose).toBe(false);
    closed.destroy();
    const escaped = createDialog({});
    const byEscape = escaped.confirm({ message: 'Delete?' });
    await after(20);
    document.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(await byEscape).toBe(false);
    escaped.destroy();
  });

  test('the message is text, not markup', () => {
    const dialog = createDialog({});
    void dialog.confirm({ message: '<img src=x onerror="alert(1)"> & more' });
    const content = dialog.element.querySelector('.mtrl-dialog__content')!;
    expect(content.querySelector('img')).toBeNull();
    expect(content.textContent).toBe('<img src=x onerror="alert(1)"> & more');
    dialog.destroy();
  });
});

// The close affordance's built-in glyph, as the DOM serializes the string
// the dialog already passed to setHTML. A registry value replaces it; a
// dialog created earlier keeps the glyph it captured.
const CLOSE_GLYPH = '\n        <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">\n          <line x1="18" y1="6" x2="6" y2="18"></line>\n          <line x1="6" y1="6" x2="18" y2="18"></line>\n        </svg>\n      ';
const closeGlyph = (dialog: { element: HTMLElement }) =>
  dialog.element.querySelector('.mtrl-dialog__header-close .mtrl-icon-button__icon')!.innerHTML;

describe('dialog: the icon registry', () => {
  const dialogs: ReturnType<typeof createDialog>[] = [];
  const make = () => {
    const dialog = createDialog({ title: 'x', closeButton: true });
    dialogs.push(dialog);
    return dialog;
  };
  afterEach(() => {
    setIcons({ close: null });
    for (const dialog of dialogs.splice(0)) dialog.destroy();
  });

  test('the close button draws the exact built-in glyph while the registry is empty', () => {
    expect(closeGlyph(make())).toBe(CLOSE_GLYPH);
  });

  test('setIcons replaces the glyph and clearing restores the built-in', () => {
    setIcons({ close: '<i>dismiss</i>' });
    expect(closeGlyph(make())).toBe('<i>dismiss</i>');
    setIcons({ close: null });
    expect(closeGlyph(make())).toBe(CLOSE_GLYPH);
  });

  test('a dialog reads the registry when it is created', () => {
    const created = make();
    setIcons({ close: '<i>later</i>' });
    expect(closeGlyph(created)).toBe(CLOSE_GLYPH);
    expect(closeGlyph(make())).toBe('<i>later</i>');
  });
});


describe('dialog footer and header state', () => {
  test('numeric and text removals preserve bounds, duplicate order and footer recreation', () => {
    const dialog = createDialog({ buttons: [{ text: 'First' }, { text: 'Second' }, { text: 'First' }] });
    try {
      const controls = Array.from(dialog.element.querySelectorAll('.mtrl-dialog__footer button'));
      for (const missing of [-1, 3, NaN, Infinity, 'Missing']) dialog.removeButton(missing);
      expect(dialog.getButtons().map(button => button.text)).toEqual(['First', 'Second', 'First']);
      // Keep the existing numeric lookup contract; do not round fractional indices.
      expect(() => dialog.removeButton(0.5)).toThrow(TypeError);
      expect(dialog.getButtons()).toHaveLength(3);
      dialog.removeButton(1);
      expect(controls[1].isConnected).toBe(false);
      dialog.removeButton('First');
      expect(dialog.getButtons().map(button => button.text)).toEqual(['First']);
      expect(dialog.element.querySelector('.mtrl-dialog__footer button')).toBe(controls[2]);
      dialog.removeButton(0);
      expect(dialog.element.querySelector('.mtrl-dialog__footer')).toBeNull();
      dialog.addButton({ text: 'Again' });
      expect(dialog.getButtons().map(button => button.text)).toEqual(['Again']);
      expect(dialog.element.querySelector('.mtrl-dialog__footer')?.textContent).toBe('Again');
    } finally { dialog.destroy(); }
  });

  test('empty header getters and footer alignment resets retain their defaults', () => {
    const dialog = createDialog({ buttons: [{ text: 'Action' }] });
    try {
      expect([dialog.getTitle(), dialog.getSubtitle()]).toEqual(['', '']);
      dialog.setTitle('Title'); dialog.setSubtitle('Subtitle');
      expect([dialog.getTitle(), dialog.getSubtitle()]).toEqual(['Title', 'Subtitle']);
      dialog.setTitle(''); dialog.setSubtitle('');
      expect([dialog.getTitle(), dialog.getSubtitle()]).toEqual(['', '']);
      const footer = dialog.element.querySelector('.mtrl-dialog__footer')!;
      for (const alignment of ['left', 'center', 'space-between', 'right']) {
        dialog.setFooterAlignment(alignment);
        const modifiers = Array.from(footer.classList).filter(name => name.startsWith('mtrl-dialog__footer--'));
        expect(modifiers).toEqual(alignment === 'right' ? [] : [`mtrl-dialog__footer--${alignment}`]);
      }
    } finally { dialog.destroy(); }
  });
});
