// test/components/app-bars/top-app-bar.test.ts
//
// The real top app bar in a JSDOM document: its landmark and headline, its
// leading and trailing slots, its type modifiers, and how page scrolling
// reaches its scrolled state and onScroll.
//
// This replaces test/components/top-app-bar.test.ts, which asserted against a
// mock defined in its own file. Porting it found no defect in what the bar does.
//
// Deliberately not asserted: the bar labels itself with the fixed English
// string "Top app bar". Layout is covered by the browser checks.
import { describe, test, expect, beforeEach, afterEach, mock } from 'bun:test';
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
g.MutationObserver = dom.window.MutationObserver;
g.requestAnimationFrame = (cb: FrameRequestCallback) => setTimeout(() => cb(Date.now()), 0);
g.cancelAnimationFrame = () => {};

import createTopAppBar, { createAppBar } from '../../../src/components/top-app-bar';
import type { AppBarConfig } from '../../../src/components/top-app-bar';

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const scrollPage = async (y: number) => {
  // The listener and the first reading arrive on the frame after creation.
  await wait(30);
  (dom.window as any).scrollY = y;
  Object.defineProperty(dom.window, 'pageYOffset', { value: y, configurable: true });
  dom.window.dispatchEvent(new dom.window.Event('scroll'));
  await wait(30);
};

beforeEach(async () => { document.body.innerHTML = ''; await scrollPage(0); });
afterEach(async () => { await scrollPage(0); });

describe('top app bar', () => {
  test('is a header landmark with its title in a headline', () => {
    const bar = createTopAppBar({ title: 'Inbox' });
    expect(bar.element.tagName).toBe('HEADER');
    expect(bar.element.getAttribute('role')).toBe('banner');
    expect(bar.element.querySelector('h1')?.textContent).toBe('Inbox');
    expect(bar.getTitle()).toBe('Inbox');
  });

  test('setTitle replaces the headline', () => {
    const bar = createTopAppBar({ title: 'Inbox' });
    bar.setTitle('Sent');
    expect(bar.getTitle()).toBe('Sent');
    expect(bar.getHeadlineElement().textContent).toBe('Sent');
  });

  test('leading and trailing elements go into their containers', () => {
    const bar = createTopAppBar({ title: 'Inbox' });
    const menu = document.createElement('button');
    const more = document.createElement('button');
    bar.addLeadingElement(menu);
    bar.addTrailingElement(more);
    expect(bar.getLeadingContainer().contains(menu)).toBe(true);
    expect(bar.getTrailingContainer().contains(more)).toBe(true);
  });

  test('medium, large and center types add their modifiers; medium and large compress', () => {
    const cls = (type: string, extra: Record<string, unknown> = {}) =>
      createTopAppBar({ title: 'T', type, ...extra } as any).element.classList;
    expect(cls('medium').contains('mtrl-top-app-bar--medium')).toBe(true);
    expect(cls('medium').contains('mtrl-top-app-bar--compressible')).toBe(true);
    expect(cls('large').contains('mtrl-top-app-bar--large')).toBe(true);
    expect(cls('center').contains('mtrl-top-app-bar--center')).toBe(true);
    expect(cls('center').contains('mtrl-top-app-bar--compressible')).toBe(false);
  });

  test('setType changes the modifier and keeps the title', () => {
    const bar = createTopAppBar({ title: 'Inbox' });
    bar.setType('large');
    expect(bar.element.classList.contains('mtrl-top-app-bar--large')).toBe(true);
    expect(bar.getTitle()).toBe('Inbox');
  });

  test('flexible text and imagery survive type changes', () => {
    const image = document.createElement('img');
    const bar = createAppBar({ type: 'medium-flexible', title: 'Inbox', subtitle: 'Latest', titleAlign: 'center', image });
    const heading = bar.getHeadlineElement();
    const subtitle = bar.element.querySelector<HTMLElement>('.mtrl-top-app-bar__subtitle')!;
    expect(bar.element.contains(image)).toBe(true);
    expect(bar.element.hasAttribute('data-title-center')).toBe(true);
    expect(subtitle.textContent).toBe('Latest');
    bar.setSubtitle('').setTitleAlign('start');
    expect(subtitle.hidden).toBe(true);
    expect(bar.element.hasAttribute('data-title-center')).toBe(false);
    bar.setType('medium');
    expect(bar.element.contains(image)).toBe(false);
    bar.setType('large-flexible').setSubtitle('Today');
    expect(bar.element.querySelector<HTMLElement>('h1')).toBe(heading);
    expect(bar.element.contains(image)).toBe(true);
    expect(subtitle.hidden).toBe(false);
    expect(subtitle.textContent).toBe('Today');
    bar.destroy();
  });

  test('a small bar centres its title and subtitle by type or alignment', () => {
    const bar = createAppBar({ title: 'Inbox', subtitle: 'Latest', titleAlign: 'center' });
    const centred = () => bar.element.hasAttribute('data-title-center');
    const subtitle = bar.element.querySelector<HTMLElement>('.mtrl-top-app-bar__subtitle')!;
    expect(centred()).toBe(true);
    // A medium bar has no centred layout; the alignment is back on the small one.
    expect([bar.setType('medium') && centred(), bar.setType('small') && centred()]).toEqual([false, true]);
    bar.setTitleAlign('start');
    expect(centred()).toBe(false);
    bar.setType('center');
    expect(centred()).toBe(true);
    expect(bar.getHeadlineElement().nextElementSibling).toBe(subtitle);
    expect(subtitle.hidden).toBe(false);
    bar.setSubtitle('');
    expect(subtitle.hidden).toBe(true);
    expect(createAppBar({ title: 'Inbox' }).element.hasAttribute('data-title-center')).toBe(false);
    bar.destroy();
  });

  test('small, medium and large bars render a subtitle below the headline', () => {
    for (const type of ['small', 'medium', 'large'] as const) {
      const bar = createAppBar({ title: 'Inbox', type, subtitle: 'Latest' });
      const subtitle = bar.element.querySelector<HTMLElement>('.mtrl-top-app-bar__subtitle')!;
      expect(subtitle.textContent).toBe('Latest');
      expect(subtitle.hidden).toBe(false);
      expect(subtitle.getAttribute('part')).toBe('subtitle');
      expect(bar.getHeadlineElement().compareDocumentPosition(subtitle) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      bar.setSubtitle('Today');
      expect(subtitle.textContent).toBe('Today');
      bar.setSubtitle('   ');
      expect(subtitle.hidden).toBe(true);
      bar.setSubtitle('Details');
      expect(subtitle.hidden).toBe(false);
      expect(subtitle.textContent).toBe('Details');
      bar.setType(type === 'small' ? 'large' : 'small');
      expect(bar.element.querySelector('.mtrl-top-app-bar__subtitle')).toBe(subtitle);
      expect(subtitle.hidden).toBe(false);
      bar.destroy();
    }
    const plain = createAppBar({ title: 'Inbox' });
    const hidden = plain.element.querySelector<HTMLElement>('.mtrl-top-app-bar__subtitle');
    expect(hidden === null || hidden.hidden).toBe(true);
    plain.destroy();
  });

  test('wide insets survive a type and scroll state change', () => {
    const bar = createAppBar({ insetLayout: 'wide', scrollable: false, prefix: 'custom' });
    expect(bar.element.getAttribute('data-inset-layout')).toBe('wide');
    bar.setType('medium').setScrollState(true);
    expect(bar.element.getAttribute('data-inset-layout')).toBe('wide');
    const current = createAppBar({ scrollable: false });
    expect(current.element.hasAttribute('data-inset-layout')).toBe(false);
    const standard = createAppBar({ insetLayout: 'standard', scrollable: false });
    expect(standard.element.getAttribute('data-inset-layout')).toBe('standard');
  });

  test('a custom tag is used for the root', () => {
    expect(createTopAppBar({ tag: 'nav' } as any).element.tagName).toBe('NAV');
  });

  test('scrolling the page past the threshold marks it scrolled and calls onScroll both ways', async () => {
    const onScroll = mock((_scrolled: boolean) => {});
    const bar = createTopAppBar({ title: 'Inbox', onScroll });
    document.body.append(bar.element);
    await scrollPage(100);
    expect(bar.element.classList.contains('mtrl-top-app-bar--scrolled')).toBe(true);
    await scrollPage(0);
    expect(bar.element.classList.contains('mtrl-top-app-bar--scrolled')).toBe(false);
    expect(onScroll.mock.calls.map((call) => call[0])).toEqual([true, false]);
    bar.destroy();
  });

  test('setScrollState sets the scrolled state directly', async () => {
    const bar = createTopAppBar({ title: 'Inbox' });
    bar.setScrollState(true);
    await wait(30);
    expect(bar.element.classList.contains('mtrl-top-app-bar--scrolled')).toBe(true);
    bar.setScrollState(false);
    expect(bar.element.classList.contains('mtrl-top-app-bar--scrolled')).toBe(false);
  });

  test('destroy removes the element and stops listening to scroll', async () => {
    const onScroll = mock((_scrolled: boolean) => {});
    const bar = createTopAppBar({ title: 'Inbox', onScroll });
    document.body.append(bar.element);
    bar.destroy();
    expect(document.body.contains(bar.element)).toBe(false);
    await scrollPage(200);
    expect(onScroll).not.toHaveBeenCalled();
  });
});

describe('app bar naming', () => {
  test('createAppBar and createTopAppBar build the same element', () => {
    const config = { title: 'Inbox', type: 'small' as const, actions: [{ icon: 'settings', ariaLabel: 'Settings' }] };
    const appBar = createAppBar(config);
    const topAppBar = createTopAppBar(config);
    expect(appBar.element.outerHTML).toBe(topAppBar.element.outerHTML);
    expect(appBar.element.className).toBe(topAppBar.element.className);
    appBar.destroy();
    topAppBar.destroy();
  });
});

// `scrollTarget`: the bar follows an element's scrolling, as `<m-top-app-bar
// scroll-target>` does, where it otherwise follows the window's.
describe('top app bar following a scroll target', () => {
  const SCROLLED = 'mtrl-top-app-bar--scrolled';
  const scroller = (id = 'list'): HTMLElement => {
    const element = document.createElement('div');
    element.id = id;
    document.body.append(element);
    return element;
  };
  // jsdom lays nothing out: the scroll position is what the test says it is.
  const scrollTo = async (element: HTMLElement, top: number) => {
    // The listener arrives on the frame after creation.
    await wait(20);
    Object.defineProperty(element, 'scrollTop', { value: top, configurable: true });
    element.dispatchEvent(new dom.window.Event('scroll'));
    await wait(10);
  };

  test('an element: its scrolling sets the scrolled state both ways and calls onScroll', async () => {
    const target = scroller();
    const onScroll = mock((_scrolled: boolean) => {});
    const bar = createTopAppBar({ title: 'Inbox', type: 'medium', scrollTarget: target, onScroll });
    document.body.append(bar.element);
    expect(bar.element.classList.contains(SCROLLED)).toBe(false);

    await scrollTo(target, 100);
    expect(bar.element.classList.contains(SCROLLED)).toBe(true);
    await scrollTo(target, 120);
    await scrollTo(target, 0);
    expect(bar.element.classList.contains(SCROLLED)).toBe(false);
    expect(onScroll.mock.calls.map(([value]) => value)).toEqual([true, false]);
    bar.destroy();
  });

  test('with a target, scrolling the window does nothing', async () => {
    const target = scroller();
    const bar = createTopAppBar({ title: 'Inbox', scrollTarget: target });
    document.body.append(bar.element);
    await scrollPage(200);
    expect(bar.element.classList.contains(SCROLLED)).toBe(false);
    bar.destroy();
  });

  test('the threshold applies to the target', async () => {
    const target = scroller();
    const bar = createTopAppBar({ title: 'Inbox', scrollTarget: target, scrollThreshold: 50 });
    document.body.append(bar.element);
    await scrollTo(target, 50);
    expect(bar.element.classList.contains(SCROLLED)).toBe(false);
    await scrollTo(target, 51);
    expect(bar.element.classList.contains(SCROLLED)).toBe(true);
    bar.destroy();
  });

  test('a target that is already scrolled marks the bar on the first frame', async () => {
    const target = scroller();
    Object.defineProperty(target, 'scrollTop', { value: 80, configurable: true });
    const bar = createTopAppBar({ title: 'Inbox', scrollTarget: target });
    expect(bar.element.classList.contains(SCROLLED)).toBe(false);
    await wait(30);
    expect(bar.element.classList.contains(SCROLLED)).toBe(true);
    bar.destroy();
  });

  test('a selector: the element it matches is followed, one rendered after the bar included', async () => {
    const bar = createTopAppBar({ title: 'Inbox', scrollTarget: '#later' });
    document.body.append(bar.element);
    const other = scroller('other');
    await scrollTo(other, 100);
    expect(bar.element.classList.contains(SCROLLED)).toBe(false);

    const later = scroller('later');
    await scrollTo(later, 100);
    expect(bar.element.classList.contains(SCROLLED)).toBe(true);
    await scrollTo(later, 0);
    expect(bar.element.classList.contains(SCROLLED)).toBe(false);
    bar.destroy();
  });

  test('a selector whose element is already scrolled marks the bar on the first frame', async () => {
    const target = scroller('ready');
    Object.defineProperty(target, 'scrollTop', { value: 80, configurable: true });
    const bar = createTopAppBar({ title: 'Inbox', scrollTarget: '#ready' });
    expect(bar.element.classList.contains(SCROLLED)).toBe(false);
    await wait(30);
    expect(bar.element.classList.contains(SCROLLED)).toBe(true);
    bar.destroy();
  });

  test('scrollable: false follows nothing, target or not', async () => {
    const target = scroller();
    const bar = createTopAppBar({ title: 'Inbox', scrollTarget: target, scrollable: false });
    document.body.append(bar.element);
    await scrollTo(target, 100);
    await scrollPage(100);
    expect(bar.element.classList.contains(SCROLLED)).toBe(false);
    bar.destroy();
  });

  test('destroy stops following the element, and the selector', async () => {
    const target = scroller();
    const byElement = createTopAppBar({ title: 'A', scrollTarget: target });
    const bySelector = createTopAppBar({ title: 'B', scrollTarget: '#list' });
    document.body.append(byElement.element, bySelector.element);
    const [first, second] = [byElement.element, bySelector.element];
    byElement.destroy();
    bySelector.destroy();
    await scrollTo(target, 100);
    expect(first.classList.contains(SCROLLED)).toBe(false);
    expect(second.classList.contains(SCROLLED)).toBe(false);
  });

  test('setScrollState still sets the state by hand', async () => {
    const bar = createTopAppBar({ title: 'Inbox', scrollTarget: scroller() });
    bar.setScrollState(true);
    await wait(30);
    expect(bar.element.classList.contains(SCROLLED)).toBe(true);
    bar.destroy();
  });

  test('without a target the bar follows the window, as before', async () => {
    const bar = createTopAppBar({ title: 'Inbox' });
    document.body.append(bar.element);
    await scrollPage(100);
    expect(bar.element.classList.contains(SCROLLED)).toBe(true);
    bar.destroy();
  });
});

// The same option under the canonical name, and the cases around a target:
// shadow trees, a target removed or replaced, a selector the page cannot parse.
describe('app bar scroll target: the canonical name and the edges', () => {
  const SCROLLED = 'mtrl-top-app-bar--scrolled';
  const scrollTo = async (element: HTMLElement, top: number) => {
    // The listener arrives on the frame after creation.
    await wait(20);
    Object.defineProperty(element, 'scrollTop', { value: top, configurable: true });
    element.dispatchEvent(new dom.window.Event('scroll'));
    await wait(10);
  };
  const scroller = (id: string, parent: ParentNode = document.body): HTMLElement => {
    const element = document.createElement('div');
    element.id = id;
    parent.append(element);
    return element;
  };

  test('createAppBar and AppBarConfig take it, by element and by selector', async () => {
    const target = scroller('list');
    const config: AppBarConfig = { title: 'Inbox', type: 'medium', scrollTarget: target };
    const byElement = createAppBar(config);
    const bySelector = createAppBar({ title: 'Inbox', scrollTarget: '#list' } satisfies AppBarConfig);
    document.body.append(byElement.element, bySelector.element);
    await scrollTo(target, 100);
    expect(byElement.element.classList.contains(SCROLLED)).toBe(true);
    expect(bySelector.element.classList.contains(SCROLLED)).toBe(true);
    byElement.destroy();
    bySelector.destroy();
  });

  test('an element inside a shadow tree is followed, open or closed', async () => {
    for (const mode of ['open', 'closed'] as const) {
      const host = document.createElement('div');
      document.body.append(host);
      const target = scroller('inner', host.attachShadow({ mode }));
      const bar = createAppBar({ title: 'Inbox', scrollTarget: target });
      document.body.append(bar.element);
      await scrollTo(target, 100);
      expect(bar.element.classList.contains(SCROLLED)).toBe(true);
      await scrollTo(target, 0);
      expect(bar.element.classList.contains(SCROLLED)).toBe(false);
      bar.destroy();
    }
  });

  test('a selector does not reach into a shadow tree: the element is the way in', async () => {
    const host = document.createElement('div');
    document.body.append(host);
    const target = scroller('inner', host.attachShadow({ mode: 'open' }));
    const bar = createAppBar({ title: 'Inbox', scrollTarget: '#inner' });
    document.body.append(bar.element);
    await scrollTo(target, 100);
    expect(bar.element.classList.contains(SCROLLED)).toBe(false);
    bar.destroy();
  });

  test('a selector: the element that replaces the first is followed, the removed one is not', async () => {
    const first = scroller('list');
    const bar = createAppBar({ title: 'Inbox', scrollTarget: '#list' });
    document.body.append(bar.element);
    await scrollTo(first, 100);
    expect(bar.element.classList.contains(SCROLLED)).toBe(true);

    // Replaced by a list at its top: the bar keeps its state until told, or until the next scroll.
    first.remove();
    const second = scroller('list');
    expect(bar.element.classList.contains(SCROLLED)).toBe(true);
    bar.setScrollState(false);
    expect(bar.element.classList.contains(SCROLLED)).toBe(false);

    await scrollTo(first, 300);
    expect(bar.element.classList.contains(SCROLLED)).toBe(false);
    await scrollTo(second, 100);
    expect(bar.element.classList.contains(SCROLLED)).toBe(true);
    await scrollTo(second, 0);
    expect(bar.element.classList.contains(SCROLLED)).toBe(false);
    bar.destroy();
  });

  test('a selector: without a reset, the replacement corrects the bar at its first scroll', async () => {
    const first = scroller('list');
    const onScroll = mock((_scrolled: boolean) => {});
    const bar = createAppBar({ title: 'Inbox', scrollTarget: '#list', onScroll });
    document.body.append(bar.element);
    await scrollTo(first, 100);
    first.remove();
    const second = scroller('list');
    await scrollTo(second, 2);
    expect(bar.element.classList.contains(SCROLLED)).toBe(false);
    expect(onScroll.mock.calls.map(([value]) => value)).toEqual([true, false]);
    bar.destroy();
  });

  test('an element: removed, it leaves the bar as it was; back in the page, it drives the bar again', async () => {
    const target = scroller('list');
    const bar = createAppBar({ title: 'Inbox', scrollTarget: target });
    document.body.append(bar.element);
    await scrollTo(target, 100);
    target.remove();
    expect(bar.element.classList.contains(SCROLLED)).toBe(true);

    const other = scroller('list');
    await scrollTo(other, 0);
    expect(bar.element.classList.contains(SCROLLED)).toBe(true);

    document.body.append(target);
    await scrollTo(target, 0);
    expect(bar.element.classList.contains(SCROLLED)).toBe(false);
    bar.destroy();
  });

  test('a selector the page cannot parse throws when the bar is created, and leaves no listener', () => {
    const added: string[] = [];
    const removed: string[] = [];
    const add = document.addEventListener;
    const remove = document.removeEventListener;
    document.addEventListener = function (this: Document, type: string, ...rest: any[]) {
      added.push(type);
      return (add as any).call(this, type, ...rest);
    } as typeof document.addEventListener;
    document.removeEventListener = function (this: Document, type: string, ...rest: any[]) {
      removed.push(type);
      return (remove as any).call(this, type, ...rest);
    } as typeof document.removeEventListener;
    try {
      expect(() => createAppBar({ title: 'Inbox', scrollTarget: '##' })).toThrow();
      expect(added.filter((type) => type === 'scroll').length).toBe(removed.filter((type) => type === 'scroll').length);
    } finally {
      document.addEventListener = add;
      document.removeEventListener = remove;
    }
  });

  test('a selector: every listener the bar adds to the document is removed on destroy', async () => {
    const live = new Set<unknown>();
    const add = document.addEventListener;
    const remove = document.removeEventListener;
    document.addEventListener = function (this: Document, type: string, listener: unknown, ...rest: any[]) {
      if (type === 'scroll') live.add(listener);
      return (add as any).call(this, type, listener, ...rest);
    } as typeof document.addEventListener;
    document.removeEventListener = function (this: Document, type: string, listener: unknown, ...rest: any[]) {
      if (type === 'scroll') live.delete(listener);
      return (remove as any).call(this, type, listener, ...rest);
    } as typeof document.removeEventListener;
    try {
      const bar = createAppBar({ title: 'Inbox', scrollTarget: '#list' });
      await wait(30);
      expect(live.size).toBe(1);
      bar.destroy();
      expect(live.size).toBe(0);
    } finally {
      document.addEventListener = add;
      document.removeEventListener = remove;
    }
  });

  test('a selector follows without the Element global, and ignores the document scrolling', async () => {
    const target = scroller('list');
    const bar = createAppBar({ title: 'Inbox', scrollTarget: '#list' });
    document.body.append(bar.element);
    const saved = g.Element;
    g.Element = undefined;
    try {
      document.dispatchEvent(new dom.window.Event('scroll'));
      await scrollTo(target, 100);
      expect(bar.element.classList.contains(SCROLLED)).toBe(true);
    } finally {
      g.Element = saved;
    }
    bar.destroy();
  });
});

// Review round 1: the selector names one element, the same one when the bar is
// created and on every scroll; and a bar that cannot be built leaves nothing behind.
describe('app bar scroll target: one target, and nothing left behind', () => {
  const SCROLLED = 'mtrl-top-app-bar--scrolled';
  const scrollTo = async (element: HTMLElement, top: number) => {
    // The listener arrives on the frame after creation.
    await wait(20);
    Object.defineProperty(element, 'scrollTop', { value: top, configurable: true });
    element.dispatchEvent(new dom.window.Event('scroll'));
    await wait(10);
  };
  const scroller = (className: string, parent: ParentNode = document.body): HTMLElement => {
    const element = document.createElement('div');
    element.className = className;
    parent.append(element);
    return element;
  };
  /** Every scroll listener added and not removed while `run` runs, on the window, the document and any element. */
  const scrollListenersLeft = async (run: () => Promise<void> | void): Promise<number> => {
    let live = 0;
    const targets = [dom.window, dom.window.EventTarget.prototype] as any[];
    const saved = targets.map((target) => [target.addEventListener, target.removeEventListener]);
    targets.forEach((target, index) => {
      const [add, remove] = saved[index]!;
      target.addEventListener = function (this: unknown, type: string, ...rest: unknown[]) {
        if (type === 'scroll') live++;
        return add.call(this, type, ...rest);
      };
      target.removeEventListener = function (this: unknown, type: string, ...rest: unknown[]) {
        if (type === 'scroll') live--;
        return remove.call(this, type, ...rest);
      };
    });
    try {
      await run();
    } finally {
      targets.forEach((target, index) => {
        [target.addEventListener, target.removeEventListener] = saved[index]!;
      });
    }
    return live;
  };

  test('a selector that matches two elements follows the first, at creation and on scroll', async () => {
    const first = scroller('list');
    const second = scroller('list');
    const bar = createAppBar({ title: 'Inbox', scrollTarget: '.list' });
    document.body.append(bar.element);
    await scrollTo(second, 100);
    expect(bar.element.classList.contains(SCROLLED)).toBe(false);
    await scrollTo(first, 100);
    expect(bar.element.classList.contains(SCROLLED)).toBe(true);
    // The second, back at its top, does not undo the first.
    await scrollTo(second, 0);
    expect(bar.element.classList.contains(SCROLLED)).toBe(true);
    bar.destroy();
  });

  test('a scroller nested in the target that matches the selector too does not drive the bar', async () => {
    const outer = scroller('list');
    const inner = scroller('list', outer);
    const bar = createAppBar({ title: 'Inbox', scrollTarget: '.list' });
    document.body.append(bar.element);
    await scrollTo(inner, 100);
    expect(bar.element.classList.contains(SCROLLED)).toBe(false);
    await scrollTo(outer, 100);
    expect(bar.element.classList.contains(SCROLLED)).toBe(true);
    bar.destroy();
  });

  test('the first match is read anew on every scroll: an element put before it takes over', async () => {
    const original = scroller('list');
    const bar = createAppBar({ title: 'Inbox', scrollTarget: '.list' });
    document.body.append(bar.element);
    const before = document.createElement('div');
    before.className = 'list';
    document.body.prepend(before);
    await scrollTo(original, 100);
    expect(bar.element.classList.contains(SCROLLED)).toBe(false);
    await scrollTo(before, 100);
    expect(bar.element.classList.contains(SCROLLED)).toBe(true);
    bar.destroy();
  });

  for (const [form, target] of [['the element', (list: HTMLElement) => list], ['a selector', () => '#list']] as const) {
    test(`${form}: an onScroll that throws on a target already scrolled leaves no scroll listener`, async () => {
      const list = scroller('list');
      list.id = 'list';
      Object.defineProperty(list, 'scrollTop', { value: 80, configurable: true });
      const errors: unknown[] = [];
      const onError = (event: Event): void => {
        errors.push((event as ErrorEvent).error ?? (event as ErrorEvent).message);
        event.preventDefault();
      };
      dom.window.addEventListener('error', onError);
      const left = await scrollListenersLeft(async () => {
        createAppBar({ title: 'Inbox', scrollTarget: target(list), onScroll: () => { throw new Error('consumer'); } });
        await wait(30);
      });
      dom.window.removeEventListener('error', onError);
      const reported = errors.map((error) => String(error)).join('\n');
      expect(reported).toContain('consumer');
      expect(left).toBe(0);
    });
  }

  test('the window: an onScroll that throws on a page already scrolled leaves no scroll listener', async () => {
    await scrollPage(100);
    const errors: unknown[] = [];
    const onError = (event: Event): void => {
      errors.push((event as ErrorEvent).error ?? (event as ErrorEvent).message);
      event.preventDefault();
    };
    dom.window.addEventListener('error', onError);
    const left = await scrollListenersLeft(async () => {
      createAppBar({ title: 'Inbox', onScroll: () => { throw new Error('consumer'); } });
      await wait(30);
    });
    dom.window.removeEventListener('error', onError);
    const reported = errors.map((error) => String(error)).join('\n');
    expect(reported).toContain('consumer');
    expect(left).toBe(0);
  });

  test('a selector the page cannot parse throws before the bar is built: no listener on any element', () => {
    let added = 0;
    const add = dom.window.EventTarget.prototype.addEventListener;
    dom.window.EventTarget.prototype.addEventListener = function (this: EventTarget, ...args: Parameters<typeof add>) {
      added++;
      return add.apply(this, args);
    };
    try {
      expect(() => createAppBar({ title: 'Inbox', scrollTarget: '##' })).toThrow();
    } finally {
      dom.window.EventTarget.prototype.addEventListener = add;
    }
    expect(added).toBe(0);
  });

  test('scrollable: false ignores the target: an element is not followed, a selector is not read', async () => {
    const list = scroller('list');
    const byElement = createAppBar({ title: 'A', scrollable: false, scrollTarget: list });
    // Not even parsed: it names nothing the bar will use.
    const bySelector = createAppBar({ title: 'B', scrollable: false, scrollTarget: '##' });
    document.body.append(byElement.element, bySelector.element);
    await scrollTo(list, 100);
    expect(byElement.element.classList.contains(SCROLLED)).toBe(false);
    expect(bySelector.element.classList.contains(SCROLLED)).toBe(false);
    byElement.destroy();
    bySelector.destroy();
  });
});

describe('app bar type: unknown or empty values', () => {
  const modifiers = (el: Element) => [...el.classList].filter((name) => name.startsWith('mtrl-top-app-bar--'));

  test('unknown or empty type normalizes to small, at creation and on setType, with no stray modifier class', () => {
    for (const bad of ['bogus', '']) {
      const bar = createAppBar({ title: 'Inbox', type: bad as any });
      expect(modifiers(bar.element)).toEqual([]);

      bar.setType('large');
      expect(modifiers(bar.element)).toEqual(['mtrl-top-app-bar--large', 'mtrl-top-app-bar--compressible']);

      bar.setType(bad as any);
      expect(modifiers(bar.element)).toEqual([]);
      expect(bar.element.classList.contains('mtrl-top-app-bar--bogus')).toBe(false);
      expect(bar.element.classList.contains('mtrl-top-app-bar--')).toBe(false);
      bar.destroy();
    }
  });
});
