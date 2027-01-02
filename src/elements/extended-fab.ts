// src/elements/extended-fab.ts
/**
 * `<m-extended-fab>`: the extended floating action button as a custom
 * element. Children are the label.
 *
 * `variant`, `size` (`small`, `medium`, `large`, or `baseline` — baseline,
 * not recommended in Expressive), `width`, `icon-position`,
 * `collapse-on-scroll` and `aria-label` have no setter on the extended FAB:
 * changing one recreates it. `variant="surface"` is the baseline Surface
 * color style (surface-container-high fill, primary foreground).
 * `type="submit"` and `type="reset"` act on the host's form.
 *
 * `placement` takes `none` (default), `top-start`, `top-end`, `bottom-start`
 * or `bottom-end`. Corners are fixed to the viewport with 16px margins and
 * follow text direction, including direction changes after upgrade. Changing
 * the attribute recreates the component. `position` is deprecated but keeps working throughout 3.x:
 * its left/right values stay physical in RTL. `placement` wins, including
 * `none`; removing it restores `position` when present.
 *
 * Parts: `extended-fab`, `icon`, `label` (also `text`), `ripple`.
 *
 * @module elements
 */

import createExtendedFab from "../components/extended-fab";
import { createBaseConfig } from "../components/extended-fab/config";
import type { ExtendedFabComponent, ExtendedFabConfig } from "../components/extended-fab/types";
import { defineElement, type DefineOptions, type ElementInstance, type ElementSpec } from "./define";
import { buttonAria, buttonForm, setupFormButton, typeAttribute } from "./form-button";
import { FLOATING_HOST_STYLES } from "./floating-placement";

const create = (config: ExtendedFabConfig): ExtendedFabComponent =>
  createExtendedFab({ ...config, type: "button" });

const extendedFabSpec = {
  name: "extended-fab",
  create: (config) => create(config as ExtendedFabConfig),
  styles: ["extended-fab"],
  hostStyles: ":host{vertical-align:middle}" + FLOATING_HOST_STYLES,
  attributes: {
    variant: { type: "string", config: "variant" },
    size: { type: "string", config: "size" },
    width: { type: "string", config: "width" },
    disabled: { type: "boolean", config: "disabled", update: (c, v) => void (v ? c.disable() : c.enable()) },
    /** Markup (HTML). Not sanitized by default: see Markup and sanitizing. */
    icon: { type: "string", config: "icon", update: (c, v) => void c.setIcon(String(v ?? "")) },
    "icon-directional": { type: "boolean", config: "iconDirectional" },
    "icon-position": { type: "string", config: "iconPosition" },
    /** @deprecated Use placement. The physical alias does not mirror in RTL and keeps working throughout 3.x. */
    position: {
      type: "string",
      config: "position",
      update: (c, v, host) => {
        const defaults = createBaseConfig({});
        if (!host.hasAttribute("placement") && defaults.placement === undefined) {
          c.setPosition(String(v ?? defaults.position ?? ""));
        }
      },
    },
    placement: { type: "string", config: "placement" },
    "collapse-on-scroll": { type: "boolean", config: "collapseOnScroll" },
    value: { type: "string", config: "value", update: (c, v) => void c.setValue(String(v ?? "")) },
    type: typeAttribute,
    ...buttonAria,
    "aria-label": { type: "string", config: "ariaLabel" },
  },
  methods: ["lower", "raise", "collapse", "expand"] as const,
  // Re-dispatched from the host, so pages and the adapters see them
  events: {
    collapse: { detail: () => null },
    expand: { detail: () => null },
  },
  slot: {
    attribute: "label" as const,
    config: "text",
    place: (c, slot) => void c.setText(slot as unknown as string),
  },
  form: buttonForm<ExtendedFabComponent>(),
  setup: setupFormButton,
} satisfies ElementSpec<ExtendedFabComponent>;

export const extendedFabElement = defineElement<ExtendedFabComponent>(extendedFabSpec);
export type ExtendedFabSpec = typeof extendedFabSpec;
/** `<m-extended-fab>` as a ref or a query returns it. */
export type ExtendedFabElement = ElementInstance<ExtendedFabSpec, ExtendedFabComponent>;

/** Registers `<m-extended-fab>` (or `<prefix-extended-fab>`). */
export const defineExtendedFab = (options?: DefineOptions): string => extendedFabElement.define(options);

declare global {
  /** `document.querySelector("m-…")` and `createElement` return the element's type (the default prefix). */
  interface HTMLElementTagNameMap {
    "m-extended-fab": ExtendedFabElement;
  }
}
