import { installGlobals } from '../../dom-globals';
import { afterEach, beforeEach, expect, test } from 'bun:test';
import { JSDOM } from 'jsdom';
import createSegmentedButton from '../../../src/components/segmented-button';
import type { SegmentedButtonComponent } from '../../../src/components/segmented-button/types';

let dom: JSDOM;
let restoreDOM: (() => void) | undefined;
let group: SegmentedButtonComponent;

const stops = (component: SegmentedButtonComponent): string[] =>
  component.segments.map(segment => String(segment.element.tabIndex));

const press = (segment: HTMLElement, key: string) => {
  segment.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
};

const focused = (component: SegmentedButtonComponent): number =>
  component.segments.findIndex(segment => segment.element === document.activeElement);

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
    KeyboardEvent: dom.window.KeyboardEvent,
  }, () => dom.window.close());
  group = createSegmentedButton({
    segments: [
      { text: 'Day', value: 'day' },
      { text: 'Week', value: 'week', selected: true },
      { text: 'Month', value: 'month' },
    ],
  });
  document.body.append(group.element);
});

afterEach(() => {
  try {
    group.destroy();
  } finally {
    restoreDOM?.();
  }
});

test('one tab stop starts on the first segment, not the selected one', () => {
  expect(stops(group)).toEqual(['0', '-1', '-1']);
  expect(group.getValue()).toEqual(['week']);
});

test('ArrowRight and ArrowLeft move focus and the tab stop, without changing the selection', () => {
  press(group.segments[0]!.element, 'ArrowRight');
  expect(focused(group)).toBe(1);
  expect(stops(group)).toEqual(['-1', '0', '-1']);
  expect(group.getValue()).toEqual(['week']);
  press(group.segments[1]!.element, 'ArrowLeft');
  expect(focused(group)).toBe(0);
  expect(stops(group)).toEqual(['0', '-1', '-1']);
});

test('arrows stop at the ends', () => {
  press(group.segments[0]!.element, 'ArrowLeft');
  expect(focused(group)).toBe(0);
  expect(stops(group)).toEqual(['0', '-1', '-1']);
  press(group.segments[2]!.element, 'ArrowRight');
  expect(focused(group)).toBe(2);
  expect(stops(group)).toEqual(['-1', '-1', '0']);
});

test('a disabled segment is skipped', () => {
  group.disableSegment('week');
  press(group.segments[0]!.element, 'ArrowRight');
  expect(focused(group)).toBe(2);
  expect(stops(group)).toEqual(['-1', '-1', '0']);
});

test('ArrowRight moves toward the start when direction is rtl from CSS', () => {
  group.element.style.direction = 'rtl';
  expect(group.element.hasAttribute('dir')).toBe(false);
  press(group.segments[1]!.element, 'ArrowRight');
  expect(focused(group)).toBe(0);
  press(group.segments[1]!.element, 'ArrowLeft');
  expect(focused(group)).toBe(2);
});

test('arrows leave an opted-in selection and its attributes alone', () => {
  const opted = createSegmentedButton({
    selectionSemantics: true,
    segments: [
      { text: 'Day', value: 'day' },
      { text: 'Week', value: 'week', selected: true },
    ],
  });
  document.body.append(opted.element);
  try {
    press(opted.segments[0]!.element, 'ArrowRight');
    expect(focused(opted)).toBe(1);
    expect(opted.getValue()).toEqual(['week']);
    expect(opted.segments[1]!.element.getAttribute('aria-checked')).toBe('true');
    expect(opted.segments[1]!.element.hasAttribute('aria-pressed')).toBe(false);
    expect(opted.segments[0]!.element.getAttribute('role')).toBe('radio');
  } finally {
    opted.destroy();
  }
});
