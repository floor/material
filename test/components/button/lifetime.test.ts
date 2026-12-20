// test/components/button/lifetime.test.ts
//
// What a button does after it is destroyed, and when two calls overlap. Each
// case issues the second operation before the first has settled: the progress
// indicator is loaded on demand, so everything that waits for it can be
// overtaken by a later call or by destroy().
import { describe, test, expect, beforeEach } from 'bun:test';
import { JSDOM } from 'jsdom';
const dom = new JSDOM('<!DOCTYPE html><html><body></body></html>', { url: 'http://localhost/', pretendToBeVisual: true });
const g = globalThis as any;
g.window = dom.window;
g.document = dom.window.document;
g.navigator = dom.window.navigator;
g.HTMLElement = dom.window.HTMLElement;
g.HTMLButtonElement = dom.window.HTMLButtonElement;
g.HTMLCanvasElement = dom.window.HTMLCanvasElement;
g.Element = dom.window.Element;
g.Node = dom.window.Node;
g.Event = dom.window.Event;
g.MouseEvent = dom.window.MouseEvent;
g.PointerEvent = dom.window.MouseEvent;
g.KeyboardEvent = dom.window.KeyboardEvent;
g.CustomEvent = dom.window.CustomEvent;
g.MutationObserver = dom.window.MutationObserver;
g.getComputedStyle = dom.window.getComputedStyle.bind(dom.window);
g.requestAnimationFrame = (cb: FrameRequestCallback) => setTimeout(() => cb(Date.now()), 0);
g.cancelAnimationFrame = () => {};
g.ResizeObserver = class { observe() {} disconnect() {} unobserve() {} };
// JSDOM has no canvas. The progress indicator draws on one; nothing here
// asserts what it draws, so any call on the context is a no-op.
dom.window.HTMLCanvasElement.prototype.getContext = function () {
  return new Proxy({}, { get: () => () => {} }) as unknown as CanvasRenderingContext2D;
} as any;

import createButton from '../../../src/components/button';

beforeEach(() => { document.body.innerHTML = ''; });

const mount = (config: Parameters<typeof createButton>[0] = {}) => {
  const button = createButton(config);
  document.body.append(button.element);
  return button;
};

/** Long enough for the on-demand progress module to load and its callbacks to run. */
const loaded = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 50));

const spinner = (button: { element: HTMLElement }): HTMLElement | null =>
  button.element.querySelector<HTMLElement>('.mtrl-button__progress');
const shown = (button: { element: HTMLElement }): boolean => {
  const element = spinner(button);
  return !!element && element.style.display !== 'none';
};
const text = (button: { element: HTMLElement }): string =>
  button.element.querySelector('.mtrl-button__text')?.textContent ?? '';

describe('a destroyed toggle button', () => {
  test('no longer toggles when its retained element is clicked', () => {
    const button = mount({ text: 'Bold', toggle: true });
    const element = button.element;
    const changes: unknown[] = [];
    button.on('change', (payload: unknown) => changes.push(payload));

    element.click();
    expect(element.getAttribute('aria-pressed')).toBe('true');
    expect(changes.length).toBe(1);

    button.destroy();
    document.body.append(element);
    element.click();
    expect(element.getAttribute('aria-pressed')).toBe('true');
    expect(element.classList.contains('mtrl-button--selected')).toBe(true);
    element.click();
    expect(element.getAttribute('aria-pressed')).toBe('true');
    expect(changes.length).toBe(1);
  });
});

describe('loading that is overtaken before the indicator has loaded', () => {
  test('initial loading marks the button busy before publishing progress', async () => {
    const button = mount({ text: 'Save', loading: true });
    expect(button.element.getAttribute('aria-busy')).toBe('true');
    expect(button.progress).toBeUndefined();

    const pending = button.setLoading(true, 'Wait');
    expect(button.progress).toBeUndefined();
    await pending;
    expect(button.progress?.element).toBe(spinner(button));
    expect(shown(button)).toBe(true);
    button.destroy();
  });

  test('initial show publishes only after the module resolves', async () => {
    const button = mount({ progress: true, showProgress: true });
    expect(button.progress).toBeUndefined();
    await button.showProgress();
    expect(button.progress?.element).toBe(spinner(button));
    expect(shown(button)).toBe(true);
    button.destroy();
  });

  test('hidden progress setters publish and keep the same reference', async () => {
    for (const prepare of [
      (button: ReturnType<typeof createButton>) => button.setProgress(25),
      (button: ReturnType<typeof createButton>) => button.setIndeterminate(false),
    ]) {
      const button = mount({ progress: true });
      const pending = prepare(button);
      expect(button.progress).toBeUndefined();
      await pending;
      const progress = button.progress;
      expect(progress).toBeDefined();
      expect(spinner(button)).toBeNull();
      await button.hideProgress();
      expect(button.progress).toBe(progress);
      button.destroy();
      expect(button.progress).toBe(progress);
    }
  });

  test('setLoading(true, text) then setLoading(false): enabled, no indicator, the original text', async () => {
    const button = mount({ text: 'Save', progress: true });
    const first = button.setLoading(true, 'Wait');
    const second = button.setLoading(false);
    await Promise.all([first, second]);
    await loaded();

    expect(button.element.disabled).toBe(false);
    expect(button.element.hasAttribute('aria-busy')).toBe(false);
    expect(shown(button)).toBe(false);
    expect(button.element.classList.contains('mtrl-button--progress')).toBe(false);
    expect(text(button)).toBe('Save');
  });

  test('true, false, true again: loading, the indicator, the last text, and the original kept for the end', async () => {
    const button = mount({ text: 'Save', progress: true });
    const calls = [button.setLoading(true, 'Wait'), button.setLoading(false), button.setLoading(true, 'Again')];
    await Promise.all(calls);
    await loaded();

    expect(button.element.disabled).toBe(true);
    expect(button.element.getAttribute('aria-busy')).toBe('true');
    expect(shown(button)).toBe(true);
    expect(text(button)).toBe('Again');

    await button.setLoading(false);
    expect(button.element.disabled).toBe(false);
    expect(shown(button)).toBe(false);
    expect(text(button)).toBe('Save');
  });

  test('showProgress() then hideProgress(): no indicator once it has loaded', async () => {
    const button = mount({ text: 'Save', progress: true });
    const first = button.showProgress();
    expect(button.progress).toBeUndefined();
    const second = button.hideProgress();
    expect(button.progress).toBeUndefined();
    await Promise.all([first, second]);
    const progress = button.progress;
    expect(progress).toBeDefined();
    expect(progress?.element.style.display).toBe('none');

    expect(shown(button)).toBe(false);
    expect(button.element.classList.contains('mtrl-button--progress')).toBe(false);
  });

  test('a loading that is not overtaken still shows its indicator and its text', async () => {
    const button = mount({ text: 'Save', progress: true });
    await button.setLoading(true, 'Wait');
    expect(button.element.disabled).toBe(true);
    expect(shown(button)).toBe(true);
    expect(text(button)).toBe('Wait');

    await button.setLoading(false);
    expect(button.element.disabled).toBe(false);
    expect(shown(button)).toBe(false);
    expect(text(button)).toBe('Save');
  });
});

describe('synchronous wrappers on a live button', () => {
  test('setLoadingSync(true, text) marks busy, disabled and labelled before it returns; false restores', () => {
    const button = mount({ text: 'Save', progress: true });
    expect(button.setLoadingSync(true, 'Wait')).toBe(button);
    expect(button.element.getAttribute('aria-busy')).toBe('true');
    expect(button.element.disabled).toBe(true);
    expect(text(button)).toBe('Wait');

    expect(button.setLoadingSync(false)).toBe(button);
    expect(button.element.hasAttribute('aria-busy')).toBe(false);
    expect(button.element.disabled).toBe(false);
    expect(text(button)).toBe('Save');
    button.destroy();
  });

  test('showProgressSync() then hideProgressSync() leaves no indicator once the chunk is in', async () => {
    const button = mount({ text: 'Save', progress: true });
    expect(button.showProgressSync()).toBe(button);
    expect(button.hideProgressSync()).toBe(button);
    await loaded();

    expect(shown(button)).toBe(false);
    expect(button.element.classList.contains('mtrl-button--progress')).toBe(false);
    button.destroy();
  });
});

describe('progress that arrives after the button was destroyed', () => {
  test('showProgress() then destroy(): nothing attaches to the destroyed button', async () => {
    const button = mount({ text: 'Save', progress: true });
    const element = button.element;
    const pending = button.showProgress();
    expect(button.progress).toBeUndefined();
    button.destroy();
    expect(button.progress).toBeUndefined();
    await pending;
    await loaded();

    expect(button.progress).toBeUndefined();
    expect(element.querySelector('.mtrl-button__progress')).toBeNull();
    expect(element.classList.contains('mtrl-button--progress')).toBe(false);
  });

  test('setLoading(true) then destroy(): no indicator, and no text written afterwards', async () => {
    const button = mount({ text: 'Save', progress: true });
    const element = button.element;
    const pending = button.setLoading(true, 'Wait');
    button.destroy();
    const left = element.innerHTML;
    await pending;
    await loaded();

    // What destroy() left is what is still there.
    expect(element.querySelector('.mtrl-button__progress')).toBeNull();
    expect(element.innerHTML).toBe(left);
  });

  test('destroy() after the indicator has loaded removes it', async () => {
    const button = mount({ text: 'Save', progress: true });
    const element = button.element;
    await button.showProgress();
    const progress = button.progress;
    expect(progress?.element).toBe(spinner(button));
    expect(shown(button)).toBe(true);
    button.destroy();
    expect(button.progress).toBe(progress);
    expect(element.querySelector('.mtrl-button__progress')).toBeNull();
  });

  test('destroy() after the indicator was shown takes the progress class off the button', async () => {
    const button = mount({ text: 'Save', progress: true });
    const element = button.element;
    await button.showProgress();
    expect(element.classList.contains('mtrl-button--progress')).toBe(true);
    button.destroy();
    expect(element.classList.contains('mtrl-button--progress')).toBe(false);
  });
});

describe('calls made on a button after destroy()', () => {
  /** A button whose indicator had loaded and been shown, then destroyed; its element is kept. */
  const destroyed = async () => {
    const button = mount({ text: 'Save', progress: true });
    const element = button.element;
    await button.showProgress();
    await button.hideProgress();
    button.destroy();
    document.body.append(element);
    return { button, element };
  };

  test('setLoading(true, text) changes nothing on the retained element', async () => {
    const { button, element } = await destroyed();
    const left = element.outerHTML;
    await button.setLoading(true, 'Wait');
    await loaded();

    expect(element.disabled).toBe(false);
    expect(element.hasAttribute('aria-busy')).toBe(false);
    expect(element.classList.contains('mtrl-button--disabled')).toBe(false);
    expect(element.classList.contains('mtrl-button--progress')).toBe(false);
    expect(element.outerHTML).toBe(left);
  });

  test('hideProgress() leaves a class the application put on the retained element', async () => {
    const { button, element } = await destroyed();
    element.classList.add('mtrl-button--progress');
    await button.hideProgress();
    button.hideProgressSync();
    expect(element.classList.contains('mtrl-button--progress')).toBe(true);
  });

  test('no progress or loading call changes the retained element', async () => {
    const { button, element } = await destroyed();
    const left = element.outerHTML;
    await button.showProgress();
    await button.setProgress(50);
    await button.setIndeterminate(true);
    await button.setLoading(true);
    await button.setLoading(false, 'Done');
    button.showProgressSync();
    button.setProgressSync(10);
    button.setIndeterminateSync(false);
    button.setLoadingSync(true, 'Wait');
    button.setLoadingSync(false);
    await loaded();
    expect(element.outerHTML).toBe(left);
  });

  test('a button destroyed while loading: a later setLoading(false) writes no text and enables nothing', async () => {
    const button = mount({ text: 'Save', progress: true });
    const element = button.element;
    await button.setLoading(true, 'Wait');
    button.destroy();
    const left = element.outerHTML;
    await button.setLoading(false, 'Done');
    await loaded();
    expect(element.outerHTML).toBe(left);
  });
});
