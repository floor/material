// test/components/tabs/tabs.test.ts
//
// The real tab group in a JSDOM document: how it is exposed, how selection by
// click and by code reaches the tabs, events and config handlers, and how tabs
// are added, removed and disabled. test/components/tabs/tab.test.ts covers a
// single tab.
//
// This replaces test/components/tabs.test.ts, which asserted against mocks of
// both the tab and the group defined in its own file. Porting it found three
// defects:
//
// - every click emitted change twice: tabs from config and tabs added later
//   were each given a listener through the tab's on() and a second DOM listener
//   "as a fallback", so the click handler ran twice;
// - setActiveTab() selected a disabled tab, which a click refuses;
// - handlers passed as config.on were documented and never registered.
//
// Deliberately not asserted, because each is open: arrow keys do not move
// between tabs and every tab is its own tab stop (F17); and each tab points
// aria-controls at a tabpanel id nothing creates, built from its value alone,
// so two groups sharing a value share ids.
import { describe, test, expect, beforeEach, mock } from 'bun:test';
import { JSDOM } from 'jsdom';
const dom = new JSDOM('<!DOCTYPE html><html><body></body></html>', { url: 'http://localhost/', pretendToBeVisual: true });
const g = globalThis as any;
g.window = dom.window;
g.document = dom.window.document;
g.navigator = dom.window.navigator;
g.HTMLElement = dom.window.HTMLElement;
g.HTMLButtonElement = dom.window.HTMLButtonElement;
g.Element = dom.window.Element;
g.Node = dom.window.Node;
g.Event = dom.window.Event;
g.MouseEvent = dom.window.MouseEvent;
g.KeyboardEvent = dom.window.KeyboardEvent;
g.CustomEvent = dom.window.CustomEvent;
g.MutationObserver = dom.window.MutationObserver;
g.getComputedStyle = dom.window.getComputedStyle.bind(dom.window);
g.requestAnimationFrame = (cb: FrameRequestCallback) => setTimeout(() => cb(Date.now()), 0);
g.cancelAnimationFrame = () => {};
g.ResizeObserver = class { observe() {} disconnect() {} unobserve() {} };

import createTabs, { tabIdFor, tabPanelIdFor } from '../../../src/components/tabs';

beforeEach(() => { document.body.innerHTML = ''; });

const TABS = () => [
  { text: 'Flights', value: 'flights' },
  { text: 'Trips', value: 'trips', state: 'active' },
  { text: 'Explore', value: 'explore', disabled: true },
];

const mount = (config: Record<string, unknown> = {}) => {
  const tabs = createTabs({ tabs: TABS(), ...config } as any);
  document.body.append(tabs.element);
  return tabs;
};

const selected = (tabs: ReturnType<typeof createTabs>) =>
  tabs.getTabs().map((tab) => tab.element.getAttribute('aria-selected'));
const byValue = (tabs: ReturnType<typeof createTabs>, value: string) =>
  tabs.getTabs().find((tab) => tab.getValue() === value)!;

describe('tabs', () => {
  test('is a horizontal tablist of role="tab" elements carrying their text and value', () => {
    const tabs = mount();
    expect(tabs.element.getAttribute('role')).toBe('tablist');
    expect(tabs.element.getAttribute('aria-orientation')).toBe('horizontal');
    expect(tabs.getTabs().map((tab) => [tab.element.getAttribute('role'), tab.getValue(), tab.element.textContent])).toEqual([
      ['tab', 'flights', 'Flights'], ['tab', 'trips', 'Trips'], ['tab', 'explore', 'Explore'],
    ]);
  });

  test('a tab configured with state "active" starts selected', () => {
    const tabs = mount();
    expect(tabs.getActiveTab()?.getValue()).toBe('trips');
    expect(selected(tabs)).toEqual(['false', 'true', 'false']);
  });

  test('a click selects the tab and emits change exactly once with its value', () => {
    const tabs = mount();
    const changes = mock((_event: { value: string }) => {});
    tabs.on('change', changes);
    byValue(tabs, 'flights').element.click();
    expect(tabs.getActiveTab()?.getValue()).toBe('flights');
    expect(selected(tabs)).toEqual(['true', 'false', 'false']);
    expect(changes).toHaveBeenCalledTimes(1);
    expect(changes.mock.calls[0][0].value).toBe('flights');
  });

  test('a handler passed as config.on.change is called', () => {
    const change = mock((_event: { value: string }) => {});
    const tabs = mount({ on: { change } });
    byValue(tabs, 'flights').element.click();
    expect(change).toHaveBeenCalledTimes(1);
    expect(change.mock.calls[0][0].value).toBe('flights');
  });

  test('setActiveTab selects by value or by tab, silently', () => {
    const tabs = mount();
    const changes = mock((_event: unknown) => {});
    tabs.on('change', changes);
    tabs.setActiveTab('flights');
    expect(tabs.getActiveTab()?.getValue()).toBe('flights');
    tabs.setActiveTab(byValue(tabs, 'trips'));
    expect(selected(tabs)).toEqual(['false', 'true', 'false']);
    expect(changes).not.toHaveBeenCalled();
  });

  // Changed half of what this test used to assert. `disabled` blocks
  // the user, not the application, so a click still refuses and setActiveTab
  // no longer does -- a form restored from saved data has to be able to show a
  // value that is currently disabled. Radios, select and segmented button
  // follow the same rule.
  test('a disabled tab refuses a click but is selected by setActiveTab', () => {
    const tabs = mount();
    const changes = mock((_event: unknown) => {});
    tabs.on('change', changes);

    byValue(tabs, 'explore').element.click();
    expect(tabs.getActiveTab()?.getValue()).toBe('trips');
    expect(changes).not.toHaveBeenCalled();

    tabs.setActiveTab('explore');
    expect(tabs.getActiveTab()?.getValue()).toBe('explore');
    expect(changes).not.toHaveBeenCalled(); // silent from code
    // Still disabled to the user afterwards.
    expect((byValue(tabs, 'explore').element as HTMLButtonElement).disabled).toBe(true);
  });

  test('addTab appends a working tab, whose click also emits change once', () => {
    const tabs = mount();
    const added = tabs.addTab({ text: 'Stays', value: 'stays' });
    expect(tabs.getTabs().length).toBe(4);
    expect(tabs.element.contains(added.element)).toBe(true);

    const changes = mock((_event: { value: string }) => {});
    tabs.on('change', changes);
    added.element.click();
    expect(tabs.getActiveTab()?.getValue()).toBe('stays');
    expect(changes).toHaveBeenCalledTimes(1);
  });

  test('removeTab removes by value or by tab; removing the selected one leaves none selected', () => {
    const tabs = mount();
    const flights = byValue(tabs, 'flights');
    tabs.removeTab('flights');
    expect(tabs.element.contains(flights.element)).toBe(false);
    tabs.removeTab(byValue(tabs, 'trips'));
    expect(tabs.getTabs().map((tab) => tab.getValue())).toEqual(['explore']);
    expect(tabs.getActiveTab()).toBeNull();
  });

  test('variant, divider and scrolling follow config', () => {
    const primary = mount();
    expect(primary.element.classList.contains('mtrl-tabs--primary')).toBe(true);
    expect(primary.element.classList.contains('mtrl-tabs--scrollable')).toBe(true);
    expect(primary.element.querySelector('.mtrl-tabs__divider')).not.toBeNull();

    expect(mount({ variant: 'secondary' }).element.classList.contains('mtrl-tabs--secondary')).toBe(true);
    expect(mount({ showDivider: false }).element.querySelector('.mtrl-tabs__divider')).toBeNull();
    expect(mount({ scrollable: false }).element.classList.contains('mtrl-tabs--scrollable')).toBe(false);
  });

  test('an active-tab indicator is rendered', () => {
    expect(mount().element.querySelector('.mtrl-tabs__indicator')).not.toBeNull();
  });

  test('the indicator anchors to the active label before it is measured', () => {
    const view = document.defaultView as Window & { CSS?: unknown };
    const previous = view.CSS;
    delete view.CSS;
    try {
      const tabs = mount();
      const indicator = tabs.element.querySelector('.mtrl-tabs__indicator') as HTMLElement;
      expect(indicator.style.width).toBe('');
      expect(indicator.style.transform).toBe('');
      expect(indicator.className).toBe('mtrl-tabs__indicator');
    } finally {
      view.CSS = previous;
    }
  });

  test('off() removes a handler', () => {
    const tabs = mount();
    const changes = mock(() => {});
    tabs.on('change', changes);
    tabs.off('change', changes);
    tabs.setActiveTab('flights');
    expect(changes).not.toHaveBeenCalled();
  });

  test('destroy removes the element', () => {
    const tabs = mount();
    tabs.destroy();
    expect(document.body.contains(tabs.element)).toBe(false);
  });
});

// F17: the arrow-key handler returned unless the key landed on the tablist
// itself, which is never focused, so arrows did nothing and every tab was its
// own tab stop (WAI-ARIA tabs pattern: one stop, arrows move between tabs)
describe('tabs keyboard', () => {
  const key = (element: HTMLElement, name: string) => {
    const event = new dom.window.KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true });
    element.dispatchEvent(event);
    return event;
  };
  const stops = (tabs: ReturnType<typeof createTabs>) =>
    tabs.getTabs().map((tab) => tab.element.getAttribute('tabindex'));

  const FOUR = () => [
    { text: 'Flights', value: 'flights', state: 'active' },
    { text: 'Trips', value: 'trips' },
    { text: 'Explore', value: 'explore', disabled: true },
    { text: 'Hotels', value: 'hotels' },
  ];

  test('only the active tab is a tab stop', () => {
    const tabs = mount();
    expect(stops(tabs)).toEqual(['-1', '0', '-1']);
  });

  test('with no active tab, the first enabled tab is the stop', () => {
    const tabs = mount({ tabs: [{ text: 'A', value: 'a', disabled: true }, { text: 'B', value: 'b' }, { text: 'C', value: 'c' }] });
    expect(stops(tabs)).toEqual(['-1', '0', '-1']);
  });

  // M3.material.io's tabs accessibility guidance. Arrows move focus;
  // Space or Enter, through the native button's click, selects.
  test('by default an arrow moves focus and the tab stop, not the selection', () => {
    const tabs = mount({ tabs: FOUR() });
    const seen: string[] = [];
    tabs.on('change', (event: { value: string }) => seen.push(event.value));
    const flights = byValue(tabs, 'flights').element;
    const trips = byValue(tabs, 'trips').element;
    flights.focus();

    expect(key(flights, 'ArrowRight').defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(trips);
    expect(tabs.getActiveTab()?.getValue()).toBe('flights');
    expect(stops(tabs)).toEqual(['-1', '0', '-1', '-1']);
    expect(seen).toEqual([]);

    // Space and Enter reach the native button as a click, which selects
    trips.click();
    expect(tabs.getActiveTab()?.getValue()).toBe('trips');
    expect(seen).toEqual(['trips']);
  });

  test('leaving the tablist returns the tab stop to the selected tab', () => {
    const tabs = mount({ tabs: FOUR() });
    const outside = document.createElement('button');
    document.body.append(outside);
    const flights = byValue(tabs, 'flights').element;
    flights.focus();
    key(flights, 'ArrowRight');
    expect(stops(tabs)).toEqual(['-1', '0', '-1', '-1']);

    outside.focus();
    expect(stops(tabs)).toEqual(['0', '-1', '-1', '-1']);
  });

  test('with autoActivate, arrows move focus and selection, skip disabled tabs and wrap', () => {
    const tabs = mount({ tabs: FOUR(), autoActivate: true });
    const seen: string[] = [];
    tabs.on('change', (event: { value: string }) => seen.push(event.value));
    const flights = byValue(tabs, 'flights').element;
    flights.focus();

    expect(key(flights, 'ArrowRight').defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(byValue(tabs, 'trips').element);
    expect(tabs.getActiveTab()?.getValue()).toBe('trips');

    key(byValue(tabs, 'trips').element, 'ArrowRight');
    expect(document.activeElement).toBe(byValue(tabs, 'hotels').element);

    key(byValue(tabs, 'hotels').element, 'ArrowRight');
    expect(document.activeElement).toBe(flights);

    key(flights, 'ArrowLeft');
    expect(document.activeElement).toBe(byValue(tabs, 'hotels').element);
    expect(seen).toEqual(['trips', 'hotels', 'flights', 'hotels']);
  });

  // Keyboard activation goes through handleTabClick, the same path a click
  // takes -- but there is no DOM event to cancel, so utils.ts passes null.
  // That is why the handler is typed `(event: Event | null, tab)` rather than
  // `Event`, and why `isCancelable` guards before calling preventDefault.
  // Without the guard this path throws on null and the tab never activates.
  test('an arrow key activates through the click path, with no event to cancel', () => {
    const tabs = mount({ tabs: FOUR(), autoActivate: true });
    const seen: string[] = [];
    tabs.on('change', (event: { value: string }) => seen.push(event.value));
    const flights = byValue(tabs, 'flights').element;
    flights.focus();

    expect(() => key(flights, 'ArrowRight')).not.toThrow();

    expect(tabs.getActiveTab()?.getValue()).toBe('trips');
    expect(seen).toEqual(['trips']);
  });

  // The same handler, reached directly with no event. A consumer holding the
  // component can call it, and the null case is part of what it accepts.
  test('handleTabClick activates a tab when called with no event', () => {
    const tabs = mount({ tabs: FOUR() });
    const hotels = byValue(tabs, 'hotels');

    expect(() => tabs.handleTabClick(null, hotels)).not.toThrow();

    expect(tabs.getActiveTab()?.getValue()).toBe('hotels');
  });

  // And a real event still gets cancelled, which is the other half of the
  // union -- a guard that simply skipped preventDefault would pass the two
  // tests above and lose this.
  test('a real keyboard event is still cancelled', () => {
    const tabs = mount({ tabs: FOUR() });
    const flights = byValue(tabs, 'flights').element;
    flights.focus();

    expect(key(flights, 'ArrowRight').defaultPrevented).toBe(true);
  });

  test('Home and End reach the first and last enabled tab', () => {
    const tabs = mount({ tabs: FOUR() });
    const trips = byValue(tabs, 'trips').element;
    trips.focus();
    key(trips, 'End');
    expect(document.activeElement).toBe(byValue(tabs, 'hotels').element);
    key(byValue(tabs, 'hotels').element, 'Home');
    expect(document.activeElement).toBe(byValue(tabs, 'flights').element);
  });

  test('the tab stop follows the selection, by key, click or code', () => {
    const tabs = mount({ tabs: FOUR() });
    const flights = byValue(tabs, 'flights').element;
    flights.focus();
    key(flights, 'ArrowRight');
    expect(stops(tabs)).toEqual(['-1', '0', '-1', '-1']);

    byValue(tabs, 'hotels').element.click();
    expect(stops(tabs)).toEqual(['-1', '-1', '-1', '0']);

    tabs.setActiveTab('flights');
    expect(stops(tabs)).toEqual(['0', '-1', '-1', '-1']);
  });

  test('a tab added later joins the arrow order without becoming a tab stop', () => {
    const tabs = mount({ tabs: FOUR() });
    tabs.addTab({ text: 'Cars', value: 'cars' });
    expect(byValue(tabs, 'cars').element.getAttribute('tabindex')).toBe('-1');
    const hotels = byValue(tabs, 'hotels').element;
    hotels.focus();
    key(hotels, 'ArrowRight');
    expect(document.activeElement).toBe(byValue(tabs, 'cars').element);
  });

  test('other keys are left alone', () => {
    const tabs = mount({ tabs: FOUR() });
    const flights = byValue(tabs, 'flights').element;
    flights.focus();
    expect(key(flights, 'ArrowDown').defaultPrevented).toBe(false);
    expect(key(flights, 'a').defaultPrevented).toBe(false);
    expect(tabs.getActiveTab()?.getValue()).toBe('flights');
  });

  // Found by the migration: a tab marked aria-disabled was focused
  test('an aria-disabled tab is skipped like a disabled one', () => {
    const tabs = mount({ tabs: FOUR() });
    byValue(tabs, 'trips').element.setAttribute('aria-disabled', 'true');
    const flights = byValue(tabs, 'flights').element;
    flights.focus();
    key(flights, 'ArrowRight');
    expect(document.activeElement).toBe(byValue(tabs, 'hotels').element);
  });

  test('in a right-to-left page, ArrowLeft moves to the next tab', () => {
    const tabs = mount({ tabs: FOUR() });
    tabs.element.style.direction = 'rtl';
    const flights = byValue(tabs, 'flights').element;
    flights.focus();
    key(flights, 'ArrowLeft');
    expect(document.activeElement).toBe(byValue(tabs, 'trips').element);
  });
});

// N27 — every tab used to carry `aria-controls="tabpanel-<value>"` whether or
// not such a panel existed. The component creates no panels; a page supplies
// them. So unless the page happened to provide one, assistive technology was
// handed a relationship pointing at nothing.

// A tab's id was `tab-<value>`, so two tablists sharing a value
// produced duplicate ids -- and `updateTabPanels` resolved panels with
// `document.querySelectorAll('[role="tabpanel"]')`, matching by stripping
// `tab-` off each panel's aria-labelledby. So the groups did not merely
// collide on ids: each showed and hid the other's panels. That is a visible
// defect, not only an accessibility one, and it is what these cover.
describe('two tab groups on one page do not reach into each other', () => {
  const panelFor = (groupId: string, value: string) => {
    const el = document.createElement('div');
    el.id = `tabpanel-${groupId}-${value}`;
    el.setAttribute('role', 'tabpanel');
    el.setAttribute('aria-labelledby', `tab-${groupId}-${value}`);
    document.body.append(el);
    return el;
  };

  test('their tabs have different ids even when the values match', () => {
    const left = mount({ groupId: 'left' });
    const right = mount({ groupId: 'right' });

    expect(byValue(left, 'trips').element.id).toBe('tab-left-trips');
    expect(byValue(right, 'trips').element.id).toBe('tab-right-trips');
  });

  test('an allocated group id is unique per tablist', () => {
    const first = mount();
    const second = mount();

    const a = byValue(first, 'trips').element.id;
    const b = byValue(second, 'trips').element.id;

    expect(a).not.toBe(b);
    expect(a.startsWith('tab-tabs-')).toBe(true);
  });

  test('each tab points at its own group\'s panel', () => {
    panelFor('left', 'trips');
    panelFor('right', 'trips');
    const left = mount({ groupId: 'left' });
    const right = mount({ groupId: 'right' });
    byValue(left, 'trips').element.click();
    byValue(right, 'trips').element.click();

    expect(byValue(left, 'trips').element.getAttribute('aria-controls'))
      .toBe('tabpanel-left-trips');
    expect(byValue(right, 'trips').element.getAttribute('aria-controls'))
      .toBe('tabpanel-right-trips');
  });

  // The defect proper: activating a tab in one group used to hide the other
  // group's panel of the same value.
  //
  // Driven by clicking. setActiveTab only updated the panels from then on;
  // the test after this one covers that path.
  test('clicking a tab in one group leaves the other group\'s panel alone', () => {
    const leftTrips = panelFor('left', 'trips');
    const rightTrips = panelFor('right', 'trips');
    const left = mount({ groupId: 'left' });
    const right = mount({ groupId: 'right' });

    byValue(right, 'trips').element.click();
    expect(rightTrips.hasAttribute('hidden')).toBe(false);

    byValue(left, 'trips').element.click();
    expect(leftTrips.hasAttribute('hidden')).toBe(false);

    byValue(left, 'flights').element.click();

    expect(leftTrips.hasAttribute('hidden')).toBe(true);
    expect(rightTrips.hasAttribute('hidden')).toBe(false);
  });

  // The gap the note above records. setActiveTab now updates the panels too.
  test('setActiveTab shows its panel and hides the others', () => {
    const trips = panelFor('left', 'trips');
    const flights = panelFor('left', 'flights');
    const tabs = mount({ groupId: 'left' });

    tabs.setActiveTab('trips');
    expect(trips.hasAttribute('hidden')).toBe(false);
    expect(flights.hasAttribute('hidden')).toBe(true);

    tabs.setActiveTab(byValue(tabs, 'flights'));
    expect(trips.hasAttribute('hidden')).toBe(true);
    expect(flights.hasAttribute('hidden')).toBe(false);
  });

  test('a tab added later carries its group\'s id', () => {
    const left = mount({ groupId: 'left' });
    const right = mount({ groupId: 'right' });
    expect(left.addTab({ text: 'Cars', value: 'cars' }).element.id).toBe('tab-left-cars');
    expect(right.addTab({ text: 'Cars', value: 'cars' }).element.id).toBe('tab-right-cars');
  });

  test('a panel belonging to no group on the page is not touched at all', () => {
    const orphan = panelFor('nobody', 'trips');
    const tabs = mount({ groupId: 'left' });

    byValue(tabs, 'trips').element.click();

    expect(orphan.hasAttribute('hidden')).toBe(false);
    expect(orphan.hasAttribute('tabindex')).toBe(false);
  });
});

describe('icon-only tabs', () => {
  // A tab with an icon and no text had no accessible name.
  test('ariaLabel names a tab with an icon and no text, and keeps naming it', () => {
    const icon = '<svg viewBox="0 0 24 24"><path d="M4 4h16v16H4z"/></svg>';
    const tabs = mount({ tabs: [{ icon, ariaLabel: 'Flights', value: 'f', state: 'active' }, { icon, ariaLabel: 'Trips', value: 't' }] });
    const [flights, trips] = tabs.getTabs();
    expect(flights.element.getAttribute('aria-label')).toBe('Flights');
    trips.element.click();
    flights.setIcon(icon);
    expect(flights.element.getAttribute('aria-label')).toBe('Flights');
  });
});

describe('tabs panel linking', () => {
  // Ids carry the group, so `tab-g-trips` and `tabpanel-g-trips`.
  // The group is pinned here rather than allocated, which is what a page does
  // when it writes the panels itself.
  const GROUP = 'g';
  const mountGrouped = (config: Record<string, unknown> = {}) =>
    mount({ groupId: GROUP, ...config });

  const panel = (value: string) => {
    const el = document.createElement('div');
    el.id = `tabpanel-${GROUP}-${value}`;
    el.setAttribute('role', 'tabpanel');
    el.setAttribute('aria-labelledby', `tab-${GROUP}-${value}`);
    document.body.append(el);
    return el;
  };

  // A value outside [A-Za-z0-9_-] gets a derived id with no whitespace
  // and no other character, in its own namespace; the panel lookup reads the
  // tab's data-value and group, not its id.
  for (const value of ['a"b', 'a\\b', 'a]b', 'a b', 'a\nb']) {
    test(`a tab value ${JSON.stringify(value)} gets a derived id and finds its labelled panel`, () => {
      const id = tabIdFor(GROUP, value);
      expect(id).toMatch(/^tabx-g-[A-Za-z0-9_-]+$/);
      const labelled = document.createElement('div');
      labelled.id = `custom-panel-${encodeURIComponent(value).replace(/%/g, '_')}`;
      labelled.setAttribute('role', 'tabpanel');
      labelled.setAttribute('aria-labelledby', id);
      document.body.append(labelled);

      const tabs = mountGrouped({ tabs: [
        { text: 'Other', value: 'other', state: 'active' },
        { text: 'Special', value },
      ] });
      const special = byValue(tabs, value);
      expect(special.element.id).toBe(id);
      expect(special.element.getAttribute('data-value')).toBe(value);
      expect(document.getElementById(special.element.id)).toBe(special.element);
      expect(special.element.getAttribute('aria-controls')).toBe(labelled.id);

      tabs.setActiveTab(value);
      expect(tabs.getActiveTab()).toBe(special);
      expect(special.element.getAttribute('aria-selected')).toBe('true');
      expect(labelled.hasAttribute('hidden')).toBe(false);
      expect(document.getElementById(special.element.getAttribute('aria-controls')!)).toBe(labelled);

      tabs.setActiveTab('other');
      expect(labelled.hasAttribute('hidden')).toBe(true);
    });
  }

  test('a quoted value also finds a panel by its derived conventional id after setValue', () => {
    const value = 'a"b';
    const tabs = mountGrouped({ tabs: [{ text: 'Special', value: 'initial' }] });
    const special = tabs.getTabs()[0];
    const conventional = document.createElement('div');
    conventional.id = tabPanelIdFor(GROUP, value);
    conventional.setAttribute('role', 'tabpanel');
    document.body.append(conventional);

    special.setValue(value);
    expect(conventional.id).toBe('tabpanelx-g-a_22_b');
    expect(special.element.id).toBe('tabx-g-a_22_b');
    expect(special.element.getAttribute('aria-controls')).toBe(conventional.id);
  });

  test('the derived ids: [A-Za-z0-9_-] values keep today\'s; others are encoded, collision-free', () => {
    expect([tabIdFor(GROUP, 'trips'), tabPanelIdFor(GROUP, 'trips')]).toEqual(['tab-g-trips', 'tabpanel-g-trips']);
    expect([tabIdFor(GROUP, 'a_b-C9'), tabIdFor(GROUP, '')]).toEqual(['tab-g-a_b-C9', 'tab-g-']);
    expect(['a b', 'a\nb', 'a"b', 'a\\b', 'a]b', 'é', '😀'].map(value => tabIdFor(GROUP, value)))
      .toEqual(['tabx-g-a_20_b', 'tabx-g-a_a_b', 'tabx-g-a_22_b', 'tabx-g-a_5c_b', 'tabx-g-a_5d_b', 'tabx-g-_e9_', 'tabx-g-_1f600_']);
    // An encoded value never meets a plain one or another encoded one: the
    // namespaces differ, and _ itself is escaped inside the encoded one.
    const values = ['a b', 'a_20_b', 'a_ b', 'a__20_b', 'a\tb', 'a  b', ' ', '_ '];
    const ids = values.map(value => tabIdFor(GROUP, value));
    expect(new Set(ids).size).toBe(values.length);
    for (const id of ids) expect(id).toMatch(/^[A-Za-z0-9_-]+$/);
  });

  test('a tab with no panel carries no aria-controls', () => {
    const tabs = mountGrouped();
    for (const tab of tabs.getTabs()) {
      expect(tab.element.hasAttribute('aria-controls')).toBe(false);
    }
  });

  test('a tab whose panel exists points at it', () => {
    panel('trips');
    const tabs = mountGrouped();
    expect(byValue(tabs, 'trips').element.getAttribute('aria-controls')).toBe(`tabpanel-${GROUP}-trips`);
    // and the ones still without a panel stay unlinked
    expect(byValue(tabs, 'flights').element.hasAttribute('aria-controls')).toBe(false);
  });

  test('a panel added after the tabs is linked when the panels update', () => {
    const tabs = mountGrouped();
    expect(byValue(tabs, 'trips').element.hasAttribute('aria-controls')).toBe(false);

    panel('trips');
    // Re-activating runs the panel update, which is where linking happens.
    byValue(tabs, 'trips').element.click();

    expect(byValue(tabs, 'trips').element.getAttribute('aria-controls')).toBe(`tabpanel-${GROUP}-trips`);
  });

  test('a tab that loses its panel drops the reference rather than dangling', () => {
    const el = panel('trips');
    const tabs = mountGrouped();
    expect(byValue(tabs, 'trips').element.getAttribute('aria-controls')).toBe(`tabpanel-${GROUP}-trips`);

    el.remove();
    byValue(tabs, 'trips').element.click();

    expect(byValue(tabs, 'trips').element.hasAttribute('aria-controls')).toBe(false);
  });

  test('setValue does not invent a panel reference', () => {
    const tabs = mountGrouped();
    const tab = byValue(tabs, 'flights');
    tab.setValue('renamed');
    expect(tab.element.getAttribute('id')).toBe(`tab-${GROUP}-renamed`);
    expect(tab.element.hasAttribute('aria-controls')).toBe(false);

    panel('renamed');
    tab.setValue('renamed');
    expect(tab.element.getAttribute('aria-controls')).toBe(`tabpanel-${GROUP}-renamed`);
  });
});


// JSDOM does not lay out the row. Supply the changed geometry and check
// whether the observer asks the indicator to animate or snap.
for (const change of ['selection', 'badge']) {
  test(`an addition before the first frame after a ${change}`, async () => {
    const tabs = mount({ scrollable: false });
    const active = byValue(tabs, change === 'selection' ? 'flights' : 'trips');
    const moves: boolean[] = [];
    tabs.getIndicator!().moveToTab = (_tab, immediate = false) => { moves.push(immediate); };
    // Keep the frame pending across the timer task, unlike the suite's timer-based shim.
    const original = globalThis.requestAnimationFrame;
    globalThis.requestAnimationFrame = () => 1;
    try {
      if (change === 'selection') active.element.click();
      else active.element.setAttribute('data-has-badge', 'true');
      await new Promise(resolve => setTimeout(resolve, 0));
      expect(moves).toContain(false);
      moves.length = 0;
      Object.defineProperty(active.element, 'offsetLeft', { value: 80 });
      tabs.addTab({ text: 'Cars', value: 'cars' });
      await Promise.resolve();
      expect(moves).toEqual([change === 'badge']);
    } finally {
      tabs.destroy();
      globalThis.requestAnimationFrame = original;
    }
  });
}

test('a removal ends the slide before an addition in the next microtask', async () => {
  const tabs = mount({ scrollable: false });
  const active = byValue(tabs, 'trips');
  const indicator = tabs.getIndicator!();
  const moves: boolean[] = [];
  indicator.moveToTab = (_tab, immediate = false) => { moves.push(immediate); };
  indicator.element.dispatchEvent(Object.assign(new Event('transitionrun'), { propertyName: 'left' }));
  Object.defineProperty(active.element, 'offsetLeft', { value: 80, configurable: true });
  tabs.removeTab('flights');
  await Promise.resolve();
  Object.defineProperty(active.element, 'offsetLeft', { value: 120 });
  tabs.addTab({ text: 'Cars', value: 'cars' });
  await Promise.resolve();
  expect(moves).toEqual([true, true]);
});

for (const change of ['add at rest', 'add', 'remove', 'replace', 'add after end', 'add after cancel']) {
  test(`indicator follows a changed tab offset after ${change}`, async () => {
    const tabs = mount({ scrollable: false });
    const active = byValue(tabs, 'trips');
    const indicator = tabs.getIndicator!();
    const moves: boolean[] = [];
    indicator.moveToTab = (tab, immediate = false) => {
      if (tab === active) moves.push(immediate);
    };
    Object.defineProperty(active.element, 'offsetLeft', { value: 80 });
    const transition = (type: string) => indicator.element.dispatchEvent(Object.assign(new Event(type), { propertyName: 'left' }));
    if (change !== 'add at rest') transition('transitionrun');
    if (change === 'add after end') transition('transitionend');
    if (change === 'add after cancel') transition('transitioncancel');
    if (change === 'remove' || change === 'replace') tabs.removeTab('flights');
    if (change !== 'remove') tabs.addTab({ text: 'Cars', value: 'cars' });
    await Promise.resolve();
    expect(moves).toEqual([change !== 'add']);
  });
}

// The group passes its indicator options on; visible and color stopped short.
describe('tabs indicator options', () => {
  test('indicator.visible and indicator.color reach the indicator', () => {
    const tabs = mount({ indicator: { visible: false, color: 'rgb(1, 2, 3)' } });
    const indicator = tabs.element.querySelector('.mtrl-tabs__indicator') as HTMLElement;
    expect(indicator.style.opacity).toBe('0');
    expect(indicator.style.backgroundColor).toBe('rgb(1, 2, 3)');
  });

  test('indicator fixed width strategy and size reach the group indicator', () => {
    const tabs = mount({ indicator: { widthStrategy: 'fixed', fixedWidth: 24 } });
    const indicator = tabs.element.querySelector('.mtrl-tabs__indicator') as HTMLElement;
    expect(indicator.classList.contains('mtrl-tabs__indicator--fixed')).toBe(true);
    expect(indicator.style.getPropertyValue('--mtrl-tabs-indicator-width')).toBe('24px');
  });
});
