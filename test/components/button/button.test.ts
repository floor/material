// test/components/button/button.test.ts
//
// The real button in a JSDOM document: what it renders, how variant, size,
// shape, text, icon, value and type reach the DOM, how disabled and toggle
// state behave, and what the loading state does.
//
// This replaces test/components/button.test.ts, which asserted against a mock
// defined in its own file and covered eight behaviours. Porting it found no
// defect in what the button does, but two gaps recorded as findings: a button
// in its loading state never set aria-busy (N14, now asserted below), and the
// stylesheet's --icon-only rules were unreachable because nothing added that
// class (N15, now asserted below: the rules are gone, and createButton does
// not invent an --icon-only modifier).
//
// Deliberately not asserted, because each is open and a test would bless it:
// an icon-only button gets no accessible name unless ariaLabel is given (F10);
// a custom class gains the library prefix (F11); and an unrecognised variant,
// size or shape is passed straight into a class name.
import { describe, test, expect, beforeEach, mock, spyOn } from 'bun:test';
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
// JSDOM has no canvas. The loading indicator draws on one; nothing here
// asserts what it draws, so any call on the context is a no-op.
dom.window.HTMLCanvasElement.prototype.getContext = function () {
  return new Proxy({}, { get: () => () => {} }) as unknown as CanvasRenderingContext2D;
} as any;

import createButton from '../../../src/components/button';
import { BUTTON_VARIANTS, BUTTON_SIZES } from '../../../src/components/button/constants';
import { createComponentConfig } from '../../../src/core/config/component';
import { getComponentDefaults, setComponentDefaults } from '../../../src/core/config/global';
import { createBaseConfig, defaultConfig } from '../../../src/components/button/config';

const ICON = '<svg viewBox="0 0 24 24"><path d="M0 0h24v24H0z"/></svg>';

beforeEach(() => { document.body.innerHTML = ''; });

const mount = (config: Parameters<typeof createButton>[0] = {}) => {
  const button = createButton(config);
  document.body.append(button.element);
  return button;
};

const has = (button: { element: HTMLElement }, modifier: string) =>
  button.element.classList.contains(`mtrl-button--${modifier}`);

// What a forwarded event hands a listener. Nothing asserted this, which is
// how four call sites in the repository came to read the payload as though it
// were the DOM event -- see the button-group, split-button and
// dialog suites. The typed event map makes that a compile error now; this
// pins the runtime shape the map describes.
describe('what a forwarded event hands a listener', () => {
  test('click receives a payload, not the event', () => {
    const button = mount({ text: 'Save' });
    let payload: any;
    button.on('click', (p) => { payload = p; });

    button.element.click();

    expect(payload).toBeDefined();
    expect(payload instanceof Event).toBe(false);
    expect(Object.keys(payload).sort()).toEqual(['element', 'event', 'originalEvent']);
  });

  test('and originalEvent on it is the real DOM event', () => {
    const button = mount({ text: 'Save' });
    let payload: any;
    button.on('click', (p) => { payload = p; });

    button.element.click();

    expect(payload.originalEvent instanceof Event).toBe(true);
    expect(payload.originalEvent.type).toBe('click');
    expect(payload.element).toBe(button.element);
  });

  test('focus and blur carry the same shape', () => {
    const button = mount({ text: 'Save' });
    const seen: string[] = [];
    button.on('focus', ({ originalEvent }) => seen.push(originalEvent.type));
    button.on('blur', ({ originalEvent }) => seen.push(originalEvent.type));

    button.element.dispatchEvent(new dom.window.FocusEvent('focus'));
    button.element.dispatchEvent(new dom.window.FocusEvent('blur'));

    expect(seen).toEqual(['focus', 'blur']);
  });

  test('a disabled button forwards no click', () => {
    const button = mount({ text: 'Save', disabled: true });
    let called = false;
    button.on('click', () => { called = true; });

    button.element.click();

    expect(called).toBe(false);
  });
});

describe('button', () => {
  test('is a type="button" element with its text, filled, small and round by default', () => {
    const button = mount({ text: 'Save' });
    expect(button.element.tagName).toBe('BUTTON');
    expect(button.element.getAttribute('type')).toBe('button');
    expect(button.element.querySelector('.mtrl-button__text')?.textContent).toBe('Save');
    expect([button.getVariant(), button.getSize(), button.getShape()]).toEqual(['filled', 's', 'round']);
    expect(has(button, 'filled') && has(button, 's') && has(button, 'round')).toBe(true);
  });

  test('every M3 variant and size maps to its modifier class', () => {
    for (const variant of Object.values(BUTTON_VARIANTS)) {
      expect(has(mount({ text: 'x', variant }), variant)).toBe(true);
    }
    for (const size of Object.values(BUTTON_SIZES)) {
      expect(has(mount({ text: 'x', size }), size)).toBe(true);
    }
    expect(has(mount({ text: 'x', shape: 'square' }), 'square')).toBe(true);
  });

  test('setVariant, setSize and setShape replace the previous modifier', () => {
    const button = mount({ text: 'x' });
    button.setVariant('outlined');
    button.setSize('l');
    button.setShape('square');
    expect([button.getVariant(), button.getSize(), button.getShape()]).toEqual(['outlined', 'l', 'square']);
    expect(has(button, 'outlined') && has(button, 'l') && has(button, 'square')).toBe(true);
    expect(has(button, 'filled') || has(button, 's') || has(button, 'round')).toBe(false);
  });

  test('setText replaces the label', () => {
    const button = mount({ text: 'Save' });
    button.setText('Saved');
    expect(button.getText()).toBe('Saved');
    expect(button.element.textContent).toBe('Saved');
  });

  test('modifier getters keep defaults and first-match precedence with a custom prefix', () => {
    const button = mount({ text: 'Save', prefix: 'sample' });
    const root = button.getClass('button');
    button.element.className = 'unrelated';
    expect([button.getVariant(), button.getSize(), button.getShape()]).toEqual(['filled', 's', 'round']);
    for (const value of ['text', 'filled', 'xl', 'xs', 'square', 'round']) {
      button.element.classList.add(`${root}--${value}`);
    }
    expect([button.getVariant(), button.getSize(), button.getShape()]).toEqual(['filled', 'xs', 'round']);
    expect(button.setVariant('tonal').setSize('l').setShape('square')).toBe(button);
    expect([...button.element.classList]).toEqual(['unrelated', `${root}--tonal`, `${root}--l`, `${root}--square`]);
    button.destroy();
  });

  test('adding, removing and re-adding an icon preserves the other child nodes', () => {
    for (const text of ['', 'Save']) for (const ripple of [false, true]) {
      const button = mount({ text, ripple });
      const children = [...button.element.childNodes];
      expect(button.hasIcon()).toBe(false);
      for (let cycle = 0; cycle < 2; cycle++) {
        expect(button.setIcon(ICON)).toBe(button);
        expect(button.hasIcon()).toBe(true);
        expect(button.element.firstChild).toBe(button.icon.getElement());
        expect([...button.element.childNodes].slice(1)).toEqual(children);
        button.setIcon('');
        expect(button.hasIcon()).toBe(false);
        expect([...button.element.childNodes]).toEqual(children);
      }
      button.destroy();
    }
  });

  // The icon manager owns the icon element; the button used to remove it and
  // build its own on the way back, so two owners disagreed about the icon.
  describe('one owner for the icon, through button.setIcon and button.icon.setIcon', () => {
    const OTHER = '<svg id="other" viewBox="0 0 24 24"></svg>';
    // iconPosition is the icon feature's option. The button's config type does
    // not declare it, and passes it through.
    type Config = NonNullable<Parameters<typeof createButton>[0]>;
    const placed = (config: Config, iconPosition: 'start' | 'end'): Config =>
      ({ ...config, iconPosition }) as Config;
    const iconClasses = (button: ReturnType<typeof mount>): string[] =>
      [...(button.icon.getElement()?.classList ?? [])].sort();
    const entries = {
      'button.setIcon': (button: ReturnType<typeof mount>, html: string) => { button.setIcon(html); },
      'button.icon.setIcon': (button: ReturnType<typeof mount>, html: string) => { button.icon.setIcon(html); },
    };

    for (const [entry, set] of Object.entries(entries)) {
      test(`${entry}: a re-added icon keeps its base, size and position classes`, () => {
        const button = mount(placed({ text: 'Save', icon: ICON, iconSize: 'lg' }, 'end'));
        const created = iconClasses(button);
        expect(created).toEqual(['mtrl-button__icon', 'mtrl-button__icon--end', 'mtrl-icon', 'mtrl-icon--lg']);

        set(button, '');
        expect(button.hasIcon()).toBe(false);
        expect(button.getIcon()).toBe('');
        expect(button.icon.getIcon()).toBe('');
        expect(button.icon.getElement()).toBeNull();
        expect(button.element.querySelector('.mtrl-button__icon')).toBeNull();
        expect(has(button, 'icon')).toBe(false);

        set(button, OTHER);
        expect(iconClasses(button)).toEqual(created);
        expect(button.getIcon()).toContain('id="other"');
        expect(button.icon.getIcon()).toContain('id="other"');
        expect(button.icon.getElement()?.parentNode).toBe(button.element);
        expect(button.element.querySelectorAll('.mtrl-button__icon').length).toBe(1);
        expect(has(button, 'icon')).toBe(true);
        button.destroy();
      });

      test(`${entry}: an end icon comes back after the text, a start icon before it`, () => {
        for (const iconPosition of ['start', 'end'] as const) {
          const button = mount(placed({ text: 'Save', icon: ICON }, iconPosition));
          const text = button.element.querySelector('.mtrl-button__text')!;
          const follows = (): boolean =>
            !!(text.compareDocumentPosition(button.icon.getElement()!) & dom.window.Node.DOCUMENT_POSITION_FOLLOWING);
          expect(follows()).toBe(iconPosition === 'end');

          set(button, '');
          set(button, OTHER);
          expect(follows()).toBe(iconPosition === 'end');
          button.destroy();
        }
      });

      test(`${entry}: the getter follows a replacement on a button created without an icon`, () => {
        const button = mount({ text: 'Save' });
        set(button, ICON);
        set(button, OTHER);
        expect(button.getIcon()).toContain('id="other"');
        expect(button.icon.getIcon()).toContain('id="other"');
        expect(button.element.querySelectorAll('.mtrl-button__icon').length).toBe(1);
        button.destroy();
      });

      test(`${entry}: add, replace, remove and re-add leave the text and the ripple nodes alone`, () => {
        const button = mount({ text: 'Save', ripple: true });
        const others = [...button.element.childNodes];
        const rest = (): ChildNode[] => [...button.element.childNodes].filter((node) => node !== button.icon.getElement());
        for (const html of [ICON, OTHER, '', ICON, '']) {
          set(button, html);
          expect(rest()).toEqual(others);
          expect(button.hasIcon()).toBe(html !== '');
        }
        expect([...button.element.childNodes]).toEqual(others);
        button.destroy();
      });
    }

    test('the two entry points act on the same element', () => {
      const button = mount({ text: 'Save', icon: ICON });
      button.setIcon('');
      button.icon.setIcon(OTHER);
      expect(button.hasIcon()).toBe(true);
      expect(button.getIcon()).toContain('id="other"');
      expect(button.icon.getElement()?.isConnected).toBe(true);

      button.icon.setIcon('');
      expect(button.hasIcon()).toBe(false);
      button.setIcon(ICON);
      expect(button.icon.getElement()?.isConnected).toBe(true);
      expect(button.element.querySelectorAll('.mtrl-button__icon').length).toBe(1);
      button.destroy();
    });
  });

  test('an icon with text is marked for icon layout, and setIcon replaces it', () => {
    const button = mount({ text: 'Add', icon: ICON });
    expect(button.hasIcon()).toBe(true);
    expect(has(button, 'icon')).toBe(true);
    button.setIcon('<svg id="replacement"></svg>');
    expect(button.getIcon()).toContain('id="replacement"');
    expect(has(mount({ text: 'Plain' }), 'icon')).toBe(false);
  });

  test('ariaLabel from config and from setAriaLabel names the button', () => {
    const button = mount({ icon: ICON, ariaLabel: 'Close' });
    expect(button.element.getAttribute('aria-label')).toBe('Close');
    button.setAriaLabel('Dismiss');
    expect(button.element.getAttribute('aria-label')).toBe('Dismiss');
  });

  // N15: --icon-only was styled but never applied. An icon-only action is an
  // icon button; createButton does not grow that modifier to match the CSS.
  test('an icon without text is not an icon-only button', () => {
    expect(has(mount({ icon: ICON, ariaLabel: 'Close' }), 'icon-only')).toBe(false);
    expect(has(mount({ text: 'Add', icon: ICON }), 'icon-only')).toBe(false);
  });

  test('type and value reach the element', () => {
    expect(mount({ text: 'Send', type: 'submit' }).element.getAttribute('type')).toBe('submit');
    const button = mount({ text: 'x', value: 'draft' });
    expect(button.getValue()).toBe('draft');
    button.setValue('final');
    expect(button.element.getAttribute('value')).toBe('final');
    expect(button.getValue()).toBe('final');
  });

  test('disabled from config, enable and disable, and a disabled button emits no click', () => {
    const button = mount({ text: 'x', disabled: true });
    expect(button.element.disabled).toBe(true);
    expect(has(button, 'disabled')).toBe(true);

    const clicks = mock(() => {});
    button.on('click', clicks);
    button.element.click();
    expect(clicks).not.toHaveBeenCalled();

    button.enable();
    expect(button.element.disabled).toBe(false);
    expect(has(button, 'disabled')).toBe(false);
    button.element.click();
    expect(clicks).toHaveBeenCalledTimes(1);
  });

  test('a toggle button reports its state through aria-pressed and flips on click', () => {
    const button = mount({ text: 'Bold', toggle: true });
    expect(button.element.getAttribute('aria-pressed')).toBe('false');
    button.element.click();
    expect(button.element.getAttribute('aria-pressed')).toBe('true');
    expect(has(button, 'selected')).toBe(true);
    button.setSelected(false);
    expect(button.element.getAttribute('aria-pressed')).toBe('false');
    expect(has(button, 'selected')).toBe(false);
    expect(mount({ text: 'x', toggle: true, selected: true }).element.getAttribute('aria-pressed')).toBe('true');
  });

  test('a plain button is not a toggle: no aria-pressed, and setSelected does not add one', () => {
    const button = mount({ text: 'x' });
    button.setSelected(true);
    expect(button.element.hasAttribute('aria-pressed')).toBe(false);
  });

  test('setLoading disables the button and swaps its label, and undoing it restores both', async () => {
    const button = mount({ text: 'Save', progress: true });
    const pending = button.setLoading(true, 'Saving');
    expect(button.element.disabled).toBe(true);
    expect(button.element.getAttribute('aria-busy')).toBe('true');
    await pending;
    expect(button.element.disabled).toBe(true);
    expect(has(button, 'progress')).toBe(true);
    expect(button.getText()).toBe('Saving');

    const cleared = button.setLoading(false);
    expect(button.element.hasAttribute('aria-busy')).toBe(false);
    await cleared;
    expect(button.element.disabled).toBe(false);
    expect(button.getText()).toBe('Save');
  });

  // N14: loading only disabled the button, which says nothing about why
  test('a loading button is busy, and stops being busy when loading ends', async () => {
    const button = mount({ text: 'Save', progress: true });
    expect(button.element.hasAttribute('aria-busy')).toBe(false);
    await button.setLoading(true);
    expect(button.element.getAttribute('aria-busy')).toBe('true');
    await button.setLoading(false);
    expect(button.element.hasAttribute('aria-busy')).toBe(false);
  });

  test('initial loading is busy and disabled before the indicator arrives', async () => {
    for (const progress of [undefined,true,{ variant: 'circular' as const, size: 18 }]) {
      const button = mount({ text: 'Save', loading: true, progress });
      expect(button.element.getAttribute('aria-busy')).toBe('true');
      expect(button.element.disabled).toBe(true);
      expect(button.element.querySelector('.mtrl-button__progress')).toBeNull();
      let clicks = 0;
      button.on('click',()=>clicks++);
      button.element.click();
      expect(clicks).toBe(0);
      await button.showProgress();
      expect(has(button,'progress')).toBe(true);
      await button.setLoading(false);
      expect(button.element.hasAttribute('aria-busy')).toBe(false);
      expect(button.element.disabled).toBe(false);
      expect(has(button,'progress')).toBe(false);
      expect(button.getText()).toBe('Save');
      button.destroy();
    }
  });

  test('clearing initial loading leaves subsequently prepared progress hidden', async () => {
    const button = mount({ text: 'Save', loading: true });
    await button.setLoading(false);
    await button.setProgress(25);
    await Promise.resolve();
    expect(button.element.hasAttribute('aria-busy')).toBe(false);
    expect(button.element.disabled).toBe(false);
    expect(has(button,'progress')).toBe(false);
    expect(button.getText()).toBe('Save');
    button.destroy();
  });

  test('clearing initial loading preserves authored disabled state', async () => {
    const button = mount({ text: 'Save', loading: true, disabled: true });
    await button.setLoading!(false);
    expect(button.isDisabled()).toBe(true);
    expect(button.element.disabled).toBe(true);
    expect(button.element.hasAttribute('aria-busy')).toBe(false);
    expect(button.getText()).toBe('Save');
    button.enable();
    await button.setLoading!(true, 'Saving');
    await button.setLoading!(false);
    expect(button.isDisabled()).toBe(false);
    button.destroy();
  });

  test('the first explicit loading call starts an initial busy shell and restores its label', async () => {
    for (const disabled of [false, true]) for (const prepared of [false, true]) {
      const button = mount({ text: 'Save', loading: true, disabled });
      if (prepared) await button.setProgress!(25);
      await button.setLoading!(true, 'Saving');
      expect(button.getText()).toBe('Saving');
      expect(has(button, 'progress')).toBe(true);
      expect(button.element.querySelector<HTMLElement>('.mtrl-button__progress')!.style.display).toBe('');
      await button.setLoading!(false);
      expect(button.getText()).toBe('Save');
      expect(button.isDisabled()).toBe(disabled);
      expect(has(button, 'progress')).toBe(false);
      await button.setLoading!(true, 'Again');
      await button.setLoading!(false);
      expect(button.getText()).toBe('Save');
      expect(button.isDisabled()).toBe(disabled);
      button.destroy();
    }
  });

  test('loading restores a disabled state set through the API before entry', async () => {
    const button = mount({ text: 'Save', progress: true });
    button.disable();
    await button.setLoading!(true, 'Saving');
    await button.setLoading!(false);
    expect(button.isDisabled()).toBe(true);
    expect(button.element.disabled).toBe(true);
    expect(button.getText()).toBe('Save');
    button.destroy();
  });

  test('flat and wavy button indicators draw at the existing 20px slot size', async () => {
    for (const shape of ['flat', 'wavy'] as const) {
      const button = mount({ text: 'Save', progress: { shape } });
      expect(button.element.querySelector('canvas')).toBeNull();
      await button.setLoading(true);
      const canvas = button.element.querySelector('.mtrl-button__progress canvas') as HTMLCanvasElement;
      expect([canvas.style.width, canvas.style.height]).toEqual(['20px', '20px']);
      expect(canvas.style.maxWidth).toBe('none');
      button.destroy();
    }
  });

  test('custom progress values and event handlers survive lazy initialization', async () => {
    let changes = 0;
    const progress = { size: 18, value: 30, indeterminate: false, on: { change: () => changes++ } };
    const button = mount({ text: 'Save', progress });
    await button.showProgress();
    const indicator = button.element.querySelector('[role="progressbar"]')!;
    expect(indicator.getAttribute('aria-valuenow')).toBe('30');
    await button.setProgress(60);
    expect(indicator.getAttribute('aria-valuenow')).toBe('60');
    expect(changes).toBe(1);
    button.destroy();
  });

  test('progress options are copied when the button is created', async () => {
    const progress = { size: 18, value: 10, indeterminate: false };
    const button = mount({ text: 'Save', progress });
    progress.value = 90;
    await button.showProgress();
    const indicator = button.element.querySelector('[role="progressbar"]')!;
    expect(indicator.getAttribute('aria-valuenow')).toBe('10');
    button.destroy();
  });

  test('omitting loading or setting it false leaves the default button unchanged', () => {
    const plain = mount({ text: 'Save' });
    const explicit = mount({ text: 'Save', loading: false });
    expect(explicit.element.outerHTML).toBe(plain.element.outerHTML);
    expect(plain.setLoading).toBeUndefined();
    expect(explicit.setLoading).toBeUndefined();
    expect(explicit.element.disabled).toBe(false);
    expect(explicit.element.hasAttribute('aria-busy')).toBe(false);
  });

  test('destroy removes the element', () => {
    const button = mount({ text: 'x' });
    button.destroy();
    expect(document.body.contains(button.element)).toBe(false);
  });
});

// Two cases a review reproduced in both engines against the button before
// its icon went through the icon manager: each worked there.
describe('button.setIcon where the page changed the button first', () => {
  const NEXT = '<svg id="next" viewBox="0 0 24 24"></svg>';
  const icons = (button: { element: HTMLElement }) => button.element.querySelectorAll('.mtrl-button__icon');

  test('an icon element the page removed is restored by setIcon', () => {
    const button = mount({ text: 'Save', icon: ICON });
    button.icon.getElement()!.remove();
    expect(icons(button).length).toBe(0);

    button.setIcon(NEXT);
    expect(icons(button).length).toBe(1);
    expect(icons(button)[0]!.querySelector('#next')).not.toBeNull();
    expect(button.icon.getElement()?.parentNode).toBe(button.element);
    expect(button.hasIcon()).toBe(true);
    expect(button.element.classList.contains('mtrl-button--icon')).toBe(true);
  });

  test('the same through button.icon.setIcon', () => {
    const button = mount({ text: 'Save', icon: ICON });
    button.icon.getElement()!.remove();
    button.icon.setIcon(NEXT);
    expect(icons(button).length).toBe(1);
    expect(button.hasIcon()).toBe(true);
  });

  test('a text node holding a nested label and a sibling: setIcon adds the icon first, and nothing throws', () => {
    const text = document.createElement('span');
    text.innerHTML = '<span class="mtrl-button__label">Label</span><em>more</em>';
    const button = mount({ text });
    expect(() => button.setIcon(ICON)).not.toThrow();
    expect(icons(button).length).toBe(1);
    expect(button.element.firstElementChild).toBe(icons(button)[0]!);
    expect(button.element.classList.contains('mtrl-button--icon')).toBe(true);
    expect(button.element.contains(text)).toBe(true);
  });
});

// Browser companion using the local packaged build: test/pages/components/button/api.html.
describe('slim button API contract', () => {
  const keys = [
    'element', 'text', 'icon', 'disabled', 'lifecycle', 'getClass', 'progress',
    'on', 'off', 'addClass', 'getValue', 'setValue', 'enable', 'isDisabled',
    'disable', 'setText', 'getText', 'hasIcon', 'setIcon', 'getIcon',
    'setVariant', 'getVariant', 'getSize', 'setSize', 'getShape', 'setShape',
    'setActive', 'setSelected', 'isSelected', 'setAriaLabel', 'destroy',
  ];
  const progressKeys = [
    'showProgress', 'showProgressSync', 'hideProgress', 'hideProgressSync',
    'setProgress', 'setProgressSync', 'setIndeterminate', 'setIndeterminateSync',
    'setLoading', 'setLoadingSync',
  ];

  for (const progress of [false, true]) {
    test(`keeps the public shape and fluent identity (progress=${progress})`, async () => {
      const button = mount({ text: 'Start', progress });
      const expected = progress ? [...keys, ...progressKeys] : keys;
      expect(Object.getPrototypeOf(button)).toBe(Object.prototype);
      expect(Object.keys(button)).toEqual(expected);
      expect(Reflect.ownKeys(button)).toEqual(expected);
      expect(Object.keys({ ...button })).toEqual(expected);
      expect(Object.assign({}, button)).toEqual({ ...button });
      for (const key of expected) {
        const descriptor = Object.getOwnPropertyDescriptor(button, key)!;
        expect(descriptor.enumerable).toBe(true);
        expect(descriptor.configurable).toBe(true);
        expect(descriptor.writable).toBe(true);
        expect(descriptor.get).toBeUndefined();
        expect(descriptor.set).toBeUndefined();
        if (key === 'progress') expect(descriptor.value).toBeUndefined();
      }
      const text = button.text;
      const icon = button.icon;
      expect(Reflect.ownKeys(text)).toEqual(['setText', 'getText', 'getElement']);
      expect(Reflect.ownKeys(icon)).toEqual(['setIcon', 'getIcon', 'getElement']);
      expect(Reflect.ownKeys(button.disabled)).toEqual(['enable', 'disable', 'isDisabled']);
      expect(Reflect.ownKeys(button.lifecycle)).toEqual(['destroy']);
      const setText = button.setText;
      const setNestedText = text.setText;
      const setNestedIcon = icon.setIcon;
      expect(setText.call({}, 'Updated')).toBe(button);
      expect(setNestedText('Again')).toBe(text);
      expect(setNestedIcon(ICON)).toBe(icon);
      expect(setNestedIcon('')).toBe(icon);
      expect(setNestedIcon(ICON)).toBe(icon);
      expect(button.text).toBe(text);
      expect(button.icon).toBe(icon);
      expect(button.getText()).toBe('Again');
      expect(button.getIcon()).toBe(icon.getIcon());
      expect(button.addClass('', 'custom')).toBe(button);
      expect(button.element.classList.contains('custom')).toBe(true);
      const handler = () => {};
      expect(button.on('click', handler).off('click', handler)).toBe(button);
      expect(button.disable().enable().setVariant('tonal').setSize('m').setShape('square')).toBe(button);
      if (progress) {
        expect(await button.showProgress!()).toBe(button);
        expect(button.progress).toBeDefined();
        expect(await button.hideProgress!()).toBe(button);
        expect(button.hideProgressSync!()).toBe(button);
      }
      button.destroy();
    });
  }

  test('shares text mutation and the class replacement loop behind the public methods', async () => {
    // The public parity cases also pass on the base. This narrowly pins the
    // implementation reduction so those cases can guard an unchanged API.
    const source = await Bun.file(new URL('../../../src/components/button/api.ts', import.meta.url)).text();
    expect(source.match(/\.text\.setText\(content\)/g)?.length).toBe(1);
    expect(source.match(/classList\.remove\(\x60\$\{buttonClass\}--\$\{/g)?.length).toBe(1);
  });

  test('writes the initial aria label and disabled state once before attachment', () => {
    const parent = document.createElement('div');
    const attach = parent.appendChild.bind(parent);
    const observe = dom.window.document.createElement.bind(dom.window.document);
    const records = new dom.window.MutationObserver(() => {});
    const originalCreate = document.createElement;
    document.createElement = ((tag: string, options?: ElementCreationOptions) => {
      const element = observe(tag, options);
      if (tag === 'button') records.observe(element, {
        attributes: true,
        attributeFilter: ['aria-label', 'disabled'],
      });
      return element;
    }) as typeof document.createElement;
    let atAttach: [string | null, string | null, boolean] | undefined;
    parent.appendChild = function <T extends Node>(child: T): T {
      if (child instanceof dom.window.HTMLButtonElement) {
        atAttach = [child.getAttribute('aria-label'), child.getAttribute('disabled'), child.disabled];
      }
      return attach(child);
    };
    let button: ReturnType<typeof createButton> | undefined;
    try {
      button = createButton({ parent, disabled: true, ariaLabel: 'Save' });
      expect(atAttach).toEqual(['Save', 'true', true]);
      expect(button.isDisabled()).toBe(true);
      expect(has(button, 'disabled')).toBe(true);
      expect(records.takeRecords().map(record => record.attributeName)).toEqual(['aria-label', 'disabled']);
    } finally {
      records.disconnect();
      document.createElement = originalCreate;
      button?.destroy();
    }
  });

  test('preserves the original error and its stack', () => {
    const original = new Error('button fixture failure');
    const config = {
      get className(): string { throw original; },
    };
    const silence = spyOn(console, 'error').mockImplementation(() => {});
    try {
      let caught: unknown;
      try { createButton(config); } catch (error) { caught = error; }
      expect(caught).toBe(original);
    } finally {
      silence.mockRestore();
    }
  });

  test('the shared merge skips the registry only in isolated mode', () => {
    const prior = getComponentDefaults('button');
    const registry = { variant: 'outlined' as const, size: 'xl' as const };
    const isolated = { size: 'm' as const, class: 'fallback', className: 'winner', prefix: 'ignored' };
    setComponentDefaults('button', registry);
    try {
      const merged = Reflect.apply(createComponentConfig, undefined, [defaultConfig, isolated, 'button', true]);
      expect(merged).toEqual(createBaseConfig(isolated, true));
      expect(Reflect.ownKeys(merged)).toEqual(Reflect.ownKeys(createBaseConfig(isolated, true)));
      expect(createBaseConfig(isolated, false)).toMatchObject({ variant: 'outlined', size: 'm', className: 'winner' });
      expect(createBaseConfig({ class: 'secondary' }, true).className).toBe('secondary');
      expect(getComponentDefaults('button')).toBe(registry);
    } finally {
      setComponentDefaults('button', prior);
    }
  });
});
