import measuredProbeBindings from "../../conformance/probe-measurement-bindings.json";
import { badgeBindings } from "./badge-bindings";
import { bottomSheetCoverageSpecs } from "./bottom-sheet-bindings";
import { checkboxTailSpecs } from "./checkbox-bindings";
import { chipBaselineCase, chipBaselineRows, chipCoverageSpecs } from "./chips-coverage-bindings";
import { sideSheetCoverageSpecs } from "./side-sheet-bindings";
import { datePickerCoverageSpecs } from "./datepicker-bindings";
import { dialogCoverageSpecs } from "./dialog-bindings";
import { splitButtonCoverageSpecs } from "./split-button-bindings";
import { listCoverageSpecs } from "./list-bindings";
import { loadingIndicatorCoverageSpecs } from "./loading-indicator-bindings";
import { menuCoverageSpecs } from "./menu-bindings";
import { navigationBarCoverageSpecs } from "./navigation-bar-bindings";
import { searchCoverageSpecs } from "./search-bindings";
import { sliderCoverageSpecs } from "./slider-bindings";
import { textFieldCoverageSpecs } from "./text-field-bindings";
import { withTextFieldBaseline } from "./text-field-baseline";
import { timePickerCoverageSpecs } from "./timepicker-bindings";
import { toolbarCoverageSpecs } from "./toolbar-bindings";
import { extendedFabFontBindings } from "./extended-fab-bindings";
import { extendedFabBindings, fabBindings, fabMenuBindings } from "./fab-family-bindings";
import { iconButtonBindings } from "./icon-button-bindings";
import { snackbarBindings } from "./snackbar-bindings";
import type { FixtureBinding, Probe, RowBinding, RowSpec, SpecReference } from "./matrix-types";
import { appendGeneratedRows, generateComponentRows, generatedTokenSpec, loadComponentTables } from "./token-generator";
import publishedSpecs from "../../conformance/spec-values.json";

const height = (part: string): Probe => ({ part, box: "height" });
const width = (part: string): Probe => ({ part, box: "width" });
const css = (part: string, style: string): Probe => ({ part, style });
const colour = (part: string): Probe => css(part, "backgroundColor");
const canvasReading = (property: string): Probe => css("canvas", `--conformance-${property}`);
const corner = (part: string): Probe => css(part, "borderTopLeftRadius");
const outline = (part: string): Probe => ({ part, outline: true });
const inset = (part: string, relativeTo: string, edge: "left" | "right" | "top" | "bottom"): Probe =>
  ({ part, relativeTo, inset: edge });

const gap = (part: string, relativeTo: string, edge: "right" | "bottom"): Probe => ({ part, relativeTo, gap: edge });
const present = (part: string): Probe => ({ part, read: "present" });
const opacity = (part: string): Probe => ({ part, read: "opacity" });
const elevation = (part: string): Probe => ({ part, read: "elevation" });
const sideInsets = (part: string, relativeTo: string): Probe => ({ part, sideInsets: relativeTo });
const different = (part: string, relativeTo: string, axis: "width" | "height" | "aspectRatio"): Probe =>
  ({ part, relativeTo, different: axis });
const widthPair = (part: string, secondCase: string): Probe => ({ part, widthPair: secondCase });

type Spec = RowSpec;
const spec = ([key, property, aspect, fixtureCase, probe, token, variant, m3Token, reference]: Spec): RowBinding =>
  ({ key, property, aspect, case: fixtureCase, probe, token, variant, ...(m3Token && { m3Token }), ...(reference && { spec: reference }) });

const exactSectionCitations = new Set(["text-field", "list", "menu"]);

function fixture(fixtureName: string, name: string, specs: Spec[], id = fixtureName): FixtureBinding {
  const additional = (measuredProbeBindings as Record<string, RowBinding[]>)[id] ?? [];
  const approved = specs.map(spec);
  const tables = loadComponentTables(id);
  if (!tables) return { fixture: fixtureName, id, name, rows: [...approved, ...additional] };
  const existing = new Set(approved.map(row => matrixRowId(id, row.key)));
  const references = publishedSpecs as Record<string, SpecReference & { token?: string }>;
  const tokens = [...existing].flatMap(row => {
    const reference = references[row];
    // These legacy reference sections carry the exact catalogue ID.
    const cited = exactSectionCitations.has(id) ? reference?.section.split(" · ").at(-1) : undefined;
    const token = reference?.token ?? (cited && /^md\.comp\.[a-z0-9.-]+$/.test(cited) ? cited : undefined);
    return token ? [token] : [];
  });
  const aliasTokens = new Map<string, string[]>();
  for (const row of approved) {
    const alias = references[matrixRowId(id, row.key)]?.token;
    if (alias) aliasTokens.set(row.key, [alias, ...(aliasTokens.get(row.key) ?? [])]);
  }
  for (const [token, row] of Object.entries(tables.approved ?? {})) {
    if (!existing.has(row)) throw new Error(`${id}: approved alias ${token} names unknown row ${row}`);
    tokens.push(token);
    const key = approved.find(candidate => matrixRowId(id, candidate.key) === row)?.key;
    if (key) aliasTokens.set(key, [token, ...(aliasTokens.get(key) ?? [])]);
  }
  const withAliases = approved.map(row => {
    const aliases = [...new Set(aliasTokens.get(row.key) ?? [])];
    return aliases.length ? { ...row, m3Tokens: aliases } : row;
  });
  const rows = [...appendGeneratedRows(withAliases, generateComponentRows(id, tables).rows, tokens), ...additional];
  if (id === "chips") {
    for (const row of rows) {
      const baseline = chipBaselineRows[row.key];
      if (baseline) row.case = chipBaselineCase(baseline);
    }
  }
  return { fixture: fixtureName, id, name, rows };
}

const buttonSizes = [
  ["xs", "XSmall"], ["s", "Small"], ["m", "Medium"], ["l", "Large"], ["xl", "XLarge"],
] as const;
const buttonVariants = ["filled", "tonal", "outlined", "elevated", "text"];
const buttonHeight: Spec[] = buttonVariants.flatMap(variant => buttonSizes.map(([size, token]): Spec =>
  [`container-height/${variant}/${size}`, "Container height", "size", `${variant}/${size}/rest`, height("root"),
    `Button${token}Tokens.ContainerHeight`, `${variant}, size ${size}`],
));

const buttonGeometry = buttonSizes.flatMap(([size, token]): Spec[] => [
  [`round-corner/${size}`, "Round corner radius", "shape", `filled/${size}/rest`, corner("root"),
    `Button${token}Tokens.ContainerShapeRound`, `filled, size ${size}`],
  [`square-corner/${size}`, "Square corner radius", "shape", `filled/${size}/square rest`, corner("root"),
    `Button${token}Tokens.ContainerShapeSquare`, `filled, size ${size}`],
  [`icon-size/${size}`, "Icon size", "size", `filled/${size}/icon rest`, width("icon"),
    `Button${token}Tokens.IconSize`, `filled, size ${size}`],
  [`icon-label-gap/${size}`, "Icon to label space", "spacing", `filled/${size}/icon rest`, css("root", "columnGap"),
    `Button${token}Tokens.IconLabelSpace`, `filled, size ${size}`],
  [`padding-start/${size}`, "Content start padding", "spacing", `filled/${size}/rest`, css("root", "paddingLeft"),
    `Button${token}Tokens.LeadingSpace`, `filled, size ${size}`],
  [`padding-end/${size}`, "Content end padding", "spacing", `filled/${size}/rest`, css("root", "paddingRight"),
    `Button${token}Tokens.TrailingSpace`, `filled, size ${size}`],
]);

const buttonRestContent: Spec[] = [
  ["filled", "FilledButtonTokens", "LabelTextColor"],
  ["elevated", "ElevatedButtonTokens", "LabelTextColor"],
  ["tonal", "FilledTonalButtonTokens", "LabelTextColor"],
  ["outlined", "OutlinedButtonTokens", "LabelTextColor"],
  ["text", "TextButtonTokens", "LabelColor"],
].flatMap(([variant, file, labelToken]): Spec[] => [
  [`label-colour/${variant}/rest`, "Label colour", "colour", `${variant}/m/rest`, css("text", "color"),
    `${file}.${labelToken}`, variant],
  [`icon-colour/${variant}/rest`, "Icon colour", "colour", `${variant}/m/icon rest`, css("icon", "color"),
    `${file}.IconColor`, variant],
]);

const buttonRestSurfaces: Spec[] = [
  ["container-colour/elevated/rest", "Container tone", "colour", "elevated/m/rest", colour("root"),
    "ElevatedButtonTokens.ContainerColor", "elevated"],
  ["container-colour/tonal/rest", "Container tone", "colour", "tonal/m/rest", colour("root"),
    "FilledTonalButtonTokens.ContainerColor", "tonal"],
  ["container-elevation/elevated/rest", "Container elevation", "elevation", "elevated/m/rest", elevation("root"),
    "ElevatedButtonTokens.ContainerElevation", "elevated"],
  ["container-elevation/tonal/rest", "Container elevation", "elevation", "tonal/m/rest", elevation("root"),
    "FilledTonalButtonTokens.ContainerElevation", "tonal"],
  ["outline-colour/outlined/rest", "Outline colour", "colour", "outlined/m/rest", css("root", "borderTopColor"),
    "OutlinedButtonTokens.OutlineColor", "outlined"],
  ["outline-width/outlined/s", "Small outline width", "size", "outlined/s/rest", css("root", "borderTopWidth"),
    "ButtonSmallTokens.OutlinedOutlineWidth", "outlined, size s"],
  ...buttonSizes.filter(([size]) => size !== "s" && size !== "m").map(([size, token]): Spec =>
    [`outline-width/outlined/${size}`, "Outline width", "size", `outlined/${size}/rest`, css("root", "borderTopWidth"),
      `Button${token}Tokens.OutlinedOutlineWidth`, `outlined, size ${size}`]),
];

const buttonTonalTokens: Spec[] = [
  ["container-colour/tonal", "Container tone", "colour", "tonal/m/rest", colour("root"), "TonalButtonTokens.ContainerColor", "tonal"],
  ["container-elevation/tonal", "Container elevation", "elevation", "tonal/m/rest", elevation("root"), "TonalButtonTokens.ContainerElevation", "tonal"],
  ["icon-colour/tonal", "Icon colour", "colour", "tonal/m/icon rest", css("icon", "color"), "TonalButtonTokens.IconColor", "tonal"],
  ["label-colour/tonal", "Label colour", "colour", "tonal/m/rest", css("text", "color"), "TonalButtonTokens.LabelTextColor", "tonal"],
];

const buttonTogglePaint: Spec[] = [
  ["filled", "FilledButton", "filled"],
  ["elevated", "ElevatedButton", "elevated"],
  ["tonal", "TonalButton", "tonal"],
  ["outlined", "OutlinedButton", "outlined"],
  ["filled", "BaselineButton", "filled-baseline"],
].flatMap(([variant, file, key]) => (["selected", "unselected"] as const).flatMap((state): Spec[] => {
  const caseId = `${variant}/m/${state} toggle rest`;
  const stateToken = state === "selected" ? "Selected" : "Unselected";
  const labelToken = variant === "outlined" || variant === "tonal" ? `${stateToken}LabelTextColor` : `LabelText${stateToken}Color`;
  const token = (symbol: string) => `${file}Tokens.${symbol}`;
  const rows: Spec[] = [
    [`icon-colour/${key}/${state}`, "Toggle icon colour", "colour", caseId, css("icon", "color"), token(`${stateToken}IconColor`), variant],
    [`label-colour/${key}/${state}`, "Toggle label colour", "colour", caseId, css("text", "color"), token(labelToken), variant],
  ];
  if (variant !== "outlined" || state === "selected") {
    rows.push([`container-colour/${key}/${state}`, "Toggle container colour", "colour", caseId, colour("root"),
      token(`${stateToken}ContainerColor`), variant]);
  }
  return rows;
}));

const buttonSelectedCorners: Spec[] = [
  ...buttonSizes.flatMap(([size, token]): Spec[] => [
    [`selected-corner/square-${size}/selected`, "Selected corner from square", "shape", `filled/${size}/selected (square toggle)`,
      corner("root"), `Button${token}Tokens.SelectedContainerShapeRound`, `filled, size ${size}`],
    ...(size === "s" ? [] : [[`selected-corner/round-${size}/selected`, "Selected corner from round", "shape",
      `filled/${size}/selected (round toggle)`, corner("root"), `Button${token}Tokens.SelectedContainerShapeSquare`, `filled, size ${size}`] as Spec]),
  ]),
  ["selected-corner/baseline-square/selected", "Selected corner from square", "shape", "filled/s/selected (square toggle)",
    corner("root"), "BaselineButtonTokens.SelectedContainerShapeRound", "filled, size s"],
  ["selected-corner/baseline-round/selected", "Selected corner from round", "shape", "filled/s/selected (round toggle)",
    corner("root"), "BaselineButtonTokens.SelectedContainerShapeSquare", "filled, size s"],
];

const buttonBaselineRest: Spec[] = [
  ["container-colour/baseline/rest", "Container tone", "colour", "filled/s/rest", colour("root"), "BaselineButtonTokens.ContainerColor", "filled, size s"],
  ["container-elevation/baseline/rest", "Container elevation", "elevation", "filled/s/rest", elevation("root"), "BaselineButtonTokens.ContainerElevation", "filled, size s"],
  ["container-height/baseline/rest", "Container height", "size", "filled/s/rest", height("root"), "BaselineButtonTokens.ContainerHeight", "filled, size s"],
  ["round-corner/baseline/rest", "Round corner radius", "shape", "filled/s/rest", corner("root"), "BaselineButtonTokens.ContainerShapeRound", "filled, size s"],
  ["square-corner/baseline/rest", "Square corner radius", "shape", "filled/s/square rest", corner("root"), "BaselineButtonTokens.ContainerShapeSquare", "filled, size s"],
  ["icon-colour/baseline/rest", "Icon colour", "colour", "filled/s/icon rest", css("icon", "color"), "BaselineButtonTokens.IconColor", "filled, size s"],
  ["icon-label-gap/baseline/rest", "Icon to label space", "spacing", "filled/s/icon rest", css("root", "columnGap"), "BaselineButtonTokens.IconLabelSpace", "filled, size s"],
  ["icon-size/baseline/rest", "Icon size", "size", "filled/s/icon rest", width("icon"), "BaselineButtonTokens.IconSize", "filled, size s"],
  ["label-colour/baseline/rest", "Label colour", "colour", "filled/s/rest", css("text", "color"), "BaselineButtonTokens.LabelTextColor", "filled, size s"],
  ["padding-start/baseline/rest", "Content start padding", "spacing", "filled/s/rest", css("root", "paddingLeft"), "BaselineButtonTokens.LeadingSpace", "filled, size s"],
  ["padding-end/baseline/rest", "Content end padding", "spacing", "filled/s/rest", css("root", "paddingRight"), "BaselineButtonTokens.TrailingSpace", "filled, size s"],
  ["container-height/tonal-baseline/rest", "Container height", "size", "tonal/s/rest", height("root"), "FilledTonalButtonTokens.ContainerHeight", "tonal, size s"],
  ["round-corner/tonal-baseline/rest", "Round corner radius", "shape", "tonal/s/rest", corner("root"), "FilledTonalButtonTokens.ContainerShape", "tonal, size s"],
  ["icon-size/tonal-baseline/rest", "Icon size", "size", "tonal/s/icon rest", width("icon"), "FilledTonalButtonTokens.IconSize", "tonal, size s"],
];

const groupHeights = ["standard", "connected/round", "connected/square"].flatMap(variant =>
  buttonSizes.map(([size, token]): Spec => [
    `button-height/${variant}/${size}`, "Button height", "size", `${variant}/${size}/rest`, height("middle"),
    `Button${token}Tokens.ContainerHeight`, `${variant.replace("/", " ")}, size ${size}`,
  ]),
);
const groupGeometry = buttonSizes.flatMap(([size, token]): Spec[] => {
  const button = `Button${token}Tokens`;
  const standard = `standard/${size}/rest`;
  const small = (symbol: string) => size === "s" ? `ConnectedButtonGroupSmallTokens.${symbol}` : undefined;
  return [
    ...(size === "s" ? [] : [[`gap/standard/${size}`, "Button gap", "spacing", standard, css("group", "columnGap"), undefined, `standard, size ${size}`] as Spec]),
    [size === "s" ? "gap/connected" : `gap/connected/${size}`, "Button gap", "spacing", `connected/round/${size}/rest`, css("group", "columnGap"), small("BetweenSpace"), `connected, size ${size}`],
    [`round-corner/standard/${size}`, "Round item corner", "shape", standard, corner("middle"), `${button}.ContainerShapeRound`, `standard round, size ${size}`],
    [`square-corner/standard/${size}`, "Square item corner", "shape", `standard/square/${size}/rest`, corner("middle"), `${button}.ContainerShapeSquare`, `standard square, size ${size}`],
    [`pressed-corner/standard/${size}`, "Pressed item corner", "shape", `standard/${size}/pressed (middle)`, corner("middle"), `${button}.PressedContainerShape`, `standard, size ${size}`],
    [`width-change/standard/${size}/pressed`, "Pressed item width change", "size", `standard/${size}/pressed (middle)`,
      css("middle", "pressedWidthChange"), undefined, `standard, size ${size}`],
    [`padding-start/standard/${size}`, "Item start padding", "spacing", standard, css("middle", "paddingLeft"), `${button}.LeadingSpace`, `standard, size ${size}`],
    [`padding-end/standard/${size}`, "Item end padding", "spacing", standard, css("middle", "paddingRight"), `${button}.TrailingSpace`, `standard, size ${size}`],
    [`icon-size/standard/${size}`, "Item icon size", "size", `standard/${size}/label icon`, width("middleIcon"), `${button}.IconSize`, `standard, size ${size}`],
    [`icon-gap/standard/${size}`, "Item icon-to-label gap", "spacing", `standard/${size}/label icon`, css("middle", "columnGap"), `${button}.IconLabelSpace`, `standard, size ${size}`],
    [`outline/standard/${size}`, "Outlined item stroke", "shape", `standard/${size}/outlined`, css("middle", "borderTopWidth"), `${button}.OutlinedOutlineWidth`, `standard, size ${size}`],
    ...(["round", "square"] as const).flatMap((shape): Spec[] => [
      [`selected-corner/standard/${shape}/${size}`, "Selected item corner", "shape", `standard/${shape}/${size}/selected`, corner("first"),
        `${button}.SelectedContainerShape${shape === "round" ? "Round" : "Square"}`, `standard ${shape}, size ${size}`],
      [`outer-start/connected/${shape}/${size}`, "Leading outer corner", "shape", `connected/${shape}/${size}/rest`, corner("first"), undefined, `connected ${shape}, size ${size}`],
      [`outer-end/connected/${shape}/${size}`, "Trailing outer corner", "shape", `connected/${shape}/${size}/rest`, css("last", "borderTopRightRadius"), undefined, `connected ${shape}, size ${size}`],
      [`inner-corner/connected/${shape}/${size}`, "Resting inner corner", "shape", `connected/${shape}/${size}/rest`, corner("middle"),
        shape === "round" ? small("InnerCornerCornerSize") : undefined, `connected ${shape}, size ${size}`],
      [`selected-inner/connected/${shape}/${size}`, "Selected inner corner", "shape", `connected/${shape}/${size}/selected`, css("first", "innerRadiusPercent"),
        shape === "round" ? small("SelectedInnerCornerCornerSizePercent") : undefined, `connected ${shape}, size ${size}`],
    ]),
  ];
});
const iconHeights = buttonSizes.map(([size, token]): Spec => [
  `container-height/${size}`, "Container height", "size", `filled/${size}/rest`, height("root"),
  `${token}IconButtonTokens.ContainerHeight`, `filled, size ${size}`,
]);
const iconShapes = buttonSizes.flatMap(([size, token]): Spec[] => [
  [`corner/round-${size}`, "Round container corner radius", "shape", `filled/${size}/rest`,
    corner("root"), `${token}IconButtonTokens.ContainerShapeRound`, `filled, round, size ${size}`],
  [`corner/square-${size}`, "Square container corner radius", "shape", `filled/${size}/square rest`,
    corner("root"), `${token}IconButtonTokens.ContainerShapeSquare`, `filled, square, size ${size}`],
  [`corner/pressed-${size}`, "Pressed container corner radius", "shape", `filled/${size}/square pressed`,
    corner("root"), `${token}IconButtonTokens.PressedContainerShape`, `filled, square, size ${size}`],
]);
const iconRestGeometry = buttonSizes.flatMap(([size, token]): Spec[] => {
  const file = `${token}IconButtonTokens`;
  const variant = `filled, size ${size}`;
  const spacing = [
    ["narrow", "Narrow", `filled/${size}/width narrow`],
    ["default", size === "l" ? "Uniform" : "Default", `filled/${size}/rest`],
    ["wide", "Wide", `filled/${size}/width wide`],
  ] as const;
  const rows: Spec[] = [
    [`outline-width/${size}`, "Outline width", "size", `outlined/${size}/rest`,
      css("root", "borderTopWidth"), `${file}.OutlinedOutlineWidth`, `outlined, size ${size}`],
    [`corner/selected-round-${size}`, "Selected round toggle corner radius", "shape", `filled/${size}/toggle selected corner`,
      corner("root"), `${file}.SelectedContainerShapeRound`, `filled, round toggle, size ${size}`],
    [`corner/selected-square-${size}`, "Selected square toggle corner radius", "shape", `filled/${size}/square toggle selected`,
      corner("root"), `${file}.SelectedContainerShapeSquare`, `filled, square toggle, size ${size}`],
  ];
  if (size !== "s") {
    rows.push([`icon-size/size-${size}`, "Icon size", "size", `filled/${size}/rest`, width("icon"), `${file}.IconSize`, variant]);
  }
  for (const [mode, symbol, fixtureCase] of spacing) {
    rows.push(
      [`leading-space/${size}/${mode}`, "Leading space", "spacing", fixtureCase,
        inset("icon", "root", "left"), `${file}.${symbol}LeadingSpace`, `${variant}, ${mode} width`],
      [`trailing-space/${size}/${mode}`, "Trailing space", "spacing", fixtureCase,
        inset("icon", "root", "right"), `${file}.${symbol}TrailingSpace`, `${variant}, ${mode} width`],
    );
  }
  return rows;
});

const iconRestColours = ([
  ["filled", "FilledIconButtonTokens"],
  ["tonal", "FilledTonalIconButtonTokens"],
  ["outlined", "OutlinedIconButtonTokens"],
  ["standard", "IconButtonTokens"],
] as const).flatMap(([variant, file]): Spec[] => {
  const rows: Spec[] = [];
  for (const state of ["rest", "selected", "unselected"] as const) {
    const prefix = state === "rest" ? "" : state === "selected" ? "Selected" : "Unselected";
    const fixtureCase = `${variant}/m/${state === "rest" ? state : `toggle ${state}`}`;
    const description = state === "rest" ? variant : `${variant}, toggle ${state}`;
    rows.push([`icon-colour/${variant}/${state}`, "Icon colour", "colour", fixtureCase,
      css("icon", "color"), `${file}.${prefix}Color`, description]);
    if (variant === "filled" || variant === "tonal" || (variant === "outlined" && state === "selected")) {
      rows.push([`container-colour/${variant}/${state}`, "Container colour", "colour", fixtureCase,
        colour("root"), `${file}.${prefix}ContainerColor`, description]);
    }
    if (variant === "outlined" && state === "unselected") {
      rows.push([`outline-colour/${variant}/${state}`, "Outline colour", "colour", fixtureCase,
        css("root", "borderTopColor"), `${file}.UnselectedOutlineColor`, description]);
    }
  }
  return rows;
});

const iconTargets = ["xs", "s"].flatMap(size => (["Height", "Width"] as const).map((axis): Spec =>
  [`hit-target-${axis.toLowerCase()}/${size}`, `Centred pointer target ${axis.toLowerCase()}`, "size", `filled/${size}/touch target`,
    css("root", `centredHit${axis}`), undefined, `filled, size ${size}`],
));
const splitHeights = buttonSizes.map(([size, token]): Spec => [
  `container-height/${size}`, "Container height", "size", `filled/${size}/rest`, height("root"),
  `SplitButton${token}Tokens.ContainerHeight`, `filled, size ${size}`,
]);
const cardVariants = [["elevated", "Elevated"], ["filled", "Filled"], ["outlined", "Outlined"]] as const;
const cards = cardVariants.flatMap(([variant, token]): Spec[] => [
  [`corner/${variant}`, "Container corner radius", "shape", `${variant}/light/rest`, corner("card"), `${token}CardTokens.ContainerShape`, variant],
  [`container-colour/${variant}`, "Container tone", "colour", `${variant}/light/rest`, colour("card"), `${token}CardTokens.ContainerColor`, variant],
]);
const chips = [["assist", "Assist"], ["filter", "Filter"], ["input", "Input"], ["suggestion", "Suggestion"]] as const;
const chipSizes = chips.flatMap(([variant, token]): Spec[] => [
  [`container-height/${variant}`, `Container height · md.comp.${variant}-chip.container.height`, "size", `${variant}/rest`, height("chip"), `${token}ChipTokens.ContainerHeight`, variant],
  [`container-corner/${variant}`, `Container corner radius · md.comp.${variant}-chip.container.shape`, "shape", `${variant}/rest`, corner("chip"), `${token}ChipTokens.ContainerShape`, variant],
]);
const chipSpacing = (["assist", "filter", "suggestion"] as const).flatMap((variant): Spec[] => [
  [`leading-padding/${variant}`, "Leading padding without an icon", "spacing", `${variant}/rest`, css("action", "paddingLeft"), undefined, variant],
  [`leading-padding-with-icon/${variant}`, "Leading padding with an icon", "spacing", `${variant}/icon/rest`, css("action", "paddingLeft"), undefined, variant],
  [variant === "filter" ? "element-gap/filter-with-icons" : `element-gap/${variant}`, "Leading icon to label gap", "spacing",
    variant === "filter" ? "filter/icons/rest" : `${variant}/icon/rest`, gap("leading icon", "label", "right"), undefined, variant],
]);
const chipGlyphs = chips.map(([variant]): Spec => [
  variant === "assist" ? "leading-icon-glyph-size/assist" : `icon-size/${variant}`,
  `Leading icon glyph width · md.comp.${variant === "assist" ? "assist-chip.with-icon.icon.size" : variant === "filter" ? "filter-chip.with-icon.icon.size" : variant === "input" ? "input-chip.with-leading-icon.leading-icon.size" : "suggestion-chip.with-leading-icon.leading-icon.size"}`, "size", `${variant}/icon/rest`, width("leading glyph"), "ChipsTokens.LeadingIconSize", variant,
]);
const fabSizes = [["default", "Baseline"], ["medium", "Medium"], ["large", "Large"]] as const;
const fabGeometry = fabSizes.flatMap(([size, token]): Spec[] => [
  [`container-height/${size}`, "Container height", "size", `size/${size}/rest`, height("root"), `Fab${token}Tokens.ContainerHeight`, size],
  [`container-width/${size}`, "Container width", "size", `size/${size}/rest`, width("root"), `Fab${token}Tokens.ContainerWidth`, size],
  [`icon-size/${size}`, "Icon size", "size", `size/${size}/rest`, width("icon"), `Fab${token}Tokens.IconSize`, size],
]);
const extendedGeometry = [["small", "Small"], ["medium", "Medium"], ["large", "Large"]].flatMap(([size, token]): Spec[] => [
  [`container-height/${size}`, "Container height", "size", `size/${size}/rest`, height("root"), `ExtendedFab${token}Tokens.ContainerHeight`, size],
  [`icon-size/${size}`, "Icon size", "size", `size/${size}/rest`, width("icon"), `ExtendedFab${token}Tokens.IconSize`, size],
  [`icon-label-gap/${size}`, "Icon to label space", "spacing", `size/${size}/rest`, css("root", "columnGap"), `ExtendedFab${token}Tokens.IconLabelSpace`, size],
]);

export const matrixRowId = (component: string, key: string) => /^top-app-bar\/[^/]+\/[^/]+\/[^/]+$/.test(key)
  ? key : `${component}/${key}`;

const progressTail = (
  key: string, property: string, aspect: Spec[2], fixtureCase: string, probe: Probe, tokenName: string, variant: string,
): Spec => {
  const token = `md.comp.progress-indicator.${tokenName}`;
  const reference = generatedTokenSpec("progress", token);
  if (!reference?.value) throw new Error(`progress token ${token} has no resolved value`);
  return [key, property, aspect, fixtureCase, probe, undefined, variant, token, reference];
};

const progressTailRows: Spec[] = [
  progressTail("active-thickness/default", "Active indicator thickness", "size", "linear/flat/half/light", canvasReading("activeThickness"), "active-indicator.thickness", "flat linear"),
  progressTail("track-thickness/default", "Track thickness", "size", "linear/flat/half/light", canvasReading("trackThickness"), "track.thickness", "flat linear"),
  progressTail("stop-size/default", "Stop indicator diameter", "size", "linear/flat/half/light", canvasReading("stopSize"), "stop-indicator.size", "flat linear"),
  progressTail("track-gap/default", "Active indicator to track gap", "spacing", "linear/flat/half/light", canvasReading("trackGap"), "active-indicator-track-space", "flat linear"),
  progressTail("height/linear/thick", "Thick container height", "size", "linear/flat/thick-example", height("canvas"), "linear.thick.height", "thick linear"),
  progressTail("wave-height/linear/thick", "Thick wavy indicator height", "size", "linear/wavy/thick-example", height("canvas"), "linear.thick.with-wave.height", "thick wavy linear"),
  progressTail("active-thickness/linear/thick", "Thick active indicator thickness", "size", "linear/flat/thick-example", canvasReading("activeThickness"), "linear.thick.active-indicator.thickness", "thick linear"),
  progressTail("track-thickness/linear/thick", "Thick track thickness", "size", "linear/flat/thick-example", canvasReading("trackThickness"), "linear.thick.track.thickness", "thick linear"),
  progressTail("stop-size/linear/thick", "Thick stop indicator diameter", "size", "linear/flat/thick-example", canvasReading("stopSize"), "linear.thick.stop-indicator.size", "thick linear"),
  progressTail("track-gap/linear/thick", "Thick active indicator to track gap", "spacing", "linear/flat/thick-example", canvasReading("trackGap"), "linear.thick.track-active-indicator-space", "thick linear"),
  progressTail("stop-trailing/linear/thick", "Thick stop indicator trailing space", "spacing", "linear/flat/thick-example", canvasReading("stopTrailing"), "linear.thick.stop-indicator.trailing-space", "thick linear"),
  progressTail("size/circular/thick", "Thick indicator diameter", "size", "circular/flat/thick-size", height("canvas"), "circular.thick.size", "wavy circular"),
  progressTail("active-thickness/circular/thick", "Thick active indicator thickness", "size", "circular/flat/thick-example", canvasReading("activeThickness"), "circular.thick.active-indicator.thickness", "thick circular"),
  progressTail("track-thickness/circular/thick", "Thick track thickness", "size", "circular/flat/thick-example", canvasReading("trackThickness"), "circular.thick.track.thickness", "thick circular"),
  progressTail("track-gap/circular/thick", "Thick active indicator to track gap", "spacing", "circular/flat/thick-example", canvasReading("trackGap"), "circular.thick.track-active-indicator-space", "thick circular"),
];

export const bindings: FixtureBinding[] = [
  fixture("badge", "Badge", [
    ["container-corner/small/rest", "Small badge corner shape", "shape", "small/base/light", corner("badge"), "BadgeTokens.Shape", undefined,
      "md.comp.badge.shape", generatedTokenSpec("badge", "md.comp.badge.shape")],
    ["container-corner/large/rest", "Large badge corner shape", "shape", "large/base/light", corner("badge"), "BadgeTokens.LargeShape", undefined,
      "md.comp.badge.large.shape", generatedTokenSpec("badge", "md.comp.badge.large.shape")],
    ["label-colour/large/rest", "Large badge label colour", "colour", "large/base/light", css("badge", "color"), "BadgeTokens.LargeLabelTextColor", undefined,
      "md.comp.badge.large.label-text.color", generatedTokenSpec("badge", "md.comp.badge.large.label-text.color")],
    ["container-height/small", "Container height", "size", "small/base/light", height("badge"), "BadgeTokens.Size", "small",
      "md.comp.badge.size", generatedTokenSpec("badge", "md.comp.badge.size")],
    ["container-width/small", "Container width", "size", "small/base/light", width("badge"), "BadgeTokens.Size", "small"],
    ["container-colour/small", "Container tone", "colour", "small/base/light", colour("badge"), "BadgeTokens.Color", "small",
      "md.comp.badge.color", generatedTokenSpec("badge", "md.comp.badge.color")],
    ["container-height/large", "Container height", "size", "large/base/light", height("badge"), "BadgeTokens.LargeSize", "large",
      "md.comp.badge.large.size", generatedTokenSpec("badge", "md.comp.badge.large.size")],
    ["container-colour/large", "Container tone", "colour", "large/base/light", colour("badge"), "BadgeTokens.LargeColor", "large",
      "md.comp.badge.large.color", generatedTokenSpec("badge", "md.comp.badge.large.color")],
    ...badgeBindings,
  ]),
  fixture("bottom-app-bar", "Bottom app bar", [
    ["container-height/end-fab/rest", "Bar height with end FAB", "size", "end/base/light", height("root"), "BottomAppBarTokens.ContainerHeight"],
    ["container-height/centred-fab/rest", "Bar height with centred FAB", "size", "center/base/light", height("root"), "BottomAppBarTokens.ContainerHeight"],
    ["end-padding/no-fab/rest", "End padding without FAB", "spacing", "plain/base/light", css("root", "paddingRight")],
    ["container-height/no-fab/rest", "Bottom app bar height without FAB", "size", "plain/base/light", height("root"), "BottomAppBarTokens.ContainerHeight"],
    ["container-colour/no-fab/rest", "Bottom app bar tone without FAB", "colour", "plain/base/light", colour("root"), "BottomAppBarTokens.ContainerColor"],
    ["m3/bottom-app-bar/container/elevation", "Container elevation", "elevation", "plain/base/light", elevation("root"),
      "BottomAppBarTokens.ContainerElevation", undefined, "md.comp.bottom-app-bar.container.elevation",
      generatedTokenSpec("bottom-app-bar", "md.comp.bottom-app-bar.container.elevation")],
    ["m3/bottom-app-bar/container/shape", "Container shape", "shape", "plain/base/light", corner("root"),
      "BottomAppBarTokens.ContainerShape", undefined, "md.comp.bottom-app-bar.container.shape",
      generatedTokenSpec("bottom-app-bar", "md.comp.bottom-app-bar.container.shape")],
  ]),
  fixture("bottom-sheet", "Bottom sheet", [
    ...bottomSheetCoverageSpecs,
  ]),
  fixture("button", "Button", [
    ["corner/square-s/selected", "Selected square-toggle radius", "shape", "filled/s/selected (square toggle)", corner("root")],
    ...buttonHeight, ...buttonGeometry, ...buttonRestContent, ...buttonRestSurfaces, ...buttonTonalTokens,
    ...buttonTogglePaint, ...buttonSelectedCorners, ...buttonBaselineRest,
    ["container-colour/filled", "Container tone", "colour", "filled/m/rest", colour("root"), "FilledButtonTokens.ContainerColor", "filled"],
    ["outline-width/outlined", "Outline width", "shape", "outlined/m/rest (border)", css("root", "borderTopWidth"), "ButtonMediumTokens.OutlinedOutlineWidth", "outlined"],
    ["height/filled-s/density-minus-3", "Container height", "density", "filled/s/density -3", height("root"), undefined, "filled, size s"],
    ["hit-target-height/filled-s/density-minus-3", "Centred pointer target height", "size", "filled/s/density -3",
      css("root", "centredHitHeight"), undefined, "filled, size s"],
    ["focus", "Focus indicator", "focus", "filled/m/focus", outline("root"), undefined, "filled"],
    ["elevation/filled", "Container shadow", "elevation", "filled/m/rest", css("root", "boxShadow"), undefined, "filled"],
  ]),
  fixture("button-group", "Button group", [
    ["item-variant/standard/rest", "Per-item visual variant", "other", "standard/mixed-options", present("filledItem")],
    ["item-size/standard/rest", "Per-item size", "size", "standard/mixed-options", different("first", "middle", "height")],
    ["item-width/standard/rest", "Per-item width option", "size", "standard/mixed-options", present("wideItem")],
    ...groupHeights,
    ...groupGeometry,
    ["group-height/standard/s", "Group height", "size", "standard/s/rest", height("group"), "ButtonGroupSmallTokens.ContainerHeight", "standard, size s"],
    ["group-height/connected/s", "Group height", "size", "connected/round/s/rest", height("group"), "ConnectedButtonGroupSmallTokens.ContainerHeight", "connected, size s"],
    ["single-corner/connected/s", "Single round connected item", "shape", "connected/round/s/single", corner("first"), "ConnectedButtonGroupSmallTokens.ContainerShape", "connected round, size s"],
    ...(["xs", "s"] as const).map((size): Spec =>
      [`minimum-width/connected/${size}`, "Minimum item width", "size", `connected/m/min width ${size}`, css("first", "minWidth"), undefined, `connected, size ${size}`],
    ),
    ...["standard", "connected"].map((kind): Spec =>
      [`button-height/${kind}/s/density-minus-3`, "Button height at density −3", "density",
        `${kind}/s/density -3`, height("middle"), undefined, `${kind}, size s`],
    ),
    ["gap/standard", "Button gap", "spacing", "standard/s/rest", css("group", "columnGap"), "ButtonGroupSmallTokens.BetweenSpace", "standard"],
    ...(["xs", "s", "m", "l", "xl"] as const).map((size): Spec => [
      `pressed-corner/${size}`, "Pressed inner corner", "shape",
      `connected/${size}/pressed (middle)`, corner("middle"), size === "s" ? "ConnectedButtonGroupSmallTokens.PressedInnerCornerCornerSize" : undefined, `connected, size ${size}`,
    ]),
  ]),
  fixture("card", "Card", [
    ["outline-colour/outlined", "Outline colour", "colour", "outlined/light/rest", css("card", "borderTopColor"), "OutlinedCardTokens.OutlineColor", "outlined"],
    ["outline-width/outlined", "Outline width", "size", "outlined/light/rest", css("card", "borderTopWidth"), "OutlinedCardTokens.OutlineWidth", "outlined"],
    ["focus-elevation/filled/focus", "Keyboard focus elevation", "elevation", "filled/light/focus", elevation("card")],
    ["focus-ring/filled/focus", "Keyboard focus indicator", "focus", "filled/light/focus", outline("card")],
    ["state-layer-opacity/filled/dragged", "Dragged state layer opacity", "colour", "filled/light/dragged", opacity("layer"), "StateTokens.DraggedStateLayerOpacity"],
    ["focus-elevation/outlined/focus", "Keyboard focus elevation", "elevation", "outlined/light/focus", elevation("card")],
    ["focus-ring/outlined/focus", "Keyboard focus indicator", "focus", "outlined/light/focus", outline("card")],
    ["state-layer-opacity/outlined/dragged", "Dragged state layer opacity", "colour", "outlined/light/dragged", opacity("layer"), "StateTokens.DraggedStateLayerOpacity"],
    ["state-layer-opacity/elevated/dragged", "Dragged state layer opacity", "colour", "elevated/light/dragged", opacity("layer"), "StateTokens.DraggedStateLayerOpacity"],
    ["state-layer-opacity/elevated/hover", "Hover state layer opacity", "colour", "elevated/light/hover", opacity("layer"), "StateTokens.HoverStateLayerOpacity"],
    ...cards,
    ["focus-ring/elevated/focus", "Focus indicator", "focus", "elevated/light/focus", outline("card"), undefined, "elevated"],
  ]),
  fixture("carousel", "Carousel", [
    ["mixed-item-widths/uncontained/rest", "Mixed item widths", "size", "uncontained/mixed", different("first", "second", "width")],
    ["mixed-aspect-ratios/uncontained/rest", "Mixed item aspect ratios", "size", "uncontained/mixed", different("first", "second", "aspectRatio")],
    ["item-state/all/disabled", "Disabled item state", "other", "multi-browse/disabled", present("disabled")],
    ["inline-padding/multi-browse/rest", "Inline start padding", "spacing", "multi-browse/base/light", inset("first", "root", "left")],
    ["item-gap/multi-browse/rest", "Inter-item gap", "spacing", "multi-browse/base/light", gap("first", "second", "right")],
    ["block-padding/uncontained/rest", "Block start padding", "spacing", "uncontained/base/light", inset("first", "root", "top")],
    ["item-gap/uncontained/rest", "Inter-item gap", "spacing", "uncontained/base/light", gap("first", "second", "right")],
    ["block-padding/hero/rest", "Block start padding", "spacing", "hero/base/light", inset("first", "root", "top")],
    ["inline-padding/hero/rest", "Inline start padding", "spacing", "hero/base/light", inset("first", "root", "left")],
    ["item-gap/hero/rest", "Inter-item gap", "spacing", "hero/base/light", gap("first", "second", "right")],
    ["small-item-width/hero/opening", "Opening small preview width", "size", "hero/base/light", width("second")],
    ["block-padding/centered-hero/rest", "Block start padding", "spacing", "hero-center/base/light", inset("first", "root", "top")],
    ["inline-padding/centered-hero/rest", "Inline start padding", "spacing", "hero-center/base/light", inset("first", "root", "left")],
    ["item-gap/centered-hero/rest", "Inter-item gap", "spacing", "hero-center/base/light", gap("first", "second", "right")],
    ["small-item-width/centered-hero/opening", "Opening small preview width", "size", "hero-center/base/light", width("second")],
    ["block-padding/multi-browse/rest", "Block start padding", "spacing", "multi-browse/base/light", inset("first", "root", "top"), undefined, "multi-browse"],
    ["inline-padding/uncontained/rest", "Inline start padding", "spacing", "uncontained/base/light", inset("first", "root", "left"), undefined, "uncontained"],
    ["corner/multi-browse", "Item corner radius", "shape", "multi-browse/base/light", corner("first"), undefined, "multi-browse"],
    ["density/multi-browse/minus-one", "Container height", "density", "multi-browse/density/-1", height("root"), undefined, "multi-browse"],
    // Outlined item (#1148); outline.width is null in M3 and absent in Compose (reasoned no-value).
    ["m3/carousel-item/with-outline/outline/color", "Outlined item outline colour", "colour", "outlined/rest", css("first", "borderTopColor"), undefined, "outlined", "md.comp.carousel-item.with-outline.outline.color", generatedTokenSpec("carousel", "md.comp.carousel-item.with-outline.outline.color")],
    ["m3/carousel-item/with-outline/hover/outline/color", "Outlined item hover outline colour", "colour", "outlined/hover", css("first", "borderTopColor"), undefined, "outlined", "md.comp.carousel-item.with-outline.hover.outline.color", generatedTokenSpec("carousel", "md.comp.carousel-item.with-outline.hover.outline.color")],
    ["m3/carousel-item/with-outline/focus/outline/color", "Outlined item focus outline colour", "colour", "outlined/focus", css("first", "borderTopColor"), undefined, "outlined", "md.comp.carousel-item.with-outline.focus.outline.color", generatedTokenSpec("carousel", "md.comp.carousel-item.with-outline.focus.outline.color")],
    ["m3/carousel-item/with-outline/pressed/outline/color", "Outlined item pressed outline colour", "colour", "outlined/pressed", css("first", "borderTopColor"), undefined, "outlined", "md.comp.carousel-item.with-outline.pressed.outline.color", generatedTokenSpec("carousel", "md.comp.carousel-item.with-outline.pressed.outline.color")],
    // Disabled outlined item (#1147).
    ["m3/carousel-item/with-outline/disabled/outline/color", "Disabled outlined item outline colour", "colour", "outlined/disabled", css("first", "borderTopColor"), undefined, "outlined", "md.comp.carousel-item.with-outline.disabled.outline.color", generatedTokenSpec("carousel", "md.comp.carousel-item.with-outline.disabled.outline.color")],
    ["m3/carousel-item/with-outline/disabled/outline/opacity", "Disabled outlined item outline opacity", "other", "outlined/disabled", { part: "first", read: "opacity", paint: "borderTopColor" }, undefined, "outlined", "md.comp.carousel-item.with-outline.disabled.outline.opacity", generatedTokenSpec("carousel", "md.comp.carousel-item.with-outline.disabled.outline.opacity")],
  ]),
  fixture("checkbox", "Checkbox", [
    ["box-height/default", "Box height", "size", "unselected/rest", height("icon"), "CheckboxTokens.ContainerSize"],
    ["box-width/default", "Box width", "size", "unselected/rest", width("icon")],
    ["box-corner/default", "Box corner radius", "shape", "unselected/rest", corner("icon"), "CheckboxTokens.ContainerShape"],
    ["icon-size/selected", "Checkmark glyph box width", "size", "selected/rest", width("icon svg"), "CheckboxTokens.IconSize"],
    ["state-layer-size/selected", "State layer diameter", "size", "selected/hover", css("state layer", "width"), "CheckboxTokens.StateLayerSize"],
    ["hit-target-height/default", "Centred pointer target height", "size", "unselected/rest", css("root", "centredHitHeight")],
    ["hit-target-width/default", "Centred pointer target width", "size", "unselected/rest", css("root", "centredHitWidth")],
    ["checked-colour", "Selected box tone", "colour", "selected/rest", colour("icon"), "CheckboxTokens.SelectedContainerColor"],
    ["focus-ring/default/focus", "Focus indicator", "focus", "unselected/focus", outline("state layer")],
    ["focus-indicator-colour/unselected/focus", "Focus indicator tone", "colour", "unselected/focus",
      css("state layer", "outlineColor"), "CheckboxTokens.FocusIndicatorColor"],
    ["state-layer-shape/default", "State layer shape", "shape", "unselected/rest", corner("state layer"),
      "CheckboxTokens.StateLayerShape"],
    ["density/minus-one", "Box height", "density", "unselected/rest/density -1", height("icon")],
    // CheckboxTokens lists the selected, disabled and error paint and outline per
    // interaction state; each row names its own token and case.
    ["selected-icon-colour", "Selected check tone", "colour", "selected/rest", css("icon svg", "color"),
      "CheckboxTokens.SelectedIconColor"],
    ["selected-outline-width", "Selected box outline width", "size", "selected/rest", css("icon", "borderTopWidth"),
      "CheckboxTokens.SelectedOutlineWidth"],
    ["selected-hover-container-colour", "Selected hover box tone", "colour", "selected/hover", colour("icon"),
      "CheckboxTokens.SelectedHoverContainerColor"],
    ["selected-hover-icon-colour", "Selected hover check tone", "colour", "selected/hover", css("icon svg", "color"),
      "CheckboxTokens.SelectedHoverIconColor"],
    ["selected-hover-outline-width", "Selected hover box outline width", "size", "selected/hover",
      css("icon", "borderTopWidth"), "CheckboxTokens.SelectedHoverOutlineWidth"],
    ["selected-focus-container-colour", "Selected focus box tone", "colour", "selected/focus", colour("icon"),
      "CheckboxTokens.SelectedFocusContainerColor"],
    ["selected-focus-icon-colour", "Selected focus check tone", "colour", "selected/focus", css("icon svg", "color"),
      "CheckboxTokens.SelectedFocusIconColor"],
    ["selected-focus-outline-width", "Selected focus box outline width", "size", "selected/focus",
      css("icon", "borderTopWidth"), "CheckboxTokens.SelectedFocusOutlineWidth"],
    ["selected-pressed-container-colour", "Selected pressed box tone", "colour", "selected/pressed", colour("icon"),
      "CheckboxTokens.SelectedPressedContainerColor"],
    ["selected-pressed-icon-colour", "Selected pressed check tone", "colour", "selected/pressed", css("icon svg", "color"),
      "CheckboxTokens.SelectedPressedIconColor"],
    ["selected-pressed-outline-width", "Selected pressed box outline width", "size", "selected/pressed",
      css("icon", "borderTopWidth"), "CheckboxTokens.SelectedPressedOutlineWidth"],
    ["selected-disabled-container-colour", "Disabled selected box tone", "colour", "selected/disabled", colour("icon"),
      "CheckboxTokens.SelectedDisabledContainerColor"],
    ["selected-disabled-container-opacity", "Disabled selected box opacity", "colour", "selected/disabled",
      { part: "icon", read: "opacity", paint: "backgroundColor" }, "CheckboxTokens.SelectedDisabledContainerOpacity"],
    ["selected-disabled-outline-width", "Disabled selected box outline width", "size", "selected/disabled",
      css("icon", "borderTopWidth"), "CheckboxTokens.SelectedDisabledContainerOutlineWidth"],
    ["selected-disabled-icon-colour", "Disabled selected check tone", "colour", "selected/disabled",
      css("icon svg", "color"), "CheckboxTokens.SelectedDisabledIconColor"],
    ["selected-error-container-colour", "Selected error box tone", "colour", "selected/error/rest", colour("icon"),
      "CheckboxTokens.SelectedErrorContainerColor"],
    ["selected-error-icon-colour", "Selected error check tone", "colour", "selected/error/rest", css("icon svg", "color"),
      "CheckboxTokens.SelectedErrorIconColor"],
    ["selected-error-hover-container-colour", "Selected error hover box tone", "colour", "selected/error/hover",
      colour("icon"), "CheckboxTokens.SelectedErrorHoverContainerColor"],
    ["selected-error-hover-icon-colour", "Selected error hover check tone", "colour", "selected/error/hover",
      css("icon svg", "color"), "CheckboxTokens.SelectedErrorHoverIconColor"],
    ["selected-error-focus-container-colour", "Selected error focus box tone", "colour", "selected/error/focus",
      colour("icon"), "CheckboxTokens.SelectedErrorFocusContainerColor"],
    ["selected-error-focus-icon-colour", "Selected error focus check tone", "colour", "selected/error/focus",
      css("icon svg", "color"), "CheckboxTokens.SelectedErrorFocusIconColor"],
    ["selected-error-pressed-container-colour", "Selected error pressed box tone", "colour", "selected/error/pressed",
      colour("icon"), "CheckboxTokens.SelectedErrorPressedContainerColor"],
    ["selected-error-pressed-icon-colour", "Selected error pressed check tone", "colour", "selected/error/pressed",
      css("icon svg", "color"), "CheckboxTokens.SelectedErrorPressedIconColor"],
    ["unselected-outline-colour", "Unselected box outline tone", "colour", "unselected/rest",
      css("icon", "borderTopColor"), "CheckboxTokens.UnselectedOutlineColor"],
    ["unselected-outline-width", "Unselected box outline width", "size", "unselected/rest",
      css("icon", "borderTopWidth"), "CheckboxTokens.UnselectedOutlineWidth"],
    ["unselected-hover-outline-colour", "Unselected hover box outline tone", "colour", "unselected/hover",
      css("icon", "borderTopColor"), "CheckboxTokens.UnselectedHoverOutlineColor"],
    ["unselected-hover-outline-width", "Unselected hover box outline width", "size", "unselected/hover",
      css("icon", "borderTopWidth"), "CheckboxTokens.UnselectedHoverOutlineWidth"],
    ["unselected-focus-outline-colour", "Unselected focus box outline tone", "colour", "unselected/focus",
      css("icon", "borderTopColor"), "CheckboxTokens.UnselectedFocusOutlineColor"],
    ["unselected-focus-outline-width", "Unselected focus box outline width", "size", "unselected/focus",
      css("icon", "borderTopWidth"), "CheckboxTokens.UnselectedFocusOutlineWidth"],
    ["unselected-pressed-outline-colour", "Unselected pressed box outline tone", "colour", "unselected/pressed",
      css("icon", "borderTopColor"), "CheckboxTokens.UnselectedPressedOutlineColor"],
    ["unselected-pressed-outline-width", "Unselected pressed box outline width", "size", "unselected/pressed",
      css("icon", "borderTopWidth"), "CheckboxTokens.UnselectedPressedOutlineWidth"],
    ["unselected-disabled-outline-colour", "Disabled unselected box outline tone", "colour", "unselected/disabled",
      css("icon", "borderTopColor"), "CheckboxTokens.UnselectedDisabledOutlineColor"],
    ["unselected-disabled-outline-width", "Disabled unselected box outline width", "size", "unselected/disabled",
      css("icon", "borderTopWidth"), "CheckboxTokens.UnselectedDisabledOutlineWidth"],
    ["unselected-disabled-container-opacity", "Disabled unselected box outline opacity", "colour", "unselected/disabled",
      { part: "icon", read: "opacity", paint: "borderTopColor" }, "CheckboxTokens.UnselectedDisabledContainerOpacity"],
    ["unselected-error-outline-colour", "Unselected error box outline tone", "colour", "unselected/error/rest",
      css("icon", "borderTopColor"), "CheckboxTokens.UnselectedErrorOutlineColor"],
    ["unselected-error-hover-outline-colour", "Unselected error hover box outline tone", "colour", "unselected/error/hover",
      css("icon", "borderTopColor"), "CheckboxTokens.UnselectedErrorHoverOutlineColor"],
    ["unselected-error-focus-outline-colour", "Unselected error focus box outline tone", "colour", "unselected/error/focus",
      css("icon", "borderTopColor"), "CheckboxTokens.UnselectedErrorFocusOutlineColor"],
    ["unselected-error-pressed-outline-colour", "Unselected error pressed box outline tone", "colour", "unselected/error/pressed",
      css("icon", "borderTopColor"), "CheckboxTokens.UnselectedErrorPressedOutlineColor"],
    // The M3 checkbox token table states twenty component tokens Compose does not
    // carry: the focus indicator's thickness and outer offset, and the colour and
    // opacity of every unselected, selected and error state layer.
    ["focus-indicator-thickness/default", "Focus indicator thickness", "size", "unselected/focus",
      css("state layer", "outlineWidth")],
    ["focus-indicator-offset/default", "Focus indicator outer offset", "size", "unselected/focus",
      css("state layer", "outlineOffset")],
    ...(["unselected", "selected"] as const).flatMap((paint): Spec[] => ["hover", "focus", "pressed"].flatMap((state): Spec[] => [
      [`${paint}-${state}-state-layer-colour`, `${paint} ${state} state layer tone`, "colour", `${paint}/${state}`,
        css("state layer", "backgroundColor"), undefined, paint],
      [`${paint}-${state}-state-layer-opacity`, `${paint} ${state} state layer opacity`, "colour", `${paint}/${state}`,
        { part: "state layer", read: "opacity", paint: "backgroundColor" }, undefined, paint],
    ])),
    ...(["hover", "focus", "pressed"] as const).flatMap((state): Spec[] => [
      [`error-${state}-state-layer-colour`, `Error ${state} state layer tone`, "colour", `unselected/error/${state}`,
        css("state layer", "backgroundColor")],
      [`error-${state}-state-layer-opacity`, `Error ${state} state layer opacity`, "colour", `unselected/error/${state}`,
        { part: "state layer", read: "opacity", paint: "backgroundColor" }],
    ]),
    ...checkboxTailSpecs,
  ]),
  fixture("chips", "Chips", [
    ...chipSizes,
    ...chipSpacing,
    ...chipGlyphs,
    ["selected-corner/filter/selected", "Selected filter chip corner radius", "shape", "filter/selected/rest", corner("chip"), "ChipsTokens.SelectedShape"],
    ["selected-corner/input/selected", "Selected input chip corner radius", "shape", "input/selected/rest", corner("chip"), "ChipsTokens.SelectedShape"],
    ["selected-corner/filter-compat-3-16/selected", "Selected filter chip corner radius in 3.16 compatibility", "shape", "filter/selected/compat-3.16", corner("chip")],
    ["selected-corner/input-compat-3-16/selected", "Selected input chip corner radius in 3.16 compatibility", "shape", "input/selected/compat-3.16", corner("chip")],
    ["selected-focus-ring-corner/filter/focus", "Selected filter chip focus ring radius", "focus", "filter/selected/focus", corner("focus ring")],
    ["selected-focus-ring-corner/filter-compat-3-16/focus", "Selected filter chip focus ring radius in 3.16 compatibility", "focus", "filter/selected/focus/compat-3.16", corner("focus ring")],
    ["selected-colour/filter", "Selected container tone · md.comp.filter-chip.flat.selected.container.color", "colour", "filter/selected/rest", colour("chip"), "FilterChipTokens.FlatSelectedContainerColor", "filter"],
    ["icon-size/assist", "Leading icon size · md.comp.assist-chip.with-icon.icon.size", "size", "assist/icon/rest", width("leading icon"), "AssistChipTokens.IconSize", "assist"],
    ["avatar-size/input", "Avatar size · md.comp.input-chip.with-avatar.avatar.size", "size", "input/avatar/rest", width("avatar"), "InputChipTokens.AvatarSize", "input"],
    ["avatar-corner/input", "Avatar corner radius · md.comp.input-chip.with-avatar.avatar.shape", "shape", "input/avatar/rest",
      { part: "avatar", style: "borderTopLeftRadius", resolveRadiusPercent: true }, "InputChipTokens.AvatarShape", "input"],
    ["leading-padding-avatar/input", "Leading padding with an avatar", "spacing", "input/avatar/rest", css("action", "paddingLeft"), undefined, "input"],
    ["trailing-icon-size/input", "Trailing icon glyph width · md.comp.input-chip.with-trailing-icon.trailing-icon.size", "size", "input/trailing/rest", width("trailing icon"), "ChipsTokens.TrailingIconSize", "input"],
    ...chipCoverageSpecs,
  ]),
  fixture("date-picker", "Date picker", [
    ["confirmation-footer/docked-day/rest", "Built-in confirmation footer", "other", "docked/single/day/light", present("confirm")],
    ["container-height/docked-day/rest", "Docked day picker height", "size", "docked/single/day/light", height("surface")], // md.comp.date-picker.docked.container.height
    ...datePickerCoverageSpecs,
  ], "datepicker"),
  fixture("dialog", "Dialog", [
    ["container-width/full-screen/rest", "Full-screen container width at 360px", "size", "360/fullscreen/light/rest", width("dialog")],
    ["close-icon-colour/full-screen/rest", "Full-screen close icon tone", "colour", "900/fullscreen/light/rest", css("closeIcon", "color")],
    ["corner/basic", "Container corner radius", "shape", "900/medium/light/rest", corner("dialog"), "DialogTokens.ContainerShape", "basic"],
    ["colour/basic", "Container tone", "colour", "900/medium/light/rest", colour("dialog"), "DialogTokens.ContainerColor", "basic"],
    ["m3/dialog/container/elevation", "Container elevation", "elevation", "900/medium/light/rest", elevation("dialog"),
      "DialogTokens.ContainerElevation", "basic", "md.comp.dialog.container.elevation",
      generatedTokenSpec("dialog", "md.comp.dialog.container.elevation")],
    ["headline-colour/basic", "Headline tone", "colour", "900/medium/light/rest", css("title", "color"), "DialogTokens.HeadlineColor", "basic"],
    ["supporting-text-colour/basic", "Supporting text tone", "colour", "900/medium/light/rest", css("body", "color"), "DialogTokens.SupportingTextColor", "basic"],
    ["body-tracking/basic", "Body letter spacing", "typography", "900/medium/light/rest", css("body", "letterSpacing"), "TypeScaleTokens.BodyMediumTracking", "basic"],
    ["close-focus/basic", "Close button focus indicator", "focus", "900/medium/light/close-focus", outline("close"), undefined, "basic"],
    ["min-width/basic", "Container width at 320px", "size", "320/medium/light/basic-geometry", width("dialog"), undefined, "basic"],
    ["max-width/basic", "Container width at 900px", "size", "900/medium/light/basic-geometry", width("dialog"), undefined, "basic"],
    ["container-padding/basic", "Container padding at the title's leading edge", "spacing", "900/medium/light/basic-geometry", inset("title", "dialog", "left"), undefined, "basic"],
    ["title-body-spacing/basic", "Title to body spacing", "spacing", "900/medium/light/basic-geometry", gap("title", "body", "bottom"), undefined, "basic"],
    ["body-actions-spacing/basic", "Body to actions spacing", "spacing", "900/medium/light/basic-geometry", gap("body", "action", "bottom"), undefined, "basic"],
    ["button-spacing/basic", "Horizontal button spacing", "spacing", "900/medium/light/basic-geometry", gap("action", "action2", "right"), undefined, "basic"],
    ["divider-height/basic", "Divider height", "spacing", "900/medium/light/rest", height("divider"), "DividerTokens.Thickness", "basic"],
    ...dialogCoverageSpecs,
  ]),
  fixture("divider", "Divider", [
    ["thickness/horizontal", "Divider thickness", "size", "full-width/horizontal/ltr/light", height("divider"), "DividerTokens.Thickness", "horizontal"],
    ["thickness/vertical", "Divider thickness", "size", "full-width/vertical/ltr/light", width("divider"), "DividerTokens.Thickness", "vertical"],
    ["colour/horizontal", "Divider tone", "colour", "full-width/horizontal/ltr/light", colour("divider"), "DividerTokens.Color", "horizontal"],
    ["colour/vertical/rest", "Divider tone", "colour", "full-width/vertical/ltr/light", colour("divider"), "DividerTokens.Color", "vertical"],
    ["colour/horizontal-inset/rest", "Divider tone", "colour", "inset/horizontal/ltr/light", colour("divider"), "DividerTokens.Color", "horizontal-inset"],
    ["colour/vertical-inset/rest", "Divider tone", "colour", "inset/vertical/ltr/light", colour("divider"), "DividerTokens.Color", "vertical-inset"],
    ["colour/horizontal-middle-inset/rest", "Divider tone", "colour", "middle-inset/horizontal/ltr/light", colour("divider"), "DividerTokens.Color", "horizontal-middle-inset"],
    ["colour/vertical-middle-inset/rest", "Divider tone", "colour", "middle-inset/vertical/ltr/light", colour("divider"), "DividerTokens.Color", "vertical-middle-inset"],
  ]),
  fixture("extended-fab", "Extended FAB", [
    ...extendedGeometry,
    ["label-tracking/small", "Label letter spacing", "typography", "size/small/rest", css("text", "letterSpacing"), "TypeScaleTokens.TitleMediumTracking", "small"],
    ...extendedFabBindings,
    ...extendedFabFontBindings,
  ]),
  fixture("fab", "FAB", [
    ["focus-ring/default/focus", "Keyboard focus indicator", "focus", "primary-container/default/focus", outline("root")],
    ...fabGeometry,
    ["container-corner/default", "Container corner radius", "shape", "size/default/rest", corner("root"), "FabBaselineTokens.ContainerShape", "default"],
    ...fabBindings,
  ]),
  fixture("fab-menu", "FAB menu", [
    ["button-height", "Close button height", "size", "primary/open", height("fab"), "FabMenuBaselineTokens.CloseButtonContainerHeight"],
    ["button-icon", "Close icon size", "size", "primary/open", width("close icon"), "FabMenuBaselineTokens.CloseButtonIconSize"],
    ["item-height", "Item height", "size", "primary/open", height("item 1"), "FabMenuBaselineTokens.ListItemContainerHeight"],
    ["item-icon", "Item icon size", "size", "primary/open", width("item icon"), "FabMenuBaselineTokens.ListItemIconSize"],
    ["item-tracking", "Item letter spacing", "typography", "primary/open", css("item text", "letterSpacing"), "TypeScaleTokens.TitleMediumTracking"],
    ...fabMenuBindings,
  ]),
  fixture("icon-button", "Icon button", [
    ["focus-ring/standard/focus", "Keyboard focus indicator", "focus", "standard/m/focus", outline("root")],
    ...iconHeights,
    ...iconShapes,
    ...iconRestGeometry,
    ...iconRestColours,
    ...iconTargets,
    ["outline-colour/outlined", "Outline colour", "colour", "outlined/m/rest", css("root", "borderTopColor"), "OutlinedIconButtonTokens.OutlineColor", "outlined"],
    ["icon-size/size-s", "Icon size", "size", "filled/s/rest", width("icon"), "SmallIconButtonTokens.IconSize", "filled, size s"],
    ["focus-ring/filled/focus", "Focus indicator", "focus", "filled/m/focus", outline("root"), undefined, "filled"],
    ...iconButtonBindings,
  ]),
  fixture("list", "List", [
    ...listCoverageSpecs,
    ["container-colour/segmented/rest", "Segmented row tone", "colour", "segmented/light/unselected/rest", colour("row")],
    ["between-space/segmented-one-line/rest", "Segmented item gap", "spacing", "segmented/lines-1/density-0", gap("row", "second", "bottom"), "ListTokens.SegmentedGap"],
    ["divider-trailing-space/inset/rest", "Inset divider end spacing", "spacing", "standard/lines-3/density-0", inset("divider", "content", "right")],
    ["label-left-padding", "Label start inset without leading content", "spacing", "standard/no-leading", inset("headline", "row", "left"), "ListTokens.ItemLeadingSpace"],
    ["leading-icon-top-padding", "Leading icon top inset", "spacing", "standard/lines-1/density-0", inset("leadingChild", "row", "top")],
    ["trailing-element-left-padding", "Gap before trailing content", "spacing", "standard/lines-1/density-0", gap("text", "trailing", "right")],
    ["vertical-padding/segmented-two-line/rest", "Segmented vertical padding", "spacing", "segmented/lines-2/density-0", css("row", "paddingTop")],
    ["vertical-padding/segmented-three-line/rest", "Segmented vertical padding", "spacing", "segmented/lines-3/density-0", css("row", "paddingTop")],
    ["selected-colour/standard", "Selected container tone", "colour", "standard/light/selected/rest", colour("row"), "ListTokens.ItemSelectedContainerColor", "standard"],
    ["selected-colour/segmented", "Selected container tone", "colour", "segmented/light/selected/rest", colour("row"), "ListTokens.ItemSelectedContainerColor", "segmented"],
    ["top-space/segmented-one-line/rest", "Item top padding", "spacing", "segmented/lines-1/density-0", css("row", "paddingTop"), "ListTokens.ItemTopSpace", "segmented, one line"],
    ["bottom-space/segmented-one-line/rest", "Item bottom padding", "spacing", "segmented/lines-1/density-0", css("row", "paddingBottom"), "ListTokens.ItemBottomSpace", "segmented, one line"],
    ["supporting-tracking", "Supporting text letter spacing", "typography", "standard/light/unselected/rest", css("supporting", "letterSpacing"), "TypeScaleTokens.BodyMediumTracking"],
    ["trailing-space/three-line/rest", "Trailing slot inset", "spacing", "standard/lines-3/density-0", inset("trailing", "row", "right"), "ListTokens.ItemTrailingSpace"],
    ["focus/standard", "Row focus indicator", "focus", "standard/light/unselected/focus", outline("action"), undefined, "standard"],
  ]),
  fixture("loading-indicator", "Loading indicator", [
    ["container-height", "Container height", "size", "contained/indeterminate/light", height("root"), "LoadingIndicatorTokens.ContainerHeight", undefined,
      "md.comp.loading-indicator.container.height", generatedTokenSpec("loading-indicator", "md.comp.loading-indicator.container.height")],
    ["container-width", "Container width", "size", "contained/indeterminate/light", width("root"), "LoadingIndicatorTokens.ContainerWidth", undefined,
      "md.comp.loading-indicator.container.width", generatedTokenSpec("loading-indicator", "md.comp.loading-indicator.container.width")],
    ...loadingIndicatorCoverageSpecs,
  ]),
  fixture("menu", "Menu", [
    ...menuCoverageSpecs,
    ["container-colour/baseline", "Container tone", "colour", "baseline/light/unselected/rest", colour("root"), "MenuTokens.ContainerColor", "baseline"],
    ["container-corner/baseline", "Container corner radius", "shape", "baseline/light/unselected/rest", corner("root"), "MenuTokens.ContainerShape", "baseline"],
    ["container-colour/standard", "Container tone", "colour", "standard/light/unselected/rest", colour("root"), "StandardMenuTokens.ContainerColor", "standard"],
    ["container-corner/segmented", "Container corner radius", "shape", "segmented/light/unselected/rest", corner("root"), "SegmentedMenuTokens.ContainerShape", "segmented"],
    ["selected-colour/baseline", "Selected item tone", "colour", "baseline/light/selected/rest", colour("item"), "MenuTokens.ListItemSelectedContainerColor", "baseline"],
  ]),
  fixture("navigation-bar", "Navigation bar", [
    ["item-width/horizontal/medium-width", "Item width in 660px and 840px bars", "size", "horizontal/light/ltr/selected/rest/0", widthPair("item", "horizontal-wide/light/ltr/selected/rest/0")],
    ["container-height/vertical", "Container height", "size", "vertical/light/ltr/selected/rest/0", height("container"), "NavigationBarTokens.TallContainerHeight", "vertical"],
    ["container-height/horizontal", "Container height", "size", "horizontal/light/ltr/selected/rest/0", height("container"), "NavigationBarTokens.ContainerHeight", "horizontal"],
    ["container-colour", "Container tone", "colour", "vertical/light/ltr/selected/rest/0", colour("container"), "NavigationBarTokens.ContainerColor"],
    ["label-colour/horizontal/selected", "Selected inline label tone", "colour", "horizontal/light/ltr/selected/rest/0", css("label", "color"), "NavigationBarTokens.ItemActiveIconColor", "horizontal"],
    ["indicator-trailing-space/horizontal/selected", "Indicator end padding", "spacing", "horizontal/light/ltr/selected/rest/0", inset("label", "indicator", "right"), "NavigationBarHorizontalItemTokens.ActiveIndicatorTrailingSpace", "horizontal"],
    ["focus-ring/horizontal/focus", "Focus indicator", "focus", "horizontal/light/ltr/selected/focus/0", outline("indicator"), undefined, "horizontal"],
    ["container-elevation", "Container elevation", "elevation", "vertical/light/ltr/selected/rest/0", elevation("container"), "NavigationBarTokens.ContainerElevation", "vertical"],
    ["container-shape", "Container corner shape", "shape", "vertical/light/ltr/selected/rest/0", corner("container"), "NavigationBarTokens.NavShape", "vertical"],
    ["indicator-shape", "Indicator corner shape", "shape", "vertical/light/ltr/selected/rest/0", corner("indicator"), "NavigationBarTokens.ItemActiveIndicatorShape", "vertical"],
    ["indicator-colour", "Active indicator tone", "colour", "vertical/light/ltr/selected/rest/0", colour("indicatorFill"), "NavigationBarTokens.ItemActiveIndicatorColor", "vertical"],
    ["item-spacing/vertical", "Gap between items", "spacing", "vertical/light/ltr/selected/rest/0", gap("item", "second", "right"), "NavigationBarTokens.ItemBetweenSpace", "vertical"],
    ["indicator-label-gap/vertical", "Indicator to label gap", "spacing", "vertical/light/ltr/selected/rest/0", gap("indicator", "label", "bottom"), "NavigationBarTokens.ItemActiveIndicatorIconLabelSpace", "vertical"],
    ["icon-colour/vertical/selected", "Selected icon tone", "colour", "vertical/light/ltr/selected/rest/0", css("icon", "color"), "NavigationBarTokens.ItemActiveIconColor", "vertical"],
    ["label-colour/vertical/selected", "Selected label tone", "colour", "vertical/light/ltr/selected/rest/0", css("label", "color"), "NavigationBarTokens.ItemActiveLabelTextColor", "vertical"],
    ["layer-colour/selected/hover", "Selected state layer tone", "colour", "vertical/light/ltr/selected/hover/0", colour("layer"), undefined, "vertical"],
    ["layer-opacity/selected/hover", "State layer opacity", "colour", "vertical/light/ltr/selected/hover/0", opacity("layer"), undefined, "vertical"],
    ["layer-colour/selected/focus", "Selected state layer tone", "colour", "vertical/light/ltr/selected/focus/0", colour("layer"), undefined, "vertical"],
    ["layer-opacity/selected/focus", "State layer opacity", "colour", "vertical/light/ltr/selected/focus/0", opacity("layer"), undefined, "vertical"],
    ["layer-colour/selected/pressed", "Selected state layer tone", "colour", "vertical/light/ltr/selected/pressed/0", colour("layer"), undefined, "vertical"],
    ["layer-opacity/selected/pressed", "State layer opacity", "colour", "vertical/light/ltr/selected/pressed/0", opacity("layer"), undefined, "vertical"],
    ["icon-colour/vertical/unselected", "Unselected icon tone", "colour", "vertical/light/ltr/unselected/rest/0", css("icon", "color"), "NavigationBarTokens.ItemInactiveIconColor", "vertical"],
    ["label-colour/vertical/unselected", "Unselected label tone", "colour", "vertical/light/ltr/unselected/rest/0", css("label", "color"), "NavigationBarTokens.ItemInactiveLabelTextColor", "vertical"],
    ["layer-colour/unselected/hover", "Unselected state layer tone", "colour", "vertical/light/ltr/unselected/hover/0", colour("layer"), undefined, "vertical"],
    ["layer-colour/unselected/focus", "Unselected state layer tone", "colour", "vertical/light/ltr/unselected/focus/0", colour("layer"), undefined, "vertical"],
    ["layer-colour/unselected/pressed", "Unselected state layer tone", "colour", "vertical/light/ltr/unselected/pressed/0", colour("layer"), undefined, "vertical"],
    ["indicator-leading-space/horizontal/selected", "Indicator start padding", "spacing", "horizontal/light/ltr/selected/rest/0", inset("icon", "indicator", "left"), "NavigationBarHorizontalItemTokens.ActiveIndicatorLeadingSpace", "horizontal"],
    ["indicator-trailing-space/horizontal/token", "Indicator end padding", "spacing", "horizontal/light/ltr/selected/rest/0", inset("label", "indicator", "right"), "NavigationBarHorizontalItemTokens.ActiveIndicatorTrailingSpace", "horizontal"],
    ["icon-label-gap/horizontal", "Icon to label gap", "spacing", "horizontal/light/ltr/selected/rest/0", gap("icon", "label", "right"), undefined, "horizontal"],
    ["indicator-label-spacing/vertical", "Indicator to label gap", "spacing", "vertical/light/ltr/selected/rest/0", gap("indicator", "label", "bottom"), undefined, "vertical"],
    ["indicator-width/vertical", "Indicator width", "size", "vertical/light/ltr/selected/rest/0", width("indicator"), "NavigationBarVerticalItemTokens.ActiveIndicatorWidth", "vertical"],
    ["container-padding-block-start/vertical", "Space above active indicator", "spacing", "vertical/light/ltr/selected/rest/0", inset("indicator", "container", "top"), "NavigationBarVerticalItemTokens.ContainerBetweenSpace", "vertical"],
    ["icon-size/vertical", "Icon size", "size", "vertical/light/ltr/selected/rest/0", width("icon"), "NavigationBarVerticalItemTokens.IconSize", "vertical"],
    ["indicator-height/vertical", "Indicator height", "size", "vertical/light/ltr/selected/rest/0", height("indicator"), "NavigationBarVerticalItemTokens.ActiveIndicatorHeight", "vertical"],
    ["label-type/vertical", "Label typography", "typography", "vertical/light/ltr/selected/rest/0", css("label", "fontSize"), "NavigationBarTokens.LabelTextFont", "vertical"],
    ["icon-size/horizontal", "Icon size", "size", "horizontal/light/ltr/selected/rest/0", width("icon"), "NavigationBarHorizontalItemTokens.IconSize", "horizontal"],
    ["indicator-height/horizontal", "Indicator height", "size", "horizontal/light/ltr/selected/rest/0", height("indicator"), "NavigationBarHorizontalItemTokens.ActiveIndicatorHeight", "horizontal"],
    ["label-type/horizontal", "Label typography", "typography", "horizontal/light/ltr/selected/rest/0", css("label", "fontSize"), "NavigationBarTokens.LabelTextFont", "horizontal"],
    ...navigationBarCoverageSpecs,
  ]),
  fixture("navigation-drawer", "Navigation drawer", [
    ["m3/navigation-drawer/divider/color", "Divider color", "colour", "standard/light/ltr/selected/rest/0", css("divider", "backgroundColor"), undefined, undefined, "md.comp.navigation-drawer.divider.color", {
      value: "Outline",
      url: "https://m3.material.io/components/navigation-drawer/specs",
      section: "Tokens & specs · md.comp.navigation-drawer.divider.color",
      read: "2026-12-06",
    }],
    ["divider-side-inset/standard/rest", "Divider side insets", "spacing", "standard/light/ltr/selected/rest/0", sideInsets("divider", "container")],
    ["divider-top-space/standard/rest", "Gap before divider", "spacing", "standard/light/ltr/selected/rest/0", gap("second", "divider", "bottom")],
    ["divider-side-inset/modal/rest", "Divider side insets", "spacing", "modal/light/ltr/selected/rest/0", sideInsets("divider", "container")],
    ["divider-top-space/modal/rest", "Gap before divider", "spacing", "modal/light/ltr/selected/rest/0", gap("second", "divider", "bottom")],
    ["indicator-width/standard/selected", "Standard selected pill width", "size", "standard/light/ltr/selected/rest/0", width("indicator"), "NavigationDrawerTokens.ActiveIndicatorWidth"],
    ["label-weight/standard/selected", "Selected label weight", "typography", "standard/light/ltr/selected/rest/0", css("label", "fontWeight"), "NavigationDrawerTokens.LabelTextFont"],
    ["container-width/modal", "Container width", "size", "modal/light/ltr/selected/rest/0", width("container"), "NavigationDrawerTokens.ContainerWidth", "modal"],
    ["bottom-container-shape", "Bottom drawer corner radius", "shape", "modal-bottom/light/ltr/selected/rest/0", corner("container"), "NavigationDrawerTokens.BottomContainerShape", "bottom", "md.comp.navigation-drawer.bottom.container.shape",
      generatedTokenSpec("navigation-drawer", "md.comp.navigation-drawer.bottom.container.shape")],
    ["indicator-height", "Indicator height", "size", "modal/light/ltr/selected/rest/0", height("indicator"), "NavigationDrawerTokens.ActiveIndicatorHeight"],
    ["indicator-width", "Indicator width", "size", "modal/light/ltr/selected/rest/0", width("indicator"), "NavigationDrawerTokens.ActiveIndicatorWidth"],
    ["indicator-colour", "Indicator tone", "colour", "modal/light/ltr/selected/rest/0", colour("indicatorFill"), "NavigationDrawerTokens.ActiveIndicatorColor"],
    ["m3/navigation-drawer/headline/font", "Headline font", "typography", "standard/light/ltr/selected/rest/0", css("headline", "fontFamily"), undefined, undefined,
      "md.comp.navigation-drawer.headline.font", generatedTokenSpec("navigation-drawer", "md.comp.navigation-drawer.headline.font")],
    ["m3/navigation-drawer/large-badge-label/font", "Large badge label font", "typography", "standard/light/ltr/selected/rest/0", css("badge", "fontFamily"), undefined, undefined,
      "md.comp.navigation-drawer.large-badge-label.font", generatedTokenSpec("navigation-drawer", "md.comp.navigation-drawer.large-badge-label.font")],
  ]),
  fixture("navigation-rail", "Navigation rail", [
    ["container-colour/collapsed", "Container tone", "colour", "collapsed/light/ltr/selected/rest/0", colour("container"), "NavigationRailCollapsedTokens.ContainerColor", "collapsed"],
    ["container-elevation/collapsed", "Container elevation", "elevation", "collapsed/light/ltr/selected/rest/0", elevation("container"), "NavigationRailCollapsedTokens.ContainerElevation", "collapsed"],
    ["container-shape/collapsed", "Container corner radius", "shape", "collapsed/light/ltr/selected/rest/0", corner("container"), "NavigationRailCollapsedTokens.ContainerShape", "collapsed"],
    ["top-space/collapsed", "Rail top padding", "spacing", "collapsed/light/ltr/selected/rest/0", css("container", "paddingBlockStart"), "NavigationRailCollapsedTokens.TopSpace", "collapsed"],
    ["container-colour/expanded", "Container tone", "colour", "expanded/light/ltr/selected/rest/0", colour("container"), undefined, "expanded"],
    ["container-elevation/expanded", "Container elevation", "elevation", "expanded/light/ltr/selected/rest/0", elevation("container"), "NavigationRailExpandedTokens.ContainerElevation", "expanded"],
    ["container-shape/expanded", "Container corner radius", "shape", "expanded/light/ltr/selected/rest/0", corner("container"), "NavigationRailExpandedTokens.ContainerShape", "expanded"],
    ["top-space/expanded", "Rail top padding", "spacing", "expanded/light/ltr/selected/rest/0", css("container", "paddingBlockStart"), "NavigationRailExpandedTokens.TopSpace", "expanded"],
    ["container-width/collapsed", "Container width", "size", "collapsed/light/ltr/selected/rest/0", width("container"), "NavigationRailCollapsedTokens.ContainerWidth", "collapsed"],
    ["item-gap/collapsed", "Gap between items", "spacing", "collapsed/light/ltr/selected/rest/0", gap("item", "second", "bottom"), "NavigationRailCollapsedTokens.ItemVerticalSpace", "collapsed"],
    ["item-gap/expanded", "Gap between items", "spacing", "expanded/light/ltr/selected/rest/0", gap("item", "second", "bottom"), undefined, "expanded"],
    ["container-width/expanded/minimum", "Minimum expanded width", "size", "minimum/light/ltr/selected/rest/0", width("container"), "NavigationRailExpandedTokens.ContainerWidthMinimum", "expanded"],
    ["container-width/expanded/maximum", "Maximum expanded width", "size", "maximum/light/ltr/selected/rest/0", width("container"), "NavigationRailExpandedTokens.ContainerWidthMaximum", "expanded"],
    ["container-colour/modal", "Modal container tone", "colour", "modal/light/ltr/selected/rest/0", colour("container"), "NavigationRailExpandedTokens.ModalContainerColor", "modal"],
    ["container-elevation/modal", "Modal container elevation", "elevation", "modal/light/ltr/selected/rest/0", elevation("container"), "NavigationRailExpandedTokens.ModalContainerElevation", "modal"],
    ["container-shape/modal-expanded/rest", "Modal rail corner radius", "shape", "modal/light/ltr/selected/rest/0", corner("container"), "NavigationRailExpandedTokens.ModalContainerShape", "modal"],
    ["indicator-icon-label-gap/collapsed", "Icon to label gap", "spacing", "collapsed/light/ltr/selected/rest/0", gap("icon", "label", "bottom"), "NavigationRailBaselineItemTokens.ActiveIndicatorIconLabelSpace", "collapsed"],
    ["indicator-leading-space/expanded", "Indicator leading padding", "spacing", "expanded/light/ltr/selected/rest/0", inset("icon", "indicator", "left"), "NavigationRailHorizontalItemTokens.FullWidthLeadingSpace", "expanded"],
    ["indicator-shape/collapsed", "Active indicator corner radius", "shape", "collapsed/light/ltr/selected/rest/0", corner("indicator"), "NavigationRailBaselineItemTokens.ActiveIndicatorShape", "collapsed"],
    ["item-height/collapsed", "Item height", "size", "collapsed/light/ltr/selected/rest/0", height("item"), "NavigationRailBaselineItemTokens.ContainerHeight", "collapsed"],
    ["item-height/expanded", "Item height", "size", "expanded/light/ltr/selected/rest/0", height("item"), "NavigationRailBaselineItemTokens.ContainerHeight", "expanded"],
    ["item-shape/collapsed", "Item corner radius", "shape", "collapsed/light/ltr/selected/rest/0", corner("item"), "NavigationRailBaselineItemTokens.ContainerShape", "collapsed"],
    ["item-bottom-space/collapsed", "Space below the label", "spacing", "collapsed/light/ltr/selected/rest/0", inset("label", "item", "bottom"), "NavigationRailBaselineItemTokens.ContainerVerticalSpace", "collapsed"],
    ["header-space/collapsed", "Header to first item gap", "spacing", "collapsed/light/ltr/selected/rest/0", gap("header", "item", "bottom"), "NavigationRailBaselineItemTokens.HeaderSpaceMinimum", "collapsed"],
    ["icon-size/expanded", "Icon size", "size", "expanded/light/ltr/selected/rest/0", width("icon"), "NavigationRailBaselineItemTokens.IconSize", "expanded"],
    ["icon-colour/collapsed/active", "Active icon tone", "colour", "collapsed/light/ltr/selected/rest/0", css("icon", "color"), "NavigationRailColorTokens.ItemActiveIcon", "collapsed"],
    ["label-colour/collapsed/active", "Active label tone", "colour", "collapsed/light/ltr/selected/rest/0", css("label", "color"), "NavigationRailColorTokens.ItemActiveLabelText", "collapsed"],
    ["state-layer-colour/collapsed/active/hover", "Active hover layer tone", "colour", "collapsed/light/ltr/selected/hover/0", colour("layer"), "NavigationRailColorTokens.ItemActiveHoveredStateLayer", "collapsed"],
    ["state-layer-opacity/collapsed/active/hover", "Active hover layer opacity", "colour", "collapsed/light/ltr/selected/hover/0", opacity("layer"), "StateTokens.HoverStateLayerOpacity", "collapsed"],
    ["state-layer-colour/collapsed/active/focus", "Active focus layer tone", "colour", "collapsed/light/ltr/selected/focus/0", colour("layer"), "NavigationRailColorTokens.ItemActiveFocusedStateLayer", "collapsed"],
    ["state-layer-opacity/collapsed/active/focus", "Active focus layer opacity", "colour", "collapsed/light/ltr/selected/focus/0", opacity("layer"), "StateTokens.FocusStateLayerOpacity", "collapsed"],
    ["state-layer-colour/collapsed/active/pressed", "Active pressed layer tone", "colour", "collapsed/light/ltr/selected/pressed/0", colour("layer"), "NavigationRailColorTokens.ItemActivePressedStateLayer", "collapsed"],
    ["state-layer-opacity/collapsed/active/pressed", "Active pressed layer opacity", "colour", "collapsed/light/ltr/selected/pressed/0", opacity("layer"), "StateTokens.PressedStateLayerOpacity", "collapsed"],
    ["icon-colour/collapsed/inactive", "Inactive icon tone", "colour", "collapsed/light/ltr/unselected/rest/0", css("icon", "color"), "NavigationRailColorTokens.ItemInactiveIcon", "collapsed"],
    ["label-colour/collapsed/inactive", "Inactive label tone", "colour", "collapsed/light/ltr/unselected/rest/0", css("label", "color"), "NavigationRailColorTokens.ItemInactiveLabelText", "collapsed"],
    ["state-layer-colour/collapsed/inactive/hover", "Inactive hover layer tone", "colour", "collapsed/light/ltr/unselected/hover/0", colour("layer"), "NavigationRailColorTokens.ItemInactiveHoveredStateLayer", "collapsed"],
    ["state-layer-colour/collapsed/inactive/focus", "Inactive focus layer tone", "colour", "collapsed/light/ltr/unselected/focus/0", colour("layer"), "NavigationRailColorTokens.ItemInactiveFocusedStateLayer", "collapsed"],
    ["state-layer-colour/collapsed/inactive/pressed", "Inactive pressed layer tone", "colour", "collapsed/light/ltr/unselected/pressed/0", colour("layer"), "NavigationRailColorTokens.ItemInactivePressedStateLayer", "collapsed"],
    ["indicator-colour/collapsed", "Active indicator tone", "colour", "collapsed/light/ltr/selected/rest/0", colour("indicatorFill"), "NavigationRailColorTokens.ItemActiveIndicator", "collapsed"],
    ["icon-colour/expanded/active", "Active icon tone", "colour", "expanded/light/ltr/selected/rest/0", css("icon", "color"), "NavigationRailColorTokens.ItemActiveIcon", "expanded"],
    ["state-layer-colour/expanded/active/hover", "Active hover layer tone", "colour", "expanded/light/ltr/selected/hover/0", colour("layer"), "NavigationRailColorTokens.ItemActiveHoveredStateLayer", "expanded"],
    ["state-layer-opacity/expanded/active/hover", "Active hover layer opacity", "colour", "expanded/light/ltr/selected/hover/0", opacity("layer"), "StateTokens.HoverStateLayerOpacity", "expanded"],
    ["state-layer-colour/expanded/active/focus", "Active focus layer tone", "colour", "expanded/light/ltr/selected/focus/0", colour("layer"), "NavigationRailColorTokens.ItemActiveFocusedStateLayer", "expanded"],
    ["state-layer-opacity/expanded/active/focus", "Active focus layer opacity", "colour", "expanded/light/ltr/selected/focus/0", opacity("layer"), "StateTokens.FocusStateLayerOpacity", "expanded"],
    ["state-layer-colour/expanded/active/pressed", "Active pressed layer tone", "colour", "expanded/light/ltr/selected/pressed/0", colour("layer"), "NavigationRailColorTokens.ItemActivePressedStateLayer", "expanded"],
    ["state-layer-opacity/expanded/active/pressed", "Active pressed layer opacity", "colour", "expanded/light/ltr/selected/pressed/0", opacity("layer"), "StateTokens.PressedStateLayerOpacity", "expanded"],
    ["icon-colour/expanded/inactive", "Inactive icon tone", "colour", "expanded/light/ltr/unselected/rest/0", css("icon", "color"), "NavigationRailColorTokens.ItemInactiveIcon", "expanded"],
    ["label-colour/expanded/inactive", "Inactive label tone", "colour", "expanded/light/ltr/unselected/rest/0", css("label", "color"), "NavigationRailColorTokens.ItemInactiveLabelText", "expanded"],
    ["state-layer-colour/expanded/inactive/hover", "Inactive hover layer tone", "colour", "expanded/light/ltr/unselected/hover/0", colour("layer"), "NavigationRailColorTokens.ItemInactiveHoveredStateLayer", "expanded"],
    ["state-layer-colour/expanded/inactive/focus", "Inactive focus layer tone", "colour", "expanded/light/ltr/unselected/focus/0", colour("layer"), "NavigationRailColorTokens.ItemInactiveFocusedStateLayer", "expanded"],
    ["state-layer-colour/expanded/inactive/pressed", "Inactive pressed layer tone", "colour", "expanded/light/ltr/unselected/pressed/0", colour("layer"), "NavigationRailColorTokens.ItemInactivePressedStateLayer", "expanded"],
    ["indicator-colour/expanded", "Active indicator tone", "colour", "expanded/light/ltr/selected/rest/0", colour("indicatorFill"), "NavigationRailColorTokens.ItemActiveIndicator", "expanded"],
    ["indicator-height/expanded", "Active indicator height", "size", "expanded/light/ltr/selected/rest/0", height("indicator"), "NavigationRailHorizontalItemTokens.ActiveIndicatorHeight", "expanded"],
    ["indicator-full-width-leading-space/expanded", "Full-width indicator leading padding", "spacing", "expanded/light/ltr/selected/rest/0", inset("icon", "indicator", "left"), "NavigationRailHorizontalItemTokens.FullWidthLeadingSpace", "expanded"],
    ["indicator-full-width-trailing-space/expanded", "Full-width indicator trailing padding", "spacing", "expanded-unbadged/light/ltr/selected/rest/0", inset("label", "indicator", "right"), "NavigationRailHorizontalItemTokens.FullWidthTrailingSpace", "expanded"],
    ["icon-label-gap/expanded", "Icon to label gap", "spacing", "expanded/light/ltr/selected/rest/0", gap("icon", "label", "right"), "NavigationRailHorizontalItemTokens.IconLabelSpace", "expanded"],
    // LabelLarge and TitleSmall have identical default metrics. Compare the weight directly and retain all four metrics.
    ["label-type/expanded", "Label typography", "typography", "expanded/light/ltr/selected/rest/0", css("label", "fontWeight"), "NavigationRailHorizontalItemTokens.LabelTextFont", "expanded"],
    ["indicator-height/collapsed", "Active indicator height", "size", "collapsed/light/ltr/selected/rest/0", height("indicator"), "NavigationRailVerticalItemTokens.ActiveIndicatorHeight", "collapsed"],
    ["indicator-width/collapsed", "Active indicator width", "size", "collapsed/light/ltr/selected/rest/0", width("indicator"), "NavigationRailVerticalItemTokens.ActiveIndicatorWidth", "collapsed"],
    ["icon-label-gap/collapsed", "Indicator to label gap", "spacing", "collapsed/light/ltr/selected/rest/0", gap("indicator", "label", "bottom"), "NavigationRailVerticalItemTokens.IconLabelSpace", "collapsed"],
    ["label-type/collapsed", "Label typography", "typography", "collapsed/light/ltr/selected/rest/0", css("label", "fontSize"), "NavigationRailVerticalItemTokens.LabelTextFont", "collapsed"],
    ["indicator-icon-leading-space/collapsed", "Icon inset from indicator start", "spacing", "collapsed/light/ltr/selected/rest/0", inset("icon", "indicator", "left"), "NavigationRailVerticalItemTokens.LeadingSpace", "collapsed"],
    ["indicator-icon-trailing-space/collapsed", "Icon inset from indicator end", "spacing", "collapsed/light/ltr/selected/rest/0", inset("icon", "indicator", "right"), "NavigationRailVerticalItemTokens.TrailingSpace", "collapsed"],
    ["item-hit-width/modal-expanded/rest", "Item hit width", "size", "modal/light/ltr/selected/rest/0", width("item")],
    ["side-padding/modal-expanded/rest", "Modal rail item side padding", "spacing", "modal/light/ltr/selected/rest/0", css("container", "paddingLeft")],
  ]),
  fixture("progress", "Progress", [
    ["height/linear", "Container height", "size", "linear/flat/half/light", height("canvas"),
      "LinearProgressIndicatorTokens.Height", "flat linear"],
    ["width/circular", "Indicator width", "size", "circular/flat/half/light", width("canvas"),
      "CircularProgressIndicatorTokens.Size", "flat circular"],
    ["height/circular", "Indicator height", "size", "circular/flat/half/light", height("canvas"),
      "CircularProgressIndicatorTokens.Size", "flat circular"],
    ["wave-height/linear", "Wavy indicator height", "size", "linear/wavy/half/light", height("canvas"),
      "LinearProgressIndicatorTokens.WaveHeight", "wavy linear"],
    ["wave-size/circular", "Wavy indicator diameter", "size", "circular/wavy/half/light", height("canvas"),
      "CircularProgressIndicatorTokens.WaveSize", "wavy circular"],
    ["active-thickness/linear", "Active indicator thickness", "size", "linear/flat/half/light", canvasReading("activeThickness"),
      "LinearProgressIndicatorTokens.ActiveThickness", "flat linear"],
    ["track-thickness/linear", "Track thickness", "size", "linear/flat/half/light", canvasReading("trackThickness"),
      "LinearProgressIndicatorTokens.TrackThickness", "flat linear"],
    ["track-gap/linear", "Active indicator to track gap", "spacing", "linear/flat/half/light", canvasReading("trackGap"),
      "LinearProgressIndicatorTokens.TrackActiveSpace", "flat linear"],
    ["wave-amplitude/linear", "Wave amplitude", "size", "linear/wavy/half/light", canvasReading("waveAmplitude"),
      "LinearProgressIndicatorTokens.ActiveWaveAmplitude", "wavy linear"],
    ["wave-wavelength/linear", "Wave wavelength", "size", "linear/wavy/half/light", canvasReading("waveWavelength"),
      "LinearProgressIndicatorTokens.ActiveWaveWavelength", "wavy linear"],
    ["active-thickness/circular", "Active indicator thickness", "size", "circular/flat/half/light", canvasReading("activeThickness"),
      "CircularProgressIndicatorTokens.ActiveThickness", "flat circular"],
    ["track-thickness/circular", "Track thickness", "size", "circular/flat/half/light", canvasReading("trackThickness"),
      "CircularProgressIndicatorTokens.TrackThickness", "flat circular"],
    ["track-gap/circular", "Active indicator to track gap", "spacing", "circular/flat/half/light", canvasReading("trackGap"),
      "CircularProgressIndicatorTokens.TrackActiveSpace", "flat circular"],
    ["wave-amplitude/circular", "Wave amplitude", "size", "circular/wavy/half/light", canvasReading("waveAmplitude"),
      "CircularProgressIndicatorTokens.ActiveWaveAmplitude", "wavy circular"],
    ["wave-wavelength/circular", "Wave wavelength", "size", "circular/wavy/half/light", canvasReading("waveWavelength"),
      "CircularProgressIndicatorTokens.ActiveWaveWavelength", "wavy circular"],
    ["wave-wavelength/linear/indeterminate", "Wave wavelength", "size", "linear/wavy/indeterminate/geometry", canvasReading("waveWavelength"),
      "LinearProgressIndicatorTokens.IndeterminateActiveWaveWavelength", "wavy linear"],
    ["stop-size/linear", "Stop indicator diameter", "size", "linear/flat/half/light", canvasReading("stopSize"),
      "LinearProgressIndicatorTokens.StopSize", "flat linear"],
    ["stop-trailing-space/linear", "Stop indicator trailing space", "spacing", "linear/flat/half/light", canvasReading("stopTrailing"),
      "LinearProgressIndicatorTokens.StopTrailingSpace", "flat linear"],
    ["stop-trailing-space/linear-wavy", "Stop indicator trailing space", "spacing", "linear/wavy/half/light", canvasReading("stopTrailing"),
      "LinearProgressIndicatorTokens.StopTrailingSpace", "wavy linear"],
    ["active-colour", "Active indicator colour", "colour", "linear/flat/half/light", canvasReading("activeColor"),
      "ProgressIndicatorTokens.ActiveIndicatorColor", "flat linear"],
    ["active-shape", "Active indicator shape", "shape", "linear/flat/half/light", canvasReading("activeShape"),
      "ProgressIndicatorTokens.ActiveShape", "flat linear"],
    ["track-colour", "Track colour", "colour", "linear/flat/half/light", canvasReading("trackColor"),
      "ProgressIndicatorTokens.TrackColor", "flat linear"],
    ["track-shape", "Track shape", "shape", "linear/flat/half/light", canvasReading("trackShape"),
      "ProgressIndicatorTokens.TrackShape", "flat linear"],
    ["stop-colour", "Stop indicator colour", "colour", "linear/flat/half/light", canvasReading("stopColor"),
      "ProgressIndicatorTokens.StopColor", "flat linear"],
    ["stop-shape", "Stop indicator shape", "shape", "linear/flat/half/light", canvasReading("stopShape"),
      "ProgressIndicatorTokens.StopShape", "flat linear"],
    // The unsuffixed tokens name the same 4dp paint as the linear rows.
    // Thick rows read the fixture's 8px stroke. The circular thick size binds the
    // flat thick-size case; thick-example forces 44px flat and 52px wavy.
    ...progressTailRows,
  ]),
  fixture("radio", "Radio buttons", [
    ["icon-size", "Icon size", "size", "unselected/rest", width("circle"), "RadioButtonTokens.IconSize"],
    ["selected-colour", "Selected icon tone", "colour", "selected/rest", css("dot", "backgroundColor"), "RadioButtonTokens.SelectedIconColor"],
    ["target-size", "Hit target width", "size", "unselected/rest", width("item")],
    ["focus/unselected", "Focus indicator", "focus", "unselected/focus", outline("ripple"), undefined, "unselected"],
    ["state-layer-size", "State layer diameter", "size", "selected/hover", width("ripple"), "RadioButtonTokens.StateLayerSize", "selected"],
    ["unselected-icon-colour", "Unselected icon colour", "colour", "unselected/rest", css("circle", "borderColor"), "RadioButtonTokens.UnselectedIconColor", "unselected"],
    ["unselected-hover-icon-colour", "Unselected hovered icon colour", "colour", "unselected/hover", css("circle", "borderColor"), "RadioButtonTokens.UnselectedHoverIconColor", "unselected"],
    ["unselected-focus-icon-colour", "Unselected focused icon colour", "colour", "unselected/focus", css("circle", "borderColor"), "RadioButtonTokens.UnselectedFocusIconColor", "unselected"],
    ["unselected-pressed-icon-colour", "Unselected pressed icon colour", "colour", "unselected/pressed", css("circle", "borderColor"), "RadioButtonTokens.UnselectedPressedIconColor", "unselected"],
    ["selected-hover-icon-colour", "Selected hovered icon colour", "colour", "selected/hover", css("dot", "backgroundColor"), "RadioButtonTokens.SelectedHoverIconColor", "selected"],
    ["selected-focus-icon-colour", "Selected focused icon colour", "colour", "selected/focus", css("dot", "backgroundColor"), "RadioButtonTokens.SelectedFocusIconColor", "selected"],
    ["selected-pressed-icon-colour", "Selected pressed icon colour", "colour", "selected/pressed", css("dot", "backgroundColor"), "RadioButtonTokens.SelectedPressedIconColor", "selected"],
    ["unselected-disabled-icon-colour", "Unselected disabled icon colour", "colour", "unselected/disabled", css("circle", "borderColor"), "RadioButtonTokens.DisabledUnselectedIconColor", "unselected"],
    ["selected-disabled-icon-colour", "Selected disabled icon colour", "colour", "selected/disabled", css("dot", "backgroundColor"), "RadioButtonTokens.DisabledSelectedIconColor", "selected"],
  ], "radios"),
  fixture("search", "Search", [
    ["bar-height/contained", "Bar height", "size", "contained/bar/light/rest", height("header"), "SearchBarTokens.ContainerHeight", "contained"],
    ["bar-min-width/contained", "Minimum bar width", "size", "contained/bar/light/intrinsic", css("root", "minWidth"), undefined, "contained"],
    ["bar-max-width/contained", "Maximum bar width", "size", "contained/bar/light/intrinsic", css("root", "maxWidth"), undefined, "contained"],
    ["avatar-size/contained", "Avatar width", "size", "contained/bar/light/avatar", width("avatarGlyph"), "SearchBarTokens.AvatarSize", "contained"],
    ["docked-header-height/contained", "Docked header height", "size", "contained/docked/light/rest", height("header"), "SearchViewTokens.DockedHeaderContainerHeight", "contained, docked"],
    ["docked-min-height/contained", "Docked surface minimum height", "size", "contained/docked/light/short-content", height("surface"), undefined, "contained, docked"],
    ["docked-max-height/contained", "Docked surface maximum height", "size", "contained/docked/light/tall-content", height("surface"), undefined, "contained, docked"],
    ["bar-colour/contained", "Bar tone", "colour", "contained/bar/light/rest", colour("header"), "SearchBarTokens.ContainerColor", "contained"],
    ["trailing-space/contained-no-actions/enabled", "End padding without actions", "spacing", "contained/bar/light/no-actions", inset("inputWrap", "header", "right"), undefined, "contained"],
    ["trailing-space/divided-no-actions/enabled", "End padding without actions", "spacing", "divided/bar/light/no-actions", inset("inputWrap", "header", "right"), undefined, "divided"],
    ["trailing-icon/contained", "Trailing icon size", "size", "contained/bar/light/rest", width("trailingGlyph"), undefined, "contained"],
    ["focus/contained", "Bar focus indicator", "focus", "contained/bar/light/focus", outline("header"), undefined, "contained"],
    ...searchCoverageSpecs,
  ]),
  fixture("segmented-button", "Segmented button", [
    ["container-height", "Container height", "size", "single/rest", height("root"), "OutlinedSegmentedButtonTokens.ContainerHeight", undefined,
      "md.comp.outlined-segmented-button.container.height", generatedTokenSpec("segmented-button", "md.comp.outlined-segmented-button.container.height")],
    ...[-1, -2, -3].map((density): Spec => [`height/density-minus-${-density}`, "Container height at negative density", "density",
      `single/density ${density}`, height("root")]),
    ["outline-width", "Outline width", "shape", "single/rest", css("middle paint", "borderTopWidth"), "OutlinedSegmentedButtonTokens.OutlineWidth", undefined,
      "md.comp.outlined-segmented-button.outline.width", generatedTokenSpec("segmented-button", "md.comp.outlined-segmented-button.outline.width")],
    ["outline-colour", "Outline tone", "colour", "single/rest", css("middle paint", "borderTopColor"), "OutlinedSegmentedButtonTokens.OutlineColor", undefined,
      "md.comp.outlined-segmented-button.outline.color", generatedTokenSpec("segmented-button", "md.comp.outlined-segmented-button.outline.color")],
    ["corner", "Container corner radius", "shape", "single/one segment", corner("first paint"), "OutlinedSegmentedButtonTokens.Shape", "one segment",
      "md.comp.outlined-segmented-button.shape", generatedTokenSpec("segmented-button", "md.comp.outlined-segmented-button.shape")],
    ["padding-start", "Content start inset from the segment edge", "spacing", "single/longest label selected",
      inset("checkmark", "last", "left")],
    ["checkmark-label-gap", "Checkmark to label space", "spacing", "single/rest", gap("checkmark", "selected label", "right")],
    ["hit-target-height", "Centred pointer target height", "size", "single/target", css("middle", "centredHitHeight")],
    ["checkmark-size", "Checkmark size", "size", "single/rest", width("checkmark"), "OutlinedSegmentedButtonTokens.IconSize"],
    ["icon-size", "Icon size", "size", "single/icons", width("icon"), "OutlinedSegmentedButtonTokens.IconSize", undefined,
      "md.comp.outlined-segmented-button.with-icon.icon.size", generatedTokenSpec("segmented-button", "md.comp.outlined-segmented-button.with-icon.icon.size")],
    ["selected-icon-colour", "Selected icon tone", "colour", "single/rest", css("checkmark", "color"), "OutlinedSegmentedButtonTokens.SelectedIconColor", undefined,
      "md.comp.outlined-segmented-button.selected.with-icon.icon.color", generatedTokenSpec("segmented-button", "md.comp.outlined-segmented-button.selected.with-icon.icon.color")],
    ["selected-container-colour/single", "Selected container tone", "colour", "single/rest", colour("first paint"),
      "OutlinedSegmentedButtonTokens.SelectedContainerColor", "single-select",
      "md.comp.outlined-segmented-button.selected.container.color", generatedTokenSpec("segmented-button", "md.comp.outlined-segmented-button.selected.container.color")],
    ["selected-container-colour/multi", "Selected container tone", "colour", "multi/rest", colour("first paint"),
      "OutlinedSegmentedButtonTokens.SelectedContainerColor", "multi-select"],
    ["selected-label-colour", "Selected label tone", "colour", "single/rest", css("selected label", "color"),
      "OutlinedSegmentedButtonTokens.SelectedLabelTextColor", undefined,
      "md.comp.outlined-segmented-button.selected.label-text.color", generatedTokenSpec("segmented-button", "md.comp.outlined-segmented-button.selected.label-text.color")],
    ["unselected-label-colour", "Unselected label tone", "colour", "single/rest", css("label", "color"),
      "OutlinedSegmentedButtonTokens.UnselectedLabelTextColor", undefined,
      "md.comp.outlined-segmented-button.unselected.label-text.color", generatedTokenSpec("segmented-button", "md.comp.outlined-segmented-button.unselected.label-text.color")],
    // The generator leaves the family manual under the shared font contract.
    // The citation is the pinned family, read from the selected label.
    ["label-font", "Label font", "typography", "single/rest", css("selected label", "fontFamily"), undefined, undefined,
      "md.comp.outlined-segmented-button.label-text.font", generatedTokenSpec("segmented-button", "md.comp.outlined-segmented-button.label-text.font")],
  ]),
  fixture("side-sheet", "Side sheet", [
    ["headline-colour/standard/rest", "Headline tone", "colour", "standard/ltr/start/light", css("title", "color")],
    ["action-row/standard/rest", "Built-in action row", "other", "standard/ltr/start/light", present("actionRow")],
    ["headline-colour/modal/rest", "Headline tone", "colour", "modal/ltr/start/light", css("title", "color")],
    ["action-row/modal/rest", "Built-in action row", "other", "modal/ltr/start/light", present("actionRow")],
    ["back-button/modal/rest", "Built-in back button", "other", "modal/ltr/start/light", present("back")],
    ["detached-spacing/detached/rest", "Detached sheet spacing option", "other", "modal/detached", present("detached")],
    ["max-width/standard", "Maximum width", "size", "standard/ltr/start/light", css("surface", "maxWidth"), undefined, "standard"],
    ["header-padding/standard", "Header start padding", "spacing", "standard/ltr/start/light", css("header", "paddingLeft"), undefined, "standard"],
    ["content-padding/modal", "Content start padding", "spacing", "modal/ltr/start/light", css("content", "paddingLeft"), undefined, "modal"],
    ["m3/sheet/side/docked/headline/font", "Headline font", "typography", "standard/ltr/end/light", css("title", "fontFamily"), undefined, "standard",
      "md.comp.sheet.side.docked.headline.font", generatedTokenSpec("side-sheet", "md.comp.sheet.side.docked.headline.font")],
    ["close-target/standard", "Close hit target width", "size", "standard/ltr/start/light", css("target", "width"), undefined, "standard"],
    ...sideSheetCoverageSpecs,
  ]),
  fixture("slider", "Slider", [
    ["active-track-height/xs", "Active track height · md.comp.slider.xsmall.active.track.height", "size", "xs/discrete/light", height("active"), "SliderTokens.ActiveTrackHeight", "size xs"],
    ["inactive-track-height/xs", "Inactive track height · md.comp.slider.xsmall.inactive.track.height", "size", "xs/discrete/light", height("rest"), "SliderTokens.InactiveTrackHeight", "size xs"],
    ["handle-inactive-gap/xs", "Gap from handle to inactive track · md.comp.slider.active.handle.leading-space", "spacing", "xs/discrete/light", gap("paintedHandle", "rest", "right"), "SliderTokens.ActiveHandleLeadingSpace", "size xs"],
    ["track-outer-radius/xs", "Inactive track outer corner radius · md.comp.slider.xsmall.inactive.track.shape.trailing", "shape", "xs/discrete/light", css("rest", "borderTopRightRadius"), undefined, "size xs"],
    ["handle-width/xs", "Handle width · md.comp.slider.handle.width", "size", "xs/discrete/light", css("handleInk", "width"), "SliderTokens.HandleWidth", "size xs"],
    ["handle-height/xs", "Handle height · md.comp.slider.handle.height", "size", "xs/discrete/light", css("handleInk", "height"), "SliderTokens.HandleHeight", "size xs"],
    ["active-colour/xs", "Active track tone · md.comp.slider.active.track.color", "colour", "xs/discrete/light", colour("active"), "SliderTokens.ActiveTrackColor", "size xs"],
    ["inactive-colour/xs", "Inactive track tone · md.comp.slider.inactive.track.color", "colour", "xs/rest/light", colour("rest"), "SliderTokens.InactiveTrackColor", "size xs"],
    ["handle-colour/xs", "Handle colour · md.comp.slider.handle.color", "colour", "xs/rest/light", colour("handleInk"), "SliderTokens.HandleColor", "size xs"],
    ["handle-shape/xs", "Handle shape · md.comp.slider.handle.shape", "shape", "xs/rest/light", corner("paintedHandle"), "SliderTokens.HandleShape", "size xs"],
    ["disabled-active-colour/xs", "Disabled active track colour · md.comp.slider.disabled.active.track.color", "colour", "xs/disabled/light", colour("active"), "SliderTokens.DisabledActiveTrackColor", "size xs"],
    ["disabled-inactive-colour/xs", "Disabled inactive track colour · md.comp.slider.disabled.inactive.track.color", "colour", "xs/disabled/light", colour("rest"), "SliderTokens.DisabledInactiveTrackColor", "size xs"],
    ["disabled-handle-colour/xs", "Disabled handle colour · md.comp.slider.disabled.handle.color", "colour", "xs/disabled/light", colour("handleInk"), "SliderTokens.DisabledHandleColor", "size xs"],
    ["disabled-active-opacity/xs", "Disabled active track opacity · md.comp.slider.disabled.active.track.opacity", "colour", "xs/disabled/light", opacity("active"), "SliderTokens.DisabledActiveTrackOpacity", "size xs"],
    ["disabled-inactive-opacity/xs", "Disabled inactive track opacity · md.comp.slider.disabled.inactive.track.opacity", "colour", "xs/disabled/light", opacity("rest"), "SliderTokens.DisabledInactiveTrackOpacity", "size xs"],
    ["disabled-handle-opacity/xs", "Disabled handle opacity · md.comp.slider.disabled.handle.opacity", "colour", "xs/disabled/light", opacity("handleInk"), "SliderTokens.DisabledHandleOpacity", "size xs"],
    ["hover-handle-width/xs", "Hover handle width · md.comp.slider.hover.handle.width", "size", "xs/hover/light", css("handleInk", "width"), "SliderTokens.HoverHandleWidth", "size xs"],
    ["focus-handle-width/xs", "Focus handle width · md.comp.slider.focus.handle.width", "size", "xs/focus/light", css("handleInk", "width"), "SliderTokens.FocusHandleWidth", "size xs"],
    ["pressed-handle-width/xs", "Pressed handle width · md.comp.slider.pressed.handle.width", "size", "xs/pressed/light", css("handleInk", "width"), "SliderTokens.PressedHandleWidth", "size xs"],
    ["hover-handle-colour/xs", "Hover handle colour · md.comp.slider.hover.handle.color", "colour", "xs/hover/light", colour("handleInk"), "SliderTokens.HoverHandleColor", "size xs"],
    ["pressed-handle-colour/xs", "Pressed handle colour · md.comp.slider.pressed.handle.color", "colour", "xs/pressed/light", colour("handleInk"), "SliderTokens.PressedHandleColor", "size xs"],
    ["focus-handle-colour/xs", "Focus handle colour · md.comp.slider.focus.handle.color", "colour", "xs/focus/light", colour("handleInk"), undefined, "size xs"],
    ["focus-active-colour/xs", "Focus active track colour · md.comp.slider.focus.active.track.color", "colour", "xs/focus/light", colour("active"), "SliderTokens.FocusActiveTrackColor", "size xs"],
    ["focus-inactive-colour/xs", "Focus inactive track colour · md.comp.slider.focus.inactive.track.color", "colour", "xs/focus/light", colour("rest"), "SliderTokens.FocusInactiveTrackColor", "size xs"],
    ["pressed-active-colour/xs", "Pressed active track colour · md.comp.slider.pressed.active.track.color", "colour", "xs/pressed/light", colour("active"), "SliderTokens.PressedActiveTrackColor", "size xs"],
    ["pressed-inactive-colour/xs", "Pressed inactive track colour · md.comp.slider.pressed.inactive.track.color", "colour", "xs/pressed/light", colour("rest"), "SliderTokens.PressedInactiveTrackColor", "size xs"],
    ["active-opacity/xs", "Active track opacity · md.comp.slider.active.container.opacity", "colour", "xs/rest/light", opacity("active"), "SliderTokens.ActiveContainerOpacity", "size xs"],
    ["inactive-opacity/xs", "Inactive track opacity · md.comp.slider.inactive.container.opacity", "colour", "xs/rest/light", opacity("rest"), "SliderTokens.InactiveContainerOpacity", "size xs"],
    ["stop-size/xs", "Stop indicator size · md.comp.slider.stop-indicator.size", "size", "xs/rest/light", css("dot", "width"), "SliderTokens.StopIndicatorSize", "size xs"],
    ["stop-colour/xs", "Stop indicator colour · md.comp.slider.stop-indicator.color", "colour", "xs/rest/light", colour("dot"), "SliderTokens.StopIndicatorColor", "size xs"],
    ["value-colour/xs", "Value indicator colour · md.comp.slider.value-indicator.container.color", "colour", "xs/focus/light", colour("bubble"), "SliderTokens.ValueIndicatorContainerColor", "size xs"],
    ["value-label-colour/xs", "Value indicator label colour · md.comp.slider.value-indicator.label.label-text.color", "colour", "xs/focus/light", css("bubble", "color"), "SliderTokens.ValueIndicatorLabelTextColor", "size xs"],
    ["icon-size/m", "Inset icon size · md.comp.slider.medium.icon.size", "size", "m/rest/light", css("insetWrapper", "width"), undefined, "size m"],
    ["icon-size/l", "Inset icon size · md.comp.slider.large.icon.size", "size", "l/rest/light", css("insetWrapper", "width"), undefined, "size l"],
    ["icon-size/xl", "Inset icon size · md.comp.slider.xlarge.icon.size", "size", "xl/rest/light", css("insetWrapper", "width"), undefined, "size xl"],
    ...([["s", "small"], ["m", "medium"], ["l", "large"], ["xl", "xlarge"]] as const).flatMap(([size, token]): Spec[] => [
      [`active-track-height/${size}`, `Active track height · md.comp.slider.${token}.active.track.height`, "size", `${size}/rest/light`, height("active"), undefined, `size ${size}`],
      [`inactive-track-height/${size}`, `Inactive track height · md.comp.slider.${token}.inactive.track.height`, "size", `${size}/rest/light`, height("rest"), undefined, `size ${size}`],
      [`handle-height/${size}`, `Handle height · md.comp.slider.${token}.active.handle.height`, "size", `${size}/rest/light`, css("handleInk", "height"), undefined, `size ${size}`],
      [`handle-width/${size}`, `Handle width · md.comp.slider.handle.width`, "size", `${size}/rest/light`, css("handleInk", "width"), undefined, `size ${size}`],
      [`track-outer-radius/${size}`, `Inactive track outer corner radius · md.comp.slider.${token}.inactive.track.shape.trailing`, "shape", `${size}/rest/light`, css("rest", "borderTopRightRadius"), undefined, `size ${size}`],
    ]),
    ["focus/xs", "Handle focus indicator", "focus", "xs/focus/light", outline("handleInk"), undefined, "size xs"],
    ["value-indicator-hide-duration", "Value indicator transform exit duration", "motion", "xs/rest/light",
      { part: "hiddenBubble", transitionDuration: "transform" }],
    ...sliderCoverageSpecs,
  ]),
  fixture("snackbar", "Snackbar", [
    ["supporting-text-colour/default/rest", "Supporting text colour", "colour", "light/message", css("message", "color"), "SnackbarTokens.SupportingTextColor"],
    ["action-label-colour/default/rest", "Action label colour", "colour", "light/action/rest", css("action", "color"), "SnackbarTokens.ActionLabelTextColor"],
    ["close-icon-colour/default/rest", "Close glyph colour", "colour", "light/close/rest", css("icon", "color"), "SnackbarTokens.IconColor"],
    ["action-label-colour/default/hover", "Action label colour", "colour", "light/action/hover", css("action", "color"), "SnackbarTokens.ActionHoverLabelTextColor"],
    ["close-icon-colour/default/hover", "Close glyph colour", "colour", "light/close/hover", css("icon", "color"), "SnackbarTokens.HoverIconColor"],
    ["action-label-colour/default/focus", "Action label colour", "colour", "light/action/focus", css("action", "color"), "SnackbarTokens.ActionFocusLabelTextColor"],
    ["close-icon-colour/default/focus", "Close glyph colour", "colour", "light/close/focus", css("icon", "color"), "SnackbarTokens.FocusIconColor"],
    ["action-label-colour/default/pressed", "Action label colour", "colour", "light/action/pressed", css("action", "color"), "SnackbarTokens.ActionPressedLabelTextColor"],
    ["close-icon-colour/default/pressed", "Close glyph colour", "colour", "light/close/pressed", css("icon", "color"), "SnackbarTokens.PressedIconColor"],
    ["close-icon-inset-start/one-line-action-close/rest", "Close glyph start inset", "spacing", "light/single/action-close", inset("icon", "close", "left")],
    ["close-icon-inset-end/one-line-action-close/rest", "Close glyph end inset", "spacing", "light/single/action-close", inset("icon", "close", "right")],
    ["height/single-line", "Container height", "size", "light/message", height("container"), "SnackbarTokens.SingleLineContainerHeight", "single line"],
    ["height/two-lines", "Container height", "size", "light/wrapped", height("container"), "SnackbarTokens.TwoLinesContainerHeight", "two lines"],
    ["container-colour", "Container tone", "colour", "light/message", colour("container"), "SnackbarTokens.ContainerColor"],
    ["label-tracking", "Message letter spacing", "typography", "light/message", css("message", "letterSpacing"), "TypeScaleTokens.BodyMediumTracking"],
    ["corner", "Container corner radius", "shape", "light/message", corner("container"), "SnackbarTokens.ContainerShape"],
    ...snackbarBindings,
  ]),
  fixture("split-button", "Split button", [
    ["menu-icon-offset/filled-xs/rest", "Closed chevron inline offset", "spacing", "chevron offset/xs", css("chevron", "insetInlineStart")],
    ["menu-icon-offset/filled-s/rest", "Closed chevron inline offset", "spacing", "chevron offset/s", css("chevron", "insetInlineStart")],
    ["menu-icon-offset/filled-m/rest", "Closed chevron inline offset", "spacing", "chevron offset/m", css("chevron", "insetInlineStart")],
    ["menu-icon-offset/filled-l/rest", "Closed chevron inline offset", "spacing", "chevron offset/l", css("chevron", "insetInlineStart")],
    ["menu-icon-offset/filled-xl/rest", "Closed chevron inline offset", "spacing", "chevron offset/xl", css("chevron", "insetInlineStart")],
    ["inner-corner/filled-m/rest", "Inner corner radius", "shape", "filled/m/rest", css("leading", "borderTopRightRadius"), "SplitButtonMediumTokens.InnerCornerCornerSize"],
    ["inner-corner/filled-l/rest", "Inner corner radius", "shape", "filled/l/rest", css("leading", "borderTopRightRadius"), "SplitButtonLargeTokens.InnerCornerCornerSize"],
    ["inner-corner/filled-xl/rest", "Inner corner radius", "shape", "filled/xl/rest", css("leading", "borderTopRightRadius"), "SplitButtonXLargeTokens.InnerCornerCornerSize"],
    ["height/filled-m/density-minus-1", "Button height at negative density", "density", "filled/m/density -1", height("root")],
    ["height/filled-m/density-minus-2", "Button height at negative density", "density", "filled/m/density -2", height("root")],
    ["height/filled-m/density-minus-3", "Button height at negative density", "density", "filled/m/density -3", height("root")],
    ["state-layer/filled-trailing/selected", "Selected trailing state layer opacity", "colour", "selected layer/m", css("trailing layer", "--mtrl-split-button-selected-opacity")],
    ...["xs", "s"].flatMap(size => ["leading", "trailing"].map((half): Spec =>
      [`hit-target-height/filled-${size}-${half}`, "Centred pointer target height", "size", `filled/${size}/hit target`,
        css(half, "centredHitHeight"), undefined, `filled, size ${size}, ${half}`],
    )),
    ...splitHeights,
    ["gap/size-m", "Button gap", "spacing", "filled/m/rest", css("root", "columnGap"), "SplitButtonMediumTokens.BetweenSpace", "filled, size m"],
    ["trailing-icon/size-m", "Trailing icon size", "size", "filled/m/rest", width("chevron"), "SplitButtonMediumTokens.TrailingIconSize", "filled, size m"],
    ["pressed-opacity/size-m", "Press ripple opacity", "colour", "filled/m/pressed (ripple wave)", css("ripple wave", "opacity"), "StateTokens.PressedStateLayerOpacity", "filled, size m"],
    ...splitButtonCoverageSpecs,
  ]),
  fixture("switch", "Switch", [
    ["handle-height/selected/rest", "Selected handle height", "size", "selected/rest", height("thumb"), "SwitchTokens.SelectedHandleHeight"],
    ["handle-height/unselected/rest", "Unselected handle height", "size", "unselected/rest", height("thumb"), "SwitchTokens.UnselectedHandleHeight"],
    ["handle-width/unselected/rest", "Unselected handle width", "size", "unselected/rest", width("thumb"), "SwitchTokens.UnselectedHandleWidth"],
    ["handle-corner/selected/rest", "Selected handle corner shape", "shape", "selected/rest", corner("thumb"), "SwitchTokens.HandleShape"],
    ["handle-corner/unselected/rest", "Unselected handle corner shape", "shape", "unselected/rest", corner("thumb"), "SwitchTokens.HandleShape"],
    ["handle-colour/selected/rest", "Selected handle colour", "colour", "selected/rest", colour("thumb"), "SwitchTokens.SelectedHandleColor"],
    ["handle-colour/unselected/rest", "Unselected handle colour", "colour", "unselected/rest", colour("thumb"), "SwitchTokens.UnselectedHandleColor"],
    ["track-colour/unselected/disabled", "Disabled unselected track tone", "colour", "unselected/disabled", colour("track"), "SwitchTokens.DisabledUnselectedTrackColor"],
    ["track-opacity/unselected/disabled", "Disabled unselected track opacity", "colour", "unselected/disabled", opacity("track"), "SwitchTokens.DisabledTrackOpacity"],
    ["track-width", "Track width", "size", "unselected/rest", width("track"), "SwitchTokens.TrackWidth"],
    ["track-height", "Track height", "size", "unselected/rest", height("track"), "SwitchTokens.TrackHeight"],
    ["m3/switch/track/shape", "Track shape", "shape", "unselected/rest", {
      part: "track",
      style: "borderTopLeftRadius",
      corners: ["borderTopLeftRadius", "borderTopRightRadius", "borderBottomRightRadius", "borderBottomLeftRadius"],
    }, "SwitchTokens.TrackShape", undefined,
      "md.comp.switch.track.shape", generatedTokenSpec("switch", "md.comp.switch.track.shape")],
    ["selected-handle-width", "Selected handle width", "size", "selected/rest", width("thumb"), "SwitchTokens.SelectedHandleWidth"],
    ["selected-track-colour", "Selected track tone", "colour", "selected/rest", colour("track"), "SwitchTokens.SelectedTrackColor"],
    ["selected-disabled-handle-colour", "Disabled selected handle tone", "colour", "selected/disabled", colour("thumb"), "SwitchTokens.DisabledSelectedHandleColor"],
    // State-free handle elevation (Level1 at rest; disabled drops to Level0).
    ["m3/switch/handle/elevation", "Handle elevation", "elevation", "unselected/rest", elevation("thumb"),
      undefined, undefined, "md.comp.switch.handle.elevation",
      generatedTokenSpec("switch", "md.comp.switch.handle.elevation")],
  ]),
  fixture("tabs", "Tabs", [
    ["container-colour/primary/selected", "Container tone", "colour", "primary-text/light/ltr/selected/rest/0", colour("container"), "PrimaryNavigationTabTokens.ContainerColor"],
    ["label-line-height/primary/rest", "Label line-height", "typography", "primary-text/light/ltr/selected/rest/0", css("label", "lineHeight"), "TypeScaleTokens.TitleSmallLineHeight"],
    ["container-colour/secondary/selected", "Container tone", "colour", "secondary-text/light/ltr/selected/rest/0", colour("container"), "SecondaryNavigationTabTokens.ContainerColor"],
    ["label-line-height/secondary/rest", "Label line-height", "typography", "secondary-text/light/ltr/selected/rest/0", css("label", "lineHeight"), "TypeScaleTokens.TitleSmallLineHeight"],
    ["container-height/primary-stacked", "Tab height", "size", "primary-stacked/light/ltr/selected/rest/0", height("item"), "PrimaryNavigationTabTokens.IconAndLabelTextContainerHeight", "primary, icon and label"],
    ["container-height/primary-text", "Tab height", "size", "primary-text/light/ltr/selected/rest/0", height("item"), "PrimaryNavigationTabTokens.ContainerHeight", "primary, text"],
    ["container-height/secondary-text", "Tab height", "size", "secondary-text/light/ltr/selected/rest/0", height("item"), "SecondaryNavigationTabTokens.ContainerHeight", "secondary, text"],
    ["indicator-height/primary", "Indicator height", "size", "primary-stacked/light/ltr/selected/rest/0", height("indicator"), "PrimaryNavigationTabTokens.ActiveIndicatorHeight", "primary"],
    ["indicator-colour/primary", "Indicator tone", "colour", "primary-stacked/light/ltr/selected/rest/0", colour("indicator"), "PrimaryNavigationTabTokens.ActiveIndicatorColor", "primary"],
    ["divider-colour/primary", "Divider tone · md.comp.primary-navigation-tab.divider.color", "colour", "primary-text/light/ltr/selected/rest/0", colour("divider"), undefined, "primary"],
    ["divider-colour/secondary", "Divider tone · md.comp.secondary-navigation-tab.divider.color", "colour", "secondary-text/light/ltr/selected/rest/0", colour("divider"), undefined, "secondary"],
    ["label-font/primary", "Label font", "typography", "primary-text/light/ltr/selected/rest/0", css("label", "fontFamily"),
      undefined, "primary", "md.comp.primary-navigation-tab.with-label-text.label-text.font",
      generatedTokenSpec("tabs", "md.comp.primary-navigation-tab.with-label-text.label-text.font")],
    ["label-font/secondary", "Label font", "typography", "secondary-text/light/ltr/selected/rest/0", css("label", "fontFamily"),
      undefined, "secondary", "md.comp.secondary-navigation-tab.label-text.font",
      generatedTokenSpec("tabs", "md.comp.secondary-navigation-tab.label-text.font")],
  ]),
  withTextFieldBaseline(fixture("text-field", "Text field", [
    ...textFieldCoverageSpecs,
    ["trailing-action-focus-ring/filled/focus", "Trailing action focus ring", "focus", "filled/trailing-focus", outline("trailing")],
    ["trailing-action-focus-ring/outlined/focus", "Trailing action focus ring", "focus", "outlined/trailing-focus", outline("trailing")],
    ["height/filled", "Container height", "size", "filled/light/rest", height("field"), undefined, "filled"],
    ["height/outlined", "Container height", "size", "outlined/light/rest", height("field"), "OutlinedTextFieldTokens.ContainerHeight", "outlined"],
    ["target-height/filled", "Centred input pointer target height", "size", "filled/target/no-icons", css("input", "centredHitHeight"), undefined, "filled"],
    ["corner/outlined", "Container corner radius", "shape", "outlined/light/rest", corner("outline"), "OutlinedTextFieldTokens.ContainerShape", "outlined"],
    ["outline-width/outlined-focus", "Focus outline width", "focus", "outlined/light/focus", css("outline", "borderTopWidth"), "OutlinedTextFieldTokens.FocusOutlineWidth", "outlined"],
    ["leading-icon/filled", "Leading icon size", "size", "filled/light/rest", width("leadingIcon"), "FilledTextFieldTokens.LeadingIconSize", "filled"],
  ])),
  fixture("time-picker", "Time picker", [
    ["scroll-variant/scroll/rest", "Scroll variant", "other", "input/scroll", present("scroll")],
    ["inline-embedding/input/rest", "Inline input embedding", "other", "input/inline", present("inline")],
    ["focus-indicator/input/period-focus", "Period button focus indicator", "focus", "input/period-selected/focus/light", outline("selectedPeriod")],
    ["container-elevation/dial", "Container elevation · md.comp.time-picker.container.elevation", "elevation", "dial/base/light", elevation("surface"), "TimePickerTokens.ContainerElevation", "dial"],
    ["container-elevation/input", "Container elevation · md.comp.time-input.container.elevation", "elevation", "input/base/light", elevation("surface"), "TimeInputTokens.ContainerElevation", "input"],
    ["centre-colour/dial", "Dial centre tone · md.comp.time-picker.clock-dial.selector.center.container.color", "colour", "dial/base/light", colour("center"), "TimePickerTokens.ClockDialSelectorCenterContainerColor", "dial"],
    ["centre-shape/dial", "Dial centre shape · md.comp.time-picker.clock-dial.selector.center.container.shape", "shape", "dial/base/light", corner("center"), "TimePickerTokens.ClockDialSelectorCenterContainerShape", "dial"],
    ["dial-colour", "Dial tone · md.comp.time-picker.clock-dial.color", "colour", "dial/base/light", colour("dial"), "TimePickerTokens.ClockDialColor", "dial"],
    ["dial-selected-colour", "Selected dial number · md.comp.time-picker.clock-dial.selected.label-text.color", "colour", "dial/base/light", css("dialSelected", "color"), "TimePickerTokens.ClockDialSelectedLabelTextColor", "dial"],
    ["dial-shape", "Dial shape · md.comp.time-picker.clock-dial.shape", "shape", "dial/base/light", corner("dial"), "TimePickerTokens.ClockDialShape", "dial"],
    ["dial-unselected-colour", "Unselected dial number · md.comp.time-picker.clock-dial.unselected.label-text.color", "colour", "dial/base/light", css("dialRest", "color"), "TimePickerTokens.ClockDialUnselectedLabelTextColor", "dial"],
    ["dial-label-font", "Dial number · md.comp.time-picker.clock-dial.label-text.font", "typography", "dial/base/light", css("dialRest", "fontSize"), "TimePickerTokens.ClockDialLabelTextFont", "dial"],
    ["dialog-colour/input", "Dialog tone · md.comp.time-input.container.color", "colour", "input/base/light", colour("surface"), "TimeInputTokens.ContainerColor", "input"],
    ["dialog-corner/dial", "Dialog corner · md.comp.time-picker.container.shape", "shape", "dial/base/light", corner("surface"), "TimePickerTokens.ContainerShape", "dial"],
    ["dialog-colour/dial", "Dialog tone · md.comp.time-picker.container.color", "colour", "dial/base/light", colour("surface"), "TimePickerTokens.ContainerColor", "dial"],
    ["dial-diameter", "Dial diameter · md.comp.time-picker.clock-dial.container.size", "size", "dial/base/light", width("dial"), "TimePickerTokens.ClockDialContainerSize"],
    ["field-colour/input", "Time field tone · md.comp.time-input.time-input-field.container.color", "colour", "input/base/light", colour("mins"), "TimeInputTokens.TimeFieldContainerColor", "input"],
    ["field-colour/input/focus", "Focused time field tone · md.comp.time-input.time-input-field.focus.container.color", "colour", "input/hours/focus/light", colour("hours"), "TimeInputTokens.TimeFieldFocusContainerColor", "input"],
    ["field-label-colour/input", "Time field label · md.comp.time-input.time-input-field.label-text.color", "colour", "input/base/light", css("mins", "color"), "TimeInputTokens.TimeFieldLabelTextColor", "input"],
    ["field-label-colour/input/focus", "Focused time field label · md.comp.time-input.time-input-field.focus.label-text.color", "colour", "input/hours/focus/light", css("hours", "color"), "TimeInputTokens.TimeFieldFocusLabelTextColor", "input"],
    ["field-label-colour/input/hover", "Hovered time field label · md.comp.time-input.time-input-field.hover.label-text.color", "colour", "input/minutes/hover/light", css("mins", "color"), "TimeInputTokens.TimeFieldHoverLabelTextColor", "input"],
    ["field-shape/input", "Time field shape · md.comp.time-input.time-input-field.container.shape", "shape", "input/base/light", corner("hours"), "TimeInputTokens.TimeFieldContainerShape", "input"],
    ["field-font/input", "Time field label · md.comp.time-input.time-input-field.label-text.font", "typography", "input/base/light", css("inputTypography", "fontSize"), "TimeInputTokens.TimeFieldLabelTextFont", "input"],
    ["focus-colour/input", "Focus indicator tone · md.comp.time-input.focus.indicator.color", "colour", "input/period-selected/focus/light", css("selectedPeriod", "outlineColor"), "TimeInputTokens.FocusIndicatorColor", "input"],
    ["handle-colour/dial", "Dial handle tone · md.comp.time-picker.clock-dial.selector.handle.container.color", "colour", "dial/base/light", colour("handle"), "TimePickerTokens.ClockDialSelectorHandleContainerColor", "dial"],
    ["handle-shape/dial", "Dial handle shape · md.comp.time-picker.clock-dial.selector.handle.container.shape", "shape", "dial/base/light", corner("handle"), "TimePickerTokens.ClockDialSelectorHandleContainerShape", "dial"],
    ["headline-colour/dial", "Headline tone · md.comp.time-picker.headline.color", "colour", "dial/base/light", css("title", "color"), "TimePickerTokens.HeadlineColor", "dial"],
    ["headline-colour/input", "Headline tone · md.comp.time-input.headline.color", "colour", "input/base/light", css("title", "color"), "TimeInputTokens.HeadlineColor", "input"],
    ["headline-font/dial", "Headline · md.comp.time-picker.headline.font", "typography", "dial/base/light", css("title", "fontSize"), "TimePickerTokens.HeadlineFont", "dial"],
    ["headline-font/input", "Headline · md.comp.time-input.headline.font", "typography", "input/base/light", css("title", "fontSize"), "TimeInputTokens.HeadlineFont", "input"],
    ["hours-label-colour/dial", "Selected time field label · md.comp.time-picker.time-selector.selected.label-text.color", "colour", "dial/base/light", css("hours", "color"), "TimePickerTokens.TimeSelectorSelectedLabelTextColor", "dial"],
    ["selector-font/dial", "Time selector · md.comp.time-picker.time-selector.label-text.font", "typography", "dial/base/light", css("hours", "fontSize"), "TimePickerTokens.TimeSelectorLabelTextFont", "dial"],
    ["hours-label-colour/dial/focus", "Focused selected time field label · md.comp.time-picker.time-selector.selected.focus.label-text.color", "colour", "dial/hours/focus/light", css("hours", "color"), "TimePickerTokens.TimeSelectorSelectedFocusLabelTextColor", "dial"],
    ["hours-label-colour/dial/hover", "Hovered selected time field label · md.comp.time-picker.time-selector.selected.hover.label-text.color", "colour", "dial/hours/hover/light", css("hours", "color"), "TimePickerTokens.TimeSelectorSelectedHoverLabelTextColor", "dial"],
    ["hours-label-colour/dial/pressed", "Pressed selected time field label · md.comp.time-picker.time-selector.selected.pressed.label-text.color", "colour", "dial/hours/pressed/light", css("hours", "color"), "TimePickerTokens.TimeSelectorSelectedPressedLabelTextColor", "dial"],
    ["minutes-colour/dial", "Unselected time field tone · md.comp.time-picker.time-selector.unselected.container.color", "colour", "dial/base/light", colour("mins"), "TimePickerTokens.TimeSelectorUnselectedContainerColor", "dial"],
    ["minutes-label-colour/dial", "Unselected time field label · md.comp.time-picker.time-selector.unselected.label-text.color", "colour", "dial/base/light", css("mins", "color"), "TimePickerTokens.TimeSelectorUnselectedLabelTextColor", "dial"],
    ["minutes-label-colour/dial/hover", "Hovered unselected time field label · md.comp.time-picker.time-selector.unselected.hover.label-text.color", "colour", "dial/minutes/hover/light", css("mins", "color"), "TimePickerTokens.TimeSelectorUnselectedHoverLabelTextColor", "dial"],
    ["minutes-label-colour/dial/pressed", "Pressed unselected time field label · md.comp.time-picker.time-selector.unselected.pressed.label-text.color", "colour", "dial/minutes/pressed/light", css("mins", "color"), "TimePickerTokens.TimeSelectorUnselectedPressedLabelTextColor", "dial"],
    ["period-outline-colour/dial", "Period outline tone · md.comp.time-picker.period-selector.outline.color", "colour", "dial/base/light", css("period", "borderTopColor"), "TimePickerTokens.PeriodSelectorOutlineColor", "dial"],
    ["period-outline-colour/input", "Period outline tone · md.comp.time-input.period-selector.outline.color", "colour", "input/base/light", css("period", "borderTopColor"), "TimeInputTokens.PeriodSelectorOutlineColor", "input"],
    ["period-outline-width/dial", "Period outline width · md.comp.time-picker.period-selector.outline.width", "size", "dial/base/light", css("period", "borderTopWidth"), "TimePickerTokens.PeriodSelectorOutlineWidth", "dial"],
    ["period-outline-width/input", "Period outline width · md.comp.time-input.period-selector.outline.width", "size", "input/base/light", css("period", "borderTopWidth"), "TimeInputTokens.PeriodSelectorOutlineWidth", "input"],
    ["period-selected-colour/dial", "Selected period tone · md.comp.time-picker.period-selector.selected.container.color", "colour", "dial/base/light", colour("selectedPeriod"), "TimePickerTokens.PeriodSelectorSelectedContainerColor", "dial"],
    ["period-selected-colour/input", "Selected period tone · md.comp.time-input.period-selector.selected.container.color", "colour", "input/base/light", colour("selectedPeriod"), "TimeInputTokens.PeriodSelectorSelectedContainerColor", "input"],
    ["period-selected-label/dial", "Selected period label · md.comp.time-picker.period-selector.selected.label-text.color", "colour", "dial/base/light", css("selectedPeriod", "color"), "TimePickerTokens.PeriodSelectorSelectedLabelTextColor", "dial"],
    ["period-font/dial", "Period label · md.comp.time-picker.period-selector.label-text.font", "typography", "dial/base/light", css("selectedPeriod", "fontSize"), "TimePickerTokens.PeriodSelectorLabelTextFont", "dial"],
    ["period-font/input", "Period label · md.comp.time-input.period-selector.label-text.font", "typography", "input/base/light", css("selectedPeriod", "fontSize"), "TimeInputTokens.PeriodSelectorLabelTextFont", "input"],
    ["period-selected-label/dial/focus", "Focused selected period label · md.comp.time-picker.period-selector.selected.focus.label-text.color", "colour", "dial/period-selected/focus/light", css("selectedPeriod", "color"), "TimePickerTokens.PeriodSelectorSelectedFocusLabelTextColor", "dial"],
    ["period-selected-label/dial/hover", "Hovered selected period label · md.comp.time-picker.period-selector.selected.hover.label-text.color", "colour", "dial/period-selected/hover/light", css("selectedPeriod", "color"), "TimePickerTokens.PeriodSelectorSelectedHoverLabelTextColor", "dial"],
    ["period-selected-label/dial/pressed", "Pressed selected period label · md.comp.time-picker.period-selector.selected.pressed.label-text.color", "colour", "dial/period-selected/pressed/light", css("selectedPeriod", "color"), "TimePickerTokens.PeriodSelectorSelectedPressedLabelTextColor", "dial"],
    ["period-selected-label/input", "Selected period label · md.comp.time-input.period-selector.selected.label-text.color", "colour", "input/base/light", css("selectedPeriod", "color"), "TimeInputTokens.PeriodSelectorSelectedLabelTextColor", "input"],
    ["period-selected-label/input/focus", "Focused selected period label · md.comp.time-input.period-selector.selected.focus.label-text.color", "colour", "input/period-selected/focus/light", css("selectedPeriod", "color"), "TimeInputTokens.PeriodSelectorSelectedFocusLabelTextColor", "input"],
    ["period-selected-label/input/hover", "Hovered selected period label · md.comp.time-input.period-selector.selected.hover.label-text.color", "colour", "input/period-selected/hover/light", css("selectedPeriod", "color"), "TimeInputTokens.PeriodSelectorSelectedHoverLabelTextColor", "input"],
    ["period-selected-label/input/pressed", "Pressed selected period label · md.comp.time-input.period-selector.selected.pressed.label-text.color", "colour", "input/period-selected/pressed/light", css("selectedPeriod", "color"), "TimeInputTokens.PeriodSelectorSelectedPressedLabelTextColor", "input"],
    ["period-shape/dial", "Period shape · md.comp.time-picker.period-selector.container.shape", "shape", "dial/base/light", corner("period"), "TimePickerTokens.PeriodSelectorContainerShape", "dial"],
    ["period-shape/input", "Period shape · md.comp.time-input.period-selector.container.shape", "shape", "input/base/light", corner("period"), "TimeInputTokens.PeriodSelectorContainerShape", "input"],
    ["period-tracking/dial", "Period label tracking · md.comp.time-picker.period-selector.label-text.tracking", "typography", "dial/base/light", css("selectedPeriod", "letterSpacing"), "TypeScaleTokens.TitleMediumTracking", "dial"],
    ["period-unselected-label/dial", "Unselected period label · md.comp.time-picker.period-selector.unselected.label-text.color", "colour", "dial/base/light", css("restPeriod", "color"), "TimePickerTokens.PeriodSelectorUnselectedLabelTextColor", "dial"],
    ["period-unselected-label/dial/hover", "Hovered unselected period label · md.comp.time-picker.period-selector.unselected.hover.label-text.color", "colour", "dial/period-unselected/hover/light", css("restPeriod", "color"), "TimePickerTokens.PeriodSelectorUnselectedHoverLabelTextColor", "dial"],
    ["period-unselected-label/dial/pressed", "Pressed unselected period label · md.comp.time-picker.period-selector.unselected.pressed.label-text.color", "colour", "dial/period-unselected/pressed/light", css("restPeriod", "color"), "TimePickerTokens.PeriodSelectorUnselectedPressedLabelTextColor", "dial"],
    ["period-unselected-label/input", "Unselected period label · md.comp.time-input.period-selector.unselected.label-text.color", "colour", "input/base/light", css("restPeriod", "color"), "TimeInputTokens.PeriodSelectorUnselectedLabelTextColor", "input"],
    ["period-unselected-label/input/hover", "Hovered unselected period label · md.comp.time-input.period-selector.unselected.hover.label-text.color", "colour", "input/period-unselected/hover/light", css("restPeriod", "color"), "TimeInputTokens.PeriodSelectorUnselectedHoverLabelTextColor", "input"],
    ["period-unselected-label/input/pressed", "Pressed unselected period label · md.comp.time-input.period-selector.unselected.pressed.label-text.color", "colour", "input/period-unselected/pressed/light", css("restPeriod", "color"), "TimeInputTokens.PeriodSelectorUnselectedPressedLabelTextColor", "input"],
    ["separator-colour/dial", "Separator tone · md.comp.time-picker.time-selector.separator.color", "colour", "dial/base/light", css("separator", "color"), "TimePickerTokens.TimeSelectorSeparatorColor", "dial"],
    ["separator-font/dial", "Separator · md.comp.time-picker.time-selector.separator.font", "typography", "dial/base/light", css("separator", "fontSize"), "TimePickerTokens.TimeSelectorSeparatorFont", "dial"],
    ["separator-font/input", "Separator · md.comp.time-input.time-input-field.separator.font", "typography", "input/base/light", css("separator", "fontSize"), "TimeInputTokens.TimeFieldSeparatorFont", "input"],
    ["separator-colour/input", "Separator tone · md.comp.time-input.time-input-field.separator.color", "colour", "input/base/light", css("separator", "color"), "TimeInputTokens.TimeFieldSeparatorColor", "input"],
    ["separator-width", "Separator width · md.comp.time-pickers.separator.width", "size", "input/scroll", css("separator", "width")],
    ["supporting-colour/input", "Supporting text tone · md.comp.time-input.time-input-field.supporting-text.color", "colour", "input/base/light", css("inputLabel", "color"), "TimeInputTokens.TimeFieldSupportingTextColor", "input"],
    ["supporting-font/input", "Supporting text · md.comp.time-input.time-input-field.supporting-text.font", "typography", "input/base/light", css("inputLabel", "fontSize"), "TimeInputTokens.TimeFieldSupportingTextFont", "input"],
    ["time-selector-shape/dial", "Time selector shape · md.comp.time-picker.time-selector.container.shape", "shape", "dial/base/light", corner("hours"), "TimePickerTokens.TimeSelectorContainerShape", "dial"],
    ["track-colour/dial", "Dial track tone · md.comp.time-picker.clock-dial.selector.track.container.color", "colour", "dial/base/light", colour("track"), "TimePickerTokens.ClockDialSelectorTrackContainerColor", "dial"],
    ["dialog-corner/input", "Dialog corner · md.comp.time-input.container.shape", "shape", "input/base/light", corner("surface"), "TimeInputTokens.ContainerShape", "input"],
    ["time-field-width/input", "Time field width · md.comp.time-input.time-input-field.container.width", "size", "input/base/light", width("hours"), "TimeInputTokens.TimeFieldContainerWidth", "input"],
    ["time-field-height/input", "Time field height · md.comp.time-input.time-input-field.container.height", "size", "input/base/light", height("hours"), "TimeInputTokens.TimeFieldContainerHeight", "input"],
    ["period-width/input", "Period width · md.comp.time-input.period-selector.container.width", "size", "input/base/light", width("period"), "TimeInputTokens.PeriodSelectorContainerWidth", "input"],
    ["period-height/input", "Period height · md.comp.time-input.period-selector.container.height", "size", "input/base/light", height("period"), "TimeInputTokens.PeriodSelectorContainerHeight", "input"],
    ["time-selector-width/dial-vertical", "Time selector width · md.comp.time-picker.time-selector.container.width", "size", "dial/base/light", width("hours"), "TimePickerTokens.TimeSelectorContainerWidth", "dial, vertical"],
    ["time-selector-height/dial-vertical", "Time selector height · md.comp.time-picker.time-selector.container.height", "size", "dial/base/light", height("hours"), "TimePickerTokens.TimeSelectorContainerHeight", "dial, vertical"],
    ["time-selector-width/dial-vertical-24h", "Time selector width · md.comp.time-picker.time-selector.24h-vertical.container.width", "size", "dial/24h/light", width("hours"), "TimePickerTokens.TimeSelector24HVerticalContainerWidth", "dial, vertical, 24-hour"],
    ["period-width/dial-vertical", "Period width · md.comp.time-picker.period-selector.vertical.container.width", "size", "dial/base/light", width("period"), "TimePickerTokens.PeriodSelectorVerticalContainerWidth", "dial, vertical"],
    ["period-height/dial-vertical", "Period height · md.comp.time-picker.period-selector.vertical.container.height", "size", "dial/base/light", height("period"), "TimePickerTokens.PeriodSelectorVerticalContainerHeight", "dial, vertical"],
    ["period-width/dial-horizontal", "Period width · md.comp.time-picker.period-selector.horizontal.container.width", "size", "dial/horizontal/light", width("period"), "TimePickerTokens.PeriodSelectorHorizontalContainerWidth", "dial, horizontal"],
    ["period-height/dial-horizontal", "Period height · md.comp.time-picker.period-selector.horizontal.container.height", "size", "dial/horizontal/light", height("period"), "TimePickerTokens.PeriodSelectorHorizontalContainerHeight", "dial, horizontal"],
    ["dial-handle-size", "Dial handle diameter · md.comp.time-picker.clock-dial.selector.handle.container.size", "size", "dial/base/light", width("handle"), "TimePickerTokens.ClockDialSelectorHandleContainerSize", "dial"],
    ["dial-centre-size", "Dial centre diameter · md.comp.time-picker.clock-dial.selector.center.container.size", "size", "dial/base/light", width("center"), "TimePickerTokens.ClockDialSelectorCenterContainerSize", "dial"],
    ["dial-track-width", "Dial track width · md.comp.time-picker.clock-dial.selector.track.container.width", "size", "dial/base/light", css("track", "width"), "TimePickerTokens.ClockDialSelectorTrackContainerWidth", "dial"],
    ["dialog-content-side-padding/input", "Dialog content start padding", "spacing", "input/base/light", css("content", "paddingInlineStart"), undefined, "input"],
    ["dialog-top-padding/dial-vertical", "Dialog title top padding", "spacing", "dial/base/light", css("title", "paddingTop"), undefined, "dial, vertical"],
    ["dialog-bottom-padding/dial-vertical", "Dialog actions bottom padding", "spacing", "dial/base/light", css("actions", "paddingBottom"), undefined, "dial, vertical"],
    ...timePickerCoverageSpecs,
  ], "timepicker"),
  fixture("toolbar", "Toolbar", [
    ["container-elevation/floating-horizontal-no-fab/rest", "Floating toolbar default elevation without FAB", "elevation", "floating/standard/base/light", elevation("bar")],
    ["collapse-into-fab/floating-with-fab/scroll", "Collapse into FAB when scrolling", "other", "floating/standard/collapsed-with-fab", present("collapsed")],
    ["floating/height", "Floating container height", "size", "floating/standard/base/light", height("bar"), "FloatingToolbarTokens.ContainerHeight"],
    ["floating/standard-colour", "Floating standard tone", "colour", "floating/standard/base/light", colour("bar"), "FloatingToolbarTokens.StandardContainerColor"],
    ["floating/vibrant-colour", "Floating vibrant tone", "colour", "floating/vibrant/base/light", colour("bar"), "FloatingToolbarTokens.VibrantContainerColor"],
    ["floating/start-padding", "Floating start padding", "spacing", "floating/standard/base/light", css("bar", "paddingLeft"), "FloatingToolbarTokens.ContainerLeadingSpace"],
    ["floating/shape", "Floating container shape", "shape", "floating/standard/base/light", corner("bar"), "FloatingToolbarTokens.ContainerShape"],
    ["docked/height", "Docked container height", "size", "docked/standard/base/light", height("bar"), "DockedToolbarTokens.ContainerHeight"],
    ...toolbarCoverageSpecs,
  ]),
  fixture("tooltip", "Tooltip", [
    ["container-height/plain", "Container height", "size", "plain/short/light", height("surface"), undefined, "plain"],
    ["padding-horizontal/plain", "Horizontal padding", "spacing", "plain/short/light", css("surface", "paddingLeft"), undefined, "plain"],
    ["padding-vertical/plain", "Vertical padding", "spacing", "plain/short/light", css("surface", "paddingTop"), undefined, "plain"],
    ["padding-horizontal/rich", "Horizontal padding", "spacing", "rich/short/light", css("surface", "paddingLeft"), undefined, "rich"],
    ["persistent/rich/click-triggered", "Persistent click-triggered tooltip", "other", "rich/persistent", present("surface")],
    ["caret-shape/rich/custom", "Custom caret shape", "shape", "rich/custom-caret", present("customCaret")],
    ["gap-trigger/plain/above", "Trigger gap above anchor", "spacing", "plain/top-layer/light", gap("surface", "target", "bottom")],
    ["caret/plain/rest", "Default caret", "other", "plain/short/light", present("arrow")],
    ["caret/rich/rest", "Default caret", "other", "rich/short/light", present("arrow")],
    ["subhead/rich/rest", "Structured rich subhead", "other", "probe/rich/rest", present("subhead")],
    ["actions/rich/rest", "Structured rich actions", "other", "probe/rich/rest", present("action")],
    ["hide-delay/plain/after-pointer-exit", "Pointer exit hide delay", "motion", "behavior", css("behavior", "hideDelay")],
    ["simultaneous-visible/plain/focus-and-hover", "Tooltip count during focus and hover", "other", "behavior", css("behavior", "visibleAfterOtherHover")],
    ["colour/plain", "Surface tone", "colour", "plain/short/light", colour("surface"), "PlainTooltipTokens.ContainerColor", "plain"],
    ["corner/plain", "Corner radius", "shape", "plain/short/light", corner("surface"), "PlainTooltipTokens.ContainerShape", "plain"],
    ["transition-duration/plain", "Transition duration", "motion", "plain/short/light", css("surface", "transitionDuration"), undefined, "plain"],
    ["max-width/plain", "Maximum width", "size", "plain/long", css("surface", "maxWidth"), undefined, "plain"],
    [
      "m3/plain-tooltip/min-width",
      "Minimum width",
      "size",
      "plain/short/light",
      css("surface", "minWidth"),
      undefined,
      "plain",
      undefined,
      {
        value: "40dp",
        url: "https://m3.material.io/components/tooltips/specs",
        section: "Plain tooltip measurements",
        read: "2026-12-09",
      },
    ],
    [
      "m3/plain-tooltip/max-height",
      "Maximum height",
      "size",
      "plain/short/light",
      css("surface", "maxHeight"),
      undefined,
      "plain",
      undefined,
      {
        value: "none",
        url: "https://m3.material.io/components/tooltips/specs",
        section: "Plain tooltip measurements",
        read: "2026-12-09",
      },
    ],
    ["colour/rich", "Surface tone", "colour", "rich/short/light", colour("surface"), "RichTooltipTokens.ContainerColor", "rich"],
    ["corner/rich", "Corner radius", "shape", "rich/short/light", corner("surface"), "RichTooltipTokens.ContainerShape", "rich"],
    ["body-tracking/rich", "Body letter spacing", "typography", "rich/short/light", css("surface", "letterSpacing"), "TypeScaleTokens.BodyMediumTracking", "rich"],
    [
      "m3/plain-tooltip/supporting-text/font",
      "Supporting text font",
      "typography",
      "plain/short/light",
      css("surface", "fontFamily"),
      undefined,
      "plain",
      "md.comp.plain-tooltip.supporting-text.font",
      {
        value: "Google Sans Text",
        url: "https://m3.material.io/components/tooltips/specs",
        section: "Tokens & specs · md.comp.plain-tooltip.supporting-text.font",
        read: "2026-12-06",
      },
    ],
    [
      "m3/rich-tooltip/supporting-text/font",
      "Supporting text font",
      "typography",
      "rich/short/light",
      css("surface", "fontFamily"),
      undefined,
      "rich",
      "md.comp.rich-tooltip.supporting-text.font",
      {
        value: "Google Sans Text",
        url: "https://m3.material.io/components/tooltips/specs",
        section: "Tokens & specs · md.comp.rich-tooltip.supporting-text.font",
        read: "2026-12-06",
      },
    ],
    [
      "m3/rich-tooltip/subhead/font",
      "Subhead font",
      "typography",
      "probe/rich/rest",
      css("subhead", "fontFamily"),
      undefined,
      "rich",
      "md.comp.rich-tooltip.subhead.font",
      {
        value: "Google Sans Text",
        url: "https://m3.material.io/components/tooltips/specs",
        section: "Tokens & specs · md.comp.rich-tooltip.subhead.font",
        read: "2026-12-06",
      },
    ],
    [
      "m3/rich-tooltip/action/label-text/font",
      "Action label text font",
      "typography",
      "probe/rich/rest",
      css("action", "fontFamily"),
      undefined,
      "rich",
      "md.comp.rich-tooltip.action.label-text.font",
      {
        value: "Google Sans Text",
        url: "https://m3.material.io/components/tooltips/specs",
        section: "Tokens & specs · md.comp.rich-tooltip.action.label-text.font",
        read: "2026-12-06",
      },
    ],
  ]),
  fixture("top-app-bar", "App bar", [
    ["top-app-bar/medium-flexible/expressive/rest", "Medium flexible variant", "other", "small/medium-flexible", present("mediumFlexible")],
    ["top-app-bar/large-flexible/expressive/rest", "Large flexible variant", "other", "small/large-flexible", present("largeFlexible")],
    ["top-app-bar/subtitle/expressive/rest", "Subtitle", "other", "small/subtitle", present("subtitle")],
    ["top-app-bar/search-variant/expressive/rest", "Search variant", "other", "small/search", present("search")],
    ["top-app-bar/leading-space/small/rest", "Small bar leading button inset", "spacing", "small/rest/light", inset("leading", "root", "left"), "AppBarTokens.LeadingSpace"],
    ["top-app-bar/trailing-space/small/rest", "Small bar trailing button inset", "spacing", "small/rest/light", inset("lastTrailing", "root", "right"), "AppBarTokens.TrailingSpace"],
    ["top-app-bar/trailing-icon-gap/small/rest", "Gap between small app bar trailing buttons at 880 px", "spacing", "small/trailing-gap/wide", gap("trailing", "lastTrailing", "right"), "AppBarTokens.IconButtonSpace"],
    ["top-app-bar/trailing-icon-gap/small-compact/rest", "Gap between small app bar trailing buttons at 480 px", "spacing", "small/trailing-gap/compact", gap("trailing", "lastTrailing", "right"), "AppBarTokens.IconButtonSpace"],
    ["top-app-bar/trailing-icon-gap/small-compat-3-16/rest", "Gap between small app bar trailing buttons at 880 px in 3.16 compatibility", "spacing", "small/trailing-gap/wide/compat-3.16", gap("trailing", "lastTrailing", "right")],
    ["top-app-bar/trailing-icon-gap/small-compact-compat-3-16/rest", "Gap between small app bar trailing buttons at 480 px in 3.16 compatibility", "spacing", "small/trailing-gap/compact/compat-3.16", gap("trailing", "lastTrailing", "right")],
    ["top-app-bar/title-inset/medium-no-leading/rest", "Title inset without leading button", "spacing", "medium/no-leading", inset("title", "root", "left")],
    ["top-app-bar/title-inset/large-no-leading/rest", "Title inset without leading button", "spacing", "large/no-leading", inset("title", "root", "left")],
    ["container-height/small", "Bar height", "size", "small/rest/light", height("root"), "AppBarSmallTokens.ContainerHeight", "small",
      "md.comp.app-bar.small.container.height", generatedTokenSpec("app-bar", "md.comp.app-bar.small.container.height")],
    ["container-height/centre", "Bar height", "size", "center/rest/light", height("root"), "AppBarSmallTokens.ContainerHeight", "centre-aligned"],
    ["leading-icon-size/small", "Leading icon size", "size", "small/rest/light", width("leadingIcon"), "AppBarTokens.IconSize", "small",
      "md.comp.app-bar.small.icon.size", generatedTokenSpec("app-bar", "md.comp.app-bar.small.icon.size")],
    ["leading-inset/small", "Leading target inset", "spacing", "small/rest/light", inset("leading", "root", "left"), undefined, "small"],
    ["container-colour/small", "Container tone", "colour", "small/rest/light", css("root", "backgroundColor"), "AppBarTokens.ContainerColor", "small",
      "md.comp.app-bar.container.color", generatedTokenSpec("app-bar", "md.comp.app-bar.container.color")],
    ["scroll-colour/small", "Scrolled container tone", "colour", "small/scrolled/light", css("root", "backgroundColor"), "AppBarTokens.OnScrollContainerColor", "small, scrolled",
      "md.comp.app-bar.on-scroll.container.color", generatedTokenSpec("app-bar", "md.comp.app-bar.on-scroll.container.color")],
    ["leading-icon-colour/small", "Leading icon tone", "colour", "small/rest/light", css("leadingGlyph", "color"), "AppBarTokens.LeadingIconColor", "small",
      "md.comp.app-bar.leading-icon.color", generatedTokenSpec("app-bar", "md.comp.app-bar.leading-icon.color")],
    ["trailing-icon-colour/small", "Trailing icon tone", "colour", "small/rest/light", css("trailingGlyph", "color"), "AppBarTokens.TrailingIconColor", "small",
      "md.comp.app-bar.trailing-icon.color", generatedTokenSpec("app-bar", "md.comp.app-bar.trailing-icon.color")],
    ["title-colour/small", "Title tone", "colour", "small/rest/light", css("title", "color"), "AppBarTokens.TitleColor", "small",
      "md.comp.app-bar.title.color", generatedTokenSpec("app-bar", "md.comp.app-bar.title.color")],
    ["subtitle-colour/medium-flexible", "Subtitle tone", "colour", "small/subtitle", css("subtitle", "color"), "AppBarTokens.SubtitleColor", "medium flexible",
      "md.comp.app-bar.subtitle.color", generatedTokenSpec("app-bar", "md.comp.app-bar.subtitle.color")],
    ["container-shape/small", "Container radius", "shape", "small/rest/light", corner("root"), "AppBarTokens.ContainerShape", "small",
      "md.comp.app-bar.container.shape", generatedTokenSpec("app-bar", "md.comp.app-bar.container.shape")],
    ["container-elevation/small", "Container elevation", "elevation", "small/rest/light", elevation("root"), "AppBarTokens.ContainerElevation", "small",
      "md.comp.app-bar.container.elevation", generatedTokenSpec("app-bar", "md.comp.app-bar.container.elevation")],
    ["scroll-elevation/small", "Scrolled container elevation", "elevation", "small/scrolled/light", elevation("root"), "AppBarTokens.OnScrollContainerElevation", "small, scrolled",
      "md.comp.app-bar.on-scroll.container.elevation", generatedTokenSpec("app-bar", "md.comp.app-bar.on-scroll.container.elevation")],
    ["scroll-elevation/medium-flexible", "Scrolled container elevation", "elevation", "medium-flexible/subtitle-scrolled", elevation("root"), "AppBarTokens.OnScrollContainerElevation", "medium flexible, scrolled"],
    ["scroll-elevation/large-flexible", "Scrolled container elevation", "elevation", "large-flexible/subtitle-scrolled", elevation("root"), "AppBarTokens.OnScrollContainerElevation", "large flexible, scrolled"],
    ["trailing-icon-size/common", "Trailing icon size", "size", "small/rest/light", width("trailingIcon"), "AppBarTokens.IconSize", "small",
      "md.comp.app-bar.icon.size", generatedTokenSpec("app-bar", "md.comp.app-bar.icon.size")],
    ["title-type/small", "Title typography", "typography", "small/rest/light", css("title", "fontSize"), "AppBarSmallTokens.TitleFont", "small",
      "md.comp.app-bar.small.title.font", generatedTokenSpec("app-bar", "md.comp.app-bar.small.title.font")],
    ["container-height/medium", "Bar height", "size", "medium/rest/light", height("root"), "AppBarMediumTokens.ContainerHeight", "medium",
      "md.comp.app-bar.medium.container.height", generatedTokenSpec("app-bar", "md.comp.app-bar.medium.container.height")],
    ["leading-icon-size/medium", "Leading icon size", "size", "medium/rest/light", width("leadingIcon"), undefined, "medium",
      "md.comp.app-bar.medium.icon.size", generatedTokenSpec("app-bar", "md.comp.app-bar.medium.icon.size")],
    ["title-type/medium", "Title typography", "typography", "medium/rest/light", css("title", "fontSize"), "AppBarMediumTokens.TitleFont", "medium",
      "md.comp.app-bar.medium.title.font", generatedTokenSpec("app-bar", "md.comp.app-bar.medium.title.font")],
    // The LabelLarge metrics also match TitleSmall. Compare weight and retain the full metrics.
    ["subtitle-type/medium", "Subtitle typography", "typography", "probe/medium/native-subtitle", css("subtitle", "fontWeight"), undefined, "medium",
      "md.comp.app-bar.medium.subtitle.font", generatedTokenSpec("app-bar", "md.comp.app-bar.medium.subtitle.font")],
    ["container-height/medium-flexible", "Bar height", "size", "small/medium-flexible", height("root"), "AppBarMediumFlexibleTokens.ContainerHeight", "medium flexible",
      "md.comp.app-bar.medium-flexible.container.height", generatedTokenSpec("app-bar", "md.comp.app-bar.medium-flexible.container.height")],
    ["container-height/medium-flexible/with-subtitle", "Bar height with subtitle", "size", "small/subtitle", height("root"), "AppBarMediumFlexibleTokens.LargeContainerHeight", "medium flexible",
      "md.comp.app-bar.medium-flexible.with-subtitle.container.height", generatedTokenSpec("app-bar", "md.comp.app-bar.medium-flexible.with-subtitle.container.height")],
    ["title-type/medium-flexible", "Title typography", "typography", "small/medium-flexible", css("title", "fontSize"), "AppBarMediumFlexibleTokens.TitleFont", "medium flexible",
      "md.comp.app-bar.medium-flexible.title.font", generatedTokenSpec("app-bar", "md.comp.app-bar.medium-flexible.title.font")],
    // The LabelLarge metrics also match TitleSmall. Compare weight and retain the full metrics.
    ["subtitle-type/medium-flexible", "Subtitle typography", "typography", "small/subtitle", css("subtitle", "fontWeight"), "AppBarMediumFlexibleTokens.SubtitleFont", "medium flexible",
      "md.comp.app-bar.medium-flexible.subtitle.font", generatedTokenSpec("app-bar", "md.comp.app-bar.medium-flexible.subtitle.font")],
    ["container-height/large", "Bar height", "size", "large/rest/light", height("root"), "AppBarLargeTokens.ContainerHeight", "large",
      "md.comp.app-bar.large.container.height", generatedTokenSpec("app-bar", "md.comp.app-bar.large.container.height")],
    ["leading-icon-size/large", "Leading icon size", "size", "large/rest/light", width("leadingIcon"), undefined, "large",
      "md.comp.app-bar.large.icon.size", generatedTokenSpec("app-bar", "md.comp.app-bar.large.icon.size")],
    ["title-type/large", "Title typography", "typography", "large/rest/light", css("title", "fontSize"), "AppBarLargeTokens.TitleFont", "large",
      "md.comp.app-bar.large.title.font", generatedTokenSpec("app-bar", "md.comp.app-bar.large.title.font")],
    ["container-height/large-flexible", "Bar height", "size", "small/large-flexible", height("root"), "AppBarLargeFlexibleTokens.ContainerHeight", "large flexible",
      "md.comp.app-bar.large-flexible.container.height", generatedTokenSpec("app-bar", "md.comp.app-bar.large-flexible.container.height")],
    ["container-height/large-flexible/with-subtitle", "Bar height with subtitle", "size", "large-flexible/subtitle", height("root"), "AppBarLargeFlexibleTokens.LargeContainerHeight", "large flexible",
      "md.comp.app-bar.large-flexible.with-subtitle.container.height", generatedTokenSpec("app-bar", "md.comp.app-bar.large-flexible.with-subtitle.container.height")],
    ["title-type/large-flexible", "Title typography", "typography", "small/large-flexible", css("title", "fontSize"), "AppBarLargeFlexibleTokens.TitleFont", "large flexible",
      "md.comp.app-bar.large-flexible.title.font", generatedTokenSpec("app-bar", "md.comp.app-bar.large-flexible.title.font")],
    ["subtitle-type/large-flexible", "Subtitle typography", "typography", "large-flexible/subtitle", css("subtitle", "fontSize"), "AppBarLargeFlexibleTokens.SubtitleFont", "large flexible",
      "md.comp.app-bar.large-flexible.subtitle.font", generatedTokenSpec("app-bar", "md.comp.app-bar.large-flexible.subtitle.font")],
  ], "app-bar"),
];
