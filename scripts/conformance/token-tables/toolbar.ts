import type { ComponentTables } from "../token-tables";

const variants = ["standard", "vibrant"] as const;
const interactions = [
  ["hover", "hover", "hovered"],
  ["focus-visible", "focus", "focused"],
  ["pressed", "pressed", "pressed"],
] as const;

const tables: ComponentTables = {
  parts: {
    container: "bar",
    "docked.container": "root",
    "docked.container.min-spacing": "bar",
    "docked.container.max-spacing": "bar",
    "external-space": "external-space",
    "external-edge": "external-edge",
    "external-padding": "bar",
    button: "icon",
    "label-text": "labelText",
    icon: "iconGlyph",
    "button-icon": "iconGlyph",
    "fab.container": "fab",
    "fab.icon": "fabIcon",
    "fab.between-space": "root",
    "state-layer": "iconLayer",
    "pressed.state-layer": "iconRipple",
  },
  propertyAliases: {
    "container.leading-space": "padding-left",
    "container.trailing-space": "padding-right",
  },
  cases: [
    { match: { scope: "floating" }, fixtureCase: "floating/standard/base/light" },
    { match: { scope: "docked" }, fixtureCase: "docked/standard/base/light" },
    { match: { scope: "docked" }, properties: ["container.max-spacing"], fixtureCase: "docked/standard/center" },
    { match: { scope: "floating", orientation: "horizontal" }, fixtureCase: "floating/standard/base/light" },
    { match: { scope: "floating", orientation: "vertical" }, fixtureCase: "floating/standard/vertical-icons/light" },
    { match: { scope: "floating", group: "fab" }, fixtureCase: "floating/standard/fab-default/light" },
    { match: { scope: "floating", group: "fab", size: "m" }, fixtureCase: "floating/standard/fab-medium/light" },
    ...variants.flatMap(variant => [
      { match: { variant }, fixtureCase: `floating/${variant}/base/light` },
      { match: { variant, scope: "floating" as const }, fixtureCase: `floating/${variant}/base/light` },
      { match: { variant, toggle: "selected" as const }, fixtureCase: `floating/${variant}/icon/selected/rest/light` },
      { match: { variant, state: "disabled" as const }, properties: ["label-text.color", "label-text.opacity"], fixtureCase: `floating/${variant}/label/unselected/disabled/light` },
      { match: { variant, state: "disabled" as const }, fixtureCase: `floating/${variant}/icon/unselected/disabled/light` },
      { match: { variant, scope: "floating" as const, group: "fab" }, fixtureCase: `floating/${variant}/fab-default/light` },
      ...interactions.flatMap(([state, fixtureState]) => [
        { match: { variant, state }, properties: ["label-text.color"], fixtureCase: `floating/${variant}/label/unselected/${fixtureState}/light` },
        { match: { variant, state }, fixtureCase: `floating/${variant}/icon/unselected/${fixtureState}/light` },
        { match: { variant, state, toggle: "selected" as const }, properties: ["label-text.color"], fixtureCase: `floating/${variant}/label/selected/${fixtureState}/light` },
        { match: { variant, state, toggle: "selected" as const }, fixtureCase: `floating/${variant}/icon/selected/${fixtureState}/light` },
      ]),
    ]),
    ...(["selected", "unselected"] as const).map(toggle => ({
      match: { variant: "vibrant", scope: "floating" as const, toggle },
      fixtureCase: `floating/vibrant/icon/${toggle}/rest/light`,
    })),
  ],
  manual: [
    {
      suffix: "docked.container.min-spacing",
      reason: "Bound token (4dp minimum): the catalogue cites it as '4dp (minimum)', which the status rule's limit regex does not read, so the row would status a false drift (#1341).",
    },
    {
      suffix: "docked.container.max-spacing",
      reason: "Bound token (32dp maximum): the catalogue cites it as '32dp (maximum)', which the status rule's limit regex does not read, so the row would status a false drift (#1341).",
    },
    {
      suffix: "floating.vibrant.button.selected.text.color",
      reason: "The grammar reads the token's text segment as a button variant, so the label colour is not placed.",
    },
    {
      suffix: "floating.vibrant.button.unselected.text.color",
      reason: "The grammar reads the token's text segment as a button variant, so the label colour is not placed.",
    },
  ],
};

export default tables;
