// test/components/tabs/indicator.test.ts
//
// The indicator's height follows its variant: the site's 3dp primary and
// 2dp secondary (both were 3). Its motion belongs to the stylesheet's default
// spatial spring unless an app passes a duration or an easing.
import { describe, test, expect } from 'bun:test';
import { JSDOM } from 'jsdom';

const dom = new JSDOM('<!DOCTYPE html><html><body></body></html>');
Object.defineProperty(dom.window, 'CSS', { value: { supports: () => false } });
(globalThis as unknown as { document: Document }).document = dom.window.document;

import { createTabIndicator } from '../../../src/components/tabs/indicator';
import { createTab } from '../../../src/components/tabs/tab';

describe('tab indicator', () => {
  test('an immediate move to the same target ends the slide and leaves a resting indicator alone', () => {
    const indicator = createTabIndicator({ variant: 'secondary', animationDuration: 300 });
    const first = createTab({ text: 'First', value: 'a' });
    const second = createTab({ text: 'Second', value: 'b' });
    const row = document.createElement('div');
    row.append(first.element, second.element, indicator.element);
    for (const tab of [first, second]) Object.defineProperty(tab.element, 'offsetWidth', { value: 80 });
    second.element.getBoundingClientRect = () => new dom.window.DOMRect(80, 0, 80, 48);
    indicator.moveToTab(first, true);
    indicator.moveToTab(second);
    const { element } = indicator;
    expect(element.style.transform).toBe('translateX(80px)');
    const transition = element.style.transition;
    let sliding = true;
    let flushes = 0;
    element.getAnimations = () => sliding ? [{} as Animation] : [];
    Object.defineProperty(element, 'offsetHeight', { get() {
      flushes++;
      if (element.style.transition === 'none') sliding = false;
      return 2;
    } });
    indicator.moveToTab(second, true);
    expect(sliding).toBe(false);
    expect(element.style.transition).toBe(transition);
    indicator.moveToTab(second, true);
    expect(flushes).toBe(1);
  });

  test('3dp on primary tabs and 2dp on secondary ones', () => {
    expect(createTabIndicator({ variant: 'primary' }).element.style.height).toBe('3px');
    expect(createTabIndicator({ variant: 'secondary' }).element.style.height).toBe('2px');
  });

  test('an explicit height still wins', () => {
    expect(createTabIndicator({ variant: 'secondary', height: 4 }).element.style.height).toBe('4px');
  });

  test('no inline transition by default, so the stylesheet spring moves it', () => {
    expect(createTabIndicator({}).element.style.transition).toBe('');
  });

  test('a duration or an easing from the app moves it instead', () => {
    const { transition } = createTabIndicator({ animationDuration: 300 }).element.style;
    // Anchors slide left. An older browser, where supports() is false, slides transform.
    expect(transition).toMatch(/^(left|transform) 300ms /);
    expect(transition).toContain('width 300ms');
  });
});

// Options that were accepted and never applied.
describe('indicator options', () => {
  test('color colours the indicator', () => {
    expect(createTabIndicator({ color: 'rgb(1, 2, 3)' }).element.style.backgroundColor).toBe('rgb(1, 2, 3)');
    expect(createTabIndicator({}).element.style.backgroundColor).toBe('');
  });

  test('visible: false starts it hidden; undefined leaves it shown', () => {
    expect(createTabIndicator({ visible: false }).element.style.opacity).toBe('0');
    expect(createTabIndicator({ visible: undefined }).element.style.opacity).toBe('');
  });

  test('fixed width adds its modifier and custom property, defaulting to 40px', () => {
    const fixed = createTabIndicator({ widthStrategy: 'fixed', fixedWidth: 24 });
    expect(fixed.element.classList.contains('mtrl-tabs__indicator--fixed')).toBe(true);
    expect(fixed.element.style.getPropertyValue('--mtrl-tabs-indicator-width')).toBe('24px');

    const fallback = createTabIndicator({ widthStrategy: 'fixed' });
    expect(fallback.element.classList.contains('mtrl-tabs__indicator--fixed')).toBe(true);
    expect(fallback.element.style.getPropertyValue('--mtrl-tabs-indicator-width')).toBe('40px');
  });
});
