// test/components/extended-fab/events.test.ts
//
// Collapse and expand were dispatched only as DOM events on the
// FAB's element, without `composed`, so inside <m-extended-fab>'s shadow root
// they never reached the host, and the emitter never saw them. They now reach
// the emitter too, which the element and the adapters listen to.
import { installGlobals } from '../../dom-globals';
import { afterAll, expect, test, beforeEach, afterEach } from 'bun:test';
import { JSDOM } from 'jsdom';
import createExtendedFab from '../../../src/components/extended-fab';

const dom = new JSDOM('<!doctype html><body></body>', { pretendToBeVisual: true });
const globals = {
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
};

let restoreDOM: (() => void) | undefined;
beforeEach(() => {
  restoreDOM = installGlobals(globals);
});
afterEach(() => restoreDOM?.());
afterAll(() => dom.window.close());


test('collapse and expand reach the emitter, once each, and the DOM element as before', () => {
  const fab = createExtendedFab({ text: 'Create' });
  document.body.append(fab.element);
  const emitted: string[] = [];
  const dispatched: string[] = [];
  fab.on('collapse', () => emitted.push('collapse')).on('expand', () => emitted.push('expand'));
  fab.element.addEventListener('collapse', () => dispatched.push('collapse'));
  fab.element.addEventListener('expand', () => dispatched.push('expand'));
  fab.collapse();
  fab.expand();
  expect(emitted).toEqual(['collapse', 'expand']);
  expect(dispatched).toEqual(['collapse', 'expand']);
  fab.destroy();
});

test('off removes a collapse handler', () => {
  const fab = createExtendedFab({ text: 'Create' });
  let calls = 0;
  const handler = () => { calls++; };
  fab.on('collapse', handler).off('collapse', handler);
  fab.collapse();
  expect(calls).toBe(0);
  fab.destroy();
});
