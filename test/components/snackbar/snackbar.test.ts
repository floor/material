// test/components/snackbar/snackbar.test.ts
//
// The real component in a JSDOM document: what it renders, how long it stays,
// how it leaves, and what it tells the queue.
import { describe, test, expect, beforeEach, afterEach } from 'bun:test';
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
g.FocusEvent = dom.window.FocusEvent;
g.CustomEvent = dom.window.CustomEvent;
g.requestAnimationFrame = (cb: FrameRequestCallback) => setTimeout(() => cb(Date.now()), 0);

import createSnackbar, { clearSnackbars } from '../../../src/components/snackbar';
import type { SnackbarEvent } from '../../../src/components/snackbar';

const after = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const onPage = (text: string) => document.body.textContent?.includes(text) ?? false;

/** JSDOM has no layout: give the action a width */
const widen = (element: HTMLElement | undefined, width: number) => {
  Object.defineProperty(element, 'offsetWidth', { value: width, configurable: true });
};

beforeEach(() => {
  clearSnackbars();
  document.body.innerHTML = '';
});

afterEach(() => {
  clearSnackbars();
});

describe('snackbar', () => {
  // JSDOM has no `inert` reflection, so that half is asserted in Chromium.
  test('a never-shown snackbar is aria-hidden, and show/hide swap it', () => {
    const bar = createSnackbar({ message: 'Saved', action: 'Undo', duration: 'indefinite' });
    expect(bar.element.getAttribute('aria-hidden')).toBe('true');
    bar.show();
    expect(bar.element.hasAttribute('aria-hidden')).toBe(false);
    bar.hide();
    expect(bar.element.getAttribute('aria-hidden')).toBe('true');
  });

  test('is a status live region with the message, positioned by a class', () => {
    const snackbar = createSnackbar({ message: 'Saved' });
    const el = snackbar.element;
    expect(el.classList.contains('mtrl-snackbar')).toBe(true);
    expect(el.classList.contains('mtrl-snackbar--center')).toBe(true);
    expect(el.getAttribute('role')).toBe('status');
    expect(el.querySelector('.mtrl-snackbar__text')!.textContent).toBe('Saved');
    expect(el.querySelector('.mtrl-snackbar__action')).toBeNull();
    expect(el.querySelector('.mtrl-snackbar__close')).toBeNull();
    expect(snackbar.getMessage()).toBe('Saved');
    expect(snackbar.state).toBe('hidden');
    expect(() => createSnackbar({ message: '' })).toThrow();
  });

  test('the action is a text button; the close affordance a labelled icon button', () => {
    const snackbar = createSnackbar({ message: 'Deleted', action: 'Undo', dismissible: true });
    const el = snackbar.element;
    const action = el.querySelector<HTMLButtonElement>('.mtrl-snackbar__action')!;
    expect(action.tagName).toBe('BUTTON');
    expect(action.classList.contains('mtrl-button--text')).toBe(true);
    expect(action.textContent).toBe('Undo');
    expect(snackbar.getAction()).toBe('Undo');
    expect(el.classList.contains('mtrl-snackbar--with-action')).toBe(true);

    const close = el.querySelector<HTMLButtonElement>('.mtrl-snackbar__close')!;
    expect(close.classList.contains('mtrl-icon-button')).toBe(true);
    expect(close.getAttribute('aria-label')).toBe('Dismiss');
    expect(close.querySelector('svg')).not.toBeNull();
    expect(el.classList.contains('mtrl-snackbar--dismissible')).toBe(true);
    expect(el.lastElementChild).toBe(close);

    expect(createSnackbar({ message: 'x', dismissible: true, closeLabel: 'Fermer' }).closeButton!.getAttribute('aria-label')).toBe('Fermer');
  });

  test('compactClose puts the compact modifier on the close button and omits it otherwise', () => {
    const compact = createSnackbar({ message: 'Saved', dismissible: true, compactClose: true });
    expect(compact.closeButton!.classList.contains('mtrl-snackbar__close')).toBe(true);
    expect(compact.closeButton!.classList.contains('mtrl-snackbar__close--compact')).toBe(true);

    const defaulted = createSnackbar({ message: 'Saved', dismissible: true });
    expect(defaulted.closeButton!.classList.contains('mtrl-snackbar__close--compact')).toBe(false);

    const explicitFalse = createSnackbar({ message: 'Saved', dismissible: true, compactClose: false });
    expect(explicitFalse.closeButton!.classList.contains('mtrl-snackbar__close--compact')).toBe(false);
  });

  test('duration: 4 s without an action, indefinite with one, presets and milliseconds', () => {
    expect(createSnackbar({ message: 'a' }).getDuration()).toBe(4000);
    expect(createSnackbar({ message: 'a', action: 'Undo' }).getDuration()).toBe(0);
    expect(createSnackbar({ message: 'a', duration: 'long' }).getDuration()).toBe(10000);
    expect(createSnackbar({ message: 'a', duration: 'short', action: 'Undo' }).getDuration()).toBe(4000);
    expect(createSnackbar({ message: 'a', duration: 'indefinite' }).getDuration()).toBe(0);
    expect(createSnackbar({ message: 'a', duration: 2500 }).getDuration()).toBe(2500);
    expect(createSnackbar({ message: 'a', duration: -1 }).getDuration()).toBe(0);
    const snackbar = createSnackbar({ message: 'a' });
    snackbar.setDuration('long');
    expect(snackbar.getDuration()).toBe(10000);
    snackbar.setDuration(0);
    expect(snackbar.getDuration()).toBe(0);
  });

  test('show puts it on the page and emits open; the timeout closes it and takes it off', async () => {
    const events: string[] = [];
    const snackbar = createSnackbar({
      message: 'Sent',
      duration: 40,
      onOpen: () => events.push('onOpen'),
      onClose: (e: SnackbarEvent) => events.push(`onClose:${e.reason}`),
      on: { dismiss: (e: SnackbarEvent) => events.push(`dismiss:${e.reason}`) },
    });
    snackbar.show();
    expect(document.body.contains(snackbar.element)).toBe(true);
    expect(snackbar.element.classList.contains('mtrl-snackbar--visible')).toBe(true);
    expect(snackbar.state).toBe('visible');
    expect(events).toEqual(['onOpen']);

    await after(80);
    expect(snackbar.state).toBe('hidden');
    expect(snackbar.element.classList.contains('mtrl-snackbar--visible')).toBe(false);
    expect(events).toEqual(['onOpen', 'onClose:timeout', 'dismiss:timeout']);
    // no transition ends in JSDOM: the exit duration is the fallback
    await after(450);
    expect(document.body.contains(snackbar.element)).toBe(false);
  });

  test('the countdown holds while the pointer is over it or focus is inside', async () => {
    const snackbar = createSnackbar({ message: 'Hold', duration: 60 });
    snackbar.show();
    const el = snackbar.element;
    el.dispatchEvent(new dom.window.Event('pointerenter'));
    await after(100);
    expect(snackbar.state).toBe('visible');
    el.dispatchEvent(new dom.window.Event('pointerleave'));
    await after(100);
    expect(snackbar.state).toBe('hidden');

    const focused = createSnackbar({ message: 'Focus', action: 'Retry', duration: 60 });
    focused.show();
    focused.actionButton!.focus();
    await after(100);
    expect(focused.state).toBe('visible');
    focused.actionButton!.blur();
    await after(100);
    expect(focused.state).toBe('hidden');
  });

  // Gave snackbar a typed event map, which declares four events. A
  // map is a claim about what exists, and `open`, `action` and `dismiss` had
  // no runtime coverage at all -- only `close` did. So the claim is checked
  // here: each of the four arrives, once, carrying the documented payload.
  test('all four mapped events fire, with the payload the map declares', () => {
    const seen: string[] = [];
    const payloads: SnackbarEvent[] = [];
    const record = (name: string) => (event: SnackbarEvent) => {
      seen.push(name);
      payloads.push(event);
    };

    const snackbar = createSnackbar({ message: 'Deleted', action: 'Undo' });
    snackbar.on('open', record('open'));
    snackbar.on('close', record('close'));
    snackbar.on('action', record('action'));
    snackbar.on('dismiss', record('dismiss'));

    snackbar.show();
    expect(seen).toEqual(['open']);

    snackbar.actionButton!.click();
    // The action click reports the action, then closes: `dismiss` fires
    // alongside `close`, which is what the queue listens to.
    expect(seen).toEqual(['open', 'action', 'close', 'dismiss']);

    // Only the closing pair carries a reason; every payload carries the
    // nullable DOM event the map declares.
    const byName = Object.fromEntries(seen.map((name, i) => [name, payloads[i]]));
    expect(byName.close.reason).toBe('action');
    expect(byName.dismiss.reason).toBe('action');
    expect(byName.open.reason).toBeUndefined();
    expect(byName.action.originalEvent).not.toBeNull();

    // off removes a handler registered through the generic signature.
    const later: string[] = [];
    const handler = () => later.push('open');
    const second = createSnackbar({ message: 'Again' });
    second.on('open', handler);
    second.off('open', handler);
    second.show();
    expect(later).toEqual([]);
  });

  test('the action fires the callback and closes the snackbar', () => {
    const reasons: string[] = [];
    let acted = 0;
    const snackbar = createSnackbar({ message: 'Deleted', action: 'Undo', onAction: () => acted++ });
    snackbar.on('close', (e: SnackbarEvent) => reasons.push(e.reason!));
    snackbar.show();
    snackbar.actionButton!.click();
    expect(acted).toBe(1);
    expect(reasons).toEqual(['action']);
    expect(snackbar.state).toBe('hidden');
  });

  test('the close icon and Escape dismiss it; focus goes back where it was', () => {
    const trigger = document.createElement('button');
    document.body.appendChild(trigger);
    trigger.focus();

    const snackbar = createSnackbar({ message: 'Deleted', action: 'Undo', dismissible: true });
    const reasons: string[] = [];
    snackbar.on('close', (e: SnackbarEvent) => reasons.push(e.reason!));
    snackbar.show();
    expect(document.activeElement).toBe(trigger);

    snackbar.actionButton!.focus();
    snackbar.actionButton!.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(reasons).toEqual(['escape']);
    expect(document.activeElement).toBe(trigger);

    const other = createSnackbar({ message: 'Again', dismissible: true });
    other.on('close', (e: SnackbarEvent) => reasons.push(e.reason!));
    other.show();
    other.closeButton!.click();
    expect(reasons).toEqual(['escape', 'close-button']);
  });

  test('an action wider than 128px moves below the text', () => {
    const snackbar = createSnackbar({ message: 'Archived', action: 'Restore the conversation' });
    widen(snackbar.actionButton, 180);
    snackbar.show();
    expect(snackbar.element.classList.contains('mtrl-snackbar--action-below')).toBe(true);

    const short = createSnackbar({ message: 'Archived', action: 'Undo' });
    widen(short.actionButton, 64);
    snackbar.hide();
    short.show();
    expect(short.element.classList.contains('mtrl-snackbar--action-below')).toBe(false);
  });

  test('hide takes it off the page even when no transition ever ends', async () => {
    const snackbar = createSnackbar({ message: 'on its way out', duration: 100000 });
    snackbar.show();
    expect(onPage('on its way out')).toBe(true);
    snackbar.hide();
    await after(450);
    expect(document.body.contains(snackbar.element)).toBe(false);
  });

  test('clearing the queue takes the one on screen with it', async () => {
    createSnackbar({ message: "an account's own", duration: 100000 }).show();
    expect(onPage("an account's own")).toBe(true);
    clearSnackbars();
    await after(450);
    expect(onPage("an account's own")).toBe(false);
  });

  test('a hidden snackbar hands the queue to the next one', async () => {
    const first = createSnackbar({ message: 'first', action: 'Undo' });
    const second = createSnackbar({ message: 'second', action: 'Undo' });
    first.show();
    second.show();
    expect(onPage('second')).toBe(false);
    first.hide();
    await after(250);
    expect(onPage('second')).toBe(true);
  });

  test('showing again while it is still fading keeps it on the page', async () => {
    const snackbar = createSnackbar({ message: 'back', action: 'Undo' });
    snackbar.show();
    snackbar.hide();
    await after(250);
    snackbar.show();
    await after(300);
    expect(document.body.contains(snackbar.element)).toBe(true);
    expect(snackbar.element.classList.contains('mtrl-snackbar--visible')).toBe(true);
  });

  test('messages, actions and positions can change; an unknown position falls back to the centre', () => {
    const snackbar = createSnackbar({ message: 'One', action: 'Undo', position: 'start' });
    expect(snackbar.getPosition()).toBe('start');
    snackbar.setPosition('end');
    expect(snackbar.element.classList.contains('mtrl-snackbar--end')).toBe(true);
    expect(snackbar.element.classList.contains('mtrl-snackbar--start')).toBe(false);
    snackbar.setPosition('nowhere' as any);
    expect(snackbar.getPosition()).toBe('center');
    expect(snackbar.element.getAttribute('style')).toBeNull();
    snackbar.setMessage('Two');
    snackbar.setAction('Redo');
    expect(snackbar.getMessage()).toBe('Two');
    expect(snackbar.getAction()).toBe('Redo');
    expect(snackbar.element.querySelector('.mtrl-snackbar__action')!.textContent).toBe('Redo');
  });

  test('destroy removes the element and stops the timer', async () => {
    const events: string[] = [];
    const snackbar = createSnackbar({ message: 'gone', duration: 30, onClose: () => events.push('close') });
    snackbar.show();
    snackbar.destroy();
    expect(document.body.contains(snackbar.element)).toBe(false);
    // Destroyed, it is not open; the timer would have emitted close
    expect([snackbar.state, snackbar.isOpen()]).toEqual(['hidden', false]);
    await after(60);
    expect(events).toEqual([]);
  });

  test('a queued snackbar that is destroyed is not shown at its turn', async () => {
    const first = createSnackbar({ message: 'first', duration: 0 });
    const second = createSnackbar({ message: 'second', duration: 0 });
    const third = createSnackbar({ message: 'third', duration: 0 });
    first.show();
    second.show();
    third.show();
    second.destroy();
    first.hide();
    await after(400);
    expect([onPage('second'), onPage('third'), third.state]).toEqual([false, true, 'visible']);
  });
});

// M3 snackbar accessibility: "On web, a shortcut should exist for users to
// move focus to snackbars" that carry an action. F8 by default: a bare
// function key never types a character, so it is safe while the user is in a
// field, where an actionable snackbar usually appears.
describe('snackbar focus shortcut', () => {
  const keydown = (init: KeyboardEventInit) => {
    const event = new dom.window.KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init });
    document.dispatchEvent(event);
    return event;
  };
  const f8 = (extra: KeyboardEventInit = {}) => keydown({ key: 'F8', code: 'F8', ...extra });
  const focused = () => document.activeElement;

  beforeEach(() => {
    document.body.innerHTML = '<button id="trigger">trigger</button><input id="field">';
    (document.getElementById('trigger') as HTMLButtonElement).focus();
  });

  test('F8 focuses the action, announces it in aria-keyshortcuts, and emits focus', () => {
    const events: SnackbarEvent[] = [];
    const snackbar = createSnackbar({ message: 'Archived', action: 'Undo', onFocus: (event) => events.push(event) });
    snackbar.show();
    const action = snackbar.actionButton!;
    expect(action.getAttribute('aria-keyshortcuts')).toBe('F8');
    // Opening does not steal focus (M3: snackbars shouldn't)
    expect(focused()!.id).toBe('trigger');

    const event = f8();
    expect(event.defaultPrevented).toBe(true);
    expect(focused()).toBe(action);
    expect(events.length).toBe(1);
    expect(events[0].snackbar).toBe(snackbar);
    expect(events[0].originalEvent).toBe(event);
  });

  test('F8 with any other modifier held is not the shortcut', () => {
    const snackbar = createSnackbar({ message: 'Archived', action: 'Undo' });
    snackbar.show();
    const action = snackbar.actionButton!;
    for (const extra of [{ ctrlKey: true, altKey: true }, { shiftKey: true }, { altKey: true }, { metaKey: true }, { ctrlKey: true }]) {
      const event = f8(extra);
      expect(focused()).not.toBe(action);
      expect(event.defaultPrevented).toBe(false);
    }
    expect(focused()!.id).toBe('trigger');
  });

  test('a custom key name is stamped as given and matches only that key', () => {
    const snackbar = createSnackbar({ message: 'Saved', action: 'Undo', focusShortcut: 'F6' });
    snackbar.show();
    const action = snackbar.actionButton!;
    expect(action.getAttribute('aria-keyshortcuts')).toBe('F6');
    expect(f8().defaultPrevented).toBe(false);
    expect(focused()).not.toBe(action);
    const event = keydown({ key: 'F6', code: 'F6' });
    expect(event.defaultPrevented).toBe(true);
    expect(focused()).toBe(action);

    // A single character would be a shortcut WCAG 2.1.4 applies to: refused
    const letters = createSnackbar({ message: 'Saved', action: 'Undo', focusShortcut: 'm' });
    letters.show();
    expect(letters.actionButton!.hasAttribute('aria-keyshortcuts')).toBe(false);
    expect(keydown({ key: 'm', code: 'KeyM' }).defaultPrevented).toBe(false);
    expect(focused()).toBe(action);
  });

  test('focusShortcut false leaves the action without aria-keyshortcuts and listens to nothing', () => {
    const snackbar = createSnackbar({ message: 'Saved', action: 'Undo', focusShortcut: false });
    snackbar.show();
    expect(snackbar.actionButton!.hasAttribute('aria-keyshortcuts')).toBe(false);
    expect(f8().defaultPrevented).toBe(false);
    expect(focused()!.id).toBe('trigger');
  });

  test('it is inert without an action, when not on screen, and when focus is already inside', () => {
    // No action: nothing to focus, and nothing stamped
    const plain = createSnackbar({ message: 'Saved', dismissible: true });
    plain.show();
    expect(plain.closeButton!.hasAttribute('aria-keyshortcuts')).toBe(false);
    expect(f8().defaultPrevented).toBe(false);
    plain.hide();

    // Before show, and after hide: no listener either side of the turn
    const bar = createSnackbar({ message: 'Archived', action: 'Undo', duration: 0 });
    expect(f8().defaultPrevented).toBe(false);
    bar.show();
    bar.hide();
    expect(f8().defaultPrevented).toBe(false);

    // Already on the action: no second focus event, no second preventDefault
    bar.show();
    bar.actionButton!.focus();
    const events: SnackbarEvent[] = [];
    bar.on('focus', (event) => events.push(event));
    const event = f8();
    expect(event.defaultPrevented).toBe(false);
    expect(events).toEqual([]);
    expect(focused()).toBe(bar.actionButton!);

    // Destroyed while visible: the listener is gone too
    bar.destroy();
    expect(f8().defaultPrevented).toBe(false);
  });

  test('focus returns to where it was when the key was pressed, not where it was at open', () => {
    const snackbar = createSnackbar({ message: 'Deleted', action: 'Undo' });
    snackbar.show();
    const field = document.getElementById('field') as HTMLInputElement;
    field.focus();
    f8();
    expect(focused()).toBe(snackbar.actionButton!);
    const escape = new dom.window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true });
    snackbar.element.dispatchEvent(escape);
    expect(snackbar.isOpen()).toBe(false);
    expect(focused()).toBe(field);
  });

  test('each actionable snackbar gets the key at its turn, one at a time', async () => {
    const first = createSnackbar({ message: 'Undo 1', action: 'Undo 1', duration: 0 });
    const second = createSnackbar({ message: 'Undo 2', action: 'Undo 2', duration: 0 });
    first.show();
    second.show();
    f8();
    expect(focused()).toBe(first.actionButton!);
    expect(second.state).toBe('queued');

    first.hide();
    await after(250);
    expect(second.isOpen()).toBe(true);
    f8();
    expect(focused()).toBe(second.actionButton!);
  });

  test('a focused snackbar does not auto-dismiss; losing focus resumes the countdown', async () => {
    const snackbar = createSnackbar({ message: 'Deleted', action: 'Undo', duration: 150 });
    snackbar.show();
    f8();
    expect(focused()).toBe(snackbar.actionButton!);
    await after(300);
    expect(snackbar.isOpen()).toBe(true);

    (document.getElementById('trigger') as HTMLButtonElement).focus();
    await after(300);
    expect(snackbar.isOpen()).toBe(false);
  });
});
