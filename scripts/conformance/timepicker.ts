import type { TimePickerComponent, TimePickerConfig, TimePickerType } from "../../src/components/timepicker/types";
import type { Case } from "./measure";
import { fieldProperties, interaction, part, runFieldFixture, type ReadState } from "./field-fixture";

type Config = {
  type: "dial" | "input";
  format: "12h" | "24h";
  orientation: "vertical" | "horizontal";
  direction: "ltr" | "rtl";
  seconds?: boolean;
  experimental?: "scroll" | "inline" | "inline-scroll";
  disabled?: boolean;
  toggleToInput?: boolean;
  focusUnselected?: "period" | "minutes";
  verifyRest?: boolean;
  dialVariant?: "expressive" | "baseline";
  standalone?: boolean;
  scrollSize?: "small" | "medium" | "large";
  inputTypography?: boolean;
};

const mount: Case["mount"] = async (mtrl, host, data) => {
  const { direction, seconds, experimental, disabled, toggleToInput, focusUnselected, verifyRest, type, format, orientation, dialVariant = "baseline", standalone, scrollSize = "small", inputTypography } = data as Config;
  const page = window as Window & { measuredTimepicker?: TimePickerComponent };
  page.measuredTimepicker?.destroy();
  document.documentElement.dir = direction;
  if (standalone) {
    // The standalone scroll-field's default container height is the Specs
    // 120dp minimum (120px), below the 200dp md.comp.scroll-field.container.height
    // token; the time picker's fields use 120px too.
    host.innerHTML = `<div class="mtrl-scroll-field mtrl-scroll-field--${scrollSize}"><div class="mtrl-scroll-field__container"></div></div>`;
    return;
  }
  const create = mtrl.createTimePicker as unknown as (settings: TimePickerConfig) => TimePickerComponent;
  const picker = create({
    type, format, orientation, variant: dialVariant,
    ...(experimental === "scroll" ? { type: "scroll" as TimePickerConfig["type"] } : {}),
    ...(experimental === "inline" ? { inline: true } : {}),
    ...(experimental === "inline-scroll" ? { inline: true, type: "scroll" as TimePickerConfig["type"] } : {}),
    ...(disabled ? { disabled: true } : {}),
    title: "Select time", value: "14:30", showSeconds: seconds,
  });
  host.append(picker.element);
  page.measuredTimepicker = picker;
  if (!disabled) picker.open();
  if (toggleToInput) picker.setType("input" as TimePickerType);
  if (inputTypography) {
    const field = picker.element.querySelector<HTMLInputElement>('.mtrl-time-picker__hours[type="text"]');
    if (!field) throw new Error("Missing the native hour input for the typography reading");
    const { width, height } = field.getBoundingClientRect();
    if (!width || !height) throw new Error("The time input typography requires a painted control");
    // HTML floors the native input's used line-height at normal. Mirror the
    // authored declaration on the real field without that UA adjustment:
    // copying onto the same rule preserves layers, conditions and priority.
    const marker = "--mtrl-conformance-authored-line-height";
    const mirrored: CSSStyleDeclaration[] = [];
    const mirror = (style: CSSStyleDeclaration) => {
      const value = style.getPropertyValue("line-height");
      if (!value) return;
      style.setProperty(marker, value, style.getPropertyPriority("line-height"));
      mirrored.push(style);
    };
    const visit = (rules: CSSRuleList) => {
      for (const rule of rules) {
        if (rule instanceof CSSStyleRule) mirror(rule.style);
        if ("cssRules" in rule) visit((rule as CSSGroupingRule).cssRules);
      }
    };

    // Keep measuring the visible input for geometry and paint. This inert
    // witness resolves the authored line-height with the real input's font.
    const typography = document.createElement("span");
    typography.setAttribute("aria-hidden", "true");
    typography.dataset.inputTypography = "";
    typography.style.cssText = "position:absolute;visibility:hidden;pointer-events:none";
    try {
      for (const sheet of document.styleSheets) visit(sheet.cssRules);
      mirror(field.style);
      const measured = getComputedStyle(field);
      const lineHeight = measured.getPropertyValue(marker).trim();
      if (!lineHeight) throw new Error("Missing the time input's authored line-height");
      typography.style.fontFamily = measured.fontFamily;
      typography.style.fontSize = measured.fontSize;
      typography.style.fontWeight = measured.fontWeight;
      typography.style.letterSpacing = measured.letterSpacing;
      typography.style.lineHeight = lineHeight;
    } finally {
      for (const style of mirrored) style.removeProperty(marker);
    }
    field.parentElement!.append(typography);
  }
  if ((experimental === "scroll" || experimental === "inline-scroll") && !toggleToInput) {
    // Scroll mode loads its runtime on first use; wait for the fields before
    // reading anything from them.
    for (let attempt = 0; attempt < 500 && !picker.element.querySelector(".mtrl-time-picker__hours .mtrl-scroll-field__item[data-selected]"); attempt++) {
      await new Promise(resolve => setTimeout(resolve, 0));
    }
  }
  if (experimental === "scroll" && !toggleToInput) {
    const unselected = picker.element.querySelector<HTMLElement>(".mtrl-scroll-field__item:not([data-selected]) > .mtrl-scroll-field__label");
    if (unselected) {
      const style = getComputedStyle(unselected);
      const matrix = new DOMMatrixReadOnly(style.transform);
      const scale = Math.hypot(matrix.a, matrix.b) || 1;
      const size = Number.parseFloat(style.fontSize);
      const line = Number.parseFloat(style.lineHeight);
      const probe = document.createElement("span");
      probe.dataset.scrollUnselectedPainted = "";
      probe.textContent = unselected.textContent;
      probe.setAttribute("aria-hidden", "true");
      probe.style.cssText = `position:absolute;inset:auto;visibility:hidden;pointer-events:none;font-family:${style.fontFamily};font-weight:${style.fontWeight};letter-spacing:${style.letterSpacing};font-size:${size * scale}px;line-height:${line * scale}px`;
      host.append(probe);
    }
  }
  if (verifyRest && document.activeElement instanceof HTMLElement && picker.element.contains(document.activeElement)) {
    document.activeElement.blur();
  }
  // Put the unselected radio into roving tab order without selecting it so Tab
  // can focus it naturally while preserving its unselected state.
  if (focusUnselected === "period") {
    const selected = picker.element.querySelector<HTMLElement>(".mtrl-time-picker__period [aria-checked='true']");
    const rest = picker.element.querySelector<HTMLElement>(".mtrl-time-picker__period [aria-checked='false']");
    if (selected) selected.tabIndex = -1;
    if (rest) rest.tabIndex = 0;
  } else if (focusUnselected === "minutes") {
    const hours = picker.element.querySelector<HTMLElement>(".mtrl-time-picker__hours");
    const mins = picker.element.querySelector<HTMLElement>(".mtrl-time-picker__minutes");
    if (hours) hours.tabIndex = -1;
    if (mins) mins.tabIndex = 0;
  }
};

const dialog = ".mtrl-time-picker__dialog[open]";
const piece = (suffix: string) => `${dialog} .mtrl-time-picker__${suffix}`;
const period = piece("period");
const selectedPeriod = `${period} [aria-checked='true']`;
const restPeriod = `${period} [aria-checked='false']`;
const parts = [
  part("inline", ".mtrl-time-picker__inline input"),
  part("inlineSide", ".mtrl-time-picker__inline .mtrl-time-picker__side"),
  part("inlinePeriod", ".mtrl-time-picker__inline .mtrl-time-picker__period"),
  part("inlineSelectedPeriod", ".mtrl-time-picker__inline .mtrl-time-picker__period [aria-checked='true']"),
  part("inlineScroll", ".mtrl-time-picker__inline .mtrl-time-picker__scroll-field .mtrl-scroll-field__container"),
  part("inlineScrollSelectedLabel", ".mtrl-time-picker__inline .mtrl-scroll-field__item[data-selected] > .mtrl-scroll-field__label"),
  part("inlineScrollSelectedItem", ".mtrl-time-picker__inline .mtrl-scroll-field__item[data-selected]"),
  part("inlineScrollNextItem", ".mtrl-time-picker__inline .mtrl-scroll-field__item[data-selected] + .mtrl-scroll-field__item"),
  part("scroll", `${piece("scroll-field")} .mtrl-scroll-field__container`),
  part("scrollSelectedItem", `${piece("scroll-field")} .mtrl-scroll-field__item[data-selected]`),
  part("scrollNextItem", `${piece("scroll-field")} .mtrl-scroll-field__item[data-selected] + .mtrl-scroll-field__item`),
  part("scrollSelectedLabel", `${piece("scroll-field")} .mtrl-scroll-field__item[data-selected] > .mtrl-scroll-field__label`),
  part("scrollUnselectedLabel", `${piece("scroll-field")} .mtrl-scroll-field__item:not([data-selected]) > .mtrl-scroll-field__label`),
  part("scrollUnselectedPainted", "[data-scroll-unselected-painted]"),
  part("surface", dialog), part("scrim", dialog, "::backdrop"), part("title", piece("title")),
  part("content", piece("content")), part("actions", piece("actions")), part("actionButtons", piece("action-buttons")),
  part("inputContainer", `${dialog} .mtrl-time-picker__input-container`),
  part("selectors", `${dialog} .mtrl-time-picker__selectors`),
  part("hours", piece("hours")), part("mins", piece("minutes")), part("secs", piece("seconds")),
  part("inputLabel", piece("input-label")), part("separator", piece("separator")),
  part("period", period), part("selectedPeriod", selectedPeriod), part("restPeriod", restPeriod),
  part("dial", piece("dial-face")), part("center", piece("dial-centre")),
  part("handle", piece("dial-handle")), part("handleLayer", piece("dial-handle"), "::after"), part("track", piece("dial-track")),
  part("dialSelected", piece("dial-numbers--selected .mtrl-time-picker__dial-number:nth-child(2)")),
  part("dialRest", piece("dial-numbers:not(.mtrl-time-picker__dial-numbers--selected) .mtrl-time-picker__dial-number:nth-child(3)")),
  part("toggle", piece("toggle-type")), part("toggleIcon", piece("toggle-type svg")),
  part("confirm", piece("confirm")), part("cancel", piece("cancel")),
];
const properties = [...fieldProperties, "borderInlineEndWidth", "borderInlineEndColor", "animationDuration", "rotate", "rowGap", "columnGap"];
const cases: Case[] = [];

for (const type of ["dial", "input"] as const) {
  const setup: Config = { type, format: "12h", orientation: "vertical", direction: "ltr" };
  const add = (
    id: string, config: Config, scheme: "light" | "dark" = "light", density = 0,
    state: ReadState = "rest", target = piece("hours"),
  ) => {
    const check = interaction("verifiedState", target, state);
    const typography = config.inputTypography ? [part("inputTypography", "[data-input-typography]")] : [];
    const isPeriodPress = state === "pressed" && (target === selectedPeriod || target === restPeriod);
    cases.push({
      id: `${type}/${id}`, config, mount, scheme, density, properties, state, before: 180,
      focusTarget: state === "focus" ? target : undefined,
      ...(isPeriodPress && {
        settledPress: {
          container: dialog,
          target,
          checked: target === selectedPeriod ? "true" : "false",
        },
      }),
      parts: [part("stateTarget", target), ...parts, ...typography, ...check],
    });
  };
  if (type === "input") {
    const scrollTarget = `${piece("scroll-field")} [role="spinbutton"]`;
    add("scroll", { ...setup, verifyRest: true, experimental: "scroll" });
    add("scroll-rtl", { ...setup, verifyRest: true, experimental: "scroll", direction: "rtl" }, "light", 0, "rest", scrollTarget);
    add("scroll-24h/rtl", { ...setup, verifyRest: true, experimental: "scroll", format: "24h", direction: "rtl" }, "light", 0, "rest", scrollTarget);
    for (const state of ["hover", "focus", "pressed"] as const) {
      add(`scroll-period-selected/${state}`, { ...setup, verifyRest: true, experimental: "scroll" }, "light", 0, state, selectedPeriod);
    }
    add("scroll-period-unselected/hover", { ...setup, verifyRest: true, experimental: "scroll" }, "light", 0, "hover", restPeriod);
    add("inline", { ...setup, verifyRest: true, experimental: "inline" });
    add("inline-scroll", { ...setup, verifyRest: true, experimental: "inline-scroll" });
    for (const scheme of ["light", "dark"] as const) {
      add(`scroll/${scheme}`, { ...setup, verifyRest: true, experimental: "scroll" }, scheme, 0, "rest", scrollTarget);
      add(`scroll-24h/${scheme}`, { ...setup, verifyRest: true, experimental: "scroll", format: "24h" }, scheme, 0, "rest", scrollTarget);
      add(`scroll-hover/${scheme}`, { ...setup, verifyRest: true, experimental: "scroll" }, scheme, 0, "hover", scrollTarget);
      add(`scroll-active/${scheme}`, { ...setup, verifyRest: true, experimental: "scroll", toggleToInput: true }, scheme, 0, "focus", piece("hours"));
      add(`scroll-disabled/${scheme}`, { ...setup, verifyRest: true, experimental: "inline-scroll", disabled: true }, scheme, 0, "rest", ".mtrl-time-picker__inline .mtrl-time-picker__scroll-field [role='spinbutton']");
      add(`scroll-active-disabled/${scheme}`, { ...setup, verifyRest: true, experimental: "inline-scroll", disabled: true, toggleToInput: true }, scheme, 0, "rest", ".mtrl-time-picker__inline input");
    }
  }
  add("hours-rest/light", { ...setup, verifyRest: true }, "light");
  for (const scheme of ["light", "dark"] as const) {
    add(`base/${scheme}`, { ...setup, inputTypography: type === "input" && scheme === "light" }, scheme);
    add(`horizontal/${scheme}`, { ...setup, orientation: "horizontal" }, scheme);
    add(`24h/${scheme}`, { ...setup, format: "24h" }, scheme);
    for (const state of ["hover", "focus", "pressed"] as const) {
      add(`hours/${state}/${scheme}`, state !== "focus" ? { ...setup, verifyRest: true } : setup, scheme, 0, state);
      add(`period-selected/${state}/${scheme}`, setup, scheme, 0, state, selectedPeriod);
      add(`period-unselected/${state}/${scheme}`, state === "focus" ? { ...setup, focusUnselected: "period" } : setup, scheme, 0, state, restPeriod);
      if (state === "hover" || (type === "dial" && (state === "pressed" || state === "focus"))) {
        add(`minutes/${state}/${scheme}`, state === "focus" ? { ...setup, focusUnselected: "minutes" } : setup, scheme, 0, state, piece("minutes"));
      }
    }
  }
  for (const density of [-1, -2, -3]) add(`density/${density}`, setup, "light", density);
  add("rtl", { ...setup, direction: "rtl" });
  add("seconds", { ...setup, seconds: true, format: "24h" });
}

type CaptureCoordinates = {
  variant: "dial" | "input" | "scroll" | "inline" | "expressive";
  group?: "time-selector" | "time-input-field" | "period-selector";
  selected?: boolean;
  declaredGaps?: readonly { part: string; reason: string; disposition: "literal" }[];
};

function addCapture(
  name: string, type: Config["type"], target: string, coordinates: CaptureCoordinates,
  state: ReadState = "rest", options: Partial<Config> = {},
): void {
  const { selected, group, variant } = coordinates;
  // WebKit can report the modal itself as hovered through its backdrop.
  const proofTarget = state === "rest" && target === dialog ? piece("title") : target;
  const subjects = [part("stateTarget", target), part("container", target)];
  if (state !== "rest") subjects.push(part("state-layer", target));
  if (group === "period-selector") {
    subjects.push(part("label-text", selected === undefined ? selectedPeriod : target));
  } else if (group) {
    subjects.push(part("label-text", target), part("separator", piece("separator")));
    if (group === "time-input-field") subjects.push(part("supporting-text", piece("input-label")));
  } else if (variant === "scroll") {
    subjects.push(part("separator.label-text", target));
  } else if (state === "rest") {
    subjects.push(part("headline", piece("title")));
    if (type === "dial") {
      subjects.push(
        part("clock-dial", piece("dial-face")),
        part("clock-dial.label-text", piece("dial-numbers:not(.mtrl-time-picker__dial-numbers--selected) .mtrl-time-picker__dial-number:nth-child(3)")),
        part("clock-dial.selector.center", piece("dial-centre")),
        part("clock-dial.selector.handle", piece("dial-handle")),
        part("clock-dial.selector.track", piece("dial-track")),
      );
    }
  }
  const isPeriodPress = state === "pressed" && (target === selectedPeriod || target === restPeriod);
  cases.push({
    id: `${type}/v3/${name}`,
    config: {
      type, format: "12h", orientation: "vertical", direction: "ltr",
      verifyRest: state === "rest", ...options, ...coordinates,
      ...(selected !== undefined && { toggle: true }),
      ...((coordinates.declaredGaps?.length || state !== "rest") && {
        declaredGaps: [...(coordinates.declaredGaps ?? []), ...(state !== "rest" ? [stateLayerGap] : [])],
      }),
    } satisfies Config & CaptureCoordinates & { toggle?: boolean },
    mount, state, properties, before: 180,
    ...(isPeriodPress && {
      settledPress: {
        container: dialog,
        target,
        checked: target === selectedPeriod ? "true" : "false",
      },
    }),
    parts: [...subjects, ...parts],
    stateProbe: {
      target: { selector: proofTarget },
      ...(selected !== undefined && { selection: selected ? "selected" : "unselected" }),
    },
  });
}

const surfaceTintGap = {
  part: "surface-tint-layer",
  reason: "The open dialog uses its container fill. It has no separately painted elevation tint layer.",
  disposition: "literal",
} as const;
const stateLayerGap = {
  part: "state-layer",
  reason: "The control recolours its container or draws a focus ring, and paints no separate state-layer element.",
  disposition: "literal" as const,
};

for (const type of ["dial", "input"] as const) {
  const field = type === "dial" ? "time-selector" : "time-input-field";
  addCapture("surface/rest", type, dialog, { variant: type, declaredGaps: [surfaceTintGap] });
  addCapture("period/rest", type, period, { variant: type, group: "period-selector" });
  addCapture("fields/rest", type, piece("hours"), { variant: type, group: field });
  for (const [selected, name, target] of [
    [true, "selected", selectedPeriod], [false, "unselected", restPeriod],
  ] as const) {
    for (const state of ["hover", "focus", "pressed"] as const) {
      addCapture(`period-${name}/${state}`, type, target, { variant: type, group: "period-selector", selected },
        state, state === "focus" && !selected ? { focusUnselected: "period" } : {});
      if (type === "dial") {
        addCapture(`field-${name}/${state}`, type, piece(selected ? "hours" : "minutes"),
          { variant: type, group: field, selected }, state,
          state === "focus" && !selected ? { focusUnselected: "minutes" } : {});
      }
    }
  }
}
addCapture("field/hover", "input", piece("hours"), { variant: "input", group: "time-input-field" }, "hover");
addCapture("scroll/separator/rest", "input", piece("separator"), { variant: "scroll" }, "rest", { experimental: "scroll" });
addCapture("scroll/focus", "input", selectedPeriod, { variant: "expressive" }, "focus", { experimental: "scroll" });
addCapture("scroll/field-focus", "input", `${piece("scroll-field")} [role="spinbutton"]`, { variant: "expressive" }, "focus", { experimental: "scroll", verifyRest: true });
for (const [selected, name, target] of [
  [true, "selected", selectedPeriod], [false, "unselected", restPeriod],
] as const) {
  addCapture(`scroll/period-${name}/rest`, "input", target,
    { variant: "expressive", group: "period-selector", selected }, "rest", { experimental: "scroll" });
}
addCapture("inline/period-selected/rest", "input", ".mtrl-time-picker__inline .mtrl-time-picker__period [aria-checked='true']",
  { variant: "inline", group: "period-selector", selected: true }, "rest", { experimental: "inline" });

// The standalone scroll field, for md.comp.scroll-field.container.height
// (the token is 200dp; the component uses the Specs 120dp minimum); the time picker's fields use md.comp.time-pickers.scroll-field.container.height (120dp).
// The medium and large cases expose the 120dp and 186dp min-width presets.
for (const [id, scrollSize] of [
  ["standalone/scroll-field/light", "small"],
  ["standalone/scroll-field-medium/light", "medium"],
  ["standalone/scroll-field-large/light", "large"],
] as const) {
  cases.push({
    id,
    config: { type: "dial", format: "12h", orientation: "vertical", direction: "ltr", standalone: true, scrollSize },
    mount, scheme: "light", density: 0, properties, state: "rest", before: 180,
    parts: [part("standaloneScroll", ".mtrl-scroll-field__container"), ...parts],
  });
}

// The M3 Expressive dial (the default dial variant): vertical and horizontal
// layouts, measured with the baseline dial cases kept on variant "baseline".
for (const orientation of ["vertical", "horizontal"] as const) {
  cases.push({
    id: `expressive-dial/${orientation}/light`,
    config: { type: "dial", format: "12h", orientation, direction: "ltr", variant: "expressive", dialVariant: "expressive", verifyRest: true },
    mount, scheme: "light", density: 0, properties, state: "rest", before: 180,
    parts,
  });
}
cases.push({
  id: "expressive-dial/vertical-24h/light",
  config: { type: "dial", format: "24h", orientation: "vertical", direction: "ltr", variant: "expressive", dialVariant: "expressive", verifyRest: true },
  mount, scheme: "light", density: 0, properties, state: "rest", before: 180,
  parts,
});

await runFieldFixture("timepicker", cases, id => id.includes("/v3/") ? ["stateTarget"]
  : id.startsWith("standalone/scroll-field") ? ["standaloneScroll"]
  : id === "expressive-dial/vertical-24h/light" ? ["surface", "title", "content", "inputContainer", "selectors", "hours", "mins", "separator", "dial", "handle", "handleLayer", "center", "track", "dialRest", "dialSelected", "actions", "confirm", "cancel", "toggle"]
  : id.startsWith("expressive-dial/") ? ["surface", "title", "content", "inputContainer", "selectors", "hours", "mins", "separator", "period", "selectedPeriod", "restPeriod", "dial", "handle", "handleLayer", "center", "track", "dialRest", "dialSelected", "actions", "confirm", "cancel", "toggle"]
  : id === "input/scroll" || id.startsWith("input/scroll-period-") ? ["surface", "content", "actions", "actionButtons", "scroll", "separator", "period", "selectedPeriod", "restPeriod"]
  : id === "input/scroll-rtl" ? ["surface", "content", "actions", "actionButtons", "scroll", "scrollSelectedItem", "scrollNextItem", "scrollSelectedLabel", "scrollUnselectedLabel", "scrollUnselectedPainted", "separator", "period", "selectedPeriod", "restPeriod"]
  : id.startsWith("input/scroll-24h/") ? ["surface", "content", "actions", "actionButtons", "scroll", "scrollSelectedItem", "scrollNextItem", "scrollSelectedLabel", "scrollUnselectedLabel", "scrollUnselectedPainted", "separator"]
  : id.startsWith("input/scroll/") || id.startsWith("input/scroll-hover/") ? ["scroll", "scrollSelectedItem", "scrollNextItem", "scrollSelectedLabel", "scrollUnselectedLabel", "scrollUnselectedPainted"]
  : id.startsWith("input/scroll-active/") ? ["hours"]
  : id.startsWith("input/scroll-disabled/") ? ["inlineScroll", "inlineScrollSelectedLabel"]
  : id.startsWith("input/scroll-active-disabled/") ? ["inline"]
  : id === "input/inline" ? ["inline", "inlineSide", "inlinePeriod", "inlineSelectedPeriod"]
  : id === "input/inline-scroll" ? ["inlineScroll", "inlineScrollSelectedItem", "inlineScrollNextItem", "inlineScrollSelectedLabel"] : [
  "surface", "title", "hours", "mins", "separator", "confirm", "cancel", "toggle",
  ...(id.includes("/24h/") || id.endsWith("/seconds") ? [] : ["period", "selectedPeriod", "restPeriod"]),
  ...(id.startsWith("dial/") ? ["dial", "handle", "center", "track", "dialRest", "dialSelected"] : ["inputLabel"]),
], false, ["scroll-field"]);
