import { afterEach, beforeEach, expect, test } from 'bun:test';
import { JSDOM } from 'jsdom';
import { installGlobals } from '../dom-globals';
import { clearGlobalDefaults, setComponentDefaults } from '../../src/core/config/global';
import createDialog from '../../src/components/dialog';
import createSideSheet from '../../src/components/side-sheet';
import createSnackbar from '../../src/components/snackbar';
import createSplitButton from '../../src/components/split-button';
import createTabs from '../../src/components/tabs';

// Internal buttons keep the public button and icon-button defaults: the
// dialog, side sheet and snackbar close buttons follow a global icon-button
// tooltip default, and the snackbar action, split-button halves and tab
// buttons follow global button progress and loading defaults.

type Mounted = { element: HTMLElement; destroy?: () => void };

let dom: JSDOM;
let restoreGlobals: (() => void) | undefined;
let mounted: Mounted[] = [];
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

beforeEach(() => {
  dom = new JSDOM('<!doctype html><body></body>', { url: 'http://localhost/', pretendToBeVisual: true });
  // JSDOM has no 2D canvas; progress creation treats a null context as an
  // unmeasured canvas and still mounts its element.
  dom.window.HTMLCanvasElement.prototype.getContext = () => null;
  restoreGlobals = installGlobals({
    window: dom.window,
    document: dom.window.document,
    HTMLElement: dom.window.HTMLElement,
    HTMLInputElement: dom.window.HTMLInputElement,
    HTMLButtonElement: dom.window.HTMLButtonElement,
    Element: dom.window.Element,
    Node: dom.window.Node,
    Event: dom.window.Event,
    MouseEvent: dom.window.MouseEvent,
    KeyboardEvent: dom.window.KeyboardEvent,
    FocusEvent: dom.window.FocusEvent,
    CustomEvent: dom.window.CustomEvent,
    MutationObserver: dom.window.MutationObserver,
    customElements: dom.window.customElements,
    getComputedStyle: dom.window.getComputedStyle.bind(dom.window),
    requestAnimationFrame: (callback: FrameRequestCallback) =>
      setTimeout(() => callback(Date.now()), 0) as unknown as number,
    cancelAnimationFrame: (id: number) => clearTimeout(id),
    ResizeObserver: class {
      observe() {}
      disconnect() {}
      unobserve() {}
    },
    matchMedia: () => ({
      matches: false,
      addEventListener() {},
      removeEventListener() {},
    }),
  }, () => dom.window.close());
  mounted = [];
});

afterEach(() => {
  try {
    clearGlobalDefaults();
    for (const component of mounted) component.destroy?.();
    document.body.replaceChildren();
  } finally {
    restoreGlobals?.();
    restoreGlobals = undefined;
  }
});

const track = <T extends Mounted>(component: T): T => {
  mounted.push(component);
  return component;
};

const waitFor = async (check: () => boolean, timeout = 1000): Promise<boolean> => {
  const deadline = Date.now() + timeout;
  while (!check() && Date.now() < deadline) await sleep(20);
  return check();
};

// IconButton does not augment ComponentConfigMap, but its factory still
// reads the global defaults registry under its name.
const setDefaults = (name: string, config: Record<string, unknown>): void => {
  (setComponentDefaults as unknown as (component: string, config: Record<string, unknown>) => void)(name, config);
};

const iconButtonCases = [
  ['dialog close button', () => createDialog({ title: 'Title', closeButton: true }), '.mtrl-dialog__header-close'],
  ['side-sheet close button', () => createSideSheet({ title: 'Title', closeButton: true }), '.mtrl-side-sheet__close'],
  ['snackbar close button', () => createSnackbar({ message: 'Saved', dismissible: true }), '.mtrl-snackbar__close'],
] as const;

for (const [name, create, selector] of iconButtonCases) {
  test(`${name} follows the global icon-button tooltip default`, async () => {
    setDefaults('icon-button', { tooltip: true });
    const component = track(create());
    document.body.append(component.element);
    const button = component.element.querySelector<HTMLButtonElement>(selector);
    expect(button).not.toBeNull();
    button!.dispatchEvent(new MouseEvent('mouseenter'));
    expect(await waitFor(() => document.querySelector('.mtrl-tooltip') !== null)).toBe(true);
  });
}

const buttonCases = [
  ['snackbar action', () => createSnackbar({ message: 'Saved', action: 'Retry', dismissible: true }), '.mtrl-snackbar__action'],
  ['split-button leading button', () => createSplitButton({ text: 'Save' }), '.mtrl-split-button__leading'],
  ['split-button trailing button', () => createSplitButton({ text: 'Save' }), '.mtrl-split-button__trailing'],
  ['tab button', () => createTabs({ tabs: [{ text: 'One' }] }), '.mtrl-tab'],
] as const;

for (const [name, create, selector] of buttonCases) {
  test(`${name} follows the global button loading default`, () => {
    setComponentDefaults('button', { loading: true });
    const component = track(create());
    document.body.append(component.element);
    const button = component.element.querySelector<HTMLButtonElement>(selector);
    expect(button).not.toBeNull();
    expect(button!.getAttribute('aria-busy')).toBe('true');
    expect(button!.disabled).toBe(true);
  });
}

test('snackbar action follows the global button progress default', async () => {
  setComponentDefaults('button', { progress: { variant: 'linear' }, showProgress: true });
  const component = track(createSnackbar({ message: 'Saved', action: 'Retry' }));
  document.body.append(component.element);
  const button = component.element.querySelector<HTMLButtonElement>('.mtrl-snackbar__action');
  expect(button).not.toBeNull();
  expect(await waitFor(() =>
    button!.classList.contains('mtrl-button--progress') ||
    button!.querySelector('.mtrl-button__progress') !== null,
  )).toBe(true);
});
