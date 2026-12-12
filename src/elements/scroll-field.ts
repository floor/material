// src/elements/scroll-field.ts
/**
 * `<m-scroll-field>`: the M3 Expressive scroll field as a form-associated
 * custom element.
 *
 * Supply discrete choices via the `values` property (array of numbers, strings,
 * or `{ value, label?, disabled? }` items), the `values` attribute (comma-separated
 * tokens or a JSON array), or a numeric range via `min`, `max`, and `step`.
 * When omitted, defaults to integers `0..9`.
 *
 * Keyboard navigation follows the M3 scroll-fields accessibility spec
 * (`m3.material.io/components/scroll-fields/accessibility`): `Tab` focuses the
 * `role="spinbutton"` field, `ArrowUp`/`ArrowDown` step values, and `Space` or
 * `Enter` swaps to direct text input (`mode="input"`).
 *
 * Parts: `scroll-field`, `root`, `caption`, `list`, `item`, `label`, `input`, `error`.
 *
 * @module elements
 */

import createScrollField from "../components/scroll-field";
import type {
  ScrollFieldComponent,
  ScrollFieldConfig,
  ScrollFieldItem,
  ScrollFieldMode,
  ScrollFieldPrimitive,
  ScrollFieldSize,
  ScrollFieldSizing,
} from "../components/scroll-field/types";
import { defineElement, type DefineOptions, type ElementInstance, type ElementSpec } from "./define";

const SIZES: readonly ScrollFieldSize[] = ["small", "medium", "large", "auto"];
const SIZINGS: readonly ScrollFieldSizing[] = ["fixed", "fill"];
const MODES: readonly ScrollFieldMode[] = ["scroll", "input"];

const parseValuesAttr = (raw: unknown): readonly ScrollFieldItem[] | null => {
  if (Array.isArray(raw)) return raw as readonly ScrollFieldItem[];
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith("[")) {
    try {
      const parsed = JSON.parse(trimmed);
      if (Array.isArray(parsed) && parsed.length > 0) return parsed as readonly ScrollFieldItem[];
    } catch { /* fall through to comma split */ }
  }
  const parts = trimmed.split(",").map((s) => s.trim()).filter(Boolean);
  if (parts.length === 0) return null;
  const allNumeric = parts.every((p) => /^-?\d+(\.\d+)?$/.test(p));
  return allNumeric ? parts.map(Number) : parts;
};

const buildRange = (minVal: unknown, maxVal: unknown, stepVal: unknown): readonly number[] => {
  const min = typeof minVal === "number" && Number.isFinite(minVal) ? minVal : 0;
  const max = typeof maxVal === "number" && Number.isFinite(maxVal) ? maxVal : 9;
  const rawStep = typeof stepVal === "number" && Number.isFinite(stepVal) && stepVal > 0 ? stepVal : 1;
  if (max < min) return [min];
  const out: number[] = [];
  const precision = (String(rawStep).split(".")[1] ?? "").length;
  const limit = 1000;
  for (let v = min, i = 0; v <= max + 1e-9 && i < limit; v += rawStep, i++) {
    out.push(precision > 0 ? Number(v.toFixed(precision)) : v);
  }
  return out.length > 0 ? out : [min];
};

const coerceValue = (raw: unknown, values: readonly ScrollFieldItem[]): ScrollFieldPrimitive | undefined => {
  if (raw === null || raw === undefined || raw === "") return undefined;
  if (typeof raw === "number") return raw;
  const str = String(raw);
  const first = values[0];
  const sampleVal = typeof first === "object" && first !== null && "value" in first ? first.value : first;
  if (typeof sampleVal === "number") {
    const num = Number(str);
    if (Number.isFinite(num)) return num;
  }
  return str;
};

const resolveError = (raw: unknown): boolean | string => {
  if (raw === null || raw === undefined || raw === false) return false;
  if (raw === true || raw === "") return true;
  return String(raw);
};

interface ScrollFieldElementConfig extends Partial<ScrollFieldConfig> {
  min?: number;
  max?: number;
  step?: number;
}

const scrollFieldSpec = {
  name: "scroll-field",
  create: (config) => {
    const cfg = config as ScrollFieldElementConfig;
    const parsedValues = parseValuesAttr(cfg.values) ?? buildRange(cfg.min, cfg.max, cfg.step);
    const size = SIZES.find((s) => s === cfg.size);
    const sizing = SIZINGS.find((s) => s === cfg.sizing);
    const mode = MODES.find((m) => m === cfg.mode);
    return createScrollField({
      values: parsedValues,
      value: coerceValue(cfg.value, parsedValues),
      size,
      sizing,
      loop: Boolean(cfg.loop),
      mode,
      disabled: Boolean(cfg.disabled),
      error: resolveError(cfg.error),
      label: typeof cfg.label === "string" ? cfg.label : undefined,
      ariaLabel: typeof cfg.ariaLabel === "string" ? cfg.ariaLabel : undefined,
      inputMode: cfg.inputMode === "numeric" || cfg.inputMode === "decimal" || cfg.inputMode === "text" ? cfg.inputMode : undefined,
    });
  },
  styles: ["scroll-field"],
  hostStyles: ':host{display:inline-flex;vertical-align:top}:host([sizing="fill"]:not([hidden])){display:flex;width:100%}',
  attributes: {
    values: { type: "string", config: "values" },
    min: { type: "number", config: "min" },
    max: { type: "number", config: "max" },
    step: { type: "number", config: "step" },
    value: {
      type: "string",
      config: "value",
      update: (c, v) => {
        if (v === null) return;
        const current = c.getValue();
        const next = typeof current === "number" && v !== "" && Number.isFinite(Number(v)) ? Number(v) : String(v);
        c.setValue(next);
      },
    },
    size: { type: "string", config: "size" },
    sizing: { type: "string", config: "sizing" },
    loop: { type: "boolean", config: "loop" },
    mode: {
      type: "string",
      config: "mode",
      update: (c, v) => void c.setMode(v === "input" ? "input" : "scroll"),
    },
    disabled: {
      type: "boolean",
      config: "disabled",
      update: (c, v) => void c.setDisabled(Boolean(v)),
    },
    error: {
      type: "string",
      config: "error",
      update: (c, v) => void c.setError(resolveError(v)),
    },
    label: { type: "string", config: "label" },
    "aria-label": { type: "string", config: "ariaLabel" },
    inputmode: { type: "string", config: "inputMode" },
    name: { type: "string" },
  },
  properties: {
    value: {
      get: (c) => c.getValue(),
      set: (c, v) => void c.setValue(v as ScrollFieldPrimitive),
      config: "value",
    },
    values: {
      get: (c) => c.getValues(),
      set: (c, v) => {
        const parsed = parseValuesAttr(v);
        if (parsed) c.setValues(parsed);
      },
      config: "values",
    },
  },
  events: {
    input: { detail: (payload) => payload },
    change: { detail: (payload) => payload },
  },
  form: {
    value: (c) => String(c.getValue()),
    events: ["input", "change"],
    activate: (c) => c.focus(),
    disable: (c, disabled) => c.setDisabled(disabled),
  },
  methods: ["focus", "setMode", "toggleMode", "stop", "refresh"] as const,
  setup: (_host, c) => {
    // The inner <input>'s native composed `input`/`change` events would reach
    // the page beside the element's own CustomEvents: stop them at the shadow root.
    const stop = (event: Event): void => event.stopPropagation();
    const input = c.inputElement;
    input.addEventListener("input", stop);
    input.addEventListener("change", stop);
    return () => {
      input.removeEventListener("input", stop);
      input.removeEventListener("change", stop);
    };
  },
} satisfies ElementSpec<ScrollFieldComponent>;

export const scrollFieldElement = defineElement<ScrollFieldComponent>(scrollFieldSpec);
export type ScrollFieldSpec = typeof scrollFieldSpec;
/** `<m-scroll-field>` as a ref or a query returns it. */
export type ScrollFieldElement = ElementInstance<ScrollFieldSpec, ScrollFieldComponent>;

/** Registers `<m-scroll-field>` (or `<prefix-scroll-field>`). */
export const defineScrollField = (options?: DefineOptions): string => scrollFieldElement.define(options);

declare global {
  /** `document.querySelector("m-…")` and `createElement` return the element's type (the default prefix). */
  interface HTMLElementTagNameMap {
    "m-scroll-field": ScrollFieldElement;
  }
}
