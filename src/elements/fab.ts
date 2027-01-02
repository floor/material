// src/elements/fab.ts
/**
 * `<m-fab>`: the floating action button as a custom element. It has no text,
 * so `aria-label` is its accessible name.
 *
 * `variant`, `size` (`default`, `medium`, `large`, or `small` — baseline,
 * not recommended in Expressive) and `aria-label` have no setter
 * on the FAB: changing one recreates it. `variant="surface"` is the baseline
 * Surface color style (surface-container-high fill, primary foreground).
 * `type="submit"` and `type="reset"` act on the host's form.
 *
 * `placement` takes `none` (default), `top-start`, `top-end`, `bottom-start`
 * or `bottom-end`. Corners are fixed to the viewport with 16px margins and
 * follow text direction, including direction changes after upgrade. Changing
 * the attribute recreates the component. `position` is deprecated but keeps working throughout 3.x:
 * its left/right values stay physical in RTL. `placement` wins, including
 * `none`; removing it restores `position` when present.
 *
 * Parts: `fab`, `icon`, `ripple`.
 *
 * @module elements
 */

import createFab from "../components/fab";
import { createBaseConfig } from "../components/fab/config";
import type { FabComponent, FabConfig } from "../components/fab/types";
import { defineElement, type DefineOptions, type ElementInstance, type ElementSpec } from "./define";
import { buttonAria, buttonForm, setupFormButton, typeAttribute } from "./form-button";
import { FLOATING_HOST_STYLES } from "./floating-placement";

const fabSpec = {
  name: "fab",
  create: (config) => createFab({ ...(config as FabConfig), type: "button" }),
  styles: ["fab"],
  hostStyles: ":host{vertical-align:middle}" + FLOATING_HOST_STYLES,
  attributes: {
    variant: { type: "string", config: "variant" },
    size: { type: "string", config: "size" },
    disabled: { type: "boolean", config: "disabled", update: (c, v) => void (v ? c.disable() : c.enable()) },
    /** Markup (HTML). Not sanitized by default: see Markup and sanitizing. */
    icon: { type: "string", config: "icon", update: (c, v) => void c.setIcon(String(v ?? "")) },
    "icon-directional": { type: "boolean", config: "iconDirectional" },
    /** @deprecated Use placement. The physical alias does not mirror in RTL and keeps working throughout 3.x. */
    position: {
      type: "string",
      config: "position",
      update: (c, v, host) => {
        const defaults = createBaseConfig({} as FabConfig);
        if (!host.hasAttribute("placement") && defaults.placement === undefined) {
          c.setPosition(String(v ?? defaults.position ?? ""));
        }
      },
    },
    placement: { type: "string", config: "placement" },
    value: { type: "string", config: "value", update: (c, v) => void c.setValue(String(v ?? "")) },
    type: typeAttribute,
    ...buttonAria,
    "aria-label": { type: "string", config: "ariaLabel" },
  },
  methods: ["lower", "raise"] as const,
  form: buttonForm<FabComponent>(),
  setup: setupFormButton,
} satisfies ElementSpec<FabComponent>;

export const fabElement = defineElement<FabComponent>(fabSpec);
export type FabSpec = typeof fabSpec;
/** `<m-fab>` as a ref or a query returns it. */
export type FabElement = ElementInstance<FabSpec, FabComponent>;

/** Registers `<m-fab>` (or `<prefix-fab>`). */
export const defineFab = (options?: DefineOptions): string => fabElement.define(options);

declare global {
  /** `document.querySelector("m-…")` and `createElement` return the element's type (the default prefix). */
  interface HTMLElementTagNameMap {
    "m-fab": FabElement;
  }
}
