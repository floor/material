import { scenario } from "../../shared/harness.js";
import { createSearch } from "../../../../dist/components/search/index.js";

export function mountSearchZoom(section) {
  let search;
  let frame;
  return scenario(section, {
    title: "Docked search under CSS zoom",
    lookFor: "choose a zoom and open search, then scroll or resize the window",
    expected: "the opened view keeps the bar's left edge, top edge and width",
    measure: () => {
      if (!search?.isExpanded()) return "Search closed";
      const bar = search.element.getBoundingClientRect();
      const view = search.element.querySelector(".mtrl-search__surface").getBoundingClientRect();
      const signed = (value) => (Math.abs(value) < 0.005 ? 0 : value).toFixed(2);
      return `${frame.style.zoom}× · left Δ ${signed(view.left - bar.left)} px · top Δ ${signed(view.top - bar.top)} px · width Δ ${signed(view.width - bar.width)} px`;
    },
    mount: (body) => {
      const label = document.createElement("label");
      label.textContent = "Ancestor zoom ";
      const scale = document.createElement("select");
      for (const value of ["0.64", "0.75", "1", "1.25", "2"]) scale.add(new Option(`${value}×`, value));
      label.append(scale);
      frame = document.createElement("div");
      frame.style.cssText = "width: 380px; max-width: 100%; margin-block-start: 12px";
      frame.style.zoom = scale.value;
      scale.addEventListener("change", () => {
        search.collapse();
        frame.style.zoom = scale.value;
      });
      search = createSearch({ placeholder: "Find a place", suggestions: ["Library", "Market", "Park"] });
      frame.append(search.element);
      body.append(label, frame);
    },
  });
}
