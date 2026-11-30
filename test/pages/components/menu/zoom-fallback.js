// test/pages/components/menu/zoom-fallback.js — a menu opened from inside a
// shadow root under a zoomed ancestor, on the engine's currentCSSZoom path
// and on the computed-style fallback the older engines take.
import { scenario } from "../../shared/harness.js";
import { zoomFallbackChrome } from "../../shared/zoom-fallback.js";
import { createMenu } from "../../../../dist/index.js";

export function mountMenuZoomFallback(section) {
  let menu;
  let opener;
  let chrome;
  return scenario(section, {
    title: "Menu inside a shadow root under ancestor zoom",
    lookFor: "choose a zoom and open the menu from the button inside the shadow frame; switch the fallback and reopen it",
    expected: "the menu's left edge meets the button's and it opens just below, at every zoom, with the fallback on or off",
    measure: () => {
      if (!menu || !menu.element.classList.contains("mtrl-menu--visible")) return "Menu closed - open it";
      const button = opener.getBoundingClientRect();
      const surface = menu.element.getBoundingClientRect();
      const signed = (value) => (Math.abs(value) < 0.005 ? 0 : value).toFixed(2);
      return `${chrome.zoom()}× ${chrome.fallback() ? "fallback" : "native"} · left Δ ${signed(surface.left - button.left)} px · top Δ ${signed(surface.top - button.bottom)} px`;
    },
    mount: (body) => {
      chrome = zoomFallbackChrome(body);
      const spacer = document.createElement("div");
      spacer.style.height = "80px";
      opener = document.createElement("button");
      opener.type = "button";
      opener.textContent = "Open";
      opener.style.cssText = "height:40px;padding:0 16px";
      menu = createMenu({ opener, items: [{ text: "One" }, { text: "Two" }, { text: "Three" }] });
      chrome.shadow.append(spacer, opener, menu.element);
    },
  });
}
