import type { ButtonComponent, ButtonConfig } from "../../src/components/button/types";
import type { SideSheetComponent, SideSheetConfig } from "../../src/components/side-sheet/types";
import { selectFixtureCases, type Case } from "./measure";
import { fieldProperties, interaction, part, runFieldFixture, type ReadState } from "./field-fixture";

type Config = {
  variant: "standard" | "modal";
  position: "start" | "end";
  direction: "ltr" | "rtl";
  width?: number;
  top?: boolean;
  noClose?: boolean;
  detached?: boolean;
  action?: boolean;
  /** The probe context the detached tokens name; not a component option. */
  scope?: string;
};

const mount: Case["mount"] = (mtrl, host, data) => {
  const { direction, top, noClose, action, ...options } = data as Config;
  const page = window as Window & { measuredSideSheet?: SideSheetComponent };
  page.measuredSideSheet?.destroy();
  document.documentElement.dir = direction;
  const viewport = document.createElement("div");
  viewport.id = "sheet-viewport";
  viewport.style.cssText = "position:fixed;inset:0;pointer-events:none";
  const opener = document.createElement("button");
  opener.textContent = "Open sheet";
  host.append(opener, viewport);
  const createAction = mtrl.createButton as unknown as (settings: ButtonConfig) => ButtonComponent;
  const content = action
    ? createAction({ variant: "text", text: "Apply" }).element
    : document.createElement("button");
  if (!action) content.textContent = "Apply";
  const create = mtrl.createSideSheet as unknown as (settings: SideSheetConfig) => SideSheetComponent;
  const sheet = create({ ...options, title: "Filters", content, closeButton: !noClose, layer: top ? "top" : undefined });
  page.measuredSideSheet = sheet;
  opener.focus();
  sheet.open();
};

const sheet = ".mtrl-side-sheet";
const prefix = `${sheet}__`;
const close = `${prefix}close`;
const action = `${prefix}content .mtrl-button`;
const actionRipple = `${action} .mtrl-ripple-wave.active:not(.fade-out)`;
const parts = [
  part("viewport", "#sheet-viewport"), part("surface", `${prefix}container`),
  part("actionRow", `${prefix}actions`), part("back", `${prefix}back`),
  part("detached", `${sheet}--detached`),
  part("header", `${prefix}header`), part("title", `${prefix}title`), part("content", `${prefix}content`),
  part("close", close), part("icon", `${close} svg`), part("layer", close, "::before"),
  part("target", close, "::after"), part("scrim", `${prefix}scrim`),
  part("backdrop", `dialog${sheet}[open]`, "::backdrop"),
];
const properties = [...fieldProperties,
  "borderInlineStartWidth", "borderInlineStartColor", "borderInlineEndWidth", "borderInlineEndColor",
  "transitionDuration", "transitionTimingFunction", "boxSizing",
];
const cases: Case[] = [];
for (const variant of ["standard", "modal"] as const) {
  const config: Config = { variant, position: "end", direction: "ltr" };
  const divider = variant === "standard" ? [part("divider", `${prefix}divider`)] : [];
  const add = (id: string, options: Config, scheme: "light" | "dark" = "light", density = 0, state: ReadState = "rest") => {
    cases.push({
      id: `${variant}/${id}`, mount, config: options, properties, scheme, density, state,
      before: 480, focusTarget: state === "focus" ? close : undefined,
      parts: [part("stateTarget", close), ...parts, ...divider, ...interaction("verifiedState", close, state)],
    });
  };
  for (const scheme of ["light", "dark"] as const) {
    for (const direction of ["ltr", "rtl"] as const) {
      for (const position of ["start", "end"] as const) add(`${direction}/${position}/${scheme}`, { ...config, position, direction }, scheme);
    }
    if (variant === "modal") add(`top/${scheme}`, { ...config, top: true }, scheme);
    for (const state of ["hover", "pressed", "focus"] as const) add(`${state}/${scheme}`, config, scheme, 0, state);
  }
  for (const density of [-1,-2,-3]) add(`density/${density}`, config, "light", density);
  add("max-width", { ...config, width: 600 });
  // The detached case carries the scope the detached tokens name.
  if (variant === "modal") add("detached", { ...config, detached: true, scope: "detached" });
  add("no-close", { ...config, noClose: true });
  if (variant !== "standard") continue;
  cases.push({
    id: "standard/probe/headline", mount, config, properties, before: 480,
    parts: [...parts, ...divider, part("label-text", `${prefix}title`)],
    declaredGaps: [{
      part: "surface-tint-layer",
      reason: "The docked sheet paints its surface directly without a separate tint layer.",
      disposition: "literal",
    }],
  });
  for (const state of ["hover", "focus", "pressed"] as const) {
    cases.push({
      id: `standard/probe/action/${state}`, mount, config: { ...config, action: true },
      properties, state, before: 480,
      parts: [
        part("stateTarget", action), ...parts, ...divider, part("action", `${action} .mtrl-button__text`),
        state === "pressed" ? part("action.state-layer", actionRipple) : part("action.state-layer", action, "::before"),
        ...interaction("verifiedState", action, state),
      ],
      stateProbe: {
        target: { selector: action, document: true },
        ...(state === "pressed" && { marker: { selector: actionRipple, document: true } }),
      },
    });
  }
}

await runFieldFixture("side-sheet", cases, id => [
  "viewport", "surface", "header", "title", "content",
  ...(id.startsWith("standard/") ? ["divider"] : []),
  ...(id.endsWith("no-close") ? [] : ["close", "icon"]),
  ...(id.includes("/probe/action/") ? ["action", "action.state-layer"] : []),
  ...(id.startsWith("modal/") ? [id.includes("/top/") ? "backdrop" : "scrim"] : []),
], selectFixtureCases(cases).some(row => row.id.includes("/probe/action/")));
