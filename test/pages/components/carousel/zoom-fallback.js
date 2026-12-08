// test/pages/components/carousel/zoom-fallback.js — a carousel dragged
// inside a shadow root under a zoomed ancestor, on the engine's
// currentCSSZoom path and on the computed-style fallback the older engines
// take.
import { scenario } from "../../shared/harness.js";
import { zoomFallbackChrome } from "../../shared/zoom-fallback.js";
import { createCarousel } from "../../../../dist/components/carousel/index.js";

export function mountCarouselZoomFallback(section) {
  let chrome;
  let lastDrag = null;
  return scenario(section, {
    title: "Carousel drag inside a shadow root under ancestor zoom",
    lookFor: "drag the strip inside the shadow frame left and right by a slide width, at each zoom; switch the fallback and drag again",
    expected: "the strip follows the pointer one to one as the page sees it, at every zoom, with the fallback on or off",
    measure: () => {
      if (!lastDrag) return "No drag yet - drag the strip";
      const signed = (value) => (Math.abs(value) < 0.005 ? 0 : value).toFixed(1);
      return `${chrome.zoom()}× ${chrome.fallback() ? "fallback" : "native"} · pointer ${signed(lastDrag.pointer)} px · strip ${signed(lastDrag.strip)} px`;
    },
    mount: (body) => {
      chrome = zoomFallbackChrome(body);
      const slides = Array.from({ length: 6 }, (_, i) => ({
        image: `slides/slide-${i + 1}.svg`,
        alt: `Slide ${i + 1}`,
      }));
      const carousel = createCarousel({ variant: "multi-browse", gap: 8, padding: 16, slides });
      carousel.element.style.cssText = "width:640px;height:240px";
      chrome.shadow.append(carousel.element);
      const scroller = carousel.element.querySelector(".mtrl-carousel__scroller");
      let down = null;
      scroller.addEventListener("pointerdown", (event) => {
        down = { x: event.clientX, scroll: scroller.scrollLeft };
      });
      scroller.addEventListener("pointerup", (event) => {
        if (!down) return;
        lastDrag = {
          pointer: event.clientX - down.x,
          strip: (scroller.scrollLeft - down.scroll) * chrome.zoom(),
        };
        down = null;
      });
    },
  });
}
