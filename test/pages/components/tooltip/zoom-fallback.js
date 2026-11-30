// test/pages/components/tooltip/zoom-fallback.js — a tooltip shown for a
// target inside a shadow root under a zoomed ancestor, on the engine's
// currentCSSZoom path and on the computed-style fallback the older engines
// take.
import { scenario } from "../../shared/harness.js";
import { zoomFallbackChrome } from "../../shared/zoom-fallback.js";
import { createTooltip } from "../../../../dist/components/tooltip/index.js";
import { DEFAULT_OFFSET } from "../../../../dist/components/tooltip/types.js";

export function mountTooltipZoomFallback(section) {
  let tip;
  let target;
  let chrome;
  return scenario(section, {
    title: "Tooltip inside a shadow root under ancestor zoom",
    lookFor: "hover or focus the button inside the shadow frame at each zoom; switch the fallback and show it again",
    expected: "the tooltip sits a 4dp-times-zoom gap above the button, centred on it, at every zoom, with the fallback on or off",
    measure: () => {
      if (!tip || !tip.isVisible()) return "Tooltip hidden - hover or focus the button";
      const box = target.getBoundingClientRect();
      const surface = tip.element.getBoundingClientRect();
      const gap = box.top - surface.bottom;
      const centre = (surface.left + surface.right - box.left - box.right) / 2;
      const signed = (value) => (Math.abs(value) < 0.005 ? 0 : value).toFixed(2);
      return `${chrome.zoom()}× ${chrome.fallback() ? "fallback" : "native"} · gap ${signed(gap)} px (expected ${signed(chrome.zoom() * DEFAULT_OFFSET)}) · centre Δ ${signed(centre)} px`;
    },
    mount: (body) => {
      chrome = zoomFallbackChrome(body);
      target = document.createElement("button");
      target.type = "button";
      target.textContent = "Details";
      target.style.cssText = "width:96px;height:40px";
      tip = createTooltip({ target, text: "Shown across the boundary", position: "top" });
      chrome.shadow.append(target);
    },
  });
}
