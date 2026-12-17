import type { DrawerConfig, DrawerComponent } from "../../src/components/drawer/types";
import { CONFORMANCE_PROPERTIES, type Case, type Part } from "./measure";
import { measureNavigation, type NavigationCase } from "./navigation-fixture";

type Config = NavigationCase & Pick<DrawerConfig, "variant" | "dense" | "position" | "ripple">;

const mount: Case["mount"] = (mtrl, host, data) => {
  const { variant, direction, selected, disabled, dense, position, ripple = true } = data as Config;
  const page = window as Window & { conformanceDrawer?: DrawerComponent };
  page.conformanceDrawer?.destroy();
  document.documentElement.dir = direction;
  host.style.height = "500px";
  const icon = '<svg viewBox="0 0 24 24"><path d="M4 4h16v16H4z"/></svg>';
  const create = mtrl.createDrawer as unknown as (config: DrawerConfig) => DrawerComponent;
  const drawer = create({
    variant, open: true, position, dense, ripple, headline: "Navigation",
    items: [
      { id: "home", label: "Home", icon, badge: "3", active: selected, disabled },
      { id: "trips", label: "Trips", icon, active: !selected },
      { type: "divider" },
      { id: "more", label: "More", expanded: true, items: [{ id: "saved", label: "Saved", icon }] },
      { type: "section", label: "Categories" },
    ],
  });
  page.conformanceDrawer = drawer;
  host.append(drawer.element);
  const first = drawer.element.querySelector('[data-id="home"]');
  if (!first || first.hasAttribute("aria-current") !== selected || first.hasAttribute("aria-disabled") !== disabled) {
    throw new Error("Unexpected drawer selection or disabled state");
  }
};

const item = '.mtrl-drawer__item[data-id="home"]';
const indicator = `${item} .mtrl-drawer__active-indicator`;
const parts: Part[] = [
  { name: "container", selector: ".mtrl-drawer__sheet" },
  { name: "root", selector: ".mtrl-drawer" },
  { name: "items", selector: ".mtrl-drawer__items" },
  { name: "item", selector: item },
  { name: "ripple", selector: `${item} .mtrl-ripple` },
  { name: "indicator", selector: indicator },
  { name: "indicatorFill", selector: indicator, pseudo: "::before" },
  { name: "layer", selector: indicator, pseudo: "::after" },
  { name: "target", selector: item, pseudo: "::after" },
  { name: "label", selector: `${item} .mtrl-drawer__item-label` },
  { name: "icon", selector: `${item} .mtrl-drawer__item-icon svg` },
  { name: "badge", selector: `${item} .mtrl-drawer__item-badge` },
  { name: "headline", selector: ".mtrl-drawer__headline" },
  { name: "section", selector: ".mtrl-drawer__section-label" },
  { name: "child", selector: ".mtrl-drawer__item--child" },
  { name: "chevron", selector: ".mtrl-drawer__item-chevron svg" },
  { name: "divider", selector: ".mtrl-drawer__divider" },
  { name: "backdrop", selector: ".mtrl-drawer__scrim" },
  { name: "second", selector: '.mtrl-drawer__item[data-id="trips"]' },
];

const destinationParts: Part[] = [
  ...parts,
  { name: "label-text", selector: `${item} .mtrl-drawer__item-label` },
  { name: "state-layer", selector: indicator, pseudo: "::after" },
  { name: "large-badge-label", selector: `${item} .mtrl-drawer__item-badge` },
];
const destination = { variant: "standard", scheme: "light", direction: "ltr", disabled: false } as const;
const destinationProperties = [...CONFORMANCE_PROPERTIES, "fill"];
const destinationCases: Case[] = [];
for (const selected of [true, false]) {
  const selection = selected ? "selected" : "unselected";
  for (const [state, selector] of [
    ["rest", ":not(:hover,:focus-visible,:active)"],
    ["focus", ":focus-visible"],
    ["hover", ":hover"],
    ["pressed", ":active"],
  ] as const) {
    destinationCases.push({
      id: `probe-gap/destination/${selection}/${state}`,
      mount, state,
      // The public ripple opt-out paints a persistent state layer while held.
      config: { ...destination, selected, toggle: true, state, ripple: state !== "pressed" },
      properties: destinationProperties,
      parts: [
        ...destinationParts,
        { name: "interaction", selector: item + selector },
        { name: "verifiedState", selector: item + selector },
      ],
      stateProbe: {
        target: { selector: item }, selection,
        selectionMarker: { selector: item + (selected ? '[aria-current="page"]' : ":not([aria-current])") },
      },
    });
  }
}
destinationCases.push({
  id: "probe-gap/surface-and-badge/rest",
  mount,
  config: { ...destination, selected: false, state: "rest" },
  properties: destinationProperties,
  parts: [{ name: "interactionTarget", selector: item }, ...destinationParts],
  stateProbe: { target: { selector: item } },
  declaredGaps: [{
    part: "surface-tint-layer",
    reason: "The drawer sheet paints its own surface fill. The modal scrim paints outside the sheet and there is no separate surface tint layer.",
    disposition: "literal",
  }],
});

const surface = ".mtrl-drawer--modal.mtrl-drawer--open .mtrl-drawer__sheet";
destinationCases.push({
  id: "literal/modal-surface/rest",
  mount,
  // The driver parks the pointer at the start edge before proving rest.
  config: { ...destination, variant: "modal", position: "end", selected: true, state: "rest" },
  properties: destinationProperties,
  parts: [{ name: "interactionTarget", selector: surface }, ...parts],
  stateProbe: { target: { selector: surface } },
});

await measureNavigation({
  component: "drawer", mount, item,
  additionalCases: destinationCases,
  variants: {
    standard: { config: { variant: "standard" }, parts },
    modal: { config: { variant: "modal" }, parts },
    dense: { config: { variant: "standard", dense: true }, parts, geometryOnly: true },
    "modal-end": { config: { variant: "modal", position: "end" }, parts, geometryOnly: true },
    "modal-bottom": { config: { variant: "modal", position: "bottom" }, parts, geometryOnly: true },
  },
});
