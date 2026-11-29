// test/pages/shared/zoom-fallback.js — the shared chrome for the
// zoom-fallback scenes: an ancestor zoom to choose, a switch that removes
// Element.currentCSSZoom from the page (the path the engines before
// Chromium 128, Firefox 126 and Safari 26.4 take), and a shadow-root frame
// inside the zoomed ancestor. The scene's component mounts in the frame's
// shadow root, where a computed-style walk that stops at the root misses
// the ancestor's zoom.
//
// The page's own styles are copied into the shadow root: document rules do
// not cross a shadow boundary, and the factory components inside the root
// need them.

/** The zoom values the scenes offer. */
export const ZOOM_VALUES = ["0.64", "0.75", "1", "1.25", "2"];

/**
 * Mounts the zoom select, the fallback switch and the shadow frame.
 *
 * @param {HTMLElement} body The scenario body to mount the chrome in.
 * @returns {{shadow: ShadowRoot, zoom: () => number, fallback: () => boolean}}
 */
export const zoomFallbackChrome = (body) => {
  const native = Object.getOwnPropertyDescriptor(Element.prototype, "currentCSSZoom");

  const label = document.createElement("label");
  label.textContent = "Ancestor zoom ";
  const scale = document.createElement("select");
  for (const value of ZOOM_VALUES) scale.add(new Option(`${value}×`, value));
  label.append(scale);

  const toggleLabel = document.createElement("label");
  toggleLabel.textContent = "computed-style fallback (currentCSSZoom off) ";
  const toggle = document.createElement("input");
  toggle.type = "checkbox";
  toggleLabel.append(toggle);

  const wrap = document.createElement("div");
  wrap.style.cssText = "margin-block-start: 12px; padding: 16px; zoom: 0.64";
  const host = document.createElement("div");
  host.className = "zoom-fallback-host";
  wrap.append(host);

  const apply = () => {
    wrap.style.zoom = scale.value;
    if (toggle.checked === ("currentCSSZoom" in Element.prototype)) {
      if (toggle.checked) Reflect.deleteProperty(Element.prototype, "currentCSSZoom");
      else if (native) Object.defineProperty(Element.prototype, "currentCSSZoom", native);
    }
  };
  scale.addEventListener("change", apply);
  toggle.addEventListener("change", apply);
  apply();

  body.append(label, document.createElement("br"), toggleLabel, wrap);

  // Document rules stop at the boundary: copy them in so the factory
  // components inside the root keep the page's styles.
  const shadow = host.attachShadow({ mode: "open" });
  const style = document.createElement("style");
  style.textContent = [...document.styleSheets]
    .flatMap((sheet) => {
      try {
        return [...sheet.cssRules].map((rule) => rule.cssText);
      } catch {
        return [];
      }
    })
    .join("\n");
  shadow.append(style);

  return {
    shadow,
    zoom: () => Number(scale.value),
    fallback: () => !("currentCSSZoom" in Element.prototype),
  };
};
