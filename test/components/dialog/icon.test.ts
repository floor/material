// test/components/dialog/icon.test.ts
//
// The basic dialog hero icon: the additive `icon` option renders above the
// headline with the with-icon modifier; absent by default, ignored on a
// full-screen dialog.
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
g.CustomEvent = dom.window.CustomEvent;
g.getComputedStyle = dom.window.getComputedStyle.bind(dom.window);
g.requestAnimationFrame = (cb: FrameRequestCallback) => setTimeout(() => cb(Date.now()), 0);

import createDialog from '../../../src/components/dialog';

beforeEach(() => { document.body.innerHTML = ''; });

describe('dialog hero icon', () => {
  test('is absent by default and the dialog stays without the with-icon modifier', () => {
    const dialog = createDialog({ title: 'Delete file?', content: 'This action cannot be undone.' });
    expect(dialog.element.querySelector('.mtrl-dialog__icon')).toBeNull();
    expect(dialog.element.classList.contains('mtrl-dialog--with-icon')).toBe(false);
    dialog.destroy();
  });

  test('renders an icon HTML string above the header content with the with-icon modifier', () => {
    const dialog = createDialog({
      title: 'Delete file?',
      content: 'This action cannot be undone.',
      icon: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="10"/></svg>',
    });
    const header = dialog.element.querySelector('.mtrl-dialog__header')!;
    expect(Array.from(header.children).map((child) => child.classList[0])).toEqual([
      'mtrl-dialog__icon', 'mtrl-dialog__header-content',
    ]);
    expect(dialog.element.classList.contains('mtrl-dialog--with-icon')).toBe(true);
    expect(header.querySelector('.mtrl-dialog__icon svg')).not.toBeNull();
    dialog.destroy();
  });

  test('wraps an icon element and keeps the header order with a close button', () => {
    const icon = document.createElement('span');
    icon.className = 'author-icon';
    const dialog = createDialog({
      title: 'Delete file?', content: 'Body', icon, closeButton: true,
    });
    const wrapper = dialog.element.querySelector('.mtrl-dialog__icon')!;
    expect(wrapper.children[0]).toBe(icon);
    expect(Array.from(dialog.element.querySelector('.mtrl-dialog__header')!.children).map((child) =>
      Array.from(child.classList).find((name) => name.startsWith('mtrl-dialog__')))).toEqual([
      'mtrl-dialog__icon', 'mtrl-dialog__header-content', 'mtrl-dialog__header-close',
    ]);
    dialog.destroy();
  });

  test('is ignored on a full-screen dialog, which keeps its close affordance', () => {
    const dialog = createDialog({
      size: 'fullscreen', title: 'Full screen', content: 'Body', icon: '<svg></svg>',
    });
    expect(dialog.element.querySelector('.mtrl-dialog__icon')).toBeNull();
    expect(dialog.element.classList.contains('mtrl-dialog--with-icon')).toBe(false);
    expect(dialog.element.querySelector('.mtrl-dialog__header-close')).not.toBeNull();
    dialog.destroy();
  });

  test('setSize hides the icon going to fullscreen and restores the same node coming back', () => {
    const icon = document.createElement('span');
    icon.className = 'author-icon';
    const dialog = createDialog({
      title: 'Delete file?', content: 'Body', icon, closeButton: true,
    });
    dialog.setSize('fullscreen');
    expect(dialog.element.querySelector('.mtrl-dialog__icon')).toBeNull();
    expect(dialog.element.classList.contains('mtrl-dialog--with-icon')).toBe(false);
    expect(dialog.element.classList.contains('mtrl-dialog--fullscreen')).toBe(true);

    dialog.setSize('medium');
    const wrapper = dialog.element.querySelector('.mtrl-dialog__icon')!;
    expect(wrapper.children[0]).toBe(icon);
    expect(Array.from(dialog.element.querySelector('.mtrl-dialog__header')!.children).map((child) =>
      Array.from(child.classList).find((name) => name.startsWith('mtrl-dialog__')))).toEqual([
      'mtrl-dialog__icon', 'mtrl-dialog__header-content', 'mtrl-dialog__header-close',
    ]);
    expect(dialog.element.classList.contains('mtrl-dialog--with-icon')).toBe(true);
    expect(dialog.element.classList.contains('mtrl-dialog--fullscreen')).toBe(false);
    dialog.destroy();
  });

  test('setSize to medium shows the icon of a dialog created fullscreen', () => {
    const dialog = createDialog({
      size: 'fullscreen', title: 'Full screen', content: 'Body',
      icon: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="10"/></svg>',
    });
    expect(dialog.element.querySelector('.mtrl-dialog__icon')).toBeNull();
    dialog.setSize('medium');
    const header = dialog.element.querySelector('.mtrl-dialog__header')!;
    expect(Array.from(header.children).map((child) =>
      Array.from(child.classList).find((name) => name.startsWith('mtrl-dialog__')))).toEqual([
      'mtrl-dialog__icon', 'mtrl-dialog__header-content', 'mtrl-dialog__header-close',
    ]);
    expect(header.querySelector('.mtrl-dialog__icon svg')).not.toBeNull();
    expect(dialog.element.classList.contains('mtrl-dialog--with-icon')).toBe(true);
    expect(dialog.element.classList.contains('mtrl-dialog--fullscreen')).toBe(false);
    dialog.destroy();
  });
});
