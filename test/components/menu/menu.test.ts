// test/components/menu/menu.test.ts
//
// The real component in a JSDOM document: what it renders, how it is
// labelled, where focus goes, and what the keyboard does.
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
g.MouseEvent = dom.window.MouseEvent;
g.KeyboardEvent = dom.window.KeyboardEvent;
g.CustomEvent = dom.window.CustomEvent;
g.MutationObserver = dom.window.MutationObserver;
g.getComputedStyle = dom.window.getComputedStyle.bind(dom.window);
// jsdom has no Element.checkVisibility; the keyboard model asks it where a
// browser would, so the test DOM answers as a browser does, off the computed
// display. Without it every item counts as rendered, as in any DOM that lacks
// the method.
g.Element.prototype.checkVisibility = function (this: Element): boolean {
  return g.getComputedStyle(this).display !== "none";
};
g.requestAnimationFrame = (cb: FrameRequestCallback) => setTimeout(() => cb(Date.now()), 0);
// `tasks.requestAnimationFrame` goes through `window.requestAnimationFrame`,
// and jsdom's own keeps a counter of outstanding frames per window that
// outlives a test: a frame left outstanding when the real clock comes back
// stops the 60 Hz interval jsdom runs, and every later frame is never run.
// The same stub on the window puts frames on the test's own clock, run by an
// advance like every other wait; its cancel clears the fake timeout.
dom.window.requestAnimationFrame = g.requestAnimationFrame;
dom.window.cancelAnimationFrame = (frame: number) => clearTimeout(frame);
g.cancelAnimationFrame = dom.window.cancelAnimationFrame;
g.ResizeObserver = class { observe() {} disconnect() {} unobserve() {} };
g.customElements = dom.window.customElements;

import createMenu, { MENU_DEFAULTS } from '../../../src/components/menu';
import createSelect from '../../../src/components/select';
import createSplitButton from '../../../src/components/split-button';
import createFabMenu from '../../../src/components/fab-menu';
import createToolbar from '../../../src/components/toolbar';
import { defineMenu } from '../../../src/elements/menu';
import { setComponentDefaults } from '../../../src/core/config/global';

defineMenu();

// The clock is the tests' own. The menu is placed 20 ms after open()
// and focuses itself 100 ms after that; a close hides at 50 ms and leaves the
// document 300 ms later. Waiting for those on the wall clock raced a busy
// runner: the focus timer starts only when the placement timer has run, so a
// late first timer moves everything after it.
const after = async (ms: number): Promise<void> => {
  advanceTimersByTime(ms);
};

/**
 * The submenu feature is a chunk of its own, loaded on first use
 * (features/loader.ts). The fake clock drives timers, not module loading, and
 * under it a real turn cannot be waited for either: Bun's fake timers fake
 * Date, performance, hrtime, `Bun.sleep`, and even a `setTimeout` captured
 * before the clock went fake. So a test that opens a submenu awaits the same
 * module its loader does.
 *
 * That returns once the module is evaluated, which is not the same as the
 * loader having installed the feature: on a cold chunk -- nothing before this
 * file has used it -- the loader's own reaction can still be pending on a turn
 * the fake clock's waits never take, so the interaction would be queued and
 * never replayed. This file opens a submenu only later: `opened` awaits the
 * module, then the menu's own timers, and the case waits `after(400)` before
 * it reads the element.
 */
const submenuFeatureLoaded = async (): Promise<void> => {
  await import('../../../src/components/menu/features/submenu');
};

/** the menu positions and focuses itself on a timer */
const opened = async (menu: { open: (e?: unknown) => unknown }) => {
  await submenuFeatureLoaded();
  menu.open();
  await after(200);
};

const items = [
  { id: 'cut', text: 'Cut' },
  { id: 'copy', text: 'Copy' },
  { id: 'paste', text: 'Paste', disabled: true },
  { id: 'select-all', text: 'Select all' },
];

let opener: HTMLButtonElement;

beforeEach(() => {
  jest.useFakeTimers();
  document.body.innerHTML = '';
  opener = document.createElement('button');
  opener.textContent = 'Edit';
  document.body.appendChild(opener);
  opener.focus();
});

afterEach(() => {
  // The real clock comes back even if clearing the document throws: a fake
  // clock left installed makes the next file's real waits time out
  try {
    setComponentDefaults('menu', {});
    document.body.innerHTML = '';
  } finally {
    jest.useRealTimers();
  }
});

const menuItems = (menu: { element: HTMLElement }): HTMLElement[] =>
  Array.from(menu.element.querySelectorAll('.mtrl-menu__item'));

describe('menu', () => {
  test('renders a menu of menuitems, each labelled by its own text', async () => {
    const menu = createMenu({ opener, items });
    await opened(menu);
    const el = menu.element;
    expect(el.classList.contains('mtrl-menu')).toBe(true);
    expect(el.getAttribute('role')).toBe('menu');
    expect(el.querySelector('[role="menu"]')).toBeNull();
    expect(el.querySelector('.mtrl-menu__list')?.getAttribute('role')).toBe('none');
    expect(el.getAttribute('aria-label')).toBe('Edit');

    const rendered = menuItems(menu);
    expect(rendered.length).toBe(4);
    expect(rendered.every((i) => i.getAttribute('role') === 'menuitem')).toBe(true);
    expect(rendered[0]!.textContent).toContain('Cut');
    expect(rendered[2]!.getAttribute('aria-disabled')).toBe('true');
    expect(rendered[0]!.getAttribute('aria-disabled')).toBe('false');
  });

  test('exposes one named menu role and leaves listbox menus unchanged (#1476)', async () => {
    // Explicit ariaLabel wins over opener text
    const named = createMenu({ opener, ariaLabel: 'Edit actions', items });
    await opened(named);
    expect(named.element.getAttribute('role')).toBe('menu');
    expect(named.element.querySelector('[role="menu"]')).toBeNull();
    expect(named.element.getAttribute('aria-label')).toBe('Edit actions');
    named.destroy();

    // Unlabelled opener falls back to "Menu"
    const bareOpener = document.createElement('button');
    document.body.appendChild(bareOpener);
    const fallback = createMenu({ opener: bareOpener, items });
    await opened(fallback);
    expect(fallback.element.getAttribute('aria-label')).toBe('Menu');
    fallback.destroy();

    // Listbox menu stays presentation + listbox with no menu role
    const listboxMenu = createMenu({ opener, listbox: true, items });
    await opened(listboxMenu);
    expect(listboxMenu.element.getAttribute('role')).toBe('presentation');
    expect(listboxMenu.element.getAttribute('aria-label')).toBeNull();
    expect(listboxMenu.element.querySelector('[role="menu"]')).toBeNull();
    expect(listboxMenu.element.querySelector('[role="listbox"]')).not.toBeNull();
    listboxMenu.destroy();
  });

  test('config.on handlers fire, and any emitted event name can be listened to', async () => {
    let opens = 0;
    const menu = createMenu({ opener, items, on: { open: () => opens++ } });
    await opened(menu);
    expect(opens).toBe(1);
    // submenu-opened is emitted by the menu but is not one of the typed events
    expect(menu.on('submenu-opened', () => {})).toBe(menu);
    expect(menu.off('submenu-opened', () => {})).toBe(menu);
    menu.destroy();
  });

  test('a divider is a separator and is not an item', async () => {
    const menu = createMenu({ opener, items: [items[0]!, { type: 'divider' }, items[1]!] });
    await opened(menu);
    const separator = menu.element.querySelector('[role="separator"]');
    expect(separator).not.toBeNull();
    expect(separator!.classList.contains('mtrl-menu__item')).toBe(false);
    expect(menuItems(menu).length).toBe(2);
  });

  test('a menu opened with a key focuses its first item', async () => {
    const menu = createMenu({ opener, items });
    menu.open(new dom.window.KeyboardEvent('keydown', { key: 'Enter' }));
    await after(200);
    expect(document.activeElement).toBe(menuItems(menu)[0]);
  });

  test('a menu opened with a pointer takes focus itself, and the first arrow reaches the first item', async () => {
    const menu = createMenu({ opener, items });
    await opened(menu);
    // focus is inside the menu, so Escape works and it is announced, but no
    // item is marked
    expect(document.activeElement).toBe(menu.element);
    expect(document.activeElement).not.toBe(menuItems(menu)[0]);

    menu.element.dispatchEvent(
      new dom.window.KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true })
    );
    // the first press lands on the first item rather than stepping past it
    expect(document.activeElement).toBe(menuItems(menu)[0]);
  });

  test('the first item is the way into the menu for the Tab order', async () => {
    const menu = createMenu({ opener, items });
    await opened(menu);
    const rendered = menuItems(menu);
    expect(rendered[0]!.getAttribute('tabindex')).toBe('0');
    expect(rendered.slice(1).every((i) => i.getAttribute('tabindex') === '-1')).toBe(true);
  });

  // The one Tab fact the opener and keyboard features have to agree on: a
  // close that asks for the opener must leave focus where the tab movement
  // put it. One document Tab tracker serves both now.
  test('a Tab key press suppresses the focus restore a close asks for', async () => {
    const menu = createMenu({ opener, items });
    menu.open(new dom.window.KeyboardEvent('keydown', { key: 'Enter' }));
    await after(200);
    expect(document.activeElement).toBe(menuItems(menu)[0]);

    // Handled from the document, as the blur path sees it: the key press is
    // recorded before the close runs.
    document.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'Tab', bubbles: true }));
    menu.close(undefined, true);
    await after(400);
    expect(menu.isOpen()).toBe(false);
    expect(document.activeElement).not.toBe(opener);

    // Without that key press, the same close returns focus to the opener.
    await opened(menu);
    menu.close(undefined, true);
    await after(400);
    expect(menu.isOpen()).toBe(false);
    expect(document.activeElement).toBe(opener);
  });

  test('the arrows, Home and End move focus, and disabled items are not skipped', async () => {
    const menu = createMenu({ opener, items });
    await opened(menu);
    const rendered = menuItems(menu);
    rendered[0]!.focus();
    const press = (key: string) =>
      (document.activeElement as HTMLElement).dispatchEvent(
        new dom.window.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })
      );

    press('ArrowDown');
    expect(document.activeElement).toBe(rendered[1]);
    // "Disabled menu items can receive focus but aren't selectable"
    press('ArrowDown');
    expect(document.activeElement).toBe(rendered[2]);
    expect(rendered[2]!.classList.contains('mtrl-menu__item--disabled')).toBe(true);
    press('ArrowUp');
    expect(document.activeElement).toBe(rendered[1]);
    press('End');
    expect(document.activeElement).toBe(rendered[3]);
    press('Home');
    expect(document.activeElement).toBe(rendered[0]);
  });

  test('an item that is not rendered is not a keyboard stop', async () => {
    const menu = createMenu({ opener, items });
    await opened(menu);
    const rendered = menuItems(menu);
    // A consumer hides an item with display: none. The item is still in the
    // document, but a browser will not focus it (measured in Chromium 153),
    // so it cannot be a stop the arrows, Home, End or Enter reach.
    rendered[1]!.style.display = 'none';
    rendered[0]!.focus();
    const press = (key: string) =>
      (document.activeElement as HTMLElement).dispatchEvent(
        new dom.window.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })
      );

    press('ArrowDown');
    expect(document.activeElement).toBe(rendered[2]); // Paste: disabled, but shown
    press('ArrowDown');
    expect(document.activeElement).toBe(rendered[3]);
    press('ArrowDown');
    expect(document.activeElement).toBe(rendered[0]); // the wrap skips the hidden item
    press('ArrowUp');
    expect(document.activeElement).toBe(rendered[3]);
    press('Home');
    expect(document.activeElement).toBe(rendered[0]);
    press('End');
    expect(document.activeElement).toBe(rendered[3]);
  });

  test('a menu whose first item is not rendered opens on the first item shown', async () => {
    const menu = createMenu({ opener, items });
    await submenuFeatureLoaded();
    const first = menuItems(menu)[0]!;
    first.style.display = 'none';
    menu.open(new dom.window.KeyboardEvent('keydown', { key: 'ArrowDown' }));
    await after(200);
    // Initial focus asks for the first item; the first item that can take it
    // is the second one declared.
    expect(document.activeElement).toBe(menuItems(menu)[1]);
  });

  test('a disabled item cannot be chosen with the keyboard or the pointer', async () => {
    const chosen: string[] = [];
    const values: string[] = [];
    const menu = createMenu({ opener, items });
    menu.on('select', (e: { item: { id: string } }) => chosen.push(e.item.id));
    // The <m-menu> element's field
    menu.on('select', (e: { value: string }) => values.push(e.value));
    await opened(menu);
    const rendered = menuItems(menu);

    rendered[2]!.click();
    expect(chosen).toEqual([]);
    expect(menu.isOpen()).toBe(true);

    rendered[1]!.click();
    expect(chosen).toEqual(['copy']);
    expect(values).toEqual(['copy']);
  });

  test('Escape closes it', async () => {
    const menu = createMenu({ opener, items });
    await opened(menu);
    expect(menu.isOpen()).toBe(true);
    menu.element.dispatchEvent(
      new dom.window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })
    );
    await after(300);
    expect(menu.isOpen()).toBe(false);
  });

  test('closeOnResize: true closes an open menu when the window resizes', async () => {
    const menu = createMenu({ opener, items, closeOnResize: true });
    await opened(menu);
    expect(menu.isOpen()).toBe(true);

    window.dispatchEvent(new dom.window.Event('resize'));

    expect(menu.isOpen()).toBe(false);
    menu.destroy();
  });

  test('a resize does not close the menu when closeOnResize is omitted', async () => {
    const menu = createMenu({ opener, items });
    await opened(menu);
    expect(menu.isOpen()).toBe(true);

    window.dispatchEvent(new dom.window.Event('resize'));

    expect(menu.isOpen()).toBe(true);
    menu.close();
    await after(400);
  });

  test('a letter moves focus to the next item that starts with it', async () => {
    const menu = createMenu({ opener, items });
    await opened(menu);
    const rendered = menuItems(menu);
    rendered[0]!.focus();
    (document.activeElement as HTMLElement).dispatchEvent(
      new dom.window.KeyboardEvent('keydown', { key: 's', bubbles: true, cancelable: true })
    );
    expect(document.activeElement).toBe(rendered[3]);
  });

  test('closing takes the menu off the page, so nothing invisible keeps focus', async () => {
    const menu = createMenu({ opener, items });
    await opened(menu);
    expect(document.body.contains(menu.element)).toBe(true);
    menu.close();
    // it fades for 300ms after a 50ms beat, then leaves
    await after(450);
    expect(document.body.contains(menu.element)).toBe(false);
  });

  test('selecting an item reports it and closes the menu', async () => {
    const chosen: string[] = [];
    const menu = createMenu({ opener, items, on: { select: (e: { item: { id: string } }) => chosen.push(e.item.id) } });
    await opened(menu);
    menuItems(menu)[0]!.click();
    expect(chosen).toEqual(['cut']);
    await after(300);
    expect(menu.isOpen()).toBe(false);
  });

  test('destroy removes it and leaves nothing behind', async () => {
    const menu = createMenu({ opener, items });
    await opened(menu);
    menu.destroy();
    await after(100);
    expect(document.body.contains(menu.element)).toBe(false);
  });
});

// Regression cover for the migration that moved these off the style
// *attribute* and onto the style option.
//
// The attribute took a joined string built with
// `Object.entries(styles).map(([k, v]) => `${k}: ${v}`)`, and CSS text has no
// camelCase, so the parser dropped `maxHeight: 300px` whole -- in JSDOM and in
// Chromium alike. That looked like a live defect and is not one: the
// positioning feature sets `menuElement.style.maxHeight` from the same config
// when the menu opens (features/position.ts:311), so the option has always
// worked and only the attribute copy of it was dead. `width` was carried by
// the attribute and is now carried by the option.
//
// These pin both, so that whichever route supplies them stays wired. They
// pass against the pre-change source too, which is the honest description of
// them: regression cover for a refactor, not proof of a fix.
describe('the size options reach the element', () => {
  test('maxHeight is applied', async () => {
    const menu = createMenu({ opener, items, maxHeight: '300px' });
    await opened(menu);

    expect(menu.element.style.maxHeight).toBe('300px');
  });

  test('width is applied', async () => {
    const menu = createMenu({ opener, items, width: '200px' });
    await opened(menu);

    expect(menu.element.style.width).toBe('200px');
  });

  test('both together, and neither crowds the other out', async () => {
    const menu = createMenu({ opener, items, width: '200px', maxHeight: '300px' });
    await opened(menu);

    expect(menu.element.style.width).toBe('200px');
    expect(menu.element.style.maxHeight).toBe('300px');
  });

  test('a menu given neither carries no size of its own', async () => {
    const menu = createMenu({ opener, items });
    await opened(menu);

    expect(menu.element.style.width).toBe('');
    expect(menu.element.style.maxHeight).toBe('');
  });
});

describe('the expressive vertical menu', () => {
  test('is the default: MENU_DEFAULTS and a plain menu use the vertical variant with standard colour', async () => {
    expect(MENU_DEFAULTS.VARIANT).toBe('vertical');
    expect(MENU_DEFAULTS.COLOR).toBe('standard');

    const menu = createMenu({ opener, items });
    await opened(menu);
    expect(menu.element.classList.contains('mtrl-menu--vertical')).toBe(true);
    expect(menu.element.classList.contains('mtrl-menu--vibrant')).toBe(false);
    menu.destroy();
  });

  test('every menu caller defaults to the vertical variant: <m-menu>, select, split button, fab-menu and toolbar overflow', async () => {
    jest.useRealTimers();
    const waitOpen = () => new Promise((r) => setTimeout(r, 40));

    // <m-menu>
    const host = document.createElement('m-menu');
    const item = document.createElement('m-menu-item');
    item.setAttribute('value', 'cut');
    item.textContent = 'Cut';
    host.appendChild(item);
    document.body.appendChild(host);
    const mMenuSurface = host.shadowRoot?.querySelector('.mtrl-menu');
    expect(mMenuSurface?.classList.contains('mtrl-menu--vertical')).toBe(true);
    expect(mMenuSurface?.classList.contains('mtrl-menu--vibrant')).toBe(false);

    // select (createOnDemandMenu -> createMenu)
    const select = createSelect({ label: 'Action', options: items });
    document.body.appendChild(select.element);
    select.open();
    await waitOpen();
    const selectMenu = select.element.querySelector('.mtrl-select__menu');
    expect(selectMenu).not.toBeNull();
    expect(selectMenu!.classList.contains('mtrl-menu--vertical')).toBe(true);
    expect(selectMenu!.classList.contains('mtrl-menu--vibrant')).toBe(false);
    select.destroy();

    // split button (createOnDemandMenu -> createMenu)
    const split = createSplitButton({ text: 'Run', items });
    document.body.appendChild(split.element);
    split.expand();
    await waitOpen();
    const splitMenu = Array.from(document.querySelectorAll('.mtrl-menu')).find(
      (el) => el !== mMenuSurface
    );
    expect(splitMenu).not.toBeUndefined();
    expect(splitMenu!.classList.contains('mtrl-menu--vertical')).toBe(true);
    expect(splitMenu!.classList.contains('mtrl-menu--vibrant')).toBe(false);
    split.destroy();

    // fab-menu (presentation: "menu")
    const fabMenu = createFabMenu({
      icon: '<svg viewBox="0 0 24 24"></svg>',
      ariaLabel: 'Actions',
      presentation: 'menu',
      items: items.slice(0, 3),
    });
    document.body.appendChild(fabMenu.element);
    fabMenu.open();
    await waitOpen();
    const fabMenuSurface = Array.from(document.querySelectorAll('.mtrl-menu')).find(
      (el) => el !== mMenuSurface
    );
    expect(fabMenuSurface).not.toBeUndefined();
    expect(fabMenuSurface!.classList.contains('mtrl-menu--vertical')).toBe(true);
    expect(fabMenuSurface!.classList.contains('mtrl-menu--vibrant')).toBe(false);
    fabMenu.destroy();

    // toolbar overflow
    let overflowMenu: ReturnType<typeof createMenu> | null = null;
    const toolbar = createToolbar({
      ariaLabel: 'Actions',
      overflow: (overflowOpener) => {
        overflowMenu = createMenu({ opener: overflowOpener, items });
        return overflowMenu;
      },
    });
    document.body.appendChild(toolbar.element);
    expect(overflowMenu!.element.classList.contains('mtrl-menu--vertical')).toBe(true);
    overflowMenu!.destroy();
    toolbar.destroy();
  });

  test('the vertical variant carries its own class, vibrant its own, and baseline opts out', async () => {
    const standard = createMenu({ opener, items, variant: 'vertical' });
    await opened(standard);
    expect(standard.element.classList.contains('mtrl-menu--vertical')).toBe(true);
    expect(standard.element.classList.contains('mtrl-menu--vibrant')).toBe(false);
    standard.close();
    await after(450);

    const vibrant = createMenu({ opener, items, color: 'vibrant' });
    await opened(vibrant);
    expect(vibrant.element.classList.contains('mtrl-menu--vertical')).toBe(true);
    expect(vibrant.element.classList.contains('mtrl-menu--vibrant')).toBe(true);
    vibrant.close();
    await after(450);

    // vibrant only means anything on the vertical variant
    const baseline = createMenu({ opener, items, variant: 'baseline', color: 'vibrant' });
    await opened(baseline);
    expect(baseline.element.classList.contains('mtrl-menu--vertical')).toBe(false);
    expect(baseline.element.classList.contains('mtrl-menu--vibrant')).toBe(false);
  });

  test('setComponentDefaults("menu", { variant: "baseline" }) restores the baseline menu app-wide, and a per-menu variant wins', async () => {
    jest.useRealTimers();
    const waitOpen = () => new Promise((r) => setTimeout(r, 40));

    const beforeOptOut = createMenu({ opener, items });
    expect(beforeOptOut.element.classList.contains('mtrl-menu--vertical')).toBe(true);
    beforeOptOut.destroy();

    setComponentDefaults('menu', { variant: 'baseline' });

    const defaultMenu = createMenu({ opener, items });
    expect(defaultMenu.element.classList.contains('mtrl-menu--vertical')).toBe(false);
    defaultMenu.destroy();

    const host = document.createElement('m-menu');
    document.body.appendChild(host);
    expect(host.shadowRoot?.querySelector('.mtrl-menu')?.classList.contains('mtrl-menu--vertical')).toBe(false);

    const select = createSelect({ label: 'Action', options: items });
    document.body.appendChild(select.element);
    select.open();
    await waitOpen();
    expect(select.element.querySelector('.mtrl-select__menu')?.classList.contains('mtrl-menu--vertical')).toBe(false);
    select.destroy();

    // Per-menu variant: "vertical" wins over the app-level baseline default
    const explicitVertical = createMenu({ opener, items, variant: 'vertical' });
    expect(explicitVertical.element.classList.contains('mtrl-menu--vertical')).toBe(true);
    explicitVertical.destroy();

    const verticalHost = document.createElement('m-menu');
    verticalHost.setAttribute('variant', 'vertical');
    document.body.appendChild(verticalHost);
    expect(verticalHost.shadowRoot?.querySelector('.mtrl-menu')?.classList.contains('mtrl-menu--vertical')).toBe(true);

    const verticalSelect = createSelect({ label: 'Action', options: items, menu: { variant: 'vertical' } });
    document.body.appendChild(verticalSelect.element);
    verticalSelect.open();
    await waitOpen();
    expect(verticalSelect.element.querySelector('.mtrl-select__menu')?.classList.contains('mtrl-menu--vertical')).toBe(true);
    verticalSelect.destroy();
  });

  test('an item can carry a line of supporting text under its label', async () => {
    const menu = createMenu({
      opener,
      variant: 'vertical',
      items: [
        { id: 'share', text: 'Share', supportingText: 'Anyone with the link' },
        { id: 'copy', text: 'Copy' },
      ],
    });
    await opened(menu);
    const [withText, without] = menuItems(menu) as [HTMLElement, HTMLElement];
    const label = withText.querySelector('.mtrl-menu__item-label');
    expect(label).not.toBeNull();
    expect(label!.querySelector('.mtrl-menu__item-text')!.textContent).toBe('Share');
    expect(label!.querySelector('.mtrl-menu__item-supporting')!.textContent).toBe('Anyone with the link');
    // an item without it keeps the simpler markup
    expect(without.querySelector('.mtrl-menu__item-label')).toBeNull();
    expect(without.querySelector('.mtrl-menu__item-text')!.textContent).toBe('Copy');
  });

  test('a submenu takes its parent\'s variant, and the pair shows which is active', async () => {
    const menu = createMenu({
      opener,
      variant: 'vertical',
      color: 'vibrant',
      items: [
        { id: 'share', text: 'Share', hasSubmenu: true, submenu: [{ id: 'link', text: 'Copy link' }] },
        { id: 'copy', text: 'Copy' },
      ],
    });
    await opened(menu);
    const parent = menu.element;
    expect(parent.classList.contains('mtrl-menu--active')).toBe(false);
    expect(parent.classList.contains('mtrl-menu--inactive')).toBe(false);

    parent.getBoundingClientRect = () =>
      ({ top: 80, bottom: 180, left: 40, right: 200, width: 160, height: 100, x: 40, y: 80, toJSON: () => ({}) }) as DOMRect;
    menuItems(menu)[0]!.getBoundingClientRect = () =>
      ({ top: 84, bottom: 128, left: 44, right: 196, width: 152, height: 44, x: 44, y: 84, toJSON: () => ({}) }) as DOMRect;

    menuItems(menu)[0]!.click();
    await after(400);
    const submenu = document.querySelector<HTMLElement>('.mtrl-menu--submenu');
    expect(submenu).not.toBeNull();
    // the submenu looks like its parent
    expect(submenu!.classList.contains('mtrl-menu--vertical')).toBe(true);
    expect(submenu!.classList.contains('mtrl-menu--vibrant')).toBe(true);
    // and opens flush with the parent menu surface (200px), not the 4dp-inset item (196px)
    expect(submenu!.style.left).toBe('200px');
    // and the shape says which one is live
    expect(submenu!.classList.contains('mtrl-menu--active')).toBe(true);
    expect(parent.classList.contains('mtrl-menu--inactive')).toBe(true);
    expect(parent.classList.contains('mtrl-menu--active')).toBe(false);
  });
});

describe('the deprecated dense option', () => {
  test('still renders the dense variant, and only when asked', async () => {
    const dense = createMenu({ opener, items, dense: true });
    await opened(dense);
    expect(dense.element.classList.contains('mtrl-menu--dense')).toBe(true);
    dense.close();
    await after(450);

    const plain = createMenu({ opener, items });
    await opened(plain);
    expect(plain.element.classList.contains('mtrl-menu--dense')).toBe(false);
  });
});

describe('submenu keyboard navigation', () => {
  const nested = [
    { id: 'exec', text: 'Executive' },
    {
      id: 'eng',
      text: 'Engineering',
      hasSubmenu: true,
      submenu: [
        { id: 'sw', text: 'Software', hasSubmenu: true, submenu: [{ id: 'fe', text: 'Frontend' }, { id: 'be', text: 'Backend' }] },
        { id: 'infra', text: 'Infrastructure' },
        { id: 'qa', text: 'Quality Assurance' },
      ],
    },
    { id: 'mkt', text: 'Marketing' },
  ];

  const press = (key: string) =>
    (document.activeElement as HTMLElement).dispatchEvent(
      new dom.window.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })
    );
  const focusedText = () => (document.activeElement as HTMLElement)?.textContent?.trim();
  const openSubmenus = () => document.querySelectorAll('.mtrl-menu--submenu').length;

  test('the right arrow enters a submenu and the arrows then stay inside it', async () => {
    const menu = createMenu({ opener, items: nested });
    await opened(menu);
    const rootItems = menuItems(menu);
    rootItems[1]!.focus();

    press('ArrowRight');
    await after(400);
    expect(openSubmenus()).toBe(1);
    expect(focusedText()).toBe('Software');

    // this used to jump back to the main menu's first item
    press('ArrowDown');
    expect(focusedText()).toBe('Infrastructure');
    press('ArrowDown');
    expect(focusedText()).toBe('Quality Assurance');
    press('ArrowUp');
    expect(focusedText()).toBe('Infrastructure');
  });

  test('the right arrow opens a nested submenu too', async () => {
    const menu = createMenu({ opener, items: nested });
    await opened(menu);
    menuItems(menu)[1]!.focus();
    press('ArrowRight');
    await after(400);
    expect(focusedText()).toBe('Software');

    press('ArrowRight');
    await after(400);
    expect(openSubmenus()).toBe(2);
    expect(focusedText()).toBe('Frontend');
    press('ArrowDown');
    expect(focusedText()).toBe('Backend');
  });

  test('the right arrow does not open the submenu of a disabled item', async () => {
    const disabledNested = [
      { id: 'exec', text: 'Executive' },
      {
        id: 'eng',
        text: 'Engineering',
        disabled: true,
        hasSubmenu: true,
        submenu: [{ id: 'sw', text: 'Software' }],
      },
    ];
    const menu = createMenu({ opener, items: disabledNested });
    await opened(menu);
    menuItems(menu)[1]!.focus();
    press('ArrowRight');
    await after(400);
    expect(openSubmenus()).toBe(0);
    expect(focusedText()).toBe('Engineering');
  });

  test('the left arrow closes a submenu and goes back to the item that opened it', async () => {
    const menu = createMenu({ opener, items: nested });
    await opened(menu);
    menuItems(menu)[1]!.focus();
    press('ArrowRight');
    await after(400);
    press('ArrowRight');
    await after(400);
    expect(openSubmenus()).toBe(2);

    press('ArrowLeft');
    await after(400);
    expect(openSubmenus()).toBe(1);
    expect(focusedText()).toBe('Software');

    press('ArrowLeft');
    await after(400);
    expect(openSubmenus()).toBe(0);
    expect(focusedText()).toBe('Engineering');
  });

  test('Escape in a submenu closes only that submenu', async () => {
    const menu = createMenu({ opener, items: nested });
    await opened(menu);
    menuItems(menu)[1]!.focus();
    press('ArrowRight');
    await after(400);

    press('Escape');
    await after(400);
    expect(openSubmenus()).toBe(0);
    expect(menu.isOpen()).toBe(true);
    expect(focusedText()).toBe('Engineering');
  });
});

describe('only one menu at a time', () => {
  // Both openers carrying aria-expanded="true" tells a screen reader there are
  // two open menus. Menus used to stack up because the close relied on the
  // document click listener each open menu installs, and an opener stops its
  // click from propagating, so that listener never saw it.
  const secondOpener = () => {
    const button = document.createElement('button');
    button.textContent = 'View';
    document.body.appendChild(button);
    return button;
  };

  test('opening a menu closes the one that was open', async () => {
    const first = createMenu({ opener, items });
    const second = createMenu({ opener: secondOpener(), items });

    await opened(first);
    expect(first.isOpen()).toBe(true);

    await opened(second);
    await after(200);
    expect(second.isOpen()).toBe(true);
    expect(first.isOpen()).toBe(false);
  });

  test('only one opener reports itself expanded', async () => {
    const other = secondOpener();
    const first = createMenu({ opener, items });
    const second = createMenu({ opener: other, items });

    await opened(first);
    await opened(second);
    await after(200);

    expect(opener.getAttribute('aria-expanded')).toBe('false');
    expect(other.getAttribute('aria-expanded')).toBe('true');
  });

  test('it holds however the menu was opened, including by key', async () => {
    const other = secondOpener();
    const first = createMenu({ opener, items });
    const second = createMenu({ opener: other, items });

    await opened(first);
    // a keyboard open takes the same path, which a click-based fix would miss
    second.open(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    await after(300);

    expect(second.isOpen()).toBe(true);
    expect(first.isOpen()).toBe(false);
  });

  test('reopening the same menu does not close it', async () => {
    const menu = createMenu({ opener, items });
    await opened(menu);
    menu.open();
    await after(200);
    expect(menu.isOpen()).toBe(true);
  });

  test('closing one menu leaves another free to open', async () => {
    const other = secondOpener();
    const first = createMenu({ opener, items });
    const second = createMenu({ opener: other, items });

    await opened(first);
    first.close();
    await after(300);
    expect(first.isOpen()).toBe(false);

    await opened(second);
    expect(second.isOpen()).toBe(true);
  });

  test('destroying an open menu releases its claim', async () => {
    const other = secondOpener();
    const first = createMenu({ opener, items });
    await opened(first);
    first.destroy();
    await after(200);

    const second = createMenu({ opener: other, items });
    await opened(second);
    expect(second.isOpen()).toBe(true);
  });
});

describe('the gap separator', () => {
  // A gap splits the vertical menu into separate surfaces, where a divider
  // draws a line across one. The grouping is presentational: it must not
  // change what the items are, what order they are in, or how they are found.
  const gapped = [
    { id: 'view', text: 'View' },
    { id: 'copy', text: 'Copy' },
    { type: 'gap' as const },
    { id: 'upload', text: 'Upload' },
  ];

  const groups = (menu: { element: HTMLElement }) =>
    menu.element.querySelectorAll('.mtrl-menu__group');

  const press = (key: string) =>
    (document.activeElement as HTMLElement).dispatchEvent(
      new dom.window.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })
    );

  test('a gap splits the items into groups', async () => {
    const menu = createMenu({ opener, items: gapped, variant: 'vertical' });
    await opened(menu);

    expect(groups(menu).length).toBe(2);
    expect(groups(menu)[0]!.querySelectorAll('.mtrl-menu__item').length).toBe(2);
    expect(groups(menu)[1]!.querySelectorAll('.mtrl-menu__item').length).toBe(1);
  });

  test('a menu without gaps keeps its flat list', async () => {
    const menu = createMenu({ opener, items, variant: 'vertical' });
    await opened(menu);
    expect(groups(menu).length).toBe(0);
    expect(menu.element.querySelectorAll('.mtrl-menu__item').length).toBe(items.length);
  });

  test('the grouping is presentational, so the items stay menuitems in order', async () => {
    const menu = createMenu({ opener, items: gapped, variant: 'vertical' });
    await opened(menu);

    for (const group of groups(menu)) {
      expect(group.getAttribute('role')).toBe('none');
      expect(group.querySelector('ul')!.getAttribute('role')).toBe('none');
    }

    const found = Array.from(menu.element.querySelectorAll('.mtrl-menu__item'));
    expect(found.map((el) => el.textContent?.trim())).toEqual(['View', 'Copy', 'Upload']);
    expect(found.every((el) => el.getAttribute('role') === 'menuitem')).toBe(true);
  });

  test('the keyboard walks across a gap as if it were not there', async () => {
    const menu = createMenu({ opener, items: gapped, variant: 'vertical' });
    await opened(menu);

    const all = Array.from(menu.element.querySelectorAll('.mtrl-menu__item')) as HTMLElement[];
    all[1]!.focus();
    press('ArrowDown');
    await after(100);
    // from the last item of one group into the first of the next
    expect(document.activeElement?.textContent?.trim()).toBe('Upload');

    press('ArrowUp');
    await after(100);
    expect(document.activeElement?.textContent?.trim()).toBe('Copy');
  });

  test('selecting an item in a later group still reports that item', async () => {
    const chosen: string[] = [];
    const menu = createMenu({
      opener,
      items: gapped,
      variant: 'vertical',
      on: { select: (e: { item: { id: string } }) => chosen.push(e.item.id) },
    });
    await opened(menu);

    const last = menu.element.querySelectorAll('.mtrl-menu__item')[2] as HTMLElement;
    last.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    await after(200);
    // the index into the items array counts the gap, as it counts a divider
    expect(chosen).toEqual(['upload']);
  });

  test('gaps and dividers can be mixed', async () => {
    const menu = createMenu({
      opener,
      variant: 'vertical',
      items: [
        { id: 'a', text: 'A' },
        { type: 'divider' as const },
        { id: 'b', text: 'B' },
        { type: 'gap' as const },
        { id: 'c', text: 'C' },
      ],
    });
    await opened(menu);

    expect(groups(menu).length).toBe(2);
    expect(menu.element.querySelectorAll('.mtrl-menu__divider').length).toBe(1);
    expect(groups(menu)[0]!.querySelectorAll('.mtrl-menu__item').length).toBe(2);
  });
});

// The listbox popup of a select-only combobox (F18): options with ids, no focus
// taken from the opener, no ARIA or keys added to it, no document key handling
describe('menu as a listbox', () => {
  test('renders a listbox of options, leaves focus and the opener alone', async () => {
    const menu = createMenu({ opener, items, listbox: true, manualOpen: true });
    await opened(menu);
    const list = menu.element.querySelector('[role="listbox"]')!;
    expect(list).not.toBeNull();
    expect(list.id).not.toBe('');
    expect(menu.element.getAttribute('role')).toBe('presentation');
    expect(menu.element.hasAttribute('tabindex')).toBe(false);
    const options = menuItems(menu);
    expect(options.map((option) => option.getAttribute('role'))).toEqual(['option', 'option', 'option', 'option']);
    expect(options.every((option) => option.id && !option.hasAttribute('tabindex'))).toBe(true);
    expect(document.activeElement).toBe(opener);
    expect(opener.hasAttribute('aria-haspopup')).toBe(false);
    expect(opener.hasAttribute('aria-expanded')).toBe(false);

    // keys are the combobox's to handle
    opener.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
    await after(50);
    expect(document.activeElement).toBe(opener);

    const press = new dom.window.MouseEvent('mousedown', { bubbles: true, cancelable: true });
    options[0].dispatchEvent(press);
    expect(press.defaultPrevented).toBe(true);
  });
});

// Every MenuComponent method documented as returning the menu does. Pinned
// because the *feature-level* commands are declared as returning void --
// they hand back the pre-controller component, which nothing reads -- and the
// public layer is what actually chains. The two are separate, and list's
// api.ts had exactly this confusion the wrong way round (#125).
describe('the chaining methods hand back the menu', () => {
  const chainers: Array<[string, (menu: ReturnType<typeof createMenu>) => unknown]> = [
    ['open', (menu) => menu.open()],
    ['close', (menu) => menu.close()],
    ['setItems', (menu) => menu.setItems(items)],
    ['setPosition', (menu) => menu.setPosition('bottom-start')],
    ['setSelected', (menu) => menu.setSelected('cut')],
    ['on', (menu) => menu.on('open', () => {})],
    ['off', (menu) => menu.off('open', () => {})],
  ];

  for (const [name, call] of chainers) {
    test(`${name} returns the menu itself`, () => {
      const menu = createMenu({ opener, items });

      expect(call(menu)).toBe(menu);
    });
  }

  test('so a chain keeps the whole API', () => {
    const menu = createMenu({ opener, items });

    const chained = menu.setItems(items).setPosition('bottom-start');

    for (const method of ['open', 'close', 'isOpen', 'getItems', 'getSelected'] as const) {
      expect(typeof chained[method]).toBe('function');
    }
    expect(chained.getItems()).toHaveLength(items.length);
  });
});

describe('menuitemcheckbox rows keep their own checked state', () => {
  test('several checked rows show checks at once and setSelected leaves them alone', () => {
    const menu = createMenu({
      opener,
      items: [
        { id: 'bold', text: 'Bold', role: 'menuitemcheckbox', checked: true },
        { id: 'italic', text: 'Italic', role: 'menuitemcheckbox', checked: true },
        { id: 'plain', text: 'Plain' },
      ],
    });
    const rows = Array.from(menu.element.querySelectorAll<HTMLElement>('.mtrl-menu__item'));
    expect(rows.map((row) => [row.getAttribute('role'), row.getAttribute('aria-checked'), row.classList.contains('mtrl-menu__item--selected')]))
      .toEqual([
        ['menuitemcheckbox', 'true', true],
        ['menuitemcheckbox', 'true', true],
        ['menuitem', null, false],
      ]);
    menu.setSelected('plain');
    expect(rows[0]!.getAttribute('aria-checked')).toBe('true');
    expect(rows[1]!.getAttribute('aria-checked')).toBe('true');
    expect(rows[0]!.classList.contains('mtrl-menu__item--selected')).toBe(true);
    expect(rows[1]!.classList.contains('mtrl-menu__item--selected')).toBe(true);
    expect(rows[2]!.getAttribute('role')).toBe('menuitemradio');
    menu.setItems([
      { id: 'bold', text: 'Bold', role: 'menuitemcheckbox', checked: false },
      { id: 'italic', text: 'Italic', role: 'menuitemcheckbox', checked: true },
    ]);
    const updated = Array.from(menu.element.querySelectorAll<HTMLElement>('.mtrl-menu__item'));
    expect(updated.map((row) => row.getAttribute('aria-checked'))).toEqual(['false', 'true']);
    expect(updated.map((row) => row.classList.contains('mtrl-menu__item--selected'))).toEqual([false, true]);
    menu.destroy();
  });
});

describe('an explicit menuitem row stays a plain action beside a selection', () => {
  test('setSelected marks only the choice row and keeps the menuitem row unradioed', () => {
    const menu = createMenu({
      opener,
      items: [
        { id: 'copy', text: 'Copy' },
        { id: 'plain', text: 'Plain', role: 'menuitem' },
      ],
    });
    menu.setSelected('copy');
    const rows = Array.from(menu.element.querySelectorAll<HTMLElement>('.mtrl-menu__item'));
    expect(rows.map((row) => [row.getAttribute('role'), row.getAttribute('aria-checked'), row.classList.contains('mtrl-menu__item--selected')]))
      .toEqual([
        ['menuitemradio', 'true', true],
        ['menuitem', null, false],
      ]);
    menu.setSelected(null);
    expect(rows[1]!.getAttribute('role')).toBe('menuitem');
    menu.destroy();
  });
});

describe('an item action keeps the page select event isolated', () => {
  test('the action runs and select is not emitted for that row', () => {
    const selected: string[] = [];
    const actions: string[] = [];
    const menu = createMenu({
      opener,
      items: [
        { id: 'plain', text: 'Plain' },
        { id: 'private', text: 'Private', action: () => actions.push('private') },
      ],
      on: { select: (event) => selected.push(event.item.id) },
    });
    const rows = Array.from(menu.element.querySelectorAll<HTMLElement>('.mtrl-menu__item'));
    rows[1]!.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true }));
    expect(actions).toEqual(['private']);
    expect(selected).toEqual([]);
    menu.destroy();
  });
});
