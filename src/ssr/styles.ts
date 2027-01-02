// src/ssr/styles.ts
import { hostStyleText, SHADOW_BASE_STYLES, type ElementSpec, type ElementComponent } from "../elements/define";
import { styleNames, styleText } from "../elements/styles";
import { escapeAttribute, rawText } from "./serialize";
import { pruneStyles } from "./prune-styles";
import type { RenderOptions } from "./render-element";

export interface ForeignStylesheet {
  readonly tag: string;
  readonly cssBase?: string;
  readonly css?: string;
}

/**
 * Builds one complete shadow stylesheet in browser cascade order:
 * host rules, shared shadow base styles, declared `spec.styles` without
 * repeats, and the optional compatibility layer last.
 */
export const buildStylesheet = (
  spec: Pick<ElementSpec<ElementComponent>, "name" | "styles" | "hostStyles">,
  sheets: Readonly<Record<string, string>> = {},
): string => {
  if (!spec || typeof spec !== "object" || Array.isArray(spec)) {
    throw new TypeError("Invalid element spec");
  }
  const name = (spec as { name?: unknown }).name;
  if (typeof name !== "string" || !name) {
    throw new TypeError("Invalid element spec name");
  }
  const specStyles = (spec as { styles?: unknown }).styles;
  if (!Array.isArray(specStyles) || specStyles.some(entry => typeof entry !== "string")) {
    throw new TypeError(`${name}: invalid element styles`);
  }
  const hostStyles = (spec as { hostStyles?: unknown }).hostStyles;
  if (hostStyles !== undefined && typeof hostStyles !== "string") {
    throw new TypeError(`${name}: invalid hostStyles`);
  }
  if (!sheets || typeof sheets !== "object" || Array.isArray(sheets)) {
    throw new TypeError(`${name}: sheets must be a record`);
  }
  const unique: string[] = [];
  const seen = new Set<string>();
  for (const entry of styleNames([...SHADOW_BASE_STYLES, ...specStyles])) {
    if (!seen.has(entry)) {
      seen.add(entry);
      unique.push(entry);
    }
  }
  const parts = [hostStyleText(spec)];
  for (const entry of unique) {
    let text: string | undefined;
    if (Object.prototype.hasOwnProperty.call(sheets, entry)) {
      const value = sheets[entry];
      if (typeof value !== "string") {
        throw new TypeError(`${name}: invalid stylesheet "${entry}"`);
      }
      text = value;
    } else {
      text = styleText(entry);
    }
    if (text === undefined) {
      throw new TypeError(`${name}: missing stylesheet "${entry}"`);
    }
    parts.push(text);
  }
  return parts.join("\n");
};

/**
 * `present` is the class set of the rendered shadow root. Inline mode drops
 * every rule the root can never match; link mode serves whole files and takes
 * no set.
 */
export const renderStyles = (
  spec: ElementSpec<ElementComponent>,
  options: RenderOptions,
  present?: ReadonlySet<string>,
  foreign?: ForeignStylesheet,
): string => {
  const nonceAttr = options.nonce ? ` nonce="${escapeAttribute(options.nonce)}"` : "";
  if (foreign) {
    const file = `${spec.name}.css`;
    if (options.styles === "link") {
      if (foreign.cssBase === undefined) {
        throw new TypeError(`${foreign.tag}: no address for ${file}`);
      }
      return `<link rel="stylesheet"${nonceAttr} href="${escapeAttribute(`${foreign.cssBase}/${file}`)}">`;
    }
    if (foreign.css === undefined) {
      throw new TypeError(`${foreign.tag}: no inline stylesheet for ${file}`);
    }
    const css = present === undefined ? foreign.css : pruneStyles(foreign.css, present);
    return `<style${nonceAttr}>${rawText("style", css)}</style>`;
  }
  const names = styleNames([...SHADOW_BASE_STYLES, ...spec.styles]);
  if (options.styles === "link") {
    const base = options.cssBase.replace(/\/$/, "");
    // The opt-in segmented button has no separate host stylesheet.
    const sheets = spec.name === "segmented-button" ? names : [`hosts/${spec.name}`, ...names];
    return sheets.map(name => {
      const path = name === "compat-3.16" ? "../../compat/3.16.css" : `${name}.css`;
      return `<link rel="stylesheet"${nonceAttr} href="${escapeAttribute(`${base}/${path}`)}">`;
    }).join("");
  }
  const sources = [styleText(`host:${spec.name}`) ?? hostStyleText(spec), ...names.map(name => {
    const text = styleText(name);
    if (text === undefined) throw new TypeError(`Missing SSR CSS module: ${name}`);
    return text;
  })];
  const css = sources.join("\n");
  return `<style${nonceAttr}>${rawText("style", present === undefined ? css : pruneStyles(css, present))}</style>`;
};
