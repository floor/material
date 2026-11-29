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

import { createCarousel, type CarouselConfig, type CarouselEvents, type CarouselChangePayload } from '../../../src/components/carousel';
import { setComponentDefaults } from '../../../src/core/config/global';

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

  // One snap node per slide, kept from one layout to the next.
  describe('snap nodes', () => {
    const snaps = (carousel: ReturnType<typeof createCarousel>): HTMLElement[] =>
      [...carousel.element.querySelectorAll<HTMLElement>('.mtrl-carousel__snap')];
    const place = (node: HTMLElement): string => `${node.style.left}|${node.style.right}|${node.style.top}`;
    const labels = (carousel: ReturnType<typeof createCarousel>): (string | null)[] =>
      [...carousel.element.querySelectorAll('.mtrl-carousel__item')].map((item) => item.getAttribute('aria-label'));
    const many = Array.from({ length: 100 }, (_, i) => ({ image: `${i}.jpg`, title: `Slide ${i}` }));

    test('adding slides one at a time keeps the nodes it has and adds one each', () => {
      const carousel = createCarousel({ slides: [many[0]!] });
      document.body.appendChild(carousel.element);
      sized(carousel, 600);
      carousel.addSlide(many[1]!);
      const kept = snaps(carousel);
      expect(kept.length).toBe(2);

      // Every node ever put in the track, by the insertions the track sees.
      const track = carousel.element.querySelector('.mtrl-carousel__track') as HTMLElement;
      const created = new Set<Node>(kept);
      const append = track.appendChild.bind(track);
      track.appendChild = (<T extends Node>(node: T): T => {
        for (const child of node.nodeType === 11 ? [...node.childNodes] : [node]) {
          if ((child as HTMLElement).classList?.contains('mtrl-carousel__snap')) created.add(child);
        }
        return append(node);
      }) as typeof track.appendChild;

      for (const slide of many.slice(2)) carousel.addSlide(slide);
      const all = snaps(carousel);
      expect(all.length).toBe(100);
      expect(created.size).toBe(100);
      expect(all.slice(0, 2)).toEqual(kept);
      carousel.destroy();
    });

    test('removing slides removes their nodes, and the last one leaves none and no track size', () => {
      const carousel = createCarousel({ slides: many.slice(0, 3) });
      document.body.appendChild(carousel.element);
      sized(carousel, 600);
      carousel.addSlide(many[3]!);
      const track = carousel.element.querySelector('.mtrl-carousel__track') as HTMLElement;
      expect(snaps(carousel).length).toBe(4);
      expect(track.style.width).not.toBe('');

      carousel.removeSlide(0);
      expect(snaps(carousel).length).toBe(3);
      for (let left = 3; left > 0; left--) carousel.removeSlide(0);
      expect(snaps(carousel).length).toBe(0);
      expect(track.style.width).toBe('');
      expect(track.style.height).toBe('');

      // And it fills again from empty.
      carousel.addSlide(many[0]!);
      expect(snaps(carousel).length).toBe(1);
      expect(track.style.width).not.toBe('');
      carousel.destroy();
    });

    test('addSlides gives the labels, the selection and the snap positions that one at a time gives', () => {
      const build = (fill: (carousel: ReturnType<typeof createCarousel>) => void) => {
        const carousel = createCarousel({ slides: many.slice(0, 2) });
        document.body.appendChild(carousel.element);
        sized(carousel, 600);
        fill(carousel);
        return carousel;
      };
      const added = [{ image: 'x.jpg' }, ...many.slice(2, 12), { image: 'y.jpg', alt: 'Why' }];
      const oneByOne = build((carousel) => { for (const slide of added) carousel.addSlide(slide); });
      const bulk = build((carousel) => { expect(carousel.addSlides(added)).toBe(carousel); });

      expect(labels(bulk)).toEqual(labels(oneByOne));
      expect(labels(bulk).length).toBe(14);
      expect(bulk.getCurrentSlide()).toBe(oneByOne.getCurrentSlide());
      expect(snaps(bulk).map(place)).toEqual(snaps(oneByOne).map(place));

      // In the middle, and nothing at all.
      const middle = build((carousel) => { carousel.addSlides([{ image: 'm.jpg', title: 'Middle' }], 1).addSlides([]); });
      expect(labels(middle)).toEqual(['Slide 0', 'Middle', 'Slide 1']);
      expect(snaps(middle).length).toBe(3);
      for (const carousel of [oneByOne, bulk, middle]) carousel.destroy();
    });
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

  // `class` keeps the type it had: code that reads it from a carousel config
  // as a string still compiles. The base config's list form is not taken
  // here; it would change what a consumer reads.
  test('class is a string in the config type, as before', () => {
    const config: CarouselConfig = { slides, class: 'wide' };
    const read: string | undefined = config.class;
    expect(read).toBe('wide');
    // @ts-expect-error a list of classes is not part of the carousel's config type
    const list: CarouselConfig = { slides, class: ['wide'] };
    expect(list.slides).toBe(slides);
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


// What a scroll event tells each slide. The layout keeps what a slide was last
// told as numbers and writes a style only when its own number changes, so
// these hold it to two things: a carousel scrolled step by step ends where a
// fresh one scrolled straight there does, and a style whose value did not
// change is not written again.
describe('carousel scroll layout: what a slide is told', () => {
  const many = Array.from({ length: 12 }, (_, i) => ({ title: `Slide ${i}` }));
  const mount = (config: Parameters<typeof createCarousel>[0] = {}) => {
    const carousel = createCarousel({ slides: many.slice(0, 11), ...config });
    const scroller = sized(carousel, 800, 500);
    document.body.append(carousel.element);
    // A change to the slides is what lays a sized carousel out in JSDOM.
    carousel.addSlide(many[11]!);
    const items = [...carousel.element.querySelectorAll<HTMLElement>('.mtrl-carousel__item')];
    return { carousel, scroller, items };
  };
  const scrollTo = (scroller: HTMLElement, position: number, vertical = false) => {
    if (vertical) scroller.scrollTop = position;
    else scroller.scrollLeft = position;
    scroller.dispatchEvent(new dom.window.Event('scroll'));
  };
  const told = (item: HTMLElement, vertical = false) => {
    const numbers = (item.style.transform.match(/-?\d+(\.\d+)?(e-?\d+)?/g) ?? []).map(Number);
    return {
      hidden: item.style.visibility === 'hidden',
      start: (vertical ? numbers[2] : numbers[1]) ?? 0,
      inset: Number.parseFloat((item.style.getPropertyValue('--mtrl-carousel-inset').match(/-?\d+(\.\d+)?(e-?\d+)?(?=px)/) ?? ['0'])[0]!),
      fade: Number.parseFloat(item.style.getPropertyValue('--mtrl-carousel-fade') || '1'),
    };
  };
  const positions = [0, 40, 163, 700, 1500, 2400, 1500, 700, 163, 41, 40, 0, 333, 333, 1200];

  for (const variant of ['multi-browse', 'hero', 'hero-center', 'uncontained', 'full-screen'] as const) {
    test(`${variant}: scrolled step by step, every slide is where a fresh carousel scrolled straight there puts it`, () => {
      const vertical = variant === 'full-screen';
      const stepped = mount({ variant });
      let shown = 0;
      for (const position of positions) {
        scrollTo(stepped.scroller, position, vertical);
        const fresh = mount({ variant });
        scrollTo(fresh.scroller, position, vertical);
        stepped.items.forEach((item, index) => {
          const a = told(item, vertical);
          const b = told(fresh.items[index]!, vertical);
          expect(a.hidden).toBe(b.hidden);
          if (a.hidden) return;
          shown++;
          // A style is rewritten when its value moves by a hundredth of a pixel
          // (a thousandth, for the fade): no further apart than that step.
          expect(Math.abs(a.start - b.start)).toBeLessThanOrEqual(0.0101);
          expect(Math.abs(a.inset - b.inset)).toBeLessThanOrEqual(0.0101);
          expect(Math.abs(a.fade - b.fade)).toBeLessThanOrEqual(0.0011);
        });
        fresh.carousel.destroy();
        fresh.carousel.element.remove();
      }
      expect(shown).toBeGreaterThan(positions.length);
      stepped.carousel.destroy();
      stepped.carousel.element.remove();
    });
  }

  test('a scroll event that moves nothing writes no style', () => {
    const { carousel, scroller, items } = mount();
    scrollTo(scroller, 163);
    const observer = new dom.window.MutationObserver(() => {});
    for (const item of items) observer.observe(item, { attributes: true, attributeFilter: ['style'] });
    scrollTo(scroller, 163);
    scrollTo(scroller, 163);
    expect(observer.takeRecords().length).toBe(0);
    observer.disconnect();
    carousel.destroy();
    carousel.element.remove();
  });

  // getElements() hands the slides out, so a page can write on them. The
  // styles the layout owns are put right the next time the slide moves, and
  // when it comes back into view.
  const spoil = (item: HTMLElement) => {
    item.style.visibility = 'hidden';
    item.style.clipPath = 'inset(50%)';
    item.style.setProperty('--mtrl-carousel-inset', '0 99px');
    item.style.setProperty('--mtrl-carousel-fade', '0.123');
  };
  const owned = (item: HTMLElement) => ({
    visibility: item.style.visibility,
    clipPath: item.style.clipPath,
    inset: item.style.getPropertyValue('--mtrl-carousel-inset'),
    fade: item.style.getPropertyValue('--mtrl-carousel-fade'),
  });

  test('styles written on a slide from outside are put right once the scroll has settled', async () => {
    const { carousel, scroller, items } = mount();
    scrollTo(scroller, 400);
    const shown = items.filter((item) => !told(item).hidden);
    expect(shown.length).toBeGreaterThan(1);
    shown.forEach(spoil);
    scrollTo(scroller, 403);
    // The scroll stops here. A moment later every slide is told everything again.
    await new Promise((resolve) => setTimeout(resolve, 500));
    const fresh = mount();
    scrollTo(fresh.scroller, 403);
    for (const item of shown) {
      const twin = fresh.items[items.indexOf(item)]!;
      expect(owned(item)).toEqual(owned(twin));
      expect(told(item)).toEqual(told(twin));
    }
    for (const made of [fresh.carousel, carousel]) {
      made.destroy();
      made.element.remove();
    }
  });

  test('while the scroll goes on, nothing is rewritten for a slide whose value did not change; destroy drops the pending heal', async () => {
    const { carousel, scroller, items } = mount();
    scrollTo(scroller, 400);
    const shown = items.filter((item) => !told(item).hidden);
    shown.forEach(spoil);
    // Still scrolling: every 100 ms the position moves on, so the heal waits.
    for (let step = 1; step <= 4; step++) {
      await new Promise((resolve) => setTimeout(resolve, 100));
      scrollTo(scroller, 400 + step);
    }
    expect(shown.some((item) => item.style.getPropertyValue('--mtrl-carousel-fade') === '0.123')).toBe(true);
    carousel.destroy();
    await new Promise((resolve) => setTimeout(resolve, 500));
    expect(shown.some((item) => item.style.getPropertyValue('--mtrl-carousel-fade') === '0.123')).toBe(true);
    carousel.element.remove();
  });

  test('styles written on a slide from outside are put right when the slide comes back into view', () => {
    const { carousel, scroller, items } = mount();
    const last = items[items.length - 1]!;
    scrollTo(scroller, 1500);
    const atEnd = owned(last);
    expect(atEnd.visibility).toBe('');
    spoil(last);
    scrollTo(scroller, 0);
    expect(last.style.visibility).toBe('hidden');
    last.style.clipPath = 'inset(50%)';
    scrollTo(scroller, 1500);
    expect(owned(last)).toEqual(atEnd);
    carousel.destroy();
    carousel.element.remove();
  });

  // What a slide is told, written out by hand: the figures are the same with
  // the layout as it was before numbers replaced the string key, read once
  // from both. Each write the layout makes has a value here that no code in
  // the library computed for this test.
  const expected: Array<[variant: 'multi-browse' | 'hero' | 'full-screen', position: number, slides: Array<[start: number, inset: number, fade: string]>]> = [
    ['multi-browse', 400, [[-164.2, 135, '0.015'], [-59.5, 52.5, '0.617'], [176, 0, '1.000'], [429.78, 34.22, '0.750'], [590.89, 92.67, '0.324'], [658.61, 127.61, '0.069']]],
    ['hero', 300, [[-153.55, 146.45, '0.609'], [244.53, 215.47, '0.425'], [423.97, 365.08, '0.026'], [483, 371, '0.011']]],
    ['full-screen', 250, [[-131.3, 118.7, '0.516'], [139.7, 126.3, '0.484'], [297.6, 245, '0.000']]],
  ];
  for (const [variant, position, slides] of expected) {
    test(`${variant} at ${position}: each slide's transform, clip, inset and fade are the expected ones`, () => {
      const vertical = variant === 'full-screen';
      const { carousel, scroller, items } = mount({ variant });
      scrollTo(scroller, position, vertical);
      const numbers = (text: string): number[] => (text.match(/-?\d+(\.\d+)?(e-?\d+)?/g) ?? []).map(Number);
      slides.forEach(([start, inset, fade], index) => {
        const item = items[index]!;
        expect(item.style.visibility).toBe('');
        // translate3d(x, y, 0): the axis that moves, and nothing on the other.
        expect(item.style.transform.startsWith('translate3d(')).toBe(true);
        const [, x, y] = numbers(item.style.transform) as [number, number, number];
        expect(vertical ? y : x).toBeCloseTo(start, 2);
        expect(vertical ? x : y).toBe(0);
        // The custom property: `0 <inset>px`, or `<inset>px 0` when vertical.
        const property = item.style.getPropertyValue('--mtrl-carousel-inset');
        expect(property.endsWith(vertical ? 'px 0' : 'px')).toBe(true);
        expect(property.startsWith('0 ')).toBe(!vertical);
        expect(numbers(vertical ? property.replace(/ 0$/, '') : property.replace(/^0 /, ''))[0]).toBeCloseTo(inset, 2);
        // The clip: none for a whole slide, else the same inset on the scroll axis.
        if (inset === 0) {
          expect(item.style.clipPath).toBe('');
        } else {
          expect(item.style.clipPath.startsWith(vertical ? 'inset(' : 'inset(0 ')).toBe(true);
          expect(item.style.clipPath).toContain(vertical ? 'px 0 round ' : 'px round ');
          expect(numbers(item.style.clipPath.slice(vertical ? 6 : 8).split('px')[0]!)[0]).toBeCloseTo(inset, 2);
        }
        expect(item.style.getPropertyValue('--mtrl-carousel-fade')).toBe(fade);
      });
      carousel.destroy();
      carousel.element.remove();
    });
  }

  test('a slide out of view is hidden, and one in view is not', () => {
    const { carousel, scroller, items } = mount();
    scrollTo(scroller, 0);
    expect(items[0]!.style.visibility).toBe('');
    expect(items[items.length - 1]!.style.visibility).toBe('hidden');
    carousel.destroy();
    carousel.element.remove();
  });

  test('a slide that leaves the view and comes back is shown again where it was', () => {
    const { carousel, scroller, items } = mount();
    // The last slide: out of view at the start, in view at the end.
    const last = items[items.length - 1]!;
    expect(told(last).hidden).toBe(true);
    scrollTo(scroller, 1500);
    const atEnd = told(last);
    expect(atEnd.hidden).toBe(false);
    scrollTo(scroller, 0);
    expect(told(last).hidden).toBe(true);
    scrollTo(scroller, 1500);
    expect(told(last)).toEqual(atEnd);
    carousel.destroy();
    carousel.element.remove();
  });
});
