// src/components/scroll-field/element.ts
/**
 * `<m-scroll-field>`: standalone Material 3 Scroll Field custom element.
 *
 * @module elements
 */
import createScrollField from "./scroll-field";
import type {
  ScrollFieldComponent,
  ScrollFieldConfig,
  ScrollFieldItem,
  ScrollFieldMode,
  ScrollFieldSize,
  ScrollFieldSizing,
  ScrollFieldValue,
} from "./types";
import { defineElement, type DefineOptions, type ElementInstance, type ElementSpec } from "../../elements/define";

const parseValuesAttr = (raw: string | null): ScrollFieldItem[] => {
  if (!raw) return [];
  const trimmed = raw.trim();
  if (!trimmed) return [];
  if (trimmed.startsWith("[")) {
    try {
      const parsed = JSON.parse(trimmed);
      if (Array.isArray(parsed)) return parsed as ScrollFieldItem[];
    } catch {
      // fall through to comma-separated parsing
    }
  }
  return trimmed.split(",").map((part) => {
    const token = part.trim();
    const num = Number(token);
    return token !== "" && !Number.isNaN(num) ? num : token;
  });
};

const itemValue = (item: ScrollFieldItem): ScrollFieldValue =>
  typeof item === "string" || typeof item === "number" ? item : item.value;

const resolveValueAttr = (raw: string | null, items: readonly ScrollFieldItem[]): ScrollFieldValue | undefined => {
  if (raw === null) return undefined;
  if (items.length > 0) {
    for (const item of items) {
      if (itemValue(item) === raw) return raw;
    }
    const num = Number(raw);
    if (raw !== "" && !Number.isNaN(num)) {
      for (const item of items) {
        if (itemValue(item) === num) return num;
      }
    }
    return raw;
  }
  const num = Number(raw);
  return raw !== "" && !Number.isNaN(num) ? num : raw;
};

const scrollFieldSpec = {
  name: "scroll-field",
  create: (config) => createScrollField(config as unknown as ScrollFieldConfig),
  styles: ["scroll-field"],
  hostStyles: ":host{display:inline-flex;vertical-align:top}:host([sizing='fill']){display:flex;width:100%}",
  attributes: {
    values: {
      type: "string",
      update: (c, v) => void c.setValues(parseValuesAttr(v == null ? null : String(v))),
    },
    value: {
      type: "string",
      update: (c, v) => {
        const parsed = resolveValueAttr(v == null ? null : String(v), c.getValues());
        if (parsed !== undefined) c.setValue(parsed);
      },
    },
    loop: { type: "boolean", config: "loop" },
    size: { type: "string", config: "size" },
    sizing: { type: "string", config: "sizing" },
    mode: {
      type: "string",
      config: "mode",
      update: (c, v) => {
        if (v === "scroll" || v === "input") c.setMode(v);
      },
    },
    "input-mode": { type: "string", config: "inputMode" },
    label: { type: "string", config: "label" },
    "aria-label": { type: "string", config: "ariaLabel" },
    disabled: { type: "boolean", config: "disabled", update: (c, v) => void c.setDisabled(Boolean(v)) },
    error: { type: "string", config: "error", update: (c, v) => void c.setError(v == null ? false : String(v)) },
  },
  properties: {
    value: {
      get: (c) => c.getValue(),
      set: (c, v) => {
        if (v !== undefined && v !== null) c.setValue(v as ScrollFieldValue);
      },
      config: "value",
    },
    values: {
      get: (c) => c.getValues(),
      set: (c, v) => {
        if (Array.isArray(v)) c.setValues(v as ScrollFieldItem[]);
      },
      config: "values",
    },
    mode: {
      get: (c) => c.getMode(),
      set: (c, v) => {
        if (v === "scroll" || v === "input") c.setMode(v as ScrollFieldMode);
      },
      config: "mode",
    },
    disabled: {
      get: (c) => c.isDisabled(),
      set: (c, v) => void c.setDisabled(Boolean(v)),
      config: "disabled",
    },
  },
  config: (host) => {
    const rawValues = host.getAttribute("values");
    const rawValue = host.getAttribute("value");
    const values = parseValuesAttr(rawValues);
    return {
      values,
      ...(rawValue !== null ? { value: resolveValueAttr(rawValue, values) } : {}),
      size: (host.getAttribute("size") as ScrollFieldSize | null) ?? "auto",
      sizing: (host.getAttribute("sizing") as ScrollFieldSizing | null) ?? "hug",
    };
  },
} satisfies ElementSpec<ScrollFieldComponent>;

export const scrollFieldElement = defineElement<ScrollFieldComponent>(scrollFieldSpec);
export type ScrollFieldSpec = typeof scrollFieldSpec;
export type ScrollFieldElement = ElementInstance<ScrollFieldSpec, ScrollFieldComponent>;

/** Registers `<m-scroll-field>` (or `<prefix-scroll-field>`). */
export const defineScrollField = (options?: DefineOptions): string => scrollFieldElement.define(options);

declare global {
  interface HTMLElementTagNameMap {
    "m-scroll-field": ScrollFieldElement;
  }
}
