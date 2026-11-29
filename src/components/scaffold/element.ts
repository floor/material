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
import { PREFIX } from "../../core/config";
import { applyStyles, DEFAULT_PREFIX, registerStyles } from "../../elements/styles";
import { createController, paneLabel, paneOrder, PANES, type ScaffoldController } from "./controller";
import type { ScaffoldLayout, ScaffoldPane, ScaffoldSize } from "./types";

const BLOCK = `${PREFIX}-scaffold`;
const HOST = "host:scaffold";
const STYLES = [HOST, "scaffold"] as const;

/** The host fills the box it is given; the tree inside does the rest. */
export const SCAFFOLD_HOST_STYLES = ":host{display:block;block-size:100%;min-block-size:0}";

const ALL_PANES: ScaffoldPane[] = ["list", "detail", "main", "supporting", "feed"];

const layoutOf = (value: string | null): ScaffoldLayout =>
  Object.hasOwn(PANES, value as string) ? (value as ScaffoldLayout) : "list-detail";
const sideOf = (value: string | null): "leading" | "trailing" => (value === "leading" ? "leading" : "trailing");
const escape = (text: string): string => text.replace(/[&<"]/g, (c) => `&#${c.charCodeAt(0)};`);

/** What the tree is made from: the host's attributes, by name. */
export interface ScaffoldTreeOptions {
  layout?: string | null;
  pane?: string | null;
  supporting?: string | null;
  /** The name of a pane for assistive technology, by pane. */
  labels?: Partial<Record<ScaffoldPane, string | null>>;
}

/**
 * The scaffold's shadow tree as markup: the regions and the panes of the
 * layout, each with its slot, in the order they are on screen. The element
 * writes it when it finds none; a server writes the same inside
 * `<template shadowrootmode="open">`, after the stylesheet.
 */
export const scaffoldTree = (options: ScaffoldTreeOptions = {}): string => {
  const layout = layoutOf(options.layout ?? null);
  const side = sideOf(options.supporting ?? null);
  const pane = PANES[layout].includes(options.pane as ScaffoldPane) ? options.pane : PANES[layout][0];
  const region = (name: string): string => `<div class="${BLOCK}__${name}"><slot name="${name}"></slot></div>`;
  const cell = (name: ScaffoldPane): string =>
    `<div class="${BLOCK}__pane ${BLOCK}__pane--${name}" tabindex="-1" role="group" aria-label="${escape(options.labels?.[name] ?? paneLabel(name))}"><slot name="${name}"></slot></div>`;
  return `<div class="${BLOCK}" data-layout="${layout}" data-pane="${pane}"${layout === "supporting-pane" ? ` data-supporting="${side}"` : ""}>` +
    region("leading") + region("top") +
    `<div class="${BLOCK}__area"><div class="${BLOCK}__panes"><div class="${BLOCK}__grid"><div class="${BLOCK}__state"></div>` +
    paneOrder(layout, side).map(cell).join("") +
    `</div></div></div>` + region("trailing") + region("bottom") + `</div>`;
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
  const hosts = [`${scaffold}>${bar}[slot=top]`, `${scaffold}>:not(${bar})[slot=top]>${bar}`];
  return `${hosts.flatMap((host) => [`${host}::part(top-app-bar)`, `${host}:not(:defined)`]).join()}{position:static}`;
};

const pageSheets = new Map<string, CSSStyleSheet>();
/** Adopts the page rule into the root a scaffold stands in, once for each root and tag prefix. */
const adoptPageRules = (host: HTMLElement): void => {
  const scope = host.getRootNode() as Document | ShadowRoot;
  if (!scope.adoptedStyleSheets || typeof CSSStyleSheet !== "function") return;
  const prefix = host.localName.slice(0, -(scaffoldDescription.name.length + 1));
  let sheet = pageSheets.get(prefix);
  if (!sheet) {
    sheet = new CSSStyleSheet();
    sheet.replaceSync(scaffoldPageRules(prefix));
    pageSheets.set(prefix, sheet);
  }
  if (!scope.adoptedStyleSheets.includes(sheet)) scope.adoptedStyleSheets = [...scope.adoptedStyleSheets, sheet];
};

/** The request before the selected pane changes: cancelable. */
export type ScaffoldPaneRequestEvent = CustomEvent<{ pane: ScaffoldPane; from: ScaffoldPane }>;
export type ScaffoldPaneChangeEvent = CustomEvent<{ pane: ScaffoldPane; visible: ScaffoldPane[] }>;
export type ScaffoldSizeChangeEvent = CustomEvent<{ size: ScaffoldSize }>;

export interface ScaffoldElement extends HTMLElement {
  /** The layout: `list-detail`, `supporting-pane` or `feed`. The `layout` attribute. */
  layout: ScaffoldLayout;
  /** The selected pane. Writing it, or the `pane` attribute, changes it without asking and without an event. */
  pane: ScaffoldPane;
  /** The side of the supporting pane. The `supporting` attribute. */
  supporting: "leading" | "trailing";
  /** The size class of the frame; also the `size` attribute. */
  readonly size: ScaffoldSize;
  /** The panes shown, in the order they are on screen. */
  readonly visible: ScaffoldPane[];
  /** Asks (`panerequest`, cancelable), then shows the pane; true when the scaffold changed it. */
  show: (pane: ScaffoldPane) => boolean;
  /** Asks, then shows the layout's first pane. */
  dismiss: () => boolean;
}

/** What the element reads and fires, for the adapters and the documentation. */
export const scaffoldDescription = {
  name: "scaffold",
  attributes: ["layout", "pane", "supporting", "size", ...ALL_PANES.map((name) => `${name}-label`)],
  properties: ["layout", "pane", "supporting", "size", "visible"],
  methods: ["show", "dismiss"],
  events: ["panerequest", "panechange", "sizechange"],
  slots: ["leading", "top", "trailing", "bottom", ...ALL_PANES],
} as const;

const WRITABLE = ["layout", "pane", "supporting"] as const;

const createScaffoldClass = (): CustomElementConstructor => {
  class Scaffold extends HTMLElement {
    static observedAttributes = ["layout", "pane", "supporting", ...ALL_PANES.map((name) => `${name}-label`)];

    #controller: ScaffoldController | null = null;
    #tree: HTMLElement | null = null;

    constructor() {
      super();
      // A declarative root is kept as it is: attaching another would empty it.
      if (!this.shadowRoot) this.attachShadow({ mode: "open" });
    }

    connectedCallback(): void {
      // A property set before the element was defined shadows the accessor.
      const self = this as unknown as Record<string, unknown>;
      for (const name of WRITABLE) {
        if (Object.hasOwn(this, name)) {
          const value = self[name];
          delete self[name];
          self[name] = value;
        }
      }
      adoptPageRules(this);
      this.#wire();
    }

    disconnectedCallback(): void {
      this.#controller?.destroy();
      this.#controller = null;
    }

    attributeChangedCallback(name: string, _old: string | null, value: string | null): void {
      // A value the element reflects comes back here too: the controller
      // already has it, so writing it again changes nothing.
      if (!this.#controller) return;
      if (name === "layout") this.#wire();
      else if (name === "pane") this.#controller.setPane((value ?? PANES[layoutOf(this.getAttribute("layout"))][0]) as ScaffoldPane);
      else if (name === "supporting") this.#controller.setSupporting(sideOf(value));
      else this.#cell(name.slice(0, -6) as ScaffoldPane)?.setAttribute("aria-label", value ?? paneLabel(name.slice(0, -6) as ScaffoldPane));
    }

    get layout(): ScaffoldLayout {
      return layoutOf(this.getAttribute("layout"));
    }
    set layout(value: ScaffoldLayout) {
      this.setAttribute("layout", value);
    }

    get pane(): ScaffoldPane {
      return this.#controller?.getPane() ?? ((this.getAttribute("pane") ?? PANES[this.layout][0]) as ScaffoldPane);
    }
    set pane(value: ScaffoldPane) {
      this.setAttribute("pane", value);
    }

    get supporting(): "leading" | "trailing" {
      return sideOf(this.getAttribute("supporting"));
    }
    set supporting(value: "leading" | "trailing") {
      this.setAttribute("supporting", value);
    }

    get size(): ScaffoldSize {
      return this.#controller?.getSize() ?? "compact";
    }

    get visible(): ScaffoldPane[] {
      return this.#controller?.getVisible() ?? [];
    }

    show(pane: ScaffoldPane): boolean {
      return this.#controller?.show(pane) ?? false;
    }

    dismiss(): boolean {
      return this.#controller?.dismiss() ?? false;
    }

    #cell(name: ScaffoldPane): HTMLElement | null {
      return this.#tree?.querySelector(`.${BLOCK}__pane--${name}`) ?? null;
    }

    #reflect(name: string, value: string): void {
      if (this.getAttribute(name) !== value) this.setAttribute(name, value);
    }

    /** Whether a slot of the tree has anything assigned to it. */
    #filled(part: string): boolean {
      const slot = this.#tree?.querySelector<HTMLSlotElement>(`.${BLOCK}__${part} > slot`);
      return !!slot && slot.assignedNodes().length > 0;
    }

    /** Keeps the tree that is there when it is this layout's, writes it otherwise, and wires it. */
    #wire(): void {
      const root = this.shadowRoot as ShadowRoot;
      const layout = this.layout;
      const side = this.supporting;
      this.#controller?.destroy();

      const order = paneOrder(layout, side);
      const found = root.querySelector<HTMLElement>(`.${BLOCK}[data-layout="${layout}"]`);
      const cellsOf = (tree: HTMLElement): HTMLElement[] => Array.from(tree.querySelectorAll<HTMLElement>(`.${BLOCK}__pane`));
      const kept = !!found && cellsOf(found).map((cell) => cell.className).join() === order.map((name) => `${BLOCK}__pane ${BLOCK}__pane--${name}`).join();
      if (!kept) {
        root.querySelector(`.${BLOCK}`)?.remove();
        const labels = Object.fromEntries(order.map((name) => [name, this.getAttribute(`${name}-label`)]));
        const made = document.createElement("template");
        made.innerHTML = scaffoldTree({ layout, supporting: side, pane: this.getAttribute("pane"), labels });
        root.append(made.content);
      }
      // A root the server wrote brings its stylesheet; one made here adopts the registered one.
      if (!root.querySelector("style,link")) applyStyles(root, STYLES);

      const tree = root.querySelector<HTMLElement>(`.${BLOCK}`) as HTMLElement;
      this.#tree = tree;
      const part = (name: string): HTMLElement => tree.querySelector(`.${BLOCK}__${name}`) as HTMLElement;
      const fire = (type: string, detail: unknown, cancelable = false): boolean =>
        this.dispatchEvent(new CustomEvent(type, { detail, cancelable, bubbles: true, composed: true }));
      this.#controller = createController(
        { root: tree, panes: part("panes"), grid: part("grid"), state: part("state"), cells: new Map(order.map((name) => [name, part(`pane--${name}`)])) },
        layout,
        { pane: (this.getAttribute("pane") ?? undefined) as ScaffoldPane | undefined, supporting: side },
        {
          filled: (name) => this.#filled(`pane--${name}`),
          beside: () => this.#filled("leading") || this.#filled("trailing"),
          ask: (pane, from) => fire("panerequest", { pane, from }, true),
          // The host says what is true before anyone is told. With no `pane`
          // attribute the first pane is what it already says, so a report of
          // the width alone writes nothing on the host.
          changed: (pane, visible) => {
            if ((this.getAttribute("pane") ?? PANES[layout][0]) !== pane) this.#reflect("pane", pane);
            fire("panechange", { pane, visible });
          },
          resized: (size) => {
            this.#reflect("size", size);
            fire("sizechange", { size });
          },
        },
      );
      // The size the frame starts with, said on the host and to no listener.
      this.#reflect("size", this.#controller.getSize());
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
  const tag = `${options.prefix ?? DEFAULT_PREFIX}-${scaffoldDescription.name}`;
  if (customElements.get(tag)) return tag;
  registerStyles({ [HOST]: SCAFFOLD_HOST_STYLES });
  base ??= createScaffoldClass();
  // A constructor registers once per registry: another prefix needs its own subclass.
  const ctor: CustomElementConstructor = registered.size === 0 ? base : class extends base {};
  customElements.define(tag, ctor);
  registered.add(ctor);
  return tag;
};
