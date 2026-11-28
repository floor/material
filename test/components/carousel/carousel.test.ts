// test/components/carousel/carousel.test.ts
import { corner } from '../../utils/corner';
import { describe, test, expect, beforeEach, afterEach, mock, spyOn } from 'bun:test';
import { JSDOM } from 'jsdom';

let dom: JSDOM;

beforeEach(() => {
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
});

afterEach(() => {
  dom.window.close();
});

import { createCarousel, type CarouselEvents, type CarouselChangePayload } from '../../../src/components/carousel';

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
    expect(items[0]!.getAttribute('aria-label')).toBe('Alpha');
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
    expect(items[0]!.style.clipPath).toContain('round 12px');
  });

  test('with a container: one snap point per item, items sized to the large keyline, change events', () => {
    const carousel = createCarousel({ slides, initialSlide: 1 });
    const scroller = sized(carousel, 600);
    const scrollTo = mock((_: ScrollToOptions) => undefined);
    (scroller as any).scrollTo = scrollTo;
    // a resize would do this in the browser; JSDOM never fires ResizeObserver
    carousel.addSlide({ image: 'd.jpg' });
    expect(carousel.element.classList.contains('mtrl-carousel--snap')).toBe(true);
    const snaps = carousel.element.querySelectorAll('.mtrl-carousel__snap');
    expect(snaps.length).toBe(5);
    expect((snaps[0] as HTMLElement).style.left).toBe('0px');
    const items = carousel.element.querySelectorAll<HTMLElement>('.mtrl-carousel__item');
    expect(parseFloat(items[0]!.style.width)).toBeGreaterThan(200);
    // The default corner reads the extra-large token
    expect(items[0]!.style.clipPath).toContain(`round ${corner(28)}`);
    expect(carousel.element.style.getPropertyValue('--mtrl-carousel-corner')).toBe(corner(28));
    expect(carousel.getCurrentSlide()).toBe(1);

    const changes: number[] = [];
    carousel.on('change', ({ value }: CarouselChangePayload) => {
      expect(value).toBe(carousel.getValue());
      changes.push(value);
    });
    carousel.next();
    expect(changes).toEqual([2]);
    expect(scrollTo).toHaveBeenLastCalledWith({ left: expect.any(Number), behavior: 'smooth' });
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

  // The scroll listener and the drag's moves run many times a second: what
  // each reads from computed style is what they cost.
  describe('style reads on scroll and drag', () => {
    const counted = (run: () => void): number => {
      const real = dom.window.getComputedStyle;
      let reads = 0;
      dom.window.getComputedStyle = ((...args: Parameters<typeof real>) => {
        reads++;
        return real.apply(dom.window, args);
      }) as typeof real;
      try { run(); } finally { dom.window.getComputedStyle = real; }
      return reads;
    };
    const mounted = () => {
      const carousel = createCarousel({ slides: [...slides, { image: 'e.jpg' }, { image: 'f.jpg' }] });
      document.body.appendChild(carousel.element);
      const scroller = sized(carousel, 600);
      carousel.addSlide({ image: 'g.jpg' });
      return { carousel, scroller };
    };

    test('a scroll event reads the computed direction once', () => {
      const { carousel, scroller } = mounted();
      const perEvent = [1, 2, 3].map((step) => counted(() => {
        scroller.scrollLeft = step * 40;
        scroller.dispatchEvent(new dom.window.Event('scroll'));
      }));
      expect(perEvent).toEqual([1, 1, 1]);
      carousel.destroy();
    });

    test('a drag reads the zoom where it starts, and nothing on its moves', () => {
      const { carousel, scroller } = mounted();
      scroller.setPointerCapture = () => {};
      scroller.hasPointerCapture = () => false;
      const pointer = (type: string, clientX: number) => {
        const event = new dom.window.MouseEvent(type, { button: 0, buttons: 1, clientX, bubbles: true, cancelable: true });
        Object.defineProperty(event, 'pointerType', { value: 'mouse' });
        Object.defineProperty(event, 'pointerId', { value: 1 });
        return event;
      };
      // JSDOM has no currentCSSZoom: the zoom is the computed zoom of every
      // ancestor, which is the costly path.
      const atStart = counted(() => scroller.dispatchEvent(pointer('pointerdown', 300)));
      expect(atStart).toBeGreaterThan(0);

      const moves = counted(() => {
        for (const x of [280, 250, 200, 150]) scroller.dispatchEvent(pointer('pointermove', x));
      });
      expect(moves).toBe(0);
      expect(carousel.element.dataset.dragging).toBe('true');
      expect(scroller.scrollLeft).toBe(150);

      scroller.dispatchEvent(pointer('pointerup', 150));
      carousel.destroy();
    });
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
    expect(items[0]!.getAttribute('aria-label')).toBe('Beta');
    expect(items[2]!.getAttribute('aria-label')).toBe('3 of 3');
    carousel.slides.updateSlide(0, { image: 'z.jpg', title: 'Zeta' });
    expect(items[0]!.querySelector('.mtrl-carousel__title')!.textContent).toBe('Zeta');
    expect(items[0]!.getAttribute('aria-label')).toBe('Zeta');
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

  for (const variant of ['uncontained', 'full-screen'] as const) {
    test(`${variant} native scrolling emits the same index payload`, () => {
      const carousel = createCarousel({ slides, variant });
      const changed = mock((_payload: CarouselChangePayload) => {});
      try {
        const scroller = sized(carousel, 600);
        carousel.addSlide({ title: 'Last' });
        carousel.on('change', changed);
        // A wheel gesture clears the pending programmatic target set during layout.
        scroller.dispatchEvent(new dom.window.Event('wheel'));
        const snaps = carousel.element.querySelectorAll<HTMLElement>('.mtrl-carousel__snap');
        const last = snaps[snaps.length - 1];
        expect(snaps.length).toBe(5);
        if (variant === 'full-screen') scroller.scrollTop = parseFloat(last.style.top);
        else scroller.scrollLeft = parseFloat(last.style.left);
        scroller.dispatchEvent(new dom.window.Event('scroll'));
        scroller.dispatchEvent(new dom.window.Event('scroll'));
        expect(changed.mock.calls).toEqual([[{ value: 4 }]]);
        expect(carousel.getCurrentSlide()).toBe(4);
      } finally { carousel.destroy(); }
    });
  }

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


// Each negative case includes a positive wheel control, so the
// original implementation cannot pass simply by ignoring every wheel event.
describe('carousel opt-in wheel', () => {
  // Target-selection tests use reduced motion so navigation is synchronous;
  // animation continuity and cancellation have a controlled frame clock below.
  beforeEach(() => {
    Object.defineProperty(dom.window, 'matchMedia', { value: () => ({ matches: true }), configurable: true });
  });
  const setupWheel = (config: Parameters<typeof createCarousel>[0] = {}) => {
    const carousel = createCarousel({ slides, ...config });
    const scroller = sized(carousel, 600);
    carousel.addSlide({ title: 'Last' });
    const scroll = mock((options: ScrollToOptions) => {
      if (options.left !== undefined) scroller.scrollLeft = options.left;
      if (options.top !== undefined) scroller.scrollTop = options.top;
    });
    Object.defineProperty(scroller, 'scrollTo', { value: scroll, configurable: true });
    let time = 1000;
    const wheel = (options: WheelEventInit = {}, elapsed = 16) => {
      time += elapsed;
      const event = new dom.window.WheelEvent('wheel', { deltaY: 40, bubbles: true, cancelable: true, ...options });
      Object.defineProperty(event, 'timeStamp', { value: time });
      scroller.dispatchEvent(event);
      return event;
    };
    const snaps = Array.from(carousel.element.querySelectorAll<HTMLElement>('.mtrl-carousel__snap'), el => parseFloat(el.style.left));
    return { carousel, scroller, scroll, wheel, snaps };
  };

  const animated = (variant: 'multi-browse' | 'uncontained' | 'hero' | 'hero-center' = 'hero') => {
    Object.defineProperty(dom.window, 'matchMedia', { value: () => ({ matches: false }), configurable: true });
    const callbacks = new Map<number, FrameRequestCallback>();
    let id = 0;
    let now = performance.now();
    spyOn(dom.window, 'requestAnimationFrame').mockImplementation(callback => {
      callbacks.set(++id, callback);
      return id;
    });
    spyOn(dom.window, 'cancelAnimationFrame').mockImplementation(frame => { callbacks.delete(frame); });
    const fixture = setupWheel({ wheel: true, variant, slides: Array.from({ length: 20 }, (_, i) => ({ title: String(i) })) });
    fixture.scroller.style.setProperty('scroll-snap-type', 'x mandatory', 'important');
    const step = () => {
      now += 1000 / 60;
      const pending = [...callbacks.values()];
      callbacks.clear();
      pending.forEach(callback => callback(now));
    };
    return { ...fixture, callbacks, step };
  };

  for (const variant of ['multi-browse', 'uncontained', 'hero', 'hero-center'] as const) {
    test(`${variant} preserves velocity on retarget and restores snap only at rest`, () => {
      const { carousel, scroller, wheel, snaps, callbacks, step } = animated(variant);
      try {
        wheel({ deltaY: 100 });
        expect(scroller.style.scrollSnapType).toBe('none');
        for (let i = 0; i < 8; i++) step();
        const before = scroller.scrollLeft;
        step();
        const velocity = scroller.scrollLeft - before;
        expect(velocity).toBeGreaterThan(0);
        wheel({ deltaY: 1500 });
        const retargeted = scroller.scrollLeft;
        step();
        expect(scroller.scrollLeft - retargeted).toBeGreaterThanOrEqual(velocity * 0.7);
        expect(callbacks.size).toBe(1);
        let previous = scroller.scrollLeft;
        for (let i = 0; i < 150 && callbacks.size; i++) {
          expect(scroller.style.scrollSnapType).toBe('none');
          step();
          expect(scroller.scrollLeft).toBeGreaterThanOrEqual(previous);
          previous = scroller.scrollLeft;
        }
        expect(callbacks.size).toBe(0);
        expect(scroller.scrollLeft).toBe(snaps.find(position => position >= 1600));
        expect(scroller.style.scrollSnapType).toBe('x mandatory');
        expect(scroller.style.getPropertyPriority('scroll-snap-type')).toBe('important');
        step();
        expect(scroller.scrollLeft).toBe(previous);
      } finally { carousel.destroy(); }
    });
  }

  test('resting does not turn a continuing small momentum tail into a new gesture', () => {
    const { carousel, scroller, wheel, snaps, callbacks, step } = animated();
    try {
      wheel({ deltaY: 100 });
      expect(scroller.style.scrollSnapType).toBe('none');
      // Keep events inside the quiet period while the first target comes to rest.
      for (let i = 0; i < 100; i++) {
        step();
        wheel({ deltaY: 1 });
      }
      expect(callbacks.size).toBe(0);
      expect(carousel.getCurrentSlide()).toBe(1);
      expect(scroller.scrollLeft).toBe(snaps[1]);
    } finally { carousel.destroy(); }
  });

  test('a fresh notch after quiet lands without overshooting a nearer target', () => {
    const { carousel, scroller, wheel, snaps, callbacks, step } = animated();
    try {
      wheel({ deltaY: 3000 });
      for (let i = 0; i < 12; i++) step();
      expect(scroller.style.scrollSnapType).toBe('none');
      const position = scroller.scrollLeft;
      expect(position).toBeGreaterThan(0);
      wheel({ deltaY: 1 }, 121);
      const target = snaps.find(snap => snap > position)!;
      for (let i = 0; i < 150 && callbacks.size; i++) {
        step();
        expect(scroller.scrollLeft).toBeGreaterThanOrEqual(position);
        expect(scroller.scrollLeft).toBeLessThanOrEqual(target);
      }
      expect(scroller.scrollLeft).toBe(target);
      expect(callbacks.size).toBe(0);
    } finally { carousel.destroy(); }
  });

  test('a fresh notch less than a pixel short of a snap lands on that snap', () => {
    const { carousel, scroller, wheel, snaps, callbacks, step } = animated();
    try {
      wheel({ deltaY: 3000 });
      for (let i = 0; i < 150 && callbacks.size; i++) step();
      expect(callbacks.size).toBe(0);
      // Stand a third of a pixel short of a snap, as a glide that ended just
      // shy of its target leaves the scroller: the fresh notch's 1px
      // destination crosses the snap by two thirds of a pixel, which is not a
      // reason to skip to the next one. Seeded by hand, so the case no longer
      // depends on where the runner's timing lands the first glide.
      const snap = snaps[4]!;
      scroller.scrollLeft = snap - 1 / 3;
      wheel({ deltaY: 1 }, 121);
      const position = scroller.scrollLeft;
      expect(position).toBe(snap - 1 / 3);
      for (let i = 0; i < 150 && callbacks.size; i++) {
        step();
        expect(scroller.scrollLeft).toBeGreaterThanOrEqual(position);
        expect(scroller.scrollLeft).toBeLessThanOrEqual(snap);
      }
      expect(scroller.scrollLeft).toBe(snap);
      expect(callbacks.size).toBe(0);
    } finally { carousel.destroy(); }
  });

  for (const interruption of ['pointerdown', 'touchstart', 'keydown', 'disable', 'destroy', 'navigation', 'rebuild']) {
    test(`${interruption} cancels an active wheel frame and restores snap`, () => {
      const { carousel, scroller, wheel, callbacks, step } = animated();
      try {
        wheel();
        step();
        step();
        expect(callbacks.size).toBe(1);
        const position = scroller.scrollLeft;
        expect(position).toBeGreaterThan(0);
        if (interruption === 'disable') carousel.setWheel(false);
        else if (interruption === 'destroy') carousel.destroy();
        else if (interruption === 'navigation') carousel.goTo(3);
        else if (interruption === 'rebuild') carousel.addSlide({ title: 'New slide' });
        else scroller.dispatchEvent(new dom.window.Event(interruption));
        expect(callbacks.size).toBe(0);
        expect(scroller.style.scrollSnapType).toBe('x mandatory');
        const stopped = scroller.scrollLeft;
        if (!['navigation', 'rebuild'].includes(interruption)) expect(stopped).toBe(position);
        step();
        expect(scroller.scrollLeft).toBe(stopped);
      } finally { carousel.destroy(); }
    });
  }

  test('wheel is off by default and can be enabled in place', () => {
    const { carousel, scroller, scroll, wheel, snaps } = setupWheel();
    try {
      expect(wheel().defaultPrevented).toBe(false);
      expect(scroll).not.toHaveBeenCalled();
      expect(scroller.scrollLeft).toBe(0);
      expect(carousel.setWheel(true)).toBe(carousel);
      expect(wheel().defaultPrevented).toBe(true);
      expect(scroller.scrollLeft).toBe(snaps[1]);
    } finally { carousel.destroy(); }
  });

  for (const variant of ['multi-browse', 'uncontained', 'hero', 'hero-center'] as const) {
    test(`${variant} accumulates normalized momentum and advances only to directional snap points`, () => {
      const { carousel, scroller, scroll, wheel, snaps } = setupWheel({
        wheel: true, variant, slides: Array.from({ length: 16 }, (_, i) => ({ title: String(i) })),
      });
      scroller.style.lineHeight = '20px';
      // Model an in-flight browser scroll: issuing a target does not teleport there.
      scroll.mockImplementation(() => {});
      try {
        expect(wheel({ deltaY: 100 }).defaultPrevented).toBe(true);
        expect(scroll).toHaveBeenLastCalledWith({ left: snaps[1], behavior: 'auto' });
        wheel({ deltaY: 2, deltaMode: 1 });
        expect(scroll).toHaveBeenCalledTimes(1);
        wheel({ deltaY: 2, deltaMode: 2 });
        const target = snaps.find(position => position >= 1340)!;
        expect(scroll).toHaveBeenLastCalledWith({ left: target, behavior: 'auto' });
        expect(carousel.element.dataset.settling).toBeUndefined();
        wheel({ deltaY: 1 });
        expect(scroll).toHaveBeenCalledTimes(2);
        // Reverse immediately from the physical position, not the old forward target.
        scroller.scrollLeft = snaps[2]!;
        wheel({ deltaY: -100 });
        expect(scroll).toHaveBeenLastCalledWith({ left: snaps[1], behavior: 'auto' });
        wheel({ deltaY: -2, deltaMode: 2 });
        expect(scroll).toHaveBeenLastCalledWith({ left: 0, behavior: 'auto' });
        // Quiet starts a fresh gesture even while the previous glide is unfinished.
        scroller.scrollLeft = snaps[4]!;
        wheel({ deltaY: -100 }, 121);
        expect(scroll).toHaveBeenLastCalledWith({ left: snaps[3], behavior: 'auto' });
      } finally { carousel.destroy(); }
    });

    test(`${variant} one notch advances one item and a 30-event decay carries several`, () => {
      const { carousel, scroller, scroll, wheel, snaps } = setupWheel({
        wheel: true, variant, slides: Array.from({ length: 20 }, (_, i) => ({ title: String(i) })),
      });
      scroll.mockImplementation(() => {});
      try {
        wheel({ deltaY: 100 });
        expect(carousel.getCurrentSlide()).toBe(1);
        expect(scroll).toHaveBeenCalledTimes(1);
        scroller.scrollLeft = snaps[1]!;
        scroll.mockClear();
        let total = 0;
        for (let i = 0; i < 30; i++) {
          const deltaY = 300 * 0.9 ** i;
          total += deltaY;
          wheel({ deltaY }, i === 0 ? 121 : 16);
        }
        const targets = scroll.mock.calls.map(([options]) => options.left!);
        expect(targets.length).toBeGreaterThan(2);
        expect(targets.every((target, i) => i === 0 || target > targets[i - 1]!)).toBe(true);
        expect(targets.every(target => snaps.includes(target))).toBe(true);
        expect(targets.at(-1)).toBe(snaps.find(position => position >= snaps[1]! + total));
        // The same rule applies backward, clamping without overshoot or trapping the edge.
        wheel({ deltaY: -100000 });
        expect(scroll).toHaveBeenLastCalledWith({ left: 0, behavior: 'auto' });
        scroller.scrollLeft = 0;
        expect(wheel({ deltaY: -100 }).defaultPrevented).toBe(false);
      } finally { carousel.destroy(); }
    });

    test(`${variant} a continuing event past a snap still advances to the next one`, () => {
      const { carousel, scroller, scroll, wheel, snaps } = setupWheel({
        wheel: true, variant, slides: Array.from({ length: 20 }, (_, i) => ({ title: String(i) })),
      });
      scroll.mockImplementation(() => {});
      try {
        // A fresh gesture half a pixel short of a snap selects that snap.
        wheel({ deltaY: snaps[4]! - 0.5 });
        expect(scroll).toHaveBeenLastCalledWith({ left: snaps[4], behavior: 'auto' });
        // The same gesture carrying on past it moves on: the sub-pixel reach is
        // for a fresh gesture only, never for continuing accumulation.
        wheel({ deltaY: 0.75 });
        expect(scroll).toHaveBeenLastCalledWith({ left: snaps[5], behavior: 'auto' });
        // Backward the same way, from a fresh reversal.
        scroller.scrollLeft = snaps[8]!;
        wheel({ deltaY: -(snaps[8]! - snaps[4]! - 0.5) }, 121);
        expect(scroll).toHaveBeenLastCalledWith({ left: snaps[4], behavior: 'auto' });
        wheel({ deltaY: -0.75 });
        expect(scroll).toHaveBeenLastCalledWith({ left: snaps[3], behavior: 'auto' });
      } finally { carousel.destroy(); }
    });
  }

  test('last slide passes wheel down through and start passes wheel up through', () => {
    const { carousel, wheel, scroll } = setupWheel({ wheel: true, variant: 'hero' });
    try {
      expect(wheel({ deltaY: -40 }).defaultPrevented).toBe(false);
      // A distinct gesture after the edge event.
      carousel.setWheel(true);
      expect(wheel().defaultPrevented).toBe(true);
      carousel.goTo(4);
      scroll.mockClear();
      expect(wheel().defaultPrevented).toBe(false);
      expect(scroll).not.toHaveBeenCalled();
    } finally { carousel.destroy(); }
  });

  test('horizontal/equal deltas and ctrl zoom are ignored while enabled', () => {
    const { carousel, wheel, scroll } = setupWheel({ wheel: true });
    try {
      for (const options of [{ deltaX: 50 }, { deltaX: -40 }, { ctrlKey: true }]) {
        expect(wheel(options).defaultPrevented).toBe(false);
      }
      expect(scroll).not.toHaveBeenCalled();
      expect(wheel().defaultPrevented).toBe(true);
      expect(scroll).toHaveBeenCalledTimes(1);
    } finally { carousel.destroy(); }
  });

  test('turning wheel off removes only the opt-in listener; destroy removes it too', () => {
    const { carousel, scroller, scroll, wheel } = setupWheel();
    const add = spyOn(scroller, 'addEventListener');
    const remove = spyOn(scroller, 'removeEventListener');
    try {
      carousel.setWheel(true);
      const registration = add.mock.calls.find(([type]) => type === 'wheel')!;
      expect(registration[2]).toEqual({ passive: false });
      expect(wheel().defaultPrevented).toBe(true);
      carousel.setWheel(false);
      expect(remove).toHaveBeenCalledWith('wheel', registration[1]);
      scroll.mockClear();
      expect(wheel().defaultPrevented).toBe(false);
      expect(scroll).not.toHaveBeenCalled();
      // The existing passive listener still releases a programmatic target.
      carousel.goTo(0);
      wheel();
      scroller.scrollLeft = 10000;
      scroller.dispatchEvent(new dom.window.Event('scroll'));
      expect(carousel.getCurrentSlide()).toBe(4);
      carousel.setWheel(true);
      remove.mockClear();
      carousel.destroy();
      expect(remove).toHaveBeenCalledWith('wheel', registration[1]);
      scroll.mockClear();
      expect(wheel({ deltaY: -40 }).defaultPrevented).toBe(false);
      expect(scroll).not.toHaveBeenCalled();
    } finally { add.mockRestore(); remove.mockRestore(); carousel.destroy(); }
  });

  test('dragging ignores wheel input and release restores it', () => {
    const { carousel, scroller, scroll, wheel } = setupWheel({ wheel: true });
    scroller.setPointerCapture = () => {};
    scroller.hasPointerCapture = () => false;
    const down = new dom.window.MouseEvent('pointerdown', { button: 0 });
    Object.defineProperty(down, 'pointerType', { value: 'mouse' });
    try {
      scroller.dispatchEvent(down);
      expect(wheel().defaultPrevented).toBe(false);
      expect(scroll).not.toHaveBeenCalled();
      scroller.dispatchEvent(new dom.window.MouseEvent('pointerup'));
      expect(wheel().defaultPrevented).toBe(true);
    } finally { carousel.destroy(); }
  });

  test('reduced motion uses auto navigation; vertical full-screen keeps native wheel', () => {
    Object.defineProperty(dom.window, 'matchMedia', { value: () => ({ matches: true }), configurable: true });
    const hero = setupWheel({ wheel: true, variant: 'hero' });
    const vertical = setupWheel({ wheel: true, variant: 'full-screen' });
    try {
      expect(hero.wheel().defaultPrevented).toBe(true);
      expect(hero.scroll).toHaveBeenLastCalledWith({ left: expect.any(Number), behavior: 'auto' });
      expect(vertical.wheel().defaultPrevented).toBe(false);
      expect(vertical.scroll).not.toHaveBeenCalled();
    } finally { hero.carousel.destroy(); vertical.carousel.destroy(); }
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

  test('hero variant keeps container or capped width under reduced motion', () => {
    const carousel = createCarousel({ variant: 'hero', slides });
    sized(carousel, 600, 200);
    carousel.addSlide({ image: 'd.jpg' });
    const items = carousel.element.querySelectorAll<HTMLElement>('.mtrl-carousel__item');
    expect(items[0]!.style.width).toBe('600px');
  });

  test('hero-center variant keeps container or capped width under reduced motion', () => {
    const carousel = createCarousel({ variant: 'hero-center', slides });
    sized(carousel, 600, 200);
    carousel.addSlide({ image: 'd.jpg' });
    const items = carousel.element.querySelectorAll<HTMLElement>('.mtrl-carousel__item');
    expect(items[0]!.style.width).toBe('600px');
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
});

