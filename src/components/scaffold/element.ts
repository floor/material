// src/components/scaffold/element.ts
//
// `<m-scaffold>`: the scaffold as an element. It is not in the element
// registry, so the default bundles do not carry it: an app imports this entry
// and `material/elements/css/scaffold`, and calls `defineScaffold()`.
//
// Its shadow tree is fixed markup with a slot in every region and every pane,
// so a server can write it (`scaffoldTree`) and the element keeps the nodes it
// finds: it wires them and builds nothing again. A pane scrolled before the
// script arrives stays scrolled, and its cell is the same node afterwards.
// The root does not delegate focus: a server writes
// `<template shadowrootmode="open">` and nothing more.
import { PREFIX } from "../../core/config";
import { DEFAULT_BREAKPOINT_PROFILE, profileKey, watchBreakpointProfile, type BreakpointProfile } from "../../core/layout/breakpoints";
import { warnDev } from "../../core/utils/warn";
import type { ComponentSpec } from "../../elements/adapter";
import { applyStyles, DEFAULT_PREFIX, registerStyles, styleText } from "../../elements/styles";
import { createController, labelPane, marginsOf, paneLabel, paneOrder, SUPPORTING_POSITIONS, updateGeometryOf, type ScaffoldController } from "../../core/layout/scaffold/controller";
import { createDragHandle, defaultHandleLabel, parsePaneWidth, parseResizeMode, parseResizeToggle, parseSnapAnchors, type DragHandleController, type DragHandleOptions } from "../../core/layout/scaffold/drag-handle";
import { planLayout, type LayoutGeometry } from "../../core/layout/scaffold/geometry";
import { LAYOUT_ATTRIBUTE, layoutRules, ORDINAL_ATTRIBUTE, PANE_NAME_ATTRIBUTE, SELECTED_ORDINAL_ATTRIBUTE, type LayoutRules } from "../../core/layout/scaffold/layout-rules";
import { parseLayoutAttribute, presetNameOf, resolveLayout, serializeLayout, type LayoutDefinition, type PresetLayoutDefinition } from "../../core/layout/scaffold/layouts";
import { createPaneBannerRoles, declaredPaneBars, paneBarSlots, PANE_BARS, PANE_BAR_EDGES } from "../../core/layout/scaffold/pane-bars";
import { EXTRA_WIDTH, extraWidthOption, FIXED_PANE_WIDTH, frameLayoutWidth, INITIAL_WIDTHS_ATTRIBUTE, paneWidth, paneWidths, TWO_PANE_MIN_WIDTH, warnPaneWidth, WIDTHS_ATTRIBUTE, widthKey, type PaneWidths } from "../../core/layout/scaffold/pane-widths";
import { acquireLayoutRules, acquirePaneWidths } from "../../core/layout/scaffold/width-sheets";
import { openedBeforeScaffold } from "./rail-start";
import type { ScaffoldEvents, ScaffoldLayout, ScaffoldMargins, ScaffoldPane, ScaffoldPaneRequest, ScaffoldPaneResizeDetail, ScaffoldResizeMode, ScaffoldResizeToggle, ScaffoldRulers, ScaffoldSize, ScaffoldSnapAnchor } from "../../core/layout/scaffold/types";

const blockClass = (): string => `${PREFIX}-scaffold`;
const HOST = "host:scaffold";
const STYLES = [HOST, "scaffold"] as const;
type Side = (typeof SUPPORTING_POSITIONS)[number];

/** The host fills the box it is given; the tree inside does the rest. */
export const SCAFFOLD_HOST_STYLES = ":host{display:block;block-size:100%;min-block-size:0}";

const sideOf = (value: string | null | undefined): Side =>
  (SUPPORTING_POSITIONS as readonly string[]).includes(value ?? "") ? (value as Side) : "trailing";
/** The pane a value names in a layout, or its home. */
const paneOf = (plan: LayoutGeometry, value: string | null | undefined): string =>
  value && plan.ordinals.has(value) ? value : plan.home;
// A carriage return is written as a character reference, as the default
// renderer writes attribute text: the parser would turn a literal one into LF.
const escape = (text: string): string => text.replace(/[&<"\r]/g, (c) => `&#${c.charCodeAt(0)};`);

const PANE_NAMES: readonly ScaffoldPane[] = ["list", "detail", "main", "supporting", "feed", "primary", "secondary"];
const ALIGN_PANE_BARS = "align-pane-bars";

/** What the tree is made from: the host's attributes, by name. */
export interface ScaffoldTreeOptions {
  layout?: string | LayoutDefinition | null;
  pane?: string | null;
  supportingPosition?: string | null;
  /** The name of a pane for assistive technology, by pane. */
  labels?: Partial<Record<string, string | null>>;
  widths?: PaneWidths;
  resizable?: boolean;
  paneWidth?: number;
  handleLabel?: string | null;
  margins?: string | null;
  safeAreas?: boolean;
  reflow?: boolean;
  /** Aligns all panes to the pane-bar rows even when only one pane has a bar. */
  alignPaneBars?: boolean;
  /** Only the pane-bar slots to emit in this tree. */
  paneBars?: ReadonlySet<string>;
  extraOpen?: boolean;
  extraWidth?: number;
  /** Optional breakpoint-driven navigation swap (`"auto"`). Omitted by default. */
  navigation?: string | null;
}

const treePlan = (options: ScaffoldTreeOptions): LayoutGeometry => {
  const layout = options.layout;
  return planLayout(typeof layout === "string" ? parseLayoutAttribute(layout) : resolveLayout(layout), options.widths);
};

const panePartClass = (plan: LayoutGeometry, name: string, part: "pane" | "pane-bar", edge?: "top" | "bottom"): string => {
  const block = `${blockClass()}__${part}`;
  return block + (edge ? ` ${block}--${edge}` : "") + (plan.preset ? ` ${block}--${name}` : "");
};

const identifyPane = (node: HTMLElement, plan: LayoutGeometry, name: string, part: "pane" | "pane-bar", edge?: "top" | "bottom"): void => {
  node.className = panePartClass(plan, name, part, edge);
  if (plan.preset) {
    node.removeAttribute(ORDINAL_ATTRIBUTE);
    node.removeAttribute(PANE_NAME_ATTRIBUTE);
  } else {
    node.setAttribute(ORDINAL_ATTRIBUTE, String(plan.ordinals.get(name)));
    node.setAttribute(PANE_NAME_ATTRIBUTE, name);
  }
};

/**
 * The scaffold's shadow tree as markup: the regions and the panes of the
 * layout, each with its slot, in the order they are on screen. The element
 * builds the same cells with DOM calls when it finds none; a server writes
 * this string inside `<template shadowrootmode="open">`, after the stylesheet.
 */
export const scaffoldTree = (
  options: ScaffoldTreeOptions = {},
  plan = treePlan(options),
  rules = plan.preset ? undefined : layoutRules(plan),
  widthAttribute = (declarations: string) => ` style="${declarations}"`,
): string => {
  const side = sideOf(options.supportingPosition);
  const region = (name: string): string => `<div class="${blockClass()}__${name}"><slot name="${name}"></slot></div>`;
  const cell = (name: string): string => {
    const label = paneLabel(plan, name, options.labels && Object.hasOwn(options.labels, name) ? options.labels[name] : undefined);
    const naming = label === null ? "" : ` role="group" aria-label="${escape(label)}"`;
    const placement = plan.preset ? "" : ` ${ORDINAL_ATTRIBUTE}="${plan.ordinals.get(name)}" ${PANE_NAME_ATTRIBUTE}="${name}"`;
    const bar = (edge: "top" | "bottom"): string =>
      plan.ordinals.has(name) && options.paneBars?.has(`${name}-${edge}`)
        ? `<div class="${panePartClass(plan, name, "pane-bar", edge)}"${placement}><slot name="${name}-${edge}"></slot></div>`
        : "";
    return bar("top") +
      `<div class="${panePartClass(plan, name, "pane")}"${placement} tabindex="-1"${naming}><slot name="${name}"></slot></div>` +
      bar("bottom");
  };
  const widths = options.widths && plan.preset && plan.resize ? ` ${WIDTHS_ATTRIBUTE}="${escape(widthKey(options.widths, plan.breakpoints))}"` : "";
  const resizable = options.resizable && plan.resize;
  const userWidth = resizable ? parsePaneWidth(options.paneWidth) : undefined;
  const resizeAttrs = resizable
    ? ` data-resizable=""${userWidth !== undefined ? ` data-user-width=""${resizable.kind === "fixed" && userWidth === 0 ? ' data-collapsed="true"' : ""}` : ""}`
    : "";
  const controlled = plan.controlledPane;
  const controlledLabel = controlled ? paneLabel(plan, controlled, options.labels && Object.hasOwn(options.labels, controlled) ? options.labels[controlled] : undefined) : null;
  const handleHtml = resizable
    ? `<div class="${blockClass()}__handle" role="separator" tabindex="0" aria-orientation="vertical" aria-label="${escape(options.handleLabel?.trim() || defaultHandleLabel(plan, controlledLabel))}"><span class="${blockClass()}__handle-pill" aria-hidden="true"></span></div>`
    : "";
  const ordered = paneOrder(plan, side);
  const body = ordered.length > 1 && handleHtml
    ? cell(ordered[0]!) + handleHtml + cell(ordered[1]!)
    : ordered.map(cell).join("");
  const align = options.alignPaneBars ? ` data-align-pane-bars=""` : "";
  const marginMode = marginsOf(options.margins);
  const marginAttr = marginMode !== "standard" ? ` data-margins="${marginMode}"` : "";
  const safeAttr = options.safeAreas ? ` data-safe-areas=""` : "";
  const reflowAttr = options.reflow ? ' data-reflow=""' : "";
  const extra = plan.preset && ordered.length === 2 && options.extraOpen;
  const extraWidth = extra ? paneWidth(options.extraWidth) : undefined;
  const extraAttr = extra ? ' data-extra-open=""' : "";
  const inlineWidths = [
    userWidth === undefined ? "" : `--${PREFIX}-scaffold-user-width:${userWidth}px`,
    extraWidth === undefined ? "" : `${extraWidthOption()}:${extraWidth}px`,
  ].filter(Boolean).join(";");
  const widthAttr = inlineWidths ? widthAttribute(inlineWidths) : "";
  const navAttr = options.navigation === "auto" ? ' data-navigation="auto"' : "";
  const selected = paneOf(plan, options.pane);
  const layoutAttr = rules
    ? ` ${LAYOUT_ATTRIBUTE}="${rules.key}" ${SELECTED_ORDINAL_ATTRIBUTE}="${plan.ordinals.get(selected)}"`
    : ` data-layout="${plan.preset}" data-pane="${selected}"`;
  return `<div class="${blockClass()}"${layoutAttr}${plan.flippable ? ` data-supporting="${side}"` : ""}${widths}${resizeAttrs}${align}${marginAttr}${safeAttr}${reflowAttr}${navAttr}${extraAttr}${widthAttr}>` +
    region("leading") + region("top") + region("top-rail") +
    `<div class="${blockClass()}__area"><div class="${blockClass()}__panes"><div class="${blockClass()}__grid"><div class="${blockClass()}__state"></div>` +
    body + (extra ? cell("extra") : "") +
    `</div></div></div>` + region("trailing") + region("bottom-rail") + region("bottom") + `</div>`;
};

const placePaneCell = (doc: Document, plan: LayoutGeometry, name: string, label?: string | null): HTMLElement => {
  const node = doc.createElement("div");
  identifyPane(node, plan, name, "pane");
  node.setAttribute("tabindex", "-1");
  labelPane(node, paneLabel(plan, name, label));
  const content = doc.createElement("slot");
  content.name = name;
  node.append(content);
  return node;
};

/** The same cells as the string, built with DOM calls. */
const placeTree = (doc: Document, options: ScaffoldTreeOptions, plan: LayoutGeometry, rules: LayoutRules | undefined): HTMLElement => {
  const side = sideOf(options.supportingPosition);
  const slot = (name: string): HTMLElement => {
    const node = doc.createElement("slot");
    node.setAttribute("name", name);
    return node;
  };
  const regionNode = (name: string): HTMLElement => {
    const node = doc.createElement("div");
    node.className = `${blockClass()}__${name}`;
    node.append(slot(name));
    return node;
  };
  const cell = (name: string): HTMLElement[] => {
    const bar = (edge: "top" | "bottom"): HTMLElement | null => {
      if (!options.paneBars?.has(`${name}-${edge}`)) return null;
      const node = doc.createElement("div");
      identifyPane(node, plan, name, "pane-bar", edge);
      node.append(slot(`${name}-${edge}`));
      return node;
    };
    const node = placePaneCell(doc, plan, name, options.labels?.[name]);
    return [bar("top"), node, bar("bottom")].filter((el): el is HTMLElement => el !== null);
  };
  const block = (name: string, children: Node[]): HTMLElement => {
    const node = doc.createElement("div");
    node.className = `${blockClass()}__${name}`;
    node.append(...children);
    return node;
  };
  const root = doc.createElement("div");
  root.className = blockClass();
  const selected = paneOf(plan, options.pane);
  if (rules) {
    root.setAttribute(LAYOUT_ATTRIBUTE, rules.key);
    root.setAttribute(SELECTED_ORDINAL_ATTRIBUTE, String(plan.ordinals.get(selected)));
  } else if (plan.preset) {
    root.setAttribute("data-layout", plan.preset);
    root.setAttribute("data-pane", selected);
  }
  if (plan.flippable) root.setAttribute("data-supporting", side);
  if (options.alignPaneBars) root.setAttribute("data-align-pane-bars", "");
  const marginMode = marginsOf(options.margins);
  if (marginMode !== "standard") root.setAttribute("data-margins", marginMode);
  if (options.safeAreas) root.setAttribute("data-safe-areas", "");
  if (options.reflow) root.setAttribute("data-reflow", "");
  if (options.navigation === "auto") root.setAttribute("data-navigation", "auto");
  root.append(
    regionNode("leading"),
    regionNode("top"),
    regionNode("top-rail"),
    block("area", [block("panes", [block("grid", [block("state", []), ...paneOrder(plan, side).flatMap(cell)])])]),
    regionNode("trailing"),
    regionNode("bottom-rail"),
    regionNode("bottom"),
  );
  return root;
};

const PANE_TOP_BARS = PANE_NAMES.map((name) => `${name}-top`);

/**
 * The rule that puts an app bar in the `top` region in the flow, so the panes
 * start under it: the bar lies over its container otherwise. It is a rule of
 * the scope the scaffold stands in (the page, or an app's own shadow root),
 * because the bar is the app's node there, slotted directly or inside one
 * wrapper as an adapter writes it. A bar nested in that bar, or inside a pane,
 * is not matched.
 *
 * The element adopts it into that scope when it connects. A server-rendered
 * page writes it in a `<style>` of the same scope, so the bar is in the flow
 * before any script runs. A server needs the pane-bar rules only for the
 * declared slots, while the connected element also supports dynamic bars.
 * When writing markup by hand, pass `auto` for `navigation="auto"` to let
 * the rail open before scripts run. Otherwise it opens only on upgrade.
 */
export const scaffoldPageRules = (prefix: string = DEFAULT_PREFIX, paneBars?: string | readonly string[], auto = false): string =>
  pageRules(prefix, paneBars) + (auto ? pairRule(prefix) : "");

// Only a direct pair counts. The rail combines this with the frame's width signal.
const pairRule = (prefix: string): string =>
  `${prefix}-scaffold[navigation=auto]:has(>[slot=bottom])>${prefix}-navigation-rail[slot=leading]{--${PREFIX}-navigation-rail-pair:yes}`;

const pageRules = (prefix: string, paneBars?: string | readonly string[], dynamic = false): string => {
  const scaffold = `${prefix}-scaffold`;
  const bar = `${prefix}-app-bar`;
  const declared = typeof paneBars === "string" ? declaredPaneBars(paneBars) : new Set(paneBars);
  const top = [...declared].filter((name) => /^[a-z][a-z0-9-]*-top$/.test(name));
  const hosts = [`${scaffold}>${bar}[slot=top]`, `${scaffold}>:not(${bar})[slot=top]>${bar}`];
  if (top.length) {
    const slots = `:is(${top.map((name) => `[slot=${name}]`).join()})`;
    hosts.push(`${scaffold}>${bar}${slots}`, `${scaffold}>:not(${bar})${slots}>${bar}`);
  }
  if (dynamic) {
    const custom = `${scaffold}[layout^="{"]`;
    const topSlot = '[slot$="-top"]';
    hosts.push(`${custom}>${bar}${topSlot}`, `${custom}>:not(${bar})${topSlot}>${bar}`);
  }
  const part = hosts.map((host) => `:where(${host})::part(top-app-bar)`).join();
  const preview = hosts.map((host) => `${host}:not(:defined)`).join();
  // Relative in flow keeps the bar the containing block for its centred title;
  // z-index stays auto so the bar forms no stacking context. :where lowers the
  // host specificity so a page rule m-app-bar::part(top-app-bar) still wins.
  return `${part}{position:relative;z-index:auto}${preview}{position:static}`;
};

// A constructed stylesheet belongs to the document whose constructor made it.
const pageSheets = new WeakMap<Document, Map<string, CSSStyleSheet>>();
const pageFallbacks = new WeakMap<Document | ShadowRoot, Set<string>>();
/** Installs the page rule in the root a scaffold stands in, once per prefix. */
const adoptPageRules = (host: HTMLElement, pair = false): void => {
  const scope = host.getRootNode() as Document | ShadowRoot;
  const page = host.ownerDocument;
  const prefix = host.localName.slice(0, -TAG.length - 1);
  const key = pair ? prefix + ":auto" : prefix;
  if (pageFallbacks.get(scope)?.has(key)) return;
  const rules = () => pair ? pairRule(prefix) : pageRules(prefix, PANE_TOP_BARS, true);
  try {
    const Sheet = page.defaultView?.CSSStyleSheet;
    const adopted = scope.adoptedStyleSheets;
    if (Sheet && adopted) {
      const sheets = pageSheets.get(page) ?? new Map<string, CSSStyleSheet>();
      pageSheets.set(page, sheets);
      let sheet = sheets.get(key);
      if (!sheet) {
        sheet = new Sheet();
        sheet.replaceSync(rules());
        sheets.set(key, sheet);
      }
      if (!adopted.includes(sheet)) scope.adoptedStyleSheets = [...adopted, sheet];
      return;
    }
  } catch {
    // A scope that refuses constructed sheets can still use the page rule.
  }
  const style = page.createElement("style");
  style.textContent = rules();
  (scope === page ? page.head ?? page.documentElement : scope).appendChild(style);
  const prefixes = pageFallbacks.get(scope) ?? new Set<string>();
  prefixes.add(key);
  pageFallbacks.set(scope, prefixes);
};

/** The request before the selected pane changes: cancelable. */
export type ScaffoldPaneRequestEvent<Name extends string = ScaffoldPane> = CustomEvent<{ pane: Name; from: Name }>;
/** The optional extra pane belongs to preset layouts. */
export type ScaffoldLayoutExtra<Name extends string, Layout = unknown> =
  ScaffoldPane extends Name ? "extra" : Layout extends PresetLayoutDefinition ? "extra" : never;
export type ScaffoldPaneChangeEvent<Name extends string = ScaffoldPane, Extra extends "extra" = ScaffoldLayoutExtra<Name>> =
  CustomEvent<ScaffoldEvents<Name, Extra>["panechange"]>;
export type ScaffoldSizeChangeEvent = CustomEvent<{ size: ScaffoldSize }>;
export type ScaffoldPaneResizeEvent = CustomEvent<ScaffoldPaneResizeDetail>;

type DefaultPaneNames<Name extends string> = [Name, ScaffoldPane] extends [ScaffoldPane, Name] ? true : false;

export interface ScaffoldElement<Name extends string = ScaffoldPane, Extra extends "extra" = ScaffoldLayoutExtra<Name>> extends HTMLElement {
  /** The reflected layout. The default element type reads a preset name. */
  get layout(): DefaultPaneNames<Name> extends true ? ScaffoldLayout : ScaffoldLayout | LayoutDefinition<Name>;
  set layout(value: ScaffoldLayout | (DefaultPaneNames<Name> extends true ? PresetLayoutDefinition<Name> : LayoutDefinition<Name>));
  /** The selected pane. Writing it, or the `pane` attribute, changes it without asking and without an event. */
  pane: Name;
  /** The side of the supporting pane. The `supporting-position` attribute. */
  supportingPosition: Side;
  /** Optional preset frame threshold in CSS pixels. Custom layouts set `shows.two`. */
  twoPaneMinWidth: number | undefined;
  /** Optional preset fixed width in CSS pixels. Custom layouts set a pane's `width`. */
  fixedPaneWidth: number | undefined;
  /** Whether the drag handle is enabled. */
  resizable: boolean;
  /** Persistent or temporary resize mode. */
  resizeMode: ScaffoldResizeMode;
  /** Controlled pane width in CSS pixels (`0` when collapsed). */
  paneWidth: number | undefined;
  /** Snap anchors (`true`, `false`, or array of pixel widths / `"center"`). */
  snapAnchors: boolean | readonly ScaffoldSnapAnchor[] | undefined;
  /** Gesture that toggles layout sizes on the handle. */
  resizeToggle: ScaffoldResizeToggle;
  /** Accessible name of the drag handle. */
  handleLabel: string | undefined;
  /** Request the optional trailing pane when the extra-large scaffold has room. */
  extraOpen: boolean;
  /** Width of the extra pane in CSS pixels. */
  extraWidth: number | undefined;
  /** Margin ruler density: `"compact"`, `"standard"` (default), or `"wide"`. */
  margins: ScaffoldMargins;
  /** Pad the scaffold frame by `env(safe-area-inset-*)`. Default `false`. */
  safeAreas: boolean;
  reflow: boolean;
  /** Publish measured CSS rulers after upgrade, for example `var(--mtrl-scaffold-rail-edge, 0px)`. */
  measureRulers: boolean;
  /** Aligns all panes to the pane-bar rows even when only one pane has a bar. */
  alignPaneBars: boolean;
  /** Declared pane-bar rows, reflected as a space-separated `pane-bars` attribute. */
  paneBars: readonly string[];
  /** Optional breakpoint-driven navigation swap (`"auto"`). Default `null` (off). */
  navigation: "auto" | null;
  /** The size class of the frame; also the `size` attribute, which the element writes. */
  readonly size: ScaffoldSize;
  /** The panes shown, in the order they are on screen. */
  readonly visible: (Name | Extra)[];
  /** Cached layout rulers from the scaffold's ResizeObserver (never forces layout). */
  readonly rulers: ScaffoldRulers<Name, Extra>;
  /** Asks (`panerequest`, cancelable), then shows the pane; true when the scaffold changed it. */
  show: (pane: Name) => boolean;
  /** Asks, then shows the layout's home pane. */
  dismiss: () => boolean;
  /** Current user-resized pane width in px (`0` when collapsed), or `null` at default. */
  getPaneWidth: () => number | null;
  /** Programmatically sets or resets (`null`) the controlled pane width. */
  setPaneWidth: (width: number | null) => void;
}

const TAG = "scaffold";
const RESIZE_ATTRIBUTES = ["resizable", "resize-mode", "pane-width", "snap-anchors", "resize-toggle", "handle-label"] as const;

const text = { type: "string" } as const;
const number = { type: "number" } as const;
const boolean = { type: "boolean" } as const;

/**
 * What an adapter reads of the element: the attributes an app writes, `pane`
 * as the one live property (its attribute is its default), the events and the
 * slots. `size`, `visible` and `rulers` are the element's to say, so they are not here.
 * The element does not read this object: an app with no adapter does not carry it.
 */
export const scaffoldSpec = {
  name: "scaffold",
  model: "pane",
  attributes: {
    layout: text, pane: text, "supporting-position": text,
    [TWO_PANE_MIN_WIDTH]: number, [FIXED_PANE_WIDTH]: number,
    resizable: boolean, "resize-mode": text, "pane-width": number, "snap-anchors": text, "resize-toggle": text, "handle-label": text,
    [ALIGN_PANE_BARS]: boolean,
    /** Declare a bar to render it before upgrade. A declaration reserves its row even without a child. */
    [PANE_BARS]: { type: "tokens" },
    "extra-open": boolean, [EXTRA_WIDTH]: number, "extra-label": text,
    margins: text, "safe-areas": boolean, reflow: boolean,
    /** Measured CSS rulers become available after upgrade. Use `var(--mtrl-scaffold-rail-edge, 0px)` for a fallback. */
    "measure-rulers": boolean,
    /** Optional breakpoint-driven navigation swap (`"auto"`). */
    navigation: text,
    "list-label": text, "detail-label": text, "main-label": text, "supporting-label": text, "feed-label": text, "primary-label": text, "secondary-label": text,
  },
  properties: { pane: {} },
  events: {
    panerequest: {} as { detail: (payload: never) => Pick<ScaffoldPaneRequest, "pane" | "from"> },
    panechange: {} as { detail: (payload: never) => ScaffoldEvents["panechange"] },
    sizechange: {} as { detail: (payload: never) => ScaffoldEvents["sizechange"] },
    paneresize: {} as { detail: (payload: never) => ScaffoldPaneResizeDetail },
  },
  slots: [
    "leading", "top", "top-rail", "trailing", "bottom-rail", "bottom",
    "list", "detail", "main", "supporting", "feed", "primary", "secondary", "extra",
    "list-top", "list-bottom", "detail-top", "detail-bottom",
    "main-top", "main-bottom", "supporting-top", "supporting-bottom",
    "feed-top", "feed-bottom", "primary-top", "primary-bottom", "secondary-top", "secondary-bottom",
  ],
} as const satisfies ComponentSpec;

/** Adapter event details for the pane names supplied by a layout definition. */
export type ScaffoldAdapterSpec<Name extends string, Extra extends "extra" = ScaffoldLayoutExtra<Name>> = Omit<typeof scaffoldSpec, "events"> & {
  events: {
    [K in keyof ScaffoldEvents<Name, Extra>]: {
      detail: (payload: never) => K extends "panerequest"
        ? Pick<ScaffoldPaneRequest<Name>, "pane" | "from">
        : ScaffoldEvents<Name, Extra>[K];
    };
  };
};

const createScaffoldClass = (): CustomElementConstructor => {
  class Scaffold extends HTMLElement {
    static observedAttributes = Object.keys(scaffoldSpec.attributes);

    #controller: ScaffoldController<string> | null = null;
    #dragHandle: DragHandleController | null = null;
    #tree: HTMLElement | null = null;
    #reflection: readonly [string, string] | null = null;
    #widths: { key: string; navigation: boolean; release?: () => void } | undefined;
    #layoutSheet: { key: string; release?: () => void } | undefined;
    #layoutText: string | null | undefined;
    #definition: LayoutDefinition = resolveLayout(null);
    #breakpoints: BreakpointProfile = DEFAULT_BREAKPOINT_PROFILE;
    #profileWatch: (() => void) | null = null;
    #plan = planLayout(this.#definition);
    #widthInputs: PaneWidths | undefined;
    #warnedWidth = false;
    #childObserver: MutationObserver | null = null;
    #paneBanners = createPaneBannerRoles();
    #navFocus: { from: HTMLElement; id: string } | null = null;
    #navSyncing = false;
    #navInitialized = false;
    #navCleanup: (() => void) | null = null;

    constructor() {
      super();
      // A declarative root is kept as it is: attaching another would empty it.
      if (!this.shadowRoot) this.attachShadow({ mode: "open" });
    }

    connectedCallback(): void {
      // A property set before the element was defined shadows the accessor.
      const self = this as unknown as Record<string, unknown>;
      for (const name of ["layout", "pane", "supportingPosition", "twoPaneMinWidth", "fixedPaneWidth", "resizable", "resizeMode", "paneWidth", "snapAnchors", "resizeToggle", "handleLabel", "extraOpen", "extraWidth", "margins", "safeAreas", "reflow", "measureRulers", "alignPaneBars", "paneBars", "navigation"]) {
        if (Object.hasOwn(this, name)) {
          const value = self[name];
          delete self[name];
          self[name] = value;
        }
      }
      this.#wire();
      adoptPageRules(this);
    }

    #watchProfile(): void {
      this.#profileWatch?.();
      this.#profileWatch = null;
      const frame = this.#tree ?? this;
      this.#profileWatch = watchBreakpointProfile(frame, PREFIX, this.#breakpoints, profile => this.#applyBreakpoints(profile), { defer: true });
    }

    #applyBreakpoints(profile: BreakpointProfile): void {
      if (profileKey(profile) === profileKey(this.#breakpoints)) return;
      this.#breakpoints = profile;
      if (!this.#tree) return;
      this.#preparePlan(profile);
      const plan = this.#plan;
      updateGeometryOf(this.#tree, plan);
      this.#applyLayoutRules(plan.preset ? undefined : layoutRules(plan));
      this.#applyWidths();
      if (this.navigation === "auto") this.#syncNavSwap(this.#controller?.getSize() ?? this.size);
      this.#dragHandle?.syncLayout();
    }

    disconnectedCallback(): void {
      this.#profileWatch?.();
      this.#profileWatch = null;
      this.#dragHandle?.destroy();
      this.#dragHandle = null;
      this.#childObserver?.disconnect();
      this.#childObserver = null;
      this.#paneBanners.clear();
      this.#navCleanup?.();
      this.#navCleanup = null;
      this.#navFocus = null;
      this.#navInitialized = false;
      this.#controller?.destroy();
      this.#controller = null;
      this.#widths?.release?.();
      this.#widths = undefined;
      this.#layoutSheet?.release?.();
      this.#layoutSheet = undefined;
    }

    attributeChangedCallback(name: string, _old: string | null, value: string | null): void {
      const controller = this.#controller;
      // A subclass may have made another write before passing this reaction on.
      if (!controller || this.getAttribute(name) !== value) return;
      if (name === "layout") this.#wire();
      else if (name === "pane") {
        const current = controller.getPane();
        // A nested app write can even repeat the reflected value after removing
        // it. It is a new command if the pane in force has changed in between.
        if (this.#reflection?.[0] === name && this.#reflection[1] === value && value === current) return;
        const next = value ?? this.#plan.home;
        if (this.#plan.ordinals.has(next)) controller.setPane(next);
        else {
          controller.setPane(next); // Warn about the invalid input.
          if (this.#controller === controller && this.getAttribute(name) === value) this.#reflect(name, controller.getPane());
        }
      } else if (name === TWO_PANE_MIN_WIDTH || name === FIXED_PANE_WIDTH) {
        this.#preparePlan();
        this.#applyWidths();
        if (this.navigation === "auto") this.#syncNavSwap(controller.getSize());
      } else if (name === PANE_BARS) {
        this.#syncPaneBars();
      } else if (name === ALIGN_PANE_BARS) {
        if (this.#tree) {
          if (value !== null) this.#tree.setAttribute("data-align-pane-bars", "");
          else this.#tree.removeAttribute("data-align-pane-bars");
        }
      } else if (name === "extra-open" || name === EXTRA_WIDTH) {
        this.#updateExtra();
      } else if (name === "margins") {
        this.#applyRulerAttrs();
      } else if (name === "safe-areas") {
        this.#applyRulerAttrs();
      } else if (name === "reflow") {
        this.#tree?.toggleAttribute("data-reflow", value !== null);
      } else if (name === "measure-rulers") {
        controller.setMeasureRulers(value !== null);
      } else if (name === "navigation") {
        this.#applyNavAttr();
        this.#applyWidths();
        this.#setupNavListeners();
        this.#syncNavSwap(controller.getSize());
      } else if (name === "supporting-position") {
        // As written, so that a side that is not one is said; on another layout a side is not a fault.
        if (this.#plan.flippable) {
          controller.setSupportingPosition((value ?? "trailing") as Side);
          this.#dragHandle?.syncLayout();
        }
      } else if ((RESIZE_ATTRIBUTES as readonly string[]).includes(name)) {
        this.#syncResize(name);
      } else {
        const pane = name.slice(0, -6);
        const cell = this.#cell(pane);
        if (cell && this.#plan.preset) this.#labelCell(cell, pane);
        if (this.#dragHandle && pane === this.#plan.controlledPane) {
          this.#dragHandle.update({ controlledPaneLabel: this.#paneLabel(pane) });
        }
      }
    }

    #readDefinition(): LayoutDefinition {
      const text = this.getAttribute("layout");
      if (text !== this.#layoutText) {
        this.#layoutText = text;
        try {
          this.#definition = parseLayoutAttribute(text);
        } catch (error) {
          warnDev("Scaffold", `invalid layout: ${error instanceof Error ? error.message : String(error)}`);
          this.#definition = resolveLayout(null);
        }
      }
      return this.#definition;
    }

    #preparePlan(breakpoints: BreakpointProfile = this.#breakpoints): void {
      const definition = this.#readDefinition();
      const preset = presetNameOf(definition);
      const min = this.getAttribute(TWO_PANE_MIN_WIDTH) ?? undefined;
      const fixed = this.getAttribute(FIXED_PANE_WIDTH) ?? undefined;
      this.#widthInputs = preset ? paneWidths(min, fixed, () => this.#warnWidth()) : undefined;
      if (!preset && (min !== undefined || fixed !== undefined) && !this.#warnedWidth) {
        this.#warnedWidth = true;
        warnDev("Scaffold", "custom pane widths and thresholds come from defineLayout()");
      }
      this.#plan = planLayout(definition, this.#widthInputs, breakpoints);
    }

    get layout(): ScaffoldLayout | LayoutDefinition {
      const definition = this.#readDefinition();
      return presetNameOf(definition) ?? definition;
    }
    set layout(value: ScaffoldLayout | LayoutDefinition) {
      const serialized = serializeLayout(value);
      if (serialized !== undefined) this.setAttribute("layout", serialized);
    }

    get pane(): string {
      return this.#controller?.getPane() ?? paneOf(planLayout(this.#readDefinition()), this.getAttribute("pane"));
    }
    set pane(value: string) {
      if (value !== this.pane) this.setAttribute("pane", value);
    }

    get supportingPosition(): Side {
      // A detached tree retains its cells, but its side is no longer in force.
      return sideOf((this.#controller && this.#tree?.getAttribute("data-supporting")) ?? this.getAttribute("supporting-position"));
    }
    set supportingPosition(value: Side) {
      this.setAttribute("supporting-position", value);
    }

    get twoPaneMinWidth(): number | undefined {
      return paneWidth(this.getAttribute(TWO_PANE_MIN_WIDTH));
    }
    set twoPaneMinWidth(value: number | undefined) {
      this.#setWidth(TWO_PANE_MIN_WIDTH, value);
    }

    get fixedPaneWidth(): number | undefined {
      return paneWidth(this.getAttribute(FIXED_PANE_WIDTH));
    }
    set fixedPaneWidth(value: number | undefined) {
      this.#setWidth(FIXED_PANE_WIDTH, value);
    }

    get resizable(): boolean {
      return this.hasAttribute("resizable");
    }
    set resizable(value: boolean) {
      if (value) this.setAttribute("resizable", "");
      else this.removeAttribute("resizable");
    }

    get resizeMode(): ScaffoldResizeMode {
      return parseResizeMode(this.getAttribute("resize-mode"));
    }
    set resizeMode(value: ScaffoldResizeMode) {
      this.setAttribute("resize-mode", value);
    }

    get paneWidth(): number | undefined {
      return parsePaneWidth(this.getAttribute("pane-width"));
    }
    set paneWidth(value: number | undefined) {
      const parsed = parsePaneWidth(value);
      if (parsed === undefined) this.removeAttribute("pane-width");
      else this.setAttribute("pane-width", String(parsed));
    }

    get snapAnchors(): boolean | readonly ScaffoldSnapAnchor[] | undefined {
      if (!this.hasAttribute("snap-anchors")) return undefined;
      return parseSnapAnchors(this.getAttribute("snap-anchors")) ?? false;
    }
    set snapAnchors(value: boolean | readonly ScaffoldSnapAnchor[] | undefined) {
      if (value === undefined || value === false) this.removeAttribute("snap-anchors");
      else if (value === true) this.setAttribute("snap-anchors", "true");
      else this.setAttribute("snap-anchors", value.join(","));
    }

    get resizeToggle(): ScaffoldResizeToggle {
      return parseResizeToggle(this.getAttribute("resize-toggle"));
    }
    set resizeToggle(value: ScaffoldResizeToggle) {
      this.setAttribute("resize-toggle", value);
    }

    get handleLabel(): string | undefined {
      return this.getAttribute("handle-label") ?? undefined;
    }
    set handleLabel(value: string | undefined) {
      if (value === undefined) this.removeAttribute("handle-label");
      else this.setAttribute("handle-label", value);
    }

    getPaneWidth(): number | null {
      return this.#dragHandle?.getPaneWidth() ?? null;
    }

    setPaneWidth(width: number | null): void {
      this.#dragHandle?.setPaneWidth(width);
    }

    #ensureHandle(tree: HTMLElement): HTMLElement {
      const existing = tree.querySelector<HTMLElement>(`.${blockClass()}__handle`);
      if (existing) return existing;
      const grid = tree.querySelector<HTMLElement>(`.${blockClass()}__grid`) as HTMLElement;
      const handle = this.ownerDocument.createElement("div");
      handle.className = `${blockClass()}__handle`;
      handle.setAttribute("role", "separator");
      handle.tabIndex = 0;
      handle.setAttribute("aria-orientation", "vertical");
      const controlled = this.#plan.controlledPane;
      const controlledLabel = controlled ? this.#paneLabel(controlled) : null;
      handle.setAttribute("aria-label", this.getAttribute("handle-label")?.trim() || defaultHandleLabel(this.#plan, controlledLabel));
      const pill = this.ownerDocument.createElement("span");
      pill.className = `${blockClass()}__handle-pill`;
      pill.setAttribute("aria-hidden", "true");
      handle.append(pill);
      const panes = grid.querySelectorAll<HTMLElement>(`.${blockClass()}__pane`);
      if (panes.length > 1) {
        const first = panes[0]!;
        const bottom = first.nextElementSibling;
        (bottom?.classList.contains(`${blockClass()}__pane-bar--bottom`) ? bottom : first).after(handle);
      }
      else grid.append(handle);
      return handle;
    }

    #syncResize(changedAttr?: string): void {
      const tree = this.#tree;
      if (!tree) return;
      const plan = this.#plan;
      const resizable = this.hasAttribute("resizable") && plan.resize !== null;
      const controlled = plan.controlledPane;
      const controlledPaneLabel = controlled ? this.#paneLabel(controlled) : null;
      if (!this.#dragHandle && resizable) {
        const part = (name: string): HTMLElement => tree.querySelector(`.${blockClass()}__${name}`) as HTMLElement;
        const cells = new Map(plan.names.map((name) => [name, this.#cell(name)!]));
        const handle = this.#ensureHandle(tree);
        const initial: DragHandleOptions = {
          resizable,
          resizeMode: parseResizeMode(this.getAttribute("resize-mode")),
          paneWidth: this.hasAttribute("pane-width") ? (parsePaneWidth(this.getAttribute("pane-width")) ?? null) : null,
          snapAnchors: this.hasAttribute("snap-anchors") ? (parseSnapAnchors(this.getAttribute("snap-anchors")) ?? false) : false,
          resizeToggle: parseResizeToggle(this.getAttribute("resize-toggle")),
          handleLabel: this.getAttribute("handle-label"),
          controlledPaneLabel,
          breakpoints: () => this.#breakpoints,
        };
        this.#dragHandle = createDragHandle(
          { root: tree, panes: part("panes"), grid: part("grid"), state: part("state"), cells, handle },
          plan,
          initial,
          (detail) => this.dispatchEvent(new CustomEvent("paneresize", { detail, bubbles: true, composed: true })),
        );
      } else if (this.#dragHandle) {
        const patch: DragHandleOptions = { controlledPaneLabel };
        if (!changedAttr || changedAttr === "resizable") patch.resizable = resizable;
        if (!changedAttr || changedAttr === "resize-mode") patch.resizeMode = parseResizeMode(this.getAttribute("resize-mode"));
        if (changedAttr === "pane-width") patch.paneWidth = this.hasAttribute("pane-width") ? (parsePaneWidth(this.getAttribute("pane-width")) ?? null) : null;
        if (!changedAttr || changedAttr === "snap-anchors") patch.snapAnchors = this.hasAttribute("snap-anchors") ? (parseSnapAnchors(this.getAttribute("snap-anchors")) ?? false) : false;
        if (!changedAttr || changedAttr === "resize-toggle") patch.resizeToggle = parseResizeToggle(this.getAttribute("resize-toggle"));
        if (!changedAttr || changedAttr === "handle-label") patch.handleLabel = this.getAttribute("handle-label");
        this.#dragHandle.update(patch);
      }
    }

    get paneBars(): readonly string[] {
      return [...declaredPaneBars(this.getAttribute(PANE_BARS))];
    }
    set paneBars(value: readonly string[]) {
      if (value?.length) this.setAttribute(PANE_BARS, value.join(" "));
      else this.removeAttribute(PANE_BARS);
    }

    get alignPaneBars(): boolean {
      return this.hasAttribute(ALIGN_PANE_BARS);
    }
    set alignPaneBars(value: boolean) {
      if (value) this.setAttribute(ALIGN_PANE_BARS, "");
      else this.removeAttribute(ALIGN_PANE_BARS);
    }

    get extraOpen(): boolean {
      return this.hasAttribute("extra-open");
    }
    set extraOpen(value: boolean) {
      this.toggleAttribute("extra-open", value);
    }

    get extraWidth(): number | undefined {
      return paneWidth(this.getAttribute(EXTRA_WIDTH));
    }
    set extraWidth(value: number | undefined) {
      this.#setWidth(EXTRA_WIDTH, value);
    }

    #updateExtra(): void {
      const tree = this.#tree;
      if (!tree || !this.#plan.preset || this.#plan.names.length !== 2) return;
      if (this.extraOpen && !this.#cell("extra")) {
        const cell = placePaneCell(this.ownerDocument, this.#plan, "extra", this.getAttribute("extra-label"));
        tree.querySelector(`.${blockClass()}__grid`)!.append(cell);
        this.#controller?.observeExtra(cell);
      }
      const width = this.extraWidth;
      if (width !== undefined) tree.style.setProperty(extraWidthOption(), `${width}px`);
      else tree.style.removeProperty(extraWidthOption());
      this.#controller?.setExtraOpen(this.extraOpen);
      this.#dragHandle?.syncLayout();
    }

    get margins(): ScaffoldMargins {
      return marginsOf(this.getAttribute("margins"));
    }
    set margins(value: ScaffoldMargins) {
      const mode = marginsOf(value);
      if (mode === "standard") this.removeAttribute("margins");
      else this.setAttribute("margins", mode);
    }

    get safeAreas(): boolean {
      return this.hasAttribute("safe-areas");
    }
    set safeAreas(value: boolean) {
      if (value) this.setAttribute("safe-areas", "");
      else this.removeAttribute("safe-areas");
    }

    get reflow(): boolean {
      return this.hasAttribute("reflow");
    }
    set reflow(value: boolean) {
      this.toggleAttribute("reflow", value);
    }

    get measureRulers(): boolean {
      return this.hasAttribute("measure-rulers");
    }
    set measureRulers(value: boolean) {
      this.toggleAttribute("measure-rulers", value);
    }

    get navigation(): "auto" | null {
      return this.getAttribute("navigation") === "auto" ? "auto" : null;
    }
    set navigation(value: "auto" | null) {
      if (value === "auto") this.setAttribute("navigation", "auto");
      else this.removeAttribute("navigation");
    }

    #applyNavAttr(): void {
      const tree = this.#tree;
      if (!tree) return;
      if (this.navigation === "auto") {
        adoptPageRules(this, true);
        tree.setAttribute("data-navigation", "auto");
      } else tree.removeAttribute("data-navigation");
    }

    #slottedNavs(): { bar: (HTMLElement & { value?: string | null }) | null; rail: (HTMLElement & { value?: string | null }) | null } {
      let bar: (HTMLElement & { value?: string | null }) | null = null;
      let rail: (HTMLElement & { value?: string | null }) | null = null;
      for (const child of this.children) {
        if (!(child instanceof HTMLElement)) continue;
        const slot = child.getAttribute("slot");
        if (slot === "bottom" && !bar) bar = child;
        else if (slot === "leading" && !rail) rail = child;
      }
      return { bar, rail };
    }

    #navDestId(nav: HTMLElement, target: Element | null): string | null {
      if (!(target instanceof HTMLElement)) return null;
      const byAttr = target.getAttribute("data-id") ?? target.closest<HTMLElement>("[data-id]")?.getAttribute("data-id");
      if (byAttr) return byAttr;
      const sr = nav.shadowRoot;
      if (!sr) return null;
      const controls = Array.from(sr.querySelectorAll<HTMLElement>("nav button, nav a"));
      const idx = controls.indexOf(target);
      if (idx < 0) return null;
      const items = Array.from(nav.children);
      return items[idx]?.getAttribute("value") ?? items[idx]?.textContent?.trim() ?? null;
    }

    #focusNavDest(nav: HTMLElement, id: string): void {
      const sr = nav.shadowRoot;
      if (!sr) return;
      const byCurrent = sr.querySelector<HTMLElement>('[aria-current="page"]');
      if (byCurrent && (byCurrent.getAttribute("data-id") === id || this.#navDestId(nav, byCurrent) === id)) {
        byCurrent.focus({ preventScroll: true });
        return;
      }
      const byAttr = sr.querySelector<HTMLElement>(`[data-id="${CSS.escape(id)}"]`);
      if (byAttr) {
        byAttr.focus({ preventScroll: true });
        return;
      }
      const items = Array.from(nav.children);
      const idx = items.findIndex((item) => (item.getAttribute("value") ?? item.textContent?.trim()) === id);
      const controls = Array.from(sr.querySelectorAll<HTMLElement>("nav button, nav a"));
      (controls[idx] ?? byCurrent ?? controls[0])?.focus({ preventScroll: true });
    }

    #setHiddenNavAriaCurrent(nav: HTMLElement, hidden: boolean, activeVal: string | null): void {
      const sr = nav.shadowRoot;
      if (!sr) return;
      if (hidden) {
        for (const el of sr.querySelectorAll("[aria-current]")) el.removeAttribute("aria-current");
      } else if (activeVal !== null && sr.querySelectorAll('[aria-current="page"]').length === 0) {
        const byAttr = sr.querySelector<HTMLElement>(`[data-id="${CSS.escape(activeVal)}"]`);
        if (byAttr) {
          byAttr.setAttribute("aria-current", "page");
        } else {
          const items = Array.from(nav.children);
          const idx = items.findIndex((item) => (item.getAttribute("value") ?? item.textContent?.trim()) === activeVal);
          const controls = Array.from(sr.querySelectorAll<HTMLElement>("nav button, nav a"));
          if (idx >= 0 && controls[idx]) controls[idx]!.setAttribute("aria-current", "page");
        }
      }
    }

    #setupNavListeners(): void {
      this.#navCleanup?.();
      this.#navCleanup = null;
      if (this.navigation !== "auto") return;
      const onChange = (event: Event): void => {
        if (this.#navSyncing) return;
        const { bar, rail } = this.#slottedNavs();
        if (!bar || !rail) return;
        const source = event.target === bar ? bar : event.target === rail ? rail : null;
        if (!source) return;
        const other = source === bar ? rail : bar;
        const detail = (event as CustomEvent<{ value?: string }>).detail;
        const nextVal = detail?.value ?? source.value ?? source.getAttribute("value");
        if (nextVal === undefined || nextVal === null) return;
        this.#navSyncing = true;
        try {
          if (other.value !== nextVal) other.value = nextVal;
          // Hidden nav must not retain aria-current.
          if (other.hasAttribute("inert")) this.#setHiddenNavAriaCurrent(other, true, null);
        } finally {
          this.#navSyncing = false;
        }
      };
      const onFocusIn = (event: FocusEvent): void => {
        const { bar, rail } = this.#slottedNavs();
        const path = event.composedPath();
        const nav = bar && path.includes(bar) ? bar : rail && path.includes(rail) ? rail : null;
        if (!nav) {
          this.#navFocus = null;
          return;
        }
        const deep = path[0] instanceof Element ? path[0] : null;
        const id = this.#navDestId(nav, deep) ?? nav.value ?? nav.getAttribute("value");
        if (id) this.#navFocus = { from: nav, id };
      };
      const onFocusOut = (event: FocusEvent): void => {
        if (event.relatedTarget) {
          const { bar, rail } = this.#slottedNavs();
          const rt = event.relatedTarget as Node;
          if ((!bar || !bar.contains(rt)) && (!rail || !rail.contains(rt))) this.#navFocus = null;
        }
      };
      const onPointerDown = (event: PointerEvent): void => {
        const { bar, rail } = this.#slottedNavs();
        const path = event.composedPath();
        if ((!bar || !path.includes(bar)) && (!rail || !path.includes(rail))) this.#navFocus = null;
      };
      this.addEventListener("change", onChange);
      this.addEventListener("focusin", onFocusIn);
      this.addEventListener("focusout", onFocusOut);
      this.ownerDocument.addEventListener("pointerdown", onPointerDown, true);
      const HostResizeObserver = this.ownerDocument.defaultView?.ResizeObserver ?? globalThis.ResizeObserver;
      let navResize: ResizeObserver | null = null;
      if (typeof HostResizeObserver === "function") {
        navResize = new HostResizeObserver(() => this.#syncNavSwap(this.size));
        navResize.observe(this);
      }
      this.#navCleanup = () => {
        this.removeEventListener("change", onChange);
        this.removeEventListener("focusin", onFocusIn);
        this.removeEventListener("focusout", onFocusOut);
        this.ownerDocument.removeEventListener("pointerdown", onPointerDown, true);
        navResize?.disconnect();
      };
    }

    #syncNavSwap(size: ScaffoldSize): void {
      const { bar, rail } = this.#slottedNavs();
      if (rail && (this.navigation !== "auto" || openedBeforeScaffold.get(rail) !== this)) {
        openedBeforeScaffold.delete(rail);
      }
      if (!bar || !rail) return;
      if (this.navigation !== "auto") {
        bar.inert = false;
        bar.removeAttribute("inert");
        rail.inert = false;
        rail.removeAttribute("inert");
        return;
      }
      // M3 breakpoints (read 2026-12-06): Compact -> bar; Medium 1-pane -> collapsed rail;
      // Medium 2-pane (where two panes fit without the rail) -> bar; Expanded -> collapsed rail;
      // Large/XL -> expanded rail.
      const threshold = this.#plan.navigationCutoff;
      const profile = this.#plan.breakpoints;
      const mediumTwoPane = threshold <= profile.medium
        ? true
        : threshold >= profile.expanded
          ? false
          : frameLayoutWidth(this) >= threshold;
      const wantRail = size === "expanded" || size === "large" || size === "extra-large"
        || (size === "medium" && !mediumTwoPane);
      const wantExpanded = size === "large" || size === "extra-large";

      const shown = wantRail ? rail : bar;
      const hidden = wantRail ? bar : rail;
      const activeVal = (shown.value ?? hidden.value ?? shown.getAttribute("value") ?? hidden.getAttribute("value")) || null;

      // Capture focus if currently inside the outgoing nav OR dropped to body when CSS hid it.
      const docActive = this.ownerDocument.activeElement;
      const focusDropped = docActive === null || docActive === this.ownerDocument.body || docActive === this.ownerDocument.documentElement;
      let moveFocusId: string | null = null;
      if (this.#navFocus && this.#navFocus.from === hidden && (focusDropped || hidden.contains(docActive) || docActive === hidden)) {
        moveFocusId = this.#navFocus.id;
      }

      hidden.inert = true;
      hidden.setAttribute("inert", "");
      this.#setHiddenNavAriaCurrent(hidden, true, null);

      shown.inert = false;
      shown.removeAttribute("inert");
      const railInner = wantRail && !this.#navInitialized
        ? rail.shadowRoot?.querySelector<HTMLElement>(`.${PREFIX}-navigation-rail`) : null;
      railInner?.setAttribute("data-rail-initial", "");
      this.#navSyncing = true;
      try {
        if (activeVal !== null && shown.value !== activeVal) shown.value = activeVal;
        this.#setHiddenNavAriaCurrent(shown, false, activeVal);
        if (!wantExpanded) openedBeforeScaffold.delete(rail);
        if (wantRail && !openedBeforeScaffold.has(rail)) rail.toggleAttribute("expanded", wantExpanded);
        if (railInner) void railInner.offsetWidth;
      } finally {
        this.#navSyncing = false;
        railInner?.removeAttribute("data-rail-initial");
      }
      // A hidden or zero-width frame has yet to make its first layout decision.
      if (!this.#navInitialized && this.getClientRects().length && frameLayoutWidth(this) > 0) this.#navInitialized = true;

      if (moveFocusId) {
        this.#focusNavDest(shown, moveFocusId);
        this.#navFocus = { from: shown, id: moveFocusId };
      }
    }

    #applyRulerAttrs(): void {
      const tree = this.#tree;
      if (!tree) return;
      const mode = marginsOf(this.getAttribute("margins"));
      if (mode === "standard") tree.removeAttribute("data-margins");
      else tree.setAttribute("data-margins", mode);
      if (this.hasAttribute("safe-areas")) tree.setAttribute("data-safe-areas", "");
      else tree.removeAttribute("data-safe-areas");
    }
    #warnWidth(): void {
      if (this.#warnedWidth) return;
      this.#warnedWidth = true;
      warnPaneWidth();
    }

    #setWidth(attribute: string, value: number | undefined): void {
      const width = paneWidth(value);
      if (width === undefined) {
        if (value !== undefined) this.#warnWidth();
        this.removeAttribute(attribute);
      } else this.setAttribute(attribute, String(width));
    }

    #applyWidths(): void {
      const tree = this.#tree as HTMLElement;
      const widths = this.#widthInputs;
      const profile = this.#breakpoints;
      const key = widths && this.#plan.resize ? widthKey(widths, profile) : undefined;
      const navigation = this.navigation === "auto";
      if (key !== undefined && this.#widths?.key === key && (!navigation || this.#widths.navigation)) {
        tree.setAttribute(WIDTHS_ATTRIBUTE, key);
        return;
      }
      this.#widths?.release?.();
      this.#widths = undefined;
      if (key !== undefined && widths) {
        const root = this.shadowRoot as ShadowRoot;
        const style = root.querySelector<HTMLStyleElement | HTMLLinkElement>(
          `:is(style,link[rel=stylesheet])[${WIDTHS_ATTRIBUTE}="${key}"]`,
        );
        const servedNavigation = style?.hasAttribute("data-scaffold-nav-widths") ?? false;
        const served = (!navigation || servedNavigation) && style?.sheet;
        const release = served ? undefined : acquirePaneWidths(root, widths, profile);
        if (served || release) {
          this.#widths = { key, navigation: servedNavigation || !!release, release };
          tree.setAttribute(WIDTHS_ATTRIBUTE, key);
          return;
        }
      }
      tree.removeAttribute(WIDTHS_ATTRIBUTE);
    }

    #applyLayoutRules(rules: LayoutRules | undefined): void {
      if (this.#layoutSheet?.key === rules?.key && this.#layoutSheet) return;
      const root = this.shadowRoot!;
      this.#layoutSheet?.release?.();
      this.#layoutSheet = undefined;
      let served = false;
      for (const style of root.querySelectorAll<HTMLStyleElement | HTMLLinkElement>(`:is(style,link[rel=stylesheet])[${LAYOUT_ATTRIBUTE}]`)) {
        const matches = rules && style.getAttribute(LAYOUT_ATTRIBUTE) === rules.key &&
          (style.localName === "link" || style.textContent === rules.css);
        if (matches && !served && style.sheet) served = true;
        else if (!(matches && style.localName === "link" && !style.sheet)) style.remove();
      }
      if (rules) {
        this.#tree!.setAttribute(LAYOUT_ATTRIBUTE, rules.key);
        this.#layoutSheet = { key: rules.key, release: served ? undefined : acquireLayoutRules(root, rules) };
      } else {
        this.#tree!.removeAttribute(LAYOUT_ATTRIBUTE);
      }
    }

    get size(): ScaffoldSize {
      return this.#controller?.getSize() ?? "compact";
    }

    get visible(): string[] {
      return this.#controller?.getVisible() ?? [];
    }

    get rulers(): ScaffoldRulers<string> {
      return this.#controller?.getRulers() ?? Object.freeze({
        size: "compact",
        marginStart: 16,
        marginEnd: 16,
        spacer: 24,
        safeTop: 0,
        safeBottom: 0,
        safeLeft: 0,
        safeRight: 0,
        safeStart: 0,
        safeEnd: 0,
        barTop: 0,
        barBottom: 0,
        railEdge: 0,
        titleRuler: 16,
        columns: 4,
        panes: Object.freeze({}),
      });
    }

    show(pane: string): boolean {
      return this.#controller?.show(pane) ?? false;
    }

    dismiss(): boolean {
      return this.#controller?.dismiss() ?? false;
    }

    #reflect(name: string, value: string): void {
      if (this.getAttribute(name) === value) return;
      const previous = this.#reflection;
      this.#reflection = [name, value];
      try {
        this.setAttribute(name, value);
      } finally {
        this.#reflection = previous;
      }
    }

    #reflectPane(pane: string): void {
      if ((this.getAttribute("pane") ?? this.#plan.home) !== pane) this.#reflect("pane", pane);
    }

    #cell(name: string): HTMLElement | null {
      const ordinal = this.#plan.ordinals.get(name);
      if (this.#plan.preset) {
        return ordinal !== undefined || name === "extra" ? this.#tree?.querySelector(`.${blockClass()}__pane--${name}`) ?? null : null;
      }
      return ordinal === undefined ? null : this.#tree?.querySelector(`.${blockClass()}__pane[${ORDINAL_ATTRIBUTE}="${ordinal}"]`) ?? null;
    }

    #paneLabel(name: string): string | null {
      return paneLabel(this.#plan, name, this.#plan.preset ? this.getAttribute(`${name}-label`) : null);
    }

    #labelCell(cell: HTMLElement, name: string): void {
      const label = this.#paneLabel(name);
      if (this.#plan.preset && !this.#plan.unnamed) cell.setAttribute("aria-label", label ?? "");
      else labelPane(cell, label);
    }

    /** Adds the rail regions to a tree an older server wrote without them. */
    #ensureRegions(tree: HTMLElement): void {
      const area = tree.querySelector<HTMLElement>(`:scope > .${blockClass()}__area`);
      if (!area) return;
      const region = (name: string): HTMLElement => {
        const node = this.ownerDocument.createElement("div");
        node.className = `${blockClass()}__${name}`;
        const slot = this.ownerDocument.createElement("slot");
        slot.name = name;
        node.append(slot);
        return node;
      };
      if (!tree.querySelector(`:scope > .${blockClass()}__top-rail`)) tree.insertBefore(region("top-rail"), area);
      if (!tree.querySelector(`:scope > .${blockClass()}__bottom-rail`)) tree.insertBefore(region("bottom-rail"), area.nextSibling);
    }

    /** Whether a slot of the tree has anything assigned to it. */
    #filled(part: string): boolean {
      const slot = this.#tree?.querySelector<HTMLSlotElement>(`.${blockClass()}__${part} > slot`);
      return !!slot && slot.assignedNodes().length > 0;
    }

    #syncPaneBars(): void {
      const tree = this.#tree;
      if (!tree) return;
      const grid = tree.querySelector<HTMLElement>(`.${blockClass()}__grid`);
      if (!grid) return;
      const active = declaredPaneBars(this.getAttribute(PANE_BARS));
      const plan = this.#plan;
      const known = paneBarSlots(plan.names);
      const assigned = new Set<Element>();
      for (const child of this.children) {
        const name = child.getAttribute("slot");
        if (name && known.has(name)) {
          active.add(name);
          assigned.add(child);
        }
      }
      const doc = this.ownerDocument;
      const existing = new Map(Array.from(grid.querySelectorAll<HTMLElement>(`:scope > .${blockClass()}__pane-bar`), bar =>
        [bar.querySelector<HTMLSlotElement>(":scope > slot")?.name, bar]));
      for (const pane of plan.names) {
        const cell = this.#cell(pane);
        if (!cell) continue;
        for (const edge of PANE_BAR_EDGES) {
          const slotName = `${pane}-${edge}`;
          const current = existing.get(slotName);
          if (active.has(slotName)) {
            if (current) {
              identifyPane(current, plan, pane, "pane-bar", edge);
            } else {
              const bar = doc.createElement("div");
              identifyPane(bar, plan, pane, "pane-bar", edge);
              const slotEl = doc.createElement("slot");
              slotEl.setAttribute("name", slotName);
              bar.append(slotEl);
              if (edge === "top") grid.insertBefore(bar, cell);
              else grid.insertBefore(bar, cell.nextSibling);
            }
            existing.delete(slotName);
          }
        }
      }
      for (const bar of existing.values()) bar.remove();
      this.#paneBanners.sync(assigned);
    }

    /** Keeps the tree that is there when it is this layout's, writes it otherwise, and wires it. */
    #wire(): void {
      const root = this.shadowRoot as ShadowRoot;
      const previous = this.#controller;
      const previousPlan = this.#plan;
      const requested = previous?.getPane() ?? this.getAttribute("pane");
      this.#preparePlan();
      const plan = this.#plan;
      const rules = plan.preset ? undefined : layoutRules(plan);
      const selected = paneOf(plan, requested);
      const supportsExtra = !!plan.preset && plan.names.length === 2;

      let tree = root.querySelector<HTMLElement>(`.${blockClass()}`);
      const side = sideOf(tree?.getAttribute("data-supporting") ?? this.getAttribute("supporting-position"));
      const order = paneOrder(plan, side);
      const treeCells = Array.from(tree?.querySelectorAll<HTMLElement>(`.${blockClass()}__grid > .${blockClass()}__pane`) ?? []);
      const slotName = (node: HTMLElement): string | undefined => node.querySelector<HTMLSlotElement>(":scope > slot")?.name;
      const last = treeCells[order.length];
      const extra = supportsExtra && treeCells.length === order.length + 1 && last && slotName(last) === "extra" ? last : undefined;
      const matches = treeCells.length === order.length + (extra ? 1 : 0) && order.every((name, index) => slotName(treeCells[index]!) === name);
      if (previous && tree && matches && previousPlan.preset === plan.preset && this.#layoutSheet?.key === rules?.key) {
        updateGeometryOf(tree, plan);
        previous.setHome(plan.home);
        this.#reflectPane(previous.getPane());
        order.forEach((name, index) => this.#labelCell(treeCells[index]!, name));
        this.#syncResize();
        this.#watchProfile();
        return;
      }

      this.#dragHandle?.destroy();
      this.#dragHandle = null;
      previous?.destroy();
      this.#controller = null;
      if (!tree || !matches) {
        tree?.remove();
        tree = placeTree(this.ownerDocument, {
          supportingPosition: this.getAttribute("supporting-position"),
          pane: selected,
          margins: this.getAttribute("margins"),
          safeAreas: this.hasAttribute("safe-areas"),
          reflow: this.reflow,
          alignPaneBars: this.hasAttribute(ALIGN_PANE_BARS),
          paneBars: declaredPaneBars(this.getAttribute(PANE_BARS)),
          navigation: this.getAttribute("navigation"),
        }, plan, rules);
        root.append(tree);
      } else {
        order.forEach((name, index) => identifyPane(treeCells[index]!, plan, name, "pane"));
      }
      this.#tree = tree;
      tree.toggleAttribute("data-reflow", this.reflow);
      this.#ensureRegions(tree);
      if (this.hasAttribute(ALIGN_PANE_BARS)) tree.setAttribute("data-align-pane-bars", "");
      else tree.removeAttribute("data-align-pane-bars");
      this.#applyRulerAttrs();
      this.#syncPaneBars();
      if (!this.#childObserver && typeof MutationObserver === "function") {
        let leading = this.#slottedNavs().rail;
        this.#childObserver = new MutationObserver(() => {
          this.#syncPaneBars();
          // A reorder can remove and reinsert the same rail in one delivery.
          const next = this.#slottedNavs().rail;
          const changed = leading !== next;
          if (changed && leading && openedBeforeScaffold.get(leading) === this) {
            openedBeforeScaffold.delete(leading);
          }
          leading = next;
          if (this.navigation === "auto" && (!this.#navInitialized || changed)) this.#syncNavSwap(this.size);
        });
        // A slot attribute change on a direct child moves it between regions as
        // surely as adding or removing it does, so both are observed.
        this.#childObserver.observe(this, { childList: true, attributes: true, attributeFilter: ["slot"], subtree: true });
      }
      this.#applyNavAttr();
      this.#setupNavListeners();
      // A root the server wrote brings its stylesheet, and one styled before keeps
      // it. Otherwise the registered one is adopted; a sheet constructed in
      // another document cannot be, and its text goes in a style element.
      if (!Array.from(root.querySelectorAll<HTMLStyleElement | HTMLLinkElement>(`style:not([${LAYOUT_ATTRIBUTE}]),link`)).some(node => node.localName === "link" || node.sheet)) {
        try {
          if (!root.adoptedStyleSheets?.length) applyStyles(root, STYLES);
        } catch {
          const style = this.ownerDocument.createElement("style");
          style.textContent = STYLES.map((name) => styleText(name)).join("");
          root.prepend(style);
        }
      }
      this.#applyWidths();
      this.#applyLayoutRules(rules);

      const part = (name: string): HTMLElement => (tree as HTMLElement).querySelector(`.${blockClass()}__${name}`) as HTMLElement;
      const cells = new Map(plan.names.map((name) => [name, this.#cell(name)!]));
      if (extra) cells.set("extra", extra);
      for (const [name, cell] of cells) this.#labelCell(cell, name);
      const fire = (type: string, detail: unknown, cancelable = false): boolean =>
        this.dispatchEvent(new CustomEvent(type, { detail, cancelable, bubbles: true, composed: true }));
      const controller = createController(
        {
          root: tree,
          panes: part("panes"),
          grid: part("grid"),
          state: part("state"),
          cells,
          regions: {
            top: part("top"), bottom: part("bottom"), leading: part("leading"), trailing: part("trailing"),
            "top-rail": part("top-rail"), "bottom-rail": part("bottom-rail"),
          },
        },
        plan,
        // The side the tree has now; the side in force is applied below, by moving a cell.
        { pane: selected, supporting: sideOf(tree.getAttribute("data-supporting")), measureRulers: this.measureRulers },
        {
          filled: (name) => !!cells.get(name)?.querySelector<HTMLSlotElement>(":scope > slot")?.assignedNodes().length,
          beside: () => this.#filled("leading") || this.#filled("trailing"),
          ask: (pane, from) => fire("panerequest", { pane, from }, true),
          // The host says what is true when it becomes true: before focus moves
          // and apart from any report. With no `pane` attribute the home pane
          // is what the host already says.
          selected: (pane) => this.#reflectPane(pane),
          sized: (size) => {
            this.#reflect("size", size);
            if (this.navigation === "auto") this.#syncNavSwap(size);
          },
          // A report carries what was sampled and writes nothing.
          changed: (pane, visible) => fire("panechange", { pane, visible }),
          resized: (size) => fire("sizechange", { size }),
        },
      );
      this.#controller = controller;
      this.#updateExtra();
      if (this.navigation === "auto") this.#syncNavSwap(controller.getSize());
      if (plan.flippable) controller.setSupportingPosition((this.getAttribute("supporting-position") ?? "trailing") as Side);
      this.#reflectPane(controller.getPane());
      if (this.hasAttribute("resizable")) this.#syncResize();
      tree.removeAttribute(INITIAL_WIDTHS_ATTRIBUTE);
      this.#watchProfile();
    }
  }
  return Scaffold;
};

let base: CustomElementConstructor | null = null;
const registered = new Set<CustomElementConstructor>();

/**
 * Registers `<m-scaffold>` (or with another prefix); a repeated call is a
 * no-op. Returns the tag. Browser only: importing this module touches no DOM.
 *
 * Import `material/elements/css/scaffold` first: it registers the stylesheet
 * the element adopts.
 */
export const defineScaffold = (options: { prefix?: string } = {}): string => {
  const tag = `${options.prefix ?? DEFAULT_PREFIX}-${TAG}`;
  if (customElements.get(tag)) return tag;
  registerStyles({ [HOST]: SCAFFOLD_HOST_STYLES });
  base ??= createScaffoldClass();
  // A constructor registers once per registry: another prefix needs its own subclass.
  const ctor: CustomElementConstructor = registered.size === 0 ? base : class extends base {};
  customElements.define(tag, ctor);
  registered.add(ctor);
  return tag;
};
