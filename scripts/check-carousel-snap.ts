/**
 * The carousel's snap points while slides are added and removed, in a browser.
 * A carousel keeps one snap node per slide. Adding a slide to a mounted
 * carousel used to remove and recreate the node of every slide; it now keeps
 * the ones it has and adds one. `addSlides` adds several slides at once, and
 * removing every slide leaves no snap node behind.
 */
import assert from "node:assert/strict";
import type { Page } from "playwright";

export async function checkCarouselSnapPoints(page: Page): Promise<void> {
  const result = await page.evaluate(async () => {
    type Carousel = {
      element: HTMLElement;
      addSlide: (slide: unknown) => unknown;
      addSlides?: (slides: unknown[]) => unknown;
      removeSlide: (index: number) => unknown;
      destroy: () => void;
    };
    const create = (window as unknown as { createCarousel: (config: unknown) => Carousel }).createCarousel;
    const frames = (): Promise<void> => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done())));
    const slide = (index: number) => ({ title: `Slide ${index}` });
    const host = document.createElement("div");
    host.style.width = "800px";
    document.body.append(host);
    const carousel = create({ variant: "multi-browse", slides: [slide(0), slide(1), slide(2)] });
    host.append(carousel.element);
    await frames();

    const snaps = (): Element[] => [...carousel.element.querySelectorAll(".mtrl-carousel__snap")];
    let created = 0;
    const observer = new MutationObserver((records) => {
      for (const record of records) {
        for (const node of record.addedNodes) {
          if (node instanceof Element && node.classList.contains("mtrl-carousel__snap")) created++;
        }
      }
    });
    observer.observe(carousel.element, { childList: true, subtree: true });

    const before = snaps();
    carousel.addSlide(slide(3));
    await frames();
    const afterOne = snaps();
    const one = { count: afterOne.length, kept: before.every((node) => afterOne.includes(node)), created };

    created = 0;
    const hasAddSlides = typeof carousel.addSlides === "function";
    if (hasAddSlides) carousel.addSlides!([slide(4), slide(5), slide(6)]);
    await frames();
    const many = { hasAddSlides, count: snaps().length, created };

    for (let index = snaps().length - 1; index >= 0; index--) carousel.removeSlide(index);
    await frames();
    const left = snaps().length;

    observer.disconnect();
    carousel.destroy();
    host.remove();
    return { start: before.length, one, many, left };
  });

  assert.deepEqual(
    result,
    {
      start: 3,
      one: { count: 4, kept: true, created: 1 },
      many: { hasAddSlides: true, count: 7, created: 3 },
      left: 0,
    },
    "the carousel's snap points were recreated, miscounted or left behind while slides were added and removed",
  );
}
