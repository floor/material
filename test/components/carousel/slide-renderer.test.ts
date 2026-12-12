// The engine used to build a slide by a second withSlides, then label it
// again at mount. The module-level renderer has to produce that same element.
import { describe, test, expect, beforeEach, afterEach } from "bun:test";
import { JSDOM } from "jsdom";
import { snapshotGlobals, restoreGlobals } from "../../dom-globals";
import { createSlideElement, withSlides } from "../../../src/components/carousel/features/slides";
import { createCarousel } from "../../../src/components/carousel";
import type { CarouselSlide } from "../../../src/components/carousel/types";

let dom: JSDOM;
// bun test shares one global object across files: put the swapped realm back
// exactly as found, even if close() throws.
const GLOBALS = ["window", "document", "HTMLElement", "Element", "Node"] as const;
let saved: ReturnType<typeof snapshotGlobals>;

beforeEach(() => {
  saved = snapshotGlobals(GLOBALS);
  dom = new JSDOM("<!DOCTYPE html><html><body></body></html>", { url: "http://localhost/", pretendToBeVisual: true });
  const g = globalThis as any;
  g.window = dom.window;
  g.document = dom.window.document;
  g.HTMLElement = dom.window.HTMLElement;
  g.Element = dom.window.Element;
  g.Node = dom.window.Node;
  Object.defineProperty(dom.window.HTMLElement.prototype, "clientWidth", { get: () => 360, configurable: true });
  Object.defineProperty(dom.window.HTMLElement.prototype, "clientHeight", { get: () => 200, configurable: true });
});

afterEach(() => {
  try {
    dom.window.close();
  } finally {
    restoreGlobals(saved);
  }
});

const prefix = "mtrl-carousel";
const getClass = (name: string) => `mtrl-${name}`;

/** What the engine writes at mount, over the index, the name and the image loading. */
const labelAtMount = (element: HTMLElement, slide: CarouselSlide, index: number, total: number): void => {
  const name = slide.title?.trim() || slide.alt?.trim();
  element.dataset.index = String(index);
  element.setAttribute("aria-label", `${name ? `${name}, ` : ""}${index + 1} of ${total}`);
  element.querySelector(`.${prefix}__image`)?.setAttribute("loading", slide.loading ?? (index === 0 ? "eager" : "lazy"));
};

const makerElement = (slide: CarouselSlide, index: number): HTMLElement => {
  const host = document.createElement("div");
  const maker = withSlides({ slides: [] })({ element: host, getClass });
  maker.slides.addSlide(slide);
  const element = maker.slideElements[0]!;
  maker.slides.removeSlide(0);
  return element;
};

const markup = (element: HTMLElement): string => {
  const clone = element.cloneNode(true) as HTMLElement;
  clone.removeAttribute("style");
  return clone.outerHTML;
};

const cases: Array<{ name: string; slide: CarouselSlide; index: number; total: number }> = [
  {
    name: "image, title, description and button",
    slide: {
      image: "a.jpg",
      title: "Alpha",
      alt: "A picture",
      description: "First",
      buttonText: "Open",
      buttonUrl: "/a",
      width: 640,
      height: 360,
      decoding: "async",
      loading: "eager",
    },
    index: 2,
    total: 5,
  },
  {
    name: "a title and the default loading",
    slide: { image: "b.jpg", title: "Beta" },
    index: 0,
    total: 3,
  },
  {
    name: "no name of its own",
    slide: { image: "c.jpg", alt: "  " },
    index: 1,
    total: 3,
  },
  {
    name: "a content string",
    slide: { content: "<p>Custom</p>" },
    index: 3,
    total: 4,
  },
];

describe("slide renderer", () => {
  test("withSlides stays exported", () => {
    expect(typeof withSlides).toBe("function");
  });

  for (const { name, slide, index, total } of cases) {
    test(`${name}: the maker and the renderer match after the mount label`, () => {
      const passed = { ...slide, loading: slide.loading ?? (index === 0 ? "eager" : "lazy") } as CarouselSlide;
      const made = makerElement(passed, index);
      const rendered = createSlideElement(prefix, passed, index);

      expect(rendered.getAttribute("aria-label")).toBeNull();
      expect(rendered.dataset.index).toBeUndefined();
      // The maker's one slide is labelled as its only item. Mount replaces that.
      expect(made.dataset.index).toBe("0");
      expect(made.getAttribute("aria-label")).toBeTruthy();

      labelAtMount(made, slide, index, total);
      labelAtMount(rendered, slide, index, total);
      expect(markup(rendered)).toBe(markup(made));
      expect([...rendered.children].map((child) => child.className)).toEqual([...made.children].map((child) => child.className));
    });
  }

  test("a content node is the slide's only child, in either path", () => {
    const nodeFor = () => {
      const node = document.createElement("p");
      node.textContent = "Owned";
      return node;
    };
    const made = makerElement({ content: nodeFor() }, 0);
    const rendered = createSlideElement(prefix, { content: nodeFor() }, 0);
    expect(rendered.children).toHaveLength(1);
    expect(rendered.children[0]!.outerHTML).toBe(made.children[0]!.outerHTML);
  });

  test("a data:image URL paints, and an https image keeps its URL", () => {
    const dataUrl = "data:image/png;base64,iVBORw0KGgo=";
    const dataImg = createSlideElement(prefix, { image: dataUrl, title: "Data" }, 0).querySelector("img") as HTMLImageElement;
    expect(dataImg.getAttribute("src")).toBe(dataUrl);

    const httpsImg = createSlideElement(prefix, { image: "https://example.test/a.jpg", title: "Web" }, 0).querySelector("img") as HTMLImageElement;
    expect(httpsImg.getAttribute("src")).toBe("https://example.test/a.jpg");
  });

  test("a mounted carousel's slide matches the renderer after the mount label", () => {
    const slides = [
      { image: "a.jpg", title: "Alpha" },
      { image: "b.jpg", title: "Beta" },
      { title: "Gamma" },
    ];
    const carousel = createCarousel({ variant: "multi-browse", slides });
    const item = carousel.element.querySelector('.mtrl-carousel__item[data-index="0"]') as HTMLElement;
    expect(item).toBeTruthy();
    const rendered = createSlideElement(prefix, { ...slides[0], loading: "eager" }, 0);
    labelAtMount(rendered, slides[0]!, 0, slides.length);
    expect(markup(item)).toBe(markup(rendered));
    expect(item.getAttribute("aria-label")).toBe("Alpha, 1 of 3");
  });
});
