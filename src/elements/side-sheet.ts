// src/elements/side-sheet.ts
/**
 * `<m-side-sheet>`: the side sheet as a custom element. Its regions are
 * slots: `headline` (the `headline` attribute is its fallback text), which
 * names the sheet, and the default slot, the content. The header's close
 * button is the factory's; `no-close-button` drops it. `position` is `start`
 * or `end` (the default), logical as on the factory, and `width` its width
 * in pixels (256 by default, up to 400).
 *
 * Standard by default, docked beside the page. `modal`, and
 * `variant="modal"`, make it the modal sheet in the factory's top layer
 * (`layer: "top"`): a native `<dialog>` in the element's shadow root, shown
 * with `showModal()`, above every z-index, the page outside inert, the scrim
 * its `::backdrop`; Escape and a click on the backdrop close it, unless
 * `no-close-on-scrim-click` or `no-close-on-escape` says otherwise. `detached`
 * insets the sheet 16dp from every screen edge and rounds all four corners at
 * CornerLarge for either variant.
 *
 * `open` shows it and reflects its state, as on `<dialog open>`. `show()` and
 * `close()` are its methods, and `open` and `close` are dispatched as it
 * opens and closes (not when the attribute is what changed).
 *
 * Parts: `side-sheet`, `container`, `header`, `title`, `close`, `content`.
 *
 * @module elements
 */

import createSideSheet from "../components/side-sheet";
import type { SideSheetComponent, SideSheetConfig } from "../components/side-sheet/types";
import { PREFIX } from "../core/config";
import { defineElement, type DefineOptions, type ElementInstance, type ElementSpec } from "./define";
import { headlineSlot, setHeadline, setSheetOpen, sheetSetup, syncSheet, type SheetParts } from "./sheet";

const PARTS: SheetParts = {
  container: "side-sheet__container",
  header: "side-sheet__header",
  title: "side-sheet__title",
};

/** The sheet with the `show()` the element names after `<dialog>`'s. */
export interface SideSheetElementComponent extends SideSheetComponent {
  show: () => SideSheetComponent;
}

interface SideSheetElementConfig extends SideSheetConfig {
  host?: HTMLElement;
  headline?: string;
  modal?: boolean;
  noCloseButton?: boolean;
  noCloseOnScrimClick?: boolean;
  noCloseOnEscape?: boolean;
}

const create = (config: SideSheetElementConfig): SideSheetElementComponent => {
  const { host, headline, modal, noCloseButton, noCloseOnScrimClick, noCloseOnEscape, ...rest } = config;
  const isModal = modal || host?.getAttribute("variant") === "modal";
  const content = document.createElement("slot");
  const sheet = createSideSheet({
    ...rest,
    // A placeholder the headline slot replaces, so the headline names the sheet
    title: " ",
    content,
    closeButton: !noCloseButton,
    closeOnScrimClick: !noCloseOnScrimClick,
    closeOnEscape: !noCloseOnEscape,
    variant: isModal ? "modal" : "standard",
    layer: isModal ? "top" : undefined,
  });
  headlineSlot(sheet, PARTS, headline);
  return Object.assign(sheet, { show: () => sheet.open() });
};

const sideSheetSpec = {
  name: "side-sheet",
  slots: ["headline"] as const,
  create: (config) => create(config as SideSheetElementConfig),
  styles: ["icon-button", "side-sheet"],
  get hostStyles(): string {
    const sheet = `.${PREFIX}-side-sheet`;
    return `:host{display:contents}` +
      `:host(:not(:defined)) ${sheet}--end:not(${sheet}--open):not(${sheet}--detached) ${sheet}__container{transform:none;inset-inline-end:calc(-1 * var(--${PREFIX}-side-sheet-width,256px))}` +
      `:host(:not(:defined)) ${sheet}--start:not(${sheet}--open):not(${sheet}--detached) ${sheet}__container{transform:none;inset-inline-start:calc(-1 * var(--${PREFIX}-side-sheet-width,256px))}`;
  },
  attributes: {
    open: { type: "boolean", update: (c, v) => setSheetOpen(c, !!v) },
    modal: { type: "boolean", config: "modal", global: false },
    // Read in create from the host. No update, so a later change recreates the sheet.
    variant: { type: "string" },
    headline: {
      type: "string",
      config: "headline",
      global: false,
      update: (c, v, host) => {
        setHeadline(c, v);
        syncSheet(host, c, PARTS);
      },
    },
    position: { type: "string", config: "position" },
    detached: { type: "boolean", config: "detached" },
    width: { type: "number", config: "width" },
    "no-close-button": { type: "boolean", config: "noCloseButton", global: false },
    "no-close-on-scrim-click": { type: "boolean", config: "noCloseOnScrimClick", global: false },
    "no-close-on-escape": { type: "boolean", config: "noCloseOnEscape", global: false },
    "aria-label": { type: "string", update: (c, _v, host) => syncSheet(host, c, PARTS) },
  },
  methods: ["show", "close"] as const,
  events: {
    open: { detail: () => null, state: true },
    close: { detail: () => null, state: true },
  },
  config: (host) => ({ host }),
  setup: (host, component) =>
    sheetSetup(host, component, PARTS, (handler) => {
      component.on("open", handler);
      component.on("close", handler);
      return () => {
        component.off("open", handler);
        component.off("close", handler);
      };
    }),
} satisfies ElementSpec<SideSheetElementComponent>;

export const sideSheetElement = defineElement<SideSheetElementComponent>(sideSheetSpec);
export type SideSheetSpec = typeof sideSheetSpec;
/** `<m-side-sheet>` as a ref or a query returns it. */
export type SideSheetElement = ElementInstance<SideSheetSpec, SideSheetElementComponent>;

/** Registers `<m-side-sheet>` (or `<prefix-side-sheet>`). */
export const defineSideSheet = (options?: DefineOptions): string => sideSheetElement.define(options);

declare global {
  /** `document.querySelector("m-…")` and `createElement` return the element's type (the default prefix). */
  interface HTMLElementTagNameMap {
    "m-side-sheet": SideSheetElement;
  }
}
