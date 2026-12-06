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
import type { ComponentSpec } from "../../elements/adapter";
import { applyStyles, DEFAULT_PREFIX, registerStyles, styleText } from "../../elements/styles";
import { createController, labelPane, marginsOf, paneLabel, paneOrder, PANES, SUPPORTING_POSITIONS, type ScaffoldController } from "./controller";
import { FIXED_PANE_WIDTH, paneWidth, paneWidths, TWO_PANE_MIN_WIDTH, warnPaneWidth, WIDTHS_ATTRIBUTE, widthKey, type PaneWidths } from "./pane-widths";
import { acquirePaneWidths } from "./width-sheets";
import type { ScaffoldEvents, ScaffoldLayout, ScaffoldMargins, ScaffoldPane, ScaffoldPaneRequest, ScaffoldRulers, ScaffoldSize } from "./types";

const BLOCK = `${PREFIX}-scaffold`;
const HOST = "host:scaffold";
const STYLES = [HOST, "scaffold"] as const;
type Side = (typeof SUPPORTING_POSITIONS)[number];

/** The host fills the box it is given; the tree inside does the rest. */
export const SCAFFOLD_HOST_STYLES = ":host{display:block;block-size:100%;min-block-size:0}";

const layoutOf = (value: string | null): ScaffoldLayout =>
  Object.hasOwn(PANES, value as string) ? (value as ScaffoldLayout) : "list-detail";
const sideOf = (value: string | null | undefined): Side =>
  (SUPPORTING_POSITIONS as readonly string[]).includes(value ?? "") ? (value as Side) : "trailing";
/** The pane a value names in a layout, or the layout's first pane. */
const paneOf = (layout: ScaffoldLayout, value: string | null | undefined): ScaffoldPane =>
  PANES[layout].includes(value as ScaffoldPane) ? (value as ScaffoldPane) : (PANES[layout][0] as ScaffoldPane);
// A carriage return is written as a character reference, as the default
// renderer writes attribute text: the parser would turn a literal one into LF.
const escape = (text: string): string => text.replace(/[&<"\r]/g, (c) => `&#${c.charCodeAt(0)};`);

const PANE_NAMES: readonly ScaffoldPane[] = ["list", "detail", "main", "supporting", "feed", "primary", "secondary"];
const PANE_BAR_SLOT_SET = new Set(PANE_NAMES.flatMap((name) => [`${name}-top`, `${name}-bottom`]));
const ALIGN_PANE_BARS = "align-pane-bars";

const hasPaneBar = (paneBars: boolean | ReadonlySet<string> | undefined, slotName: string): boolean =>
  paneBars === true || (paneBars instanceof Set && paneBars.has(slotName));

// The role demotion is reversible: a bar moved back out of a pane region gets
// its banner role back, so the page keeps exactly one banner in every state.
const paneBannerRoles = new WeakMap<Element, { node: Element; role: string | null }[]>();
// The nodes this element demoted, so one that leaves the scaffold (by any
// move, not only a slot change) can be restored when the observer next runs.
const demotedPaneBars = new Set<Element>();

const demotePaneBanner = (node: Element): void => {
  const changes: { node: Element; role: string | null }[] = [];
  const demote = (target: Element): void => {
    const role = target.getAttribute("role");
    if (role !== "banner") return;
    changes.push({ node: target, role });
    target.setAttribute("role", "group");
  };
  demote(node);
  for (const banner of node.querySelectorAll('[role="banner"]')) demote(banner);
  const sr = (node as HTMLElement).shadowRoot;
  if (sr) {
    for (const banner of sr.querySelectorAll('[role="banner"]')) demote(banner);
  }
  if (changes.length > 0) {
    const previous = paneBannerRoles.get(node);
    paneBannerRoles.set(node, previous ? [...previous, ...changes] : changes);
    demotedPaneBars.add(node);
  } else if (node.localName.includes("-") && typeof customElements !== "undefined" && !customElements.get(node.localName)) {
    void customElements.whenDefined(node.localName).then(() => {
      if (node.isConnected && PANE_BAR_SLOT_SET.has(node.getAttribute("slot") ?? "")) demotePaneBanner(node);
    });
  }
};

const restorePaneBanner = (node: Element): void => {
  const changes = paneBannerRoles.get(node);
  if (!changes) return;
  paneBannerRoles.delete(node);
  demotedPaneBars.delete(node);
  for (const change of changes) {
    if (change.role === null) change.node.removeAttribute("role");
    else change.node.setAttribute("role", change.role);
  }
};

/** What the tree is made from: the host's attributes, by name. */
export interface ScaffoldTreeOptions {
  layout?: string | null;
  pane?: string | null;
  supportingPosition?: string | null;
  /** The name of a pane for assistive technology, by pane. */
  labels?: Partial<Record<ScaffoldPane, string | null>>;
  widths?: PaneWidths;
  margins?: string | null;
  safeAreas?: boolean;
  /** Aligns all panes to the pane-bar rows even when only one pane has a bar. */
  alignPaneBars?: boolean;
  /** Pane-bar slots to emit (`true` for all of the layout, or a set of active slot names). Omitted for a byte-identical default tree. */
  paneBars?: boolean | ReadonlySet<string>;
}

/**
 * The scaffold's shadow tree as markup: the regions and the panes of the
 * layout, each with its slot, in the order they are on screen. The element
 * builds the same cells with DOM calls when it finds none; a server writes
 * this string inside `<template shadowrootmode="open">`, after the stylesheet.
 */
export const scaffoldTree = (options: ScaffoldTreeOptions = {}): string => {
  const layout = layoutOf(options.layout ?? null);
  const side = sideOf(options.supportingPosition);
  const region = (name: string): string => `<div class="${BLOCK}__${name}"><slot name="${name}"></slot></div>`;
  const cell = (name: ScaffoldPane): string => {
    const label = paneLabel(layout, name, options.labels?.[name]);
    const naming = label === null ? "" : ` role="group" aria-label="${escape(label)}"`;
    const bar = (edge: "top" | "bottom"): string =>
      hasPaneBar(options.paneBars, `${name}-${edge}`)
        ? `<div class="${BLOCK}__pane-bar ${BLOCK}__pane-bar--${edge} ${BLOCK}__pane-bar--${name}"><slot name="${name}-${edge}"></slot></div>`
        : "";
    return bar("top") +
      `<div class="${BLOCK}__pane ${BLOCK}__pane--${name}" tabindex="-1"${naming}><slot name="${name}"></slot></div>` +
      bar("bottom");
  };
  const geometry = options.widths && PANES[layout].length > 1 ? ` ${WIDTHS_ATTRIBUTE}="${escape(widthKey(options.widths))}"` : "";
  const align = options.alignPaneBars ? ` data-align-pane-bars=""` : "";
  const marginMode = marginsOf(options.margins);
  const marginAttr = marginMode !== "standard" ? ` data-margins="${marginMode}"` : "";
  const safeAttr = options.safeAreas ? ` data-safe-areas=""` : "";
  return `<div class="${BLOCK}" data-layout="${layout}" data-pane="${paneOf(layout, options.pane)}"${layout === "supporting-pane" ? ` data-supporting="${side}"` : ""}${geometry}${align}${marginAttr}${safeAttr}>` +
    region("leading") + region("top") +
    `<div class="${BLOCK}__area"><div class="${BLOCK}__panes"><div class="${BLOCK}__grid"><div class="${BLOCK}__state"></div>` +
    paneOrder(layout, side).map(cell).join("") +
    `</div></div></div>` + region("trailing") + region("bottom") + `</div>`;
};

/** The same cells as the string, built with DOM calls. */
const placeTree = (doc: Document, options: ScaffoldTreeOptions = {}): HTMLElement => {
  const layout = layoutOf(options.layout ?? null);
  const side = sideOf(options.supportingPosition);
  const slot = (name: string): HTMLElement => {
    const node = doc.createElement("slot");
    node.setAttribute("name", name);
    return node;
  };
  const regionNode = (name: string): HTMLElement => {
    const node = doc.createElement("div");
    node.className = `${BLOCK}__${name}`;
    node.append(slot(name));
    return node;
  };
  const cell = (name: ScaffoldPane): HTMLElement[] => {
    const bar = (edge: "top" | "bottom"): HTMLElement | null => {
      if (!hasPaneBar(options.paneBars, `${name}-${edge}`)) return null;
      const node = doc.createElement("div");
      node.className = `${BLOCK}__pane-bar ${BLOCK}__pane-bar--${edge} ${BLOCK}__pane-bar--${name}`;
      node.append(slot(`${name}-${edge}`));
      return node;
    };
    const node = doc.createElement("div");
    node.className = `${BLOCK}__pane ${BLOCK}__pane--${name}`;
    node.setAttribute("tabindex", "-1");
    labelPane(node, paneLabel(layout, name, options.labels?.[name]));
    node.append(slot(name));
    return [bar("top"), node, bar("bottom")].filter((el): el is HTMLElement => el !== null);
  };
  const block = (name: string, children: Node[]): HTMLElement => {
    const node = doc.createElement("div");
    node.className = `${BLOCK}__${name}`;
    node.append(...children);
    return node;
  };
  const root = doc.createElement("div");
  root.className = BLOCK;
  root.setAttribute("data-layout", layout);
  root.setAttribute("data-pane", paneOf(layout, options.pane));
  if (layout === "supporting-pane") root.setAttribute("data-supporting", side);
  if (options.alignPaneBars) root.setAttribute("data-align-pane-bars", "");
  const marginMode = marginsOf(options.margins);
  if (marginMode !== "standard") root.setAttribute("data-margins", marginMode);
  if (options.safeAreas) root.setAttribute("data-safe-areas", "");
  root.append(
    regionNode("leading"),
    regionNode("top"),
    block("area", [block("panes", [block("grid", [block("state", []), ...paneOrder(layout, side).flatMap(cell)])])]),
    regionNode("trailing"),
    regionNode("bottom"),
  );
  return root;
};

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
 * before any script runs.
 */
export const scaffoldPageRules = (prefix: string = DEFAULT_PREFIX): string => {
  const scaffold = `${prefix}-scaffold`;
  const bar = `${prefix}-app-bar`;
  const paneTopSlot = `:is(${PANE_NAMES.map((name) => `[slot=${name}-top]`).join()})`;
  const hosts = [
    `${scaffold}>${bar}[slot=top]`,
    `${scaffold}>:not(${bar})[slot=top]>${bar}`,
    `${scaffold}>${bar}${paneTopSlot}`,
    `${scaffold}>:not(${bar})${paneTopSlot}>${bar}`,
  ];
  return `${hosts.flatMap((host) => [`${host}::part(top-app-bar)`, `${host}:not(:defined)`]).join()}{position:static}`;
};

// A constructed stylesheet belongs to the document whose constructor made it.
const pageSheets = new WeakMap<Document, Map<string, CSSStyleSheet>>();
const pageFallbacks = new WeakMap<Document | ShadowRoot, Set<string>>();
/** Installs the page rule in the root a scaffold stands in, once per prefix. */
const adoptPageRules = (host: HTMLElement): void => {
  const scope = host.getRootNode() as Document | ShadowRoot;
  const page = host.ownerDocument;
  const prefix = host.localName.slice(0, -TAG.length - 1);
  if (pageFallbacks.get(scope)?.has(prefix)) return;
  try {
    const Sheet = page.defaultView?.CSSStyleSheet;
    const adopted = scope.adoptedStyleSheets;
    if (Sheet && adopted) {
      const sheets = pageSheets.get(page) ?? new Map<string, CSSStyleSheet>();
      pageSheets.set(page, sheets);
      let sheet = sheets.get(prefix);
      if (!sheet) {
        sheet = new Sheet();
        sheet.replaceSync(scaffoldPageRules(prefix));
        sheets.set(prefix, sheet);
      }
      if (!adopted.includes(sheet)) scope.adoptedStyleSheets = [...adopted, sheet];
      return;
    }
  } catch {
    // A scope that refuses constructed sheets can still use the page rule.
  }
  const style = page.createElement("style");
  style.textContent = scaffoldPageRules(prefix);
  (scope === page ? page.head ?? page.documentElement : scope).appendChild(style);
  const prefixes = pageFallbacks.get(scope) ?? new Set<string>();
  prefixes.add(prefix);
  pageFallbacks.set(scope, prefixes);
};

/** The request before the selected pane changes: cancelable. */
export type ScaffoldPaneRequestEvent = CustomEvent<{ pane: ScaffoldPane; from: ScaffoldPane }>;
export type ScaffoldPaneChangeEvent = CustomEvent<{ pane: ScaffoldPane; visible: ScaffoldPane[] }>;
export type ScaffoldSizeChangeEvent = CustomEvent<{ size: ScaffoldSize }>;

export interface ScaffoldElement extends HTMLElement {
  /** The layout, reflected by the `layout` attribute. */
  layout: ScaffoldLayout;
  /** The selected pane. Writing it, or the `pane` attribute, changes it without asking and without an event. */
  pane: ScaffoldPane;
  /** The side of the supporting pane. The `supporting-position` attribute. */
  supportingPosition: Side;
  /** The optional frame threshold in CSS pixels. */
  twoPaneMinWidth: number | undefined;
  /** The optional fixed pane width in CSS pixels. */
  fixedPaneWidth: number | undefined;
  /** Margin ruler density: `"compact"`, `"standard"` (default), or `"wide"`. */
  margins: ScaffoldMargins;
  /** Pad the scaffold frame by `env(safe-area-inset-*)`. Default `false`. */
  safeAreas: boolean;
  /** Publish measured CSS rulers after upgrade, for example `var(--mtrl-scaffold-rail-edge, 0px)`. */
  measureRulers: boolean;
  /** Aligns all panes to the pane-bar rows even when only one pane has a bar. */
  alignPaneBars: boolean;
  /** The size class of the frame; also the `size` attribute, which the element writes. */
  readonly size: ScaffoldSize;
  /** The panes shown, in the order they are on screen. */
  readonly visible: ScaffoldPane[];
  /** Cached layout rulers from the scaffold's ResizeObserver (never forces layout). */
  readonly rulers: ScaffoldRulers;
  /** Asks (`panerequest`, cancelable), then shows the pane; true when the scaffold changed it. */
  show: (pane: ScaffoldPane) => boolean;
  /** Asks, then shows the layout's first pane. */
  dismiss: () => boolean;
}

/** The tag after the prefix, and the attributes the element follows: the spec's, held together by the check. */
const TAG = "scaffold";
const ATTRIBUTES = ["layout", "pane", "supporting-position", TWO_PANE_MIN_WIDTH, FIXED_PANE_WIDTH, ALIGN_PANE_BARS, "margins", "safe-areas", "measure-rulers", "list-label", "detail-label", "main-label", "supporting-label", "feed-label", "primary-label", "secondary-label"];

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
    [ALIGN_PANE_BARS]: boolean,
    margins: text, "safe-areas": boolean,
    /** Measured CSS rulers become available after upgrade. Use `var(--mtrl-scaffold-rail-edge, 0px)` for a fallback. */
    "measure-rulers": boolean,
    "list-label": text, "detail-label": text, "main-label": text, "supporting-label": text, "feed-label": text, "primary-label": text, "secondary-label": text,
  },
  properties: { pane: {} },
  events: { panerequest: {} as { detail: (payload: never) => Pick<ScaffoldPaneRequest, "pane" | "from"> }, panechange: {} as { detail: (payload: never) => ScaffoldEvents["panechange"] }, sizechange: {} as { detail: (payload: never) => ScaffoldEvents["sizechange"] } },
  slots: [
    "leading", "top", "trailing", "bottom",
    "list", "detail", "main", "supporting", "feed", "primary", "secondary",
    "list-top", "list-bottom", "detail-top", "detail-bottom",
    "main-top", "main-bottom", "supporting-top", "supporting-bottom",
    "feed-top", "feed-bottom", "primary-top", "primary-bottom", "secondary-top", "secondary-bottom",
  ],
} as const satisfies ComponentSpec;

const createScaffoldClass = (): CustomElementConstructor => {
  class Scaffold extends HTMLElement {
    static observedAttributes = ATTRIBUTES;

    #controller: ScaffoldController | null = null;
    #tree: HTMLElement | null = null;
    #reflection: readonly [string, string] | null = null;
    #widths: { key: string; release?: () => void } | undefined;
    #warnedWidth = false;
    #childObserver: MutationObserver | null = null;

    constructor() {
      super();
      // A declarative root is kept as it is: attaching another would empty it.
      if (!this.shadowRoot) this.attachShadow({ mode: "open" });
    }

    connectedCallback(): void {
      // A property set before the element was defined shadows the accessor.
      const self = this as unknown as Record<string, unknown>;
      for (const name of ["layout", "pane", "supportingPosition", "twoPaneMinWidth", "fixedPaneWidth", "margins", "safeAreas", "measureRulers", "alignPaneBars"]) {
        if (Object.hasOwn(this, name)) {
          const value = self[name];
          delete self[name];
          self[name] = value;
        }
      }
      this.#wire();
      adoptPageRules(this);
    }

    disconnectedCallback(): void {
      this.#childObserver?.disconnect();
      this.#childObserver = null;
      this.#controller?.destroy();
      this.#controller = null;
      this.#widths?.release?.();
      this.#widths = undefined;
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
        const layout = this.layout;
        const next = (value ?? PANES[layout][0]) as ScaffoldPane;
        if (PANES[layout].includes(next)) controller.setPane(next);
        else {
          controller.setPane(next); // Warn about the invalid input.
          if (this.#controller === controller && this.getAttribute(name) === value) this.#reflect(name, controller.getPane());
        }
      } else if (name === TWO_PANE_MIN_WIDTH || name === FIXED_PANE_WIDTH) {
        this.#applyWidths(this.layout);
      } else if (name === ALIGN_PANE_BARS) {
        if (this.#tree) {
          if (value !== null) this.#tree.setAttribute("data-align-pane-bars", "");
          else this.#tree.removeAttribute("data-align-pane-bars");
        }
      } else if (name === "margins") {
        this.#applyRulerAttrs();
      } else if (name === "safe-areas") {
        this.#applyRulerAttrs();
      } else if (name === "measure-rulers") {
        controller.setMeasureRulers(value !== null);
      } else if (name === "supporting-position") {
        // As written, so that a side that is not one is said; on another layout a side is not a fault.
        if (this.layout === "supporting-pane") controller.setSupportingPosition((value ?? "trailing") as Side);
      } else {
        const pane = name.slice(0, -6) as ScaffoldPane;
        const cell = this.#cell(pane);
        if (cell) this.#labelCell(cell, this.layout, pane, value);
      }
    }

    get layout(): ScaffoldLayout {
      return layoutOf(this.getAttribute("layout"));
    }
    set layout(value: ScaffoldLayout) {
      this.setAttribute("layout", value);
    }

    get pane(): ScaffoldPane {
      return this.#controller?.getPane() ?? paneOf(this.layout, this.getAttribute("pane"));
    }
    set pane(value: ScaffoldPane) {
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

    get alignPaneBars(): boolean {
      return this.hasAttribute(ALIGN_PANE_BARS);
    }
    set alignPaneBars(value: boolean) {
      if (value) this.setAttribute(ALIGN_PANE_BARS, "");
      else this.removeAttribute(ALIGN_PANE_BARS);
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

    get measureRulers(): boolean {
      return this.hasAttribute("measure-rulers");
    }
    set measureRulers(value: boolean) {
      this.toggleAttribute("measure-rulers", value);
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

    #applyWidths(layout: ScaffoldLayout): void {
      const tree = this.#tree as HTMLElement;
      const min = this.getAttribute(TWO_PANE_MIN_WIDTH) ?? undefined;
      const fixed = this.getAttribute(FIXED_PANE_WIDTH) ?? undefined;
      if (min === undefined && fixed === undefined && !tree.hasAttribute(WIDTHS_ATTRIBUTE) && !this.#widths) return;
      const widths = paneWidths(min, fixed, () => this.#warnWidth());
      const key = widths && PANES[layout].length > 1 ? widthKey(widths) : undefined;
      if (key !== undefined && this.#widths?.key === key) {
        tree.setAttribute(WIDTHS_ATTRIBUTE, key);
        return;
      }
      this.#widths?.release?.();
      this.#widths = undefined;
      if (key !== undefined && widths) {
        const root = this.shadowRoot as ShadowRoot;
        const served = root.querySelector<HTMLStyleElement>(`style[${WIDTHS_ATTRIBUTE}="${key}"]`)?.sheet;
        const release = served ? undefined : acquirePaneWidths(root, widths);
        if (served || release) {
          this.#widths = { key, release };
          tree.setAttribute(WIDTHS_ATTRIBUTE, key);
          return;
        }
      }
      tree.removeAttribute(WIDTHS_ATTRIBUTE);
    }

    get size(): ScaffoldSize {
      return this.#controller?.getSize() ?? "compact";
    }

    get visible(): ScaffoldPane[] {
      return this.#controller?.getVisible() ?? [];
    }

    get rulers(): ScaffoldRulers {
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

    show(pane: ScaffoldPane): boolean {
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

    #cell(name: ScaffoldPane): HTMLElement | null {
      return this.#tree?.querySelector(`.${BLOCK}__pane--${name}`) ?? null;
    }

    #labelCell(cell: HTMLElement, layout: ScaffoldLayout, pane: ScaffoldPane, value: string | null): void {
      const label = paneLabel(layout, pane, value);
      if (layout === "single-pane") labelPane(cell, label);
      else cell.setAttribute("aria-label", label ?? "");
    }

    /** Whether a slot of the tree has anything assigned to it. */
    #filled(part: string): boolean {
      const slot = this.#tree?.querySelector<HTMLSlotElement>(`.${BLOCK}__${part} > slot`);
      return !!slot && slot.assignedNodes().length > 0;
    }

    #paneBarSlots(): Set<string> {
      const active = new Set<string>();
      for (const child of this.children) {
        const slot = child.getAttribute("slot");
        if (slot && PANE_BAR_SLOT_SET.has(slot)) active.add(slot);
      }
      return active;
    }

    #syncPaneBars(layout: ScaffoldLayout): void {
      const tree = this.#tree;
      if (!tree) return;
      const grid = tree.querySelector<HTMLElement>(`.${BLOCK}__grid`);
      if (!grid) return;
      const active = this.#paneBarSlots();
      const doc = this.ownerDocument;
      for (const pane of PANES[layout]) {
        const cell = tree.querySelector<HTMLElement>(`.${BLOCK}__pane--${pane}`);
        if (!cell) continue;
        for (const edge of ["top", "bottom"] as const) {
          const slotName = `${pane}-${edge}`;
          const existing = grid.querySelector<HTMLElement>(`:scope > .${BLOCK}__pane-bar--${edge}.${BLOCK}__pane-bar--${pane}`);
          if (active.has(slotName)) {
            if (!existing) {
              const bar = doc.createElement("div");
              bar.className = `${BLOCK}__pane-bar ${BLOCK}__pane-bar--${edge} ${BLOCK}__pane-bar--${pane}`;
              const slotEl = doc.createElement("slot");
              slotEl.setAttribute("name", slotName);
              bar.append(slotEl);
              if (edge === "top") grid.insertBefore(bar, cell);
              else grid.insertBefore(bar, cell.nextSibling);
            }
          } else {
            existing?.remove();
          }
        }
      }
      for (const child of this.children) {
        const slot = child.getAttribute("slot");
        if (slot && PANE_BAR_SLOT_SET.has(slot)) demotePaneBanner(child);
        else restorePaneBanner(child);
      }
      // A node moved out of the scaffold entirely is no longer pane-local, so
      // its demotion is undone here too, not only on a slot attribute change.
      for (const node of Array.from(demotedPaneBars)) {
        const slot = node.getAttribute("slot");
        if (!slot || !PANE_BAR_SLOT_SET.has(slot) || !this.contains(node)) restorePaneBanner(node);
      }
    }

    /** Keeps the tree that is there when it is this layout's, writes it otherwise, and wires it. */
    #wire(): void {
      const root = this.shadowRoot as ShadowRoot;
      const layout = this.layout;
      const names = PANES[layout];
      this.#controller?.destroy();

      // This layout's tree with all its cells is kept, whatever their order and
      // their names: the side and the labels in force are applied below.
      let tree = root.querySelector<HTMLElement>(`.${BLOCK}[data-layout="${layout}"]`);
      if (!tree || names.some((name) => !(tree as HTMLElement).querySelector(`.${BLOCK}__pane--${name}`))) {
        root.querySelector(`.${BLOCK}`)?.remove();
        const paneBars = this.#paneBarSlots();
        tree = placeTree(this.ownerDocument, {
          layout,
          supportingPosition: this.getAttribute("supporting-position"),
          pane: this.getAttribute("pane"),
          margins: this.getAttribute("margins"),
          safeAreas: this.hasAttribute("safe-areas"),
          alignPaneBars: this.hasAttribute(ALIGN_PANE_BARS),
          ...(paneBars.size ? { paneBars } : {}),
        });
        root.append(tree);
      }
      this.#tree = tree;
      if (this.hasAttribute(ALIGN_PANE_BARS)) tree.setAttribute("data-align-pane-bars", "");
      else tree.removeAttribute("data-align-pane-bars");
      this.#applyRulerAttrs();
      this.#syncPaneBars(layout);
      if (!this.#childObserver && typeof MutationObserver === "function") {
        this.#childObserver = new MutationObserver(() => this.#syncPaneBars(this.layout));
        // A slot attribute change on a direct child moves it between regions as
        // surely as adding or removing it does, so both are observed.
        this.#childObserver.observe(this, { childList: true, attributes: true, attributeFilter: ["slot"], subtree: true });
      }
      // A root the server wrote brings its stylesheet, and one styled before keeps
      // it. Otherwise the registered one is adopted; a sheet constructed in
      // another document cannot be, and its text goes in a style element.
      if (!Array.from(root.querySelectorAll<HTMLStyleElement | HTMLLinkElement>("style,link")).some(node => node.localName === "link" || node.sheet)) {
        try {
          if (!root.adoptedStyleSheets?.length) applyStyles(root, STYLES);
        } catch {
          const style = this.ownerDocument.createElement("style");
          style.textContent = STYLES.map((name) => styleText(name)).join("");
          root.prepend(style);
        }
      }
      this.#applyWidths(layout);

      const part = (name: string): HTMLElement => (tree as HTMLElement).querySelector(`.${BLOCK}__${name}`) as HTMLElement;
      const cells = new Map(names.map((name) => [name, part(`pane--${name}`)]));
      for (const [name, cell] of cells) this.#labelCell(cell, layout, name, this.getAttribute(`${name}-label`));
      const fire = (type: string, detail: unknown, cancelable = false): boolean =>
        this.dispatchEvent(new CustomEvent(type, { detail, cancelable, bubbles: true, composed: true }));
      const controller = createController(
        {
          root: tree,
          panes: part("panes"),
          grid: part("grid"),
          state: part("state"),
          cells,
          regions: { top: part("top"), bottom: part("bottom"), leading: part("leading"), trailing: part("trailing") },
        },
        layout,
        // The side the tree has now; the side in force is applied below, by moving a cell.
        { pane: this.getAttribute("pane") as ScaffoldPane, supporting: sideOf(tree.getAttribute("data-supporting")), measureRulers: this.measureRulers },
        {
          filled: (name) => this.#filled(`pane--${name}`),
          beside: () => this.#filled("leading") || this.#filled("trailing"),
          ask: (pane, from) => fire("panerequest", { pane, from }, true),
          // The host says what is true when it becomes true: before focus moves
          // and apart from any report. With no `pane` attribute the first pane
          // is what the host already says.
          selected: (pane) => {
            if ((this.getAttribute("pane") ?? names[0]) !== pane) this.#reflect("pane", pane);
          },
          sized: (size) => this.#reflect("size", size),
          // A report carries what was sampled and writes nothing.
          changed: (pane, visible) => fire("panechange", { pane, visible }),
          resized: (size) => fire("sizechange", { size }),
        },
      );
      this.#controller = controller;
      if (layout === "supporting-pane") controller.setSupportingPosition((this.getAttribute("supporting-position") ?? "trailing") as Side);
      const pane = this.getAttribute("pane");
      if (pane !== null && pane !== controller.getPane()) this.#reflect("pane", controller.getPane());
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
