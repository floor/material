// scripts/conformance/segmented-button-cases.ts
/**
 * The segmented-button fixture cases, shared by the conformance fixture
 * (segmented-button.ts) and the check that measures them under both
 * stylesheet loadings (check-segmented-button-loadings.ts).
 */
import { fixtureEngine } from "./measure";
import type { Case, Part } from "./measure";

/**
 * The three-segment row every case mounts, first segment selected. A segment
 * paints its outline and fill on its own ::before; its padding sits on
 * __content.
 */
const parts = [
  { name: "root", selector: ".mtrl-segmented-button" },
  { name: "first", selector: ".mtrl-segmented-button__segment:nth-child(1)" },
  { name: "middle", selector: ".mtrl-segmented-button__segment:nth-child(2)" },
  { name: "last", selector: ".mtrl-segmented-button__segment:nth-child(3)" },
  { name: "first paint", selector: ".mtrl-segmented-button__segment:nth-child(1)", pseudo: "::before" as const },
  { name: "middle paint", selector: ".mtrl-segmented-button__segment:nth-child(2)", pseudo: "::before" as const },
  { name: "selected label", selector: ".mtrl-segmented-button__segment--selected .mtrl-segmented-button__text" },
  { name: "label", selector: ".mtrl-segmented-button__segment:nth-child(2) .mtrl-segmented-button__text" },
  { name: "checkmark", selector: ".mtrl-segmented-button__segment--selected .mtrl-segmented-button__checkmark" },
];

const iconParts = [
  { name: "root", selector: ".mtrl-segmented-button" },
  { name: "middle", selector: ".mtrl-segmented-button__segment:nth-child(2)" },
  { name: "icon", selector: ".mtrl-segmented-button__segment:nth-child(2) .mtrl-segmented-button__icon" },
  { name: "selected icon", selector: ".mtrl-segmented-button__segment--selected .mtrl-segmented-button__icon" },
];

type MountOptions = {
  count?: number;
  icons?: boolean;
  mode?: "single" | "multi";
  disabled?: boolean;
  /** Index of the selected segment; the first by default. */
  selected?: number | true;
};

/**
 * One mount for every case, taking its options as the case's data: a closure
 * cannot cross into the page.
 */
const mount = (mtrl: Record<string, (...args: never[]) => unknown>, host: HTMLElement, config?: unknown) => {
  const { count, icons, mode, disabled, selected } = (config ?? {}) as MountOptions;
  const icon = `<svg viewBox="0 0 24 24" width="100%" height="100%" aria-hidden="true"><path fill="currentColor" d="M12 17.27 18.18 21l-1.64-7.03L22 9.24l-7.19-.61L12 2 9.19 8.63 2 9.24l5.46 4.73L5.82 21z"/></svg>`;
  const create = mtrl.createSegmentedButton as unknown as (settings: Record<string, unknown>) => { element: HTMLElement };
  const segments = ["Day", "Week", "Month"].slice(0, count ?? 3).map((text, index) => ({
    text, value: text.toLowerCase(), selected: index === (typeof selected === "number" ? selected : 0), ...(icons ? { icon } : {}),
  }));
  const group = create({ mode: mode ?? "single", disabled, segments });
  host.append(group.element);
};

export const cases: Case[] = [
  { id: "single/rest", mount, config: {}, parts },
  { id: "multi/rest", mount, config: { mode: "multi" }, parts },
  { id: "single/icons", mount, config: { icons: true }, parts: iconParts },
  {
    id: "single/selected icon",
    mount,
    config: { variant: "outlined", group: "with-icon", toggle: true, selected: true, icons: true },
    parts: [{ name: "icon", selector: ".mtrl-segmented-button__segment--selected .mtrl-segmented-button__icon svg" }],
  },
  // One segment takes the whole shape token at both ends (itemShape with a
  // count of 1): the row that reads the corner role.
  {
    id: "single/one segment",
    mount,
    config: { variant: "outlined", count: 1 },
    parts: [...parts.slice(0, 2), parts[4]!,
      { name: "container", selector: ".mtrl-segmented-button__segment:nth-child(1)", pseudo: "::before" as const },
      { name: "label", selector: ".mtrl-segmented-button__segment .mtrl-segmented-button__text" },
    ],
  },
  // Segments share the widest one's width and centre their content, as in
  // Compose (weight(1f) in an IntrinsicSize.Min row, content centred inside
  // ContentPadding). Only the widest segment, selected so its checkmark shows,
  // sits at the padding itself: the row that reads the start inset.
  {
    id: "single/longest label selected",
    mount,
    config: { selected: 2 },
    parts: [
      parts[0]!,
      parts[3]!,
      { name: "checkmark", selector: ".mtrl-segmented-button__segment--selected .mtrl-segmented-button__checkmark" },
    ],
  },
  {
    id: "single/disabled",
    state: "disabled",
    mount,
    config: { disabled: true },
    parts: [...parts, { name: "verifiedState", selector: ".mtrl-segmented-button__segment:disabled" }],
  },
  {
    id: "single/target",
    mount,
    config: {},
    parts: [{ name: "middle", selector: ".mtrl-segmented-button__segment:nth-child(2)", centredHitHeight: true }],
    properties: [],
  },
];

// Density on the height only: -4 dp per step (36, 32 and 28 dp).
for (const density of [-1, -2, -3]) {
  cases.push({ id: `single/density ${density}`, density, mount, config: {}, parts });
}

// The shared fixture supplies real icons and starts with its first segment selected.
const icons = cases.find(row => row.id === "single/icons")!;
const stateSelectors = { hover: ":hover", focus: ":focus-visible", pressed: ":active" } as const;
// One tab stop sits on the first enabled segment, so a keyboard case reaches
// later segments from inside the row: Tab enters, then Right moves the stop.
const tabKey = fixtureEngine() === "webkit" ? "Alt+Tab" : "Tab";
for (const selection of ["selected", "unselected"] as const) {
  const selector = `.mtrl-segmented-button__segment:nth-child(${selection === "selected" ? 1 : 2})`;
  const parts: Part[] = [
    { name: "segment", selector },
    { name: "label", selector: `${selector} .mtrl-segmented-button__text` },
    { name: "icon", selector: `${selector} .mtrl-segmented-button__icon` },
    { name: "paint", selector, pseudo: "::before" },
    { name: "state layer", selector, pseudo: "::after" },
  ];
  for (const state of ["hover", "focus", "pressed"] as const) {
    cases.push({
      id: `single/${state} (${selection})`,
      mount: icons.mount,
      config: icons.config,
      state: state === "focus" ? "rest" : state,
      keys: state === "focus" ? [tabKey, ...(selection === "unselected" ? ["ArrowRight"] : [])] : undefined,
      focusTarget: state === "focus" ? undefined : selector,
      parts: [
        ...parts,
        { name: "verifiedState", selector: selector + stateSelectors[state] },
        ...(state === "pressed" ? [{ name: "ripple wave", selector: `${selector} .mtrl-ripple-wave` }] : []),
      ],
    });
  }
  cases.push({
    id: `single/disabled (${selection})`,
    mount: icons.mount,
    config: { icons: true, disabled: true },
    state: "disabled",
    parts: [...parts, { name: "verifiedState", selector: `${selector}:disabled` }],
  });
}

/** The opt-in sheet the component draws with: the default sheets leave it out. */
export const optInStyles = ["segmented-button"];
