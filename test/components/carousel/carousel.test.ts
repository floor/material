// test/components/carousel/carousel.test.ts
import { corner } from '../../utils/corner';
import { describe, test, expect, beforeEach, afterEach, mock, spyOn } from 'bun:test';
import { JSDOM } from 'jsdom';
import { snapshotGlobals, restoreGlobals } from '../../dom-globals';

let dom: JSDOM;
// bun test shares one global object across files: put the swapped realm and
// the frame and observer shims back exactly as found, even if close() throws.
const GLOBALS = ["window", "document", "HTMLElement", "Element", "Node", "Event",
  "KeyboardEvent", "FocusEvent", "CustomEvent", "requestAnimationFrame", "cancelAnimationFrame",
  "ResizeObserver"] as const;
let saved: ReturnType<typeof snapshotGlobals>;

beforeEach(() => {
  saved = snapshotGlobals(GLOBALS);
  dom = new JSDOM('<!DOCTYPE html><html><body></body></html>', { url: 'http://localhost/', pretendToBeVisual: true });
  const g = globalThis as any;
  g.window = dom.window;
  g.document = dom.window.document;
  g.HTMLElement = dom.window.HTMLElement;
  g.Element = dom.window.Element;
  g.Node = dom.window.Node;
  g.Event = dom.window.Event;
  g.KeyboardEvent = dom.window.KeyboardEvent;
  g.FocusEvent = dom.window.FocusEvent;
  g.CustomEvent = dom.window.CustomEvent;
  g.requestAnimationFrame = (cb: FrameRequestCallback) => setTimeout(() => cb(Date.now()), 0);
  g.cancelAnimationFrame = (id: number) => clearTimeout(id);
  g.ResizeObserver = class { observe() {} disconnect() {} };
  // JSDOM has no layout: the carousel lays its slides out in a strip of this size.
  Object.defineProperty(dom.window.HTMLElement.prototype, 'clientWidth', { get: () => 360, configurable: true });
  Object.defineProperty(dom.window.HTMLElement.prototype, 'clientHeight', { get: () => 200, configurable: true });
});

afterEach(() => {
  try {
    dom.window.close();
  } finally {
    restoreGlobals(saved);
  }
});

import { createCarousel, type CarouselConfig, type CarouselEvents, type CarouselChangePayload } from '../../../src/components/carousel';
import { setComponentDefaults } from '../../../src/core/config/global';
import { configureHTML } from '../../../src/core/dom/html';

const slides = [
  { image: 'a.jpg', title: 'Alpha' },
  { image: 'b.jpg', title: 'Beta', alt: '' },
  { image: 'c.jpg', title: 'Gamma', description: 'Third', buttonText: 'Open', buttonUrl: '/c' },
  { content: '<p>Custom</p>' },
];

/** JSDOM has no layout: give the scroller a size */
const sized = (carousel: ReturnType<typeof createCarousel>, width: number, height = 200) => {
  const scroller = carousel.element.querySelector('.mtrl-carousel__scroller') as HTMLElement;
  Object.defineProperty(scroller, 'clientWidth', { value: width, configurable: true });
  Object.defineProperty(scroller, 'clientHeight', { value: height, configurable: true });
  return scroller;
};

describe('carousel', () => {
  test('renders a labelled region with one focusable slide per item', () => {
    const carousel = createCarousel({ slides, ariaLabel: 'Featured' });
    const el = carousel.element;
    expect(el.classList.contains('mtrl-carousel')).toBe(true);
    expect(el.classList.contains('mtrl-carousel--multi-browse')).toBe(true);
    expect(el.getAttribute('role')).toBe('region');
    expect(el.getAttribute('aria-roledescription')).toBe('carousel');
    expect(el.getAttribute('aria-label')).toBe('Featured');
    expect(el.hasAttribute('aria-live')).toBe(false);

    const items = el.querySelectorAll('.mtrl-carousel__item');
    expect(items.length).toBe(4);
    expect(items[0]!.getAttribute('role')).toBe('group');
    expect(items[0]!.getAttribute('aria-roledescription')).toBe('slide');
    expect(items[0]!.getAttribute('aria-label')).toBe('Alpha, 1 of 4');
    expect(items[3]!.getAttribute('aria-label')).toBe('4 of 4');
    expect(items[0]!.getAttribute('tabindex')).toBe('0');
    expect(items[0]!.getAttribute('style') ?? '').not.toContain('position');
  });

  test('image alt text: the title by default, empty when the image is decorative', () => {
    const carousel = createCarousel({ slides });
    const images = carousel.element.querySelectorAll('img');
    expect(images[0]!.alt).toBe('Alpha');
    expect(images[1]!.alt).toBe('');
    expect(carousel.element.querySelector('.mtrl-carousel__button')!.getAttribute('href')).toBe('/c');
    expect(carousel.element.querySelectorAll('.mtrl-carousel__item')[3]!.innerHTML).toBe('<p>Custom</p>');
  });

  test('slide image attributes: size and decoding from the slide, loading from the position', () => {
    const carousel = createCarousel({
      slides: [
        { image: 'a.jpg', width: 640, height: 360, decoding: 'async' },
        { image: 'b.jpg' },
        { image: 'c.jpg', loading: 'eager' },
      ],
    });
    const images = carousel.element.querySelectorAll('img');
    // The opening slide paints with the page; the others wait until they scroll in.
    expect(images[0]!.getAttribute('loading')).toBe('eager');
    expect(images[1]!.getAttribute('loading')).toBe('lazy');
    // An explicit value wins over the position default.
    expect(images[2]!.getAttribute('loading')).toBe('eager');
    // The intrinsic size and the decoding hint are the slide's own, and only when given.
    expect(images[0]!.getAttribute('width')).toBe('640');
    expect(images[0]!.getAttribute('height')).toBe('360');
    expect(images[0]!.getAttribute('decoding')).toBe('async');
    expect(images[1]!.hasAttribute('width')).toBe(false);
    expect(images[1]!.hasAttribute('height')).toBe(false);
    expect(images[1]!.hasAttribute('decoding')).toBe(false);
  });

  test('the eager first slide follows the order when a slide is inserted or removed at the front', () => {
    const carousel = createCarousel({ slides: [{ image: 'a.jpg' }, { image: 'b.jpg' }] });
    carousel.slides.addSlide({ image: 'z.jpg' }, 0);
    let images = carousel.element.querySelectorAll('img');
    expect(images[0]!.getAttribute('loading')).toBe('eager');
    expect(images[1]!.getAttribute('loading')).toBe('lazy');
    carousel.slides.removeSlide(0);
    images = carousel.element.querySelectorAll('img');
    expect(images[0]!.getAttribute('loading')).toBe('eager');
    expect(images[1]!.getAttribute('loading')).toBe('lazy');
  });

  test('layout defaults per variant: full-screen is vertical with no padding, uncontained does not snap', () => {
    const full = createCarousel({ variant: 'full-screen', slides });
    expect(full.element.classList.contains('mtrl-carousel--vertical')).toBe(true);
    expect(full.getVariant()).toBe('full-screen');
    const uncontained = createCarousel({ variant: 'uncontained', slides });
    expect(uncontained.element.classList.contains('mtrl-carousel--snap')).toBe(false);
    expect(createCarousel({ variant: 'uncontained', snap: true, slides }).element.classList.contains('mtrl-carousel--snap')).toBe(true);
    expect(createCarousel({ slides }).element.style.getPropertyValue('--mtrl-carousel-padding')).toBe('16px');
    expect(createCarousel({ variant: 'hero', padding: 24, slides }).element.style.getPropertyValue('--mtrl-carousel-padding')).toBe('24px');
    expect(createCarousel({ variant: 'uncontained', slides }).element.style.getPropertyValue('--mtrl-carousel-padding')).toBe('');
    expect(full.element.style.getPropertyValue('--mtrl-carousel-padding')).toBe('');
  });

  test('a full-screen carousel keeps the 28dp corner by default and honours an authored radius', () => {
    // Owner decision 2026-12-13 (#1620): full-screen restores v3.18.0's 28dp
    // extra-large corner default; an authored cornerRadius (including 0) wins.
    const radius = (carousel: ReturnType<typeof createCarousel>) =>
      carousel.element.style.getPropertyValue('--mtrl-carousel-corner');
    expect(radius(createCarousel({ variant: 'full-screen', slides }))).toBe(corner(28));
    expect(radius(createCarousel({ variant: 'full-screen', cornerRadius: 0, slides }))).toBe('0px');
    expect(radius(createCarousel({ variant: 'full-screen', cornerRadius: 28, slides }))).toBe(corner(28));
    expect(radius(createCarousel({ slides }))).toBe(corner(28));
    expect(radius(createCarousel({ cornerRadius: 0, slides }))).toBe('0px');
  });

  test('without a measurable container the index stays a number', () => {
    const carousel = createCarousel({ slides });
    expect(carousel.getCurrentSlide()).toBe(0);
    carousel.next();
    expect(carousel.getCurrentSlide()).toBe(1);
    carousel.goTo(99);
    expect(carousel.getCurrentSlide()).toBe(3);
    carousel.goTo(-5);
    expect(carousel.getCurrentSlide()).toBe(0);
  });

  test('a corner radius given in the config stays as given', () => {
    const carousel = createCarousel({ slides, cornerRadius: 12 });
    sized(carousel, 600);
    carousel.addSlide({ image: 'd.jpg' });
    expect(carousel.element.style.getPropertyValue('--mtrl-carousel-corner')).toBe('12px');
    const items = carousel.element.querySelectorAll<HTMLElement>('.mtrl-carousel__item');
    // The visible box is the item. The corner is the token, not a clip.
    expect(items[0]!.style.clipPath).toBe('');
  });

  test('arrow keys move focus between items along the axis only', () => {
    const carousel = createCarousel({ slides });
    document.body.appendChild(carousel.element);
    const scroller = sized(carousel, 600);
    carousel.addSlide({ image: 'd.jpg' });
    const items = carousel.element.querySelectorAll<HTMLElement>('.mtrl-carousel__item');
    items[0]!.focus();
    items[0]!.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    expect(document.activeElement).toBe(items[1]);
    expect(carousel.getCurrentSlide()).toBe(1);
    items[1]!.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
    expect(document.activeElement).toBe(items[1]);
    items[1]!.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'End', bubbles: true }));
    expect(document.activeElement).toBe(items[4]);
    expect(scroller.contains(document.activeElement)).toBe(true);
  });

  // The base options every component takes reach the root at runtime. They
  // are in the config's type now: this test would not compile without it.
  test('takes the base component options, typed', () => {
    const parent = document.createElement('section');
    document.body.appendChild(parent);
    const carousel = createCarousel({
      slides,
      parent,
      id: 'featured',
      tabIndex: -1,
      data: { section: 'home' },
      class: 'wide',
      ariaLabel: 'Featured',
    });
    expect(carousel.element.parentElement).toBe(parent);
    expect(carousel.element.id).toBe('featured');
    expect(carousel.element.tabIndex).toBe(-1);
    expect(carousel.element.dataset.section).toBe('home');
    expect(carousel.element.classList.contains('wide')).toBe(true);
    carousel.destroy();
  });

  test('class accepts one string or a list of strings and applies each entry', () => {
    const single = createCarousel({ slides, class: 'wide' });
    expect(single.element.classList.contains('wide')).toBe(true);
    single.destroy();
    const list = createCarousel({ slides, class: ['wide', 'tall'] });
    expect(list.element.classList.contains('wide')).toBe(true);
    expect(list.element.classList.contains('tall')).toBe(true);
    list.destroy();
    const config: CarouselConfig = { slides, class: 'wide' };
    const read: string | string[] | undefined = config.class;
    expect(read).toBe('wide');
    const listed: CarouselConfig = { slides, class: ['wide', 'tall'] };
    expect(listed.class).toEqual(['wide', 'tall']);
  });

  test('is named once: the given label, or "Carousel"', () => {
    const named = createCarousel({ slides, ariaLabel: 'Featured' });
    expect(named.element.getAttribute('aria-label')).toBe('Featured');
    const plain = createCarousel({ slides });
    expect(plain.element.getAttribute('aria-label')).toBe('Carousel');
    expect(plain.element.getAttribute('role')).toBe('region');
    expect(plain.element.getAttribute('aria-roledescription')).toBe('carousel');
  });

  test('its defaults are typed in the global defaults map', () => {
    setComponentDefaults('carousel', { gap: 4, ariaLabel: 'Gallery' });
    try {
      const carousel = createCarousel({ slides });
      expect(carousel.element.getAttribute('aria-label')).toBe('Gallery');
    } finally {
      setComponentDefaults('carousel', {});
    }
  });

  test('addClass takes an empty name and several names in one string', () => {
    const carousel = createCarousel({ slides });
    expect(carousel.addClass('')).toBe(carousel);
    expect(carousel.addClass('one two', 'three')).toBe(carousel);
    for (const name of ['one', 'two', 'three']) expect(carousel.element.classList.contains(name)).toBe(true);
  });

  // A slide holds any content: the keys a control inside it uses are that
  // control's, and the carousel must leave them alone.
  describe('keys inside a control in a slide', () => {
    const withControl = (html: string) => {
      const carousel = createCarousel({ slides: [{ content: html }, { image: 'b.jpg' }, { image: 'c.jpg' }] });
      document.body.appendChild(carousel.element);
      sized(carousel, 600);
      const items = [...carousel.element.querySelectorAll<HTMLElement>('.mtrl-carousel__item')];
      return { carousel, items, control: items[0]!.querySelector<HTMLElement>('[data-control]')! };
    };
    const press = (target: HTMLElement, key: string): KeyboardEvent => {
      const event = new dom.window.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, composed: true });
      target.dispatchEvent(event);
      return event;
    };
    const controls: Record<string, string> = {
      'a text input': '<input data-control type="text" value="abc">',
      'an input with no type': '<input data-control value="abc">',
      'a textarea': '<textarea data-control>abc</textarea>',
      'a select': '<select data-control><option>a</option><option>b</option></select>',
      'a range input': '<input data-control type="range" min="0" max="100" value="50">',
      'a radio button in a group': '<input data-control type="radio" name="size" checked><input type="radio" name="size">',
      'a video with controls': '<video data-control controls tabindex="0"></video>',
      'an audio player with controls': '<audio data-control controls tabindex="0"></audio>',
    };

    for (const [name, html] of Object.entries(controls)) {
      test(`${name} keeps the arrows, Home and End`, () => {
        const { carousel, control } = withControl(html);
        control.focus();
        for (const key of ['ArrowRight', 'ArrowLeft', 'Home', 'End']) {
          const event = press(control, key);
          expect(event.defaultPrevented).toBe(false);
          expect(carousel.getCurrentSlide()).toBe(0);
          expect(document.activeElement).toBe(control);
        }
        carousel.destroy();
      });
    }

    test('editable content keeps the arrows, Home and End', () => {
      const { carousel, control } = withControl('<div data-control contenteditable="true">abc</div>');
      // JSDOM does not compute isContentEditable.
      Object.defineProperty(control, 'isContentEditable', { value: true });
      for (const key of ['ArrowRight', 'End']) {
        expect(press(control, key).defaultPrevented).toBe(false);
        expect(carousel.getCurrentSlide()).toBe(0);
      }
      carousel.destroy();
    });

    test('a control inside another element\'s shadow tree is found through the composed path', () => {
      const { carousel, control } = withControl('<div data-control></div>');
      const input = document.createElement('input');
      control.attachShadow({ mode: 'open' }).append(input);
      const event = press(input, 'ArrowRight');
      expect(event.defaultPrevented).toBe(false);
      expect(carousel.getCurrentSlide()).toBe(0);
      carousel.destroy();
    });

    // A custom slider, tab list or menu in a slide handles its own arrows and
    // cancels them: the carousel must not act on a key that was already used.
    test('a key a control in the slide already handled is left alone', () => {
      const { carousel, control } = withControl('<div data-control role="slider" tabindex="0"></div>');
      control.addEventListener('keydown', (event) => event.preventDefault());
      for (const key of ['ArrowRight', 'End']) {
        press(control, key);
        expect(carousel.getCurrentSlide()).toBe(0);
        expect(document.activeElement === carousel.element.querySelectorAll('.mtrl-carousel__item')[1]).toBe(false);
      }
      carousel.destroy();
    });

    // The limit: a closed shadow root hides the control. The carousel sees its
    // host only, and navigates as it does from any other element in a slide.
    test('a control inside a closed shadow root is not seen: its host navigates', () => {
      const { carousel, control } = withControl('<div data-control></div>');
      const input = document.createElement('input');
      control.attachShadow({ mode: 'closed' }).append(input);
      expect(press(input, 'ArrowRight').defaultPrevented).toBe(true);
      expect(carousel.getCurrentSlide()).toBe(1);
      carousel.destroy();
    });

    test('a video without controls does not keep the keys', () => {
      const { carousel, control } = withControl('<video data-control tabindex="0"></video>');
      expect(press(control, 'ArrowRight').defaultPrevented).toBe(true);
      expect(carousel.getCurrentSlide()).toBe(1);
      carousel.destroy();
    });

    test('a button or a checkbox in a slide does not keep them, and the slide itself still navigates', () => {
      const { carousel, items, control } = withControl('<input data-control type="checkbox"><button>Open</button>');
      expect(press(control, 'ArrowRight').defaultPrevented).toBe(true);
      expect(carousel.getCurrentSlide()).toBe(1);

      expect(press(items[1]!, 'ArrowLeft').defaultPrevented).toBe(true);
      expect(carousel.getCurrentSlide()).toBe(0);
      expect(press(items[0]!.querySelector('button')!, 'End').defaultPrevented).toBe(true);
      expect(carousel.getCurrentSlide()).toBe(2);
      carousel.destroy();
    });
  });

  test('removing and updating slides relabels them', () => {
    const carousel = createCarousel({ slides });
    carousel.removeSlide(0);
    const items = carousel.element.querySelectorAll('.mtrl-carousel__item');
    expect(items.length).toBe(3);
    expect(items[0]!.getAttribute('aria-label')).toBe('Beta, 1 of 3');
    expect(items[2]!.getAttribute('aria-label')).toBe('3 of 3');
    carousel.slides.updateSlide(0, { image: 'z.jpg', title: 'Zeta' });
    expect(items[0]!.querySelector('.mtrl-carousel__title')!.textContent).toBe('Zeta');
    expect(items[0]!.getAttribute('aria-label')).toBe('Zeta, 1 of 3');
    expect(carousel.slides.getSlide(0)?.title).toBe('Zeta');
  });

  test('does not trap the wheel', () => {
    const carousel = createCarousel({ slides });
    const scroller = carousel.element.querySelector('.mtrl-carousel__scroller')!;
    const wheel = new dom.window.Event('wheel', { bubbles: true, cancelable: true });
    scroller.dispatchEvent(wheel);
    expect(wheel.defaultPrevented).toBe(false);
  });

  test('destroy removes the element', () => {
    const carousel = createCarousel({ slides });
    document.body.appendChild(carousel.element);
    carousel.destroy();
    expect(document.body.children.length).toBe(0);
  });
});


// The real emitter behind the public event map.
describe('carousel content is refused at the call that gives it', () => {
  // Far from the window: the carousel puts no element in the page for it, and
  // the page still learns of the refusal at the call.
  const plain = Array.from({ length: 39 }, (_, i) => ({ title: `Slide ${i + 1}` }));
  const shaped = { toString: () => '<b>not a node</b>' } as unknown as string;

  test('a slide far from the window with content that is neither a string nor a node throws at createCarousel', () => {
    expect(() => createCarousel({ slides: [...plain, { content: shaped }] })).toThrow(TypeError);
  });

  test('addSlide and updateSlide throw at the call, and leave the collection as it was', () => {
    const carousel = createCarousel({ slides: plain });
    expect(() => carousel.addSlide({ content: shaped })).toThrow(TypeError);
    expect(carousel.slides.getCount()).toBe(39);
    expect(() => carousel.slides.updateSlide(38, { content: shaped })).toThrow(TypeError);
    expect(carousel.slides.getSlide(38)).toEqual({ title: 'Slide 39' });
  });

  test("the policy's own refusal of a slide's markup comes at createCarousel too", () => {
    const refused: string[] = [];
    configureHTML({ sanitize: (html) => { refused.push(html); throw new TypeError('refused by the policy'); } });
    try {
      expect(() => createCarousel({ slides: [...plain, { content: '<p>far</p>' }] })).toThrow('refused by the policy');
      expect(refused).toEqual(['<p>far</p>']);
    } finally {
      configureHTML(null);
    }
  });
});

describe('carousel event contract', () => {
  test('navigation emits only index changes, as value alone (3.0.0 dropped the doubled index), clamps boundaries and supports off', () => {
    const carousel = createCarousel({ slides });
    const changed = mock((_payload: CarouselChangePayload) => {});
    try {
      expect(carousel.on('change', changed)).toBe(carousel);
      carousel.goTo(0).next().goTo(1).goTo(99).next().prev().goTo(-5).prev();
      expect(changed.mock.calls).toEqual([1, 3, 2, 0].map(index => [{ value: index }]));
      expect(carousel.off('change', changed)).toBe(carousel);
      carousel.next();
      expect(changed).toHaveBeenCalledTimes(4);
    } finally { carousel.destroy(); }
  });

  test('focus and blur preserve root event identity; slide focus is not forwarded', () => {
    const carousel = createCarousel({ slides });
    const focused = mock((..._args: Parameters<CarouselEvents['focus']>) => {});
    const blurred = mock((..._args: Parameters<CarouselEvents['blur']>) => {});
    document.body.append(carousel.element);
    try {
      carousel.on('focus', focused).on('blur', blurred);
      const focus = new dom.window.FocusEvent('focus');
      const blur = new dom.window.FocusEvent('blur');
      carousel.element.dispatchEvent(focus);
      carousel.element.dispatchEvent(blur);
      expect(focused.mock.calls).toEqual([[{ event: focus, originalEvent: focus, element: carousel.element }]]);
      expect(blurred.mock.calls).toEqual([[{ event: blur, originalEvent: blur, element: carousel.element }]]);
      expect(focused.mock.calls[0][0].event).toBe(focus);
      expect(blurred.mock.calls[0][0].originalEvent).toBe(blur);
      carousel.slides.getElements()[0].focus();
      carousel.slides.getElements()[1].focus();
      expect(focused).toHaveBeenCalledTimes(1);
      expect(blurred).toHaveBeenCalledTimes(1);
      carousel.off('focus', focused).off('blur', blurred);
      carousel.element.dispatchEvent(focus);
      carousel.element.dispatchEvent(blur);
      expect(focused).toHaveBeenCalledTimes(1);
      expect(blurred).toHaveBeenCalledTimes(1);
    } finally { carousel.destroy(); }
  });

  test('destroy clears subscriptions on retained root and navigation methods', () => {
    const carousel = createCarousel({ slides });
    const notify = mock(() => {});
    carousel.on('change', notify).on('focus', notify).on('blur', notify);
    const root = carousel.element;
    carousel.destroy();
    root.dispatchEvent(new dom.window.FocusEvent('focus'));
    root.dispatchEvent(new dom.window.FocusEvent('blur'));
    carousel.next();
    expect(notify).not.toHaveBeenCalled();
  });
});


describe('carousel reduced motion variant preservation', () => {
  beforeEach(() => {
    Object.defineProperty(dom.window, 'matchMedia', {
      value: (query: string) => ({
        matches: query.includes('prefers-reduced-motion: reduce'),
        addEventListener: () => {},
        removeEventListener: () => {},
      }),
      configurable: true,
    });
  });

  test('full-screen variant sizes item to container under reduced motion', () => {
    const carousel = createCarousel({ variant: 'full-screen', slides });
    sized(carousel, 400, 600);
    carousel.addSlide({ image: 'd.jpg' });
    const items = carousel.element.querySelectorAll<HTMLElement>('.mtrl-carousel__item');
    expect(items[0]!.style.height).toBe('600px');
  });

  test('hero variant sizes every item identically with next item partially shown under reduced motion', () => {
    const carousel = createCarousel({ variant: 'hero', slides });
    sized(carousel, 600, 200);
    carousel.addSlide({ image: 'd.jpg' });
    const items = carousel.element.querySelectorAll<HTMLElement>('.mtrl-carousel__item');
    // 600px content box - 8px gap - 40px small peek = 552px for every item.
    expect(items[0]!.style.width).toBe('552px');
    expect(items[1]!.style.width).toBe('552px');
    expect(items[1]!.style.visibility).not.toBe('hidden');
  });

  test('hero-center variant sizes every item identically with next item partially shown under reduced motion', () => {
    const carousel = createCarousel({ variant: 'hero-center', slides });
    sized(carousel, 600, 200);
    carousel.addSlide({ image: 'd.jpg' });
    const items = carousel.element.querySelectorAll<HTMLElement>('.mtrl-carousel__item');
    expect(items[0]!.style.width).toBe('552px');
    expect(items[1]!.style.width).toBe('552px');
    expect(items[1]!.style.visibility).not.toBe('hidden');
  });

  test('multi-browse variant keeps preferred item width under reduced motion', () => {
    const carousel = createCarousel({ variant: 'multi-browse', itemWidth: 280, slides });
    sized(carousel, 600, 200);
    carousel.addSlide({ image: 'd.jpg' });
    const items = carousel.element.querySelectorAll<HTMLElement>('.mtrl-carousel__item');
    expect(items[0]!.style.width).toBe('280px');
  });
});

describe('carousel uncontained accessibility and keyboard navigation', () => {
  test('uncontained offscreen items do not have visibility hidden', () => {
    const carousel = createCarousel({
      variant: 'uncontained',
      itemWidth: 280,
      gap: 8,
      padding: 16,
      slides: Array.from({ length: 6 }, (_, i) => ({ title: `Slide ${i}` })),
    });
    document.body.appendChild(carousel.element);
    sized(carousel, 760);
    carousel.addSlide({ title: 'Slide 6' });
    const items = carousel.element.querySelectorAll<HTMLElement>('.mtrl-carousel__item');
    // Slide 3 is at start = 16 + 3 * 288 = 880px > container width 760px.
    // It must remain reachable by keyboard and screen reader, not visibility: hidden.
    expect(items[3]!.style.visibility).not.toBe('hidden');
  });

  test('each uncontained item keeps the width it sets', () => {
    const widths = [240, 120, 360, 180];
    Object.defineProperty(HTMLElement.prototype, 'clientWidth', { get: () => 1000, configurable: true });
    const carousel = createCarousel({
      variant: 'uncontained',
      snap: true,
      slides: widths.map((itemWidth, index) => ({ title: `Slide ${index + 1}`, itemWidth })),
    });
    document.body.appendChild(carousel.element);
    widths.forEach((width, index) => {
      const item = carousel.element.querySelector<HTMLElement>(`.mtrl-carousel__item[data-index="${index}"]`);
      expect(item?.style.width).toBe(`${width}px`);
    });
    carousel.slides.updateSlide(1, { title: 'Slide 2', itemWidth: 100 });
    expect(carousel.element.querySelector<HTMLElement>('.mtrl-carousel__item[data-index="1"]')!.style.width).toBe('100px');
  });

  test('mixed uncontained widths loop from the last item to the first', () => {
    const widths = [240, 120, 360, 180];
    Object.defineProperty(HTMLElement.prototype, 'clientWidth', { get: () => 480, configurable: true });
    const carousel = createCarousel({
      variant: 'uncontained',
      snap: true,
      loop: true,
      slides: widths.map((itemWidth, index) => ({ title: `Slide ${index + 1}`, itemWidth })),
    });
    document.body.appendChild(carousel.element);
    carousel.goTo(widths.length - 1);
    carousel.next();
    expect(carousel.getCurrentSlide()).toBe(0);
  });
});
