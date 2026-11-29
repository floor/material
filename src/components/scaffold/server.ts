// src/components/scaffold/server.ts
/**
 * Server only: `<m-scaffold>`'s markup, written as strings.
 *
 * No DOM, no element registry and no factory run: the tree is fixed
 * (`scaffoldTree`), the stylesheet is the text `material/elements/css/scaffold`
 * registers, and the host's box before upgrade is its declarative root's
 * `:host`. The element keeps the nodes it finds, so a page painted from these
 * strings upgrades in place, with its scroll, its focus and its typed text.
 *
 * The root does not delegate focus: a press in the frame's margin focuses
 * nothing. The page rule that puts an app bar in `top` in the flow is written
 * as the host's first light child, so it is in the containing scope at first
 * paint — the document, or the app's own shadow root.
 *
 * The markup is not a sanitizer: children are the app's HTML, as with
 * `material/ssr`. Import `material/components/scaffold/element` in the browser
 * and call `defineScaffold()`.
 * @module components/scaffold/server
 */
import { DEFAULT_PREFIX, styleText } from "../../elements/styles";
import { SCAFFOLD_HOST_STYLES, scaffoldPageRules, scaffoldTree } from "./element";
import type { ScaffoldPane } from "./types";

/**
 * The host's attributes. The scaffold's own (`layout`, `pane`, `supporting`
 * and the five `*-label`s) also shape the tree; every other valid attribute
 * (`id`, `class`, `style`, `data-*`, `aria-*`, globals) is written on the host
 * as given. `true` writes an empty attribute; `false`, `null` and `undefined`
 * omit it.
 */
export interface ScaffoldRenderAttributes {
  readonly [name: string]: string | number | boolean | null | undefined;
}

/**
 * `prefix` is the tag prefix, `m` by default — the same option
 * `renderElement` takes.
 */
export interface ScaffoldRenderOptions {
  readonly prefix?: string;
}

const TAG = "scaffold";
const PREFIX = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;
const NAME = /^[a-z][a-z0-9_.:-]*$/;
const escape = (text: string): string => text.replace(/[&<"]/g, (character) => `&#${character.charCodeAt(0)};`);

const prefixOf = (options: ScaffoldRenderOptions): string => {
  const prefix = options.prefix ?? DEFAULT_PREFIX;
  if (typeof prefix !== "string" || !PREFIX.test(prefix)) throw new TypeError("Invalid tag prefix");
  return prefix;
};

/** The attributes as text, in the order given, with what cannot be written refused. */
const attributeText = (attributes: ScaffoldRenderAttributes): string => {
  if (!attributes || typeof attributes !== "object" || Array.isArray(attributes)) throw new TypeError("Attributes must be a record");
  let text = "";
  const seen = new Set<string>();
  for (const key of Reflect.ownKeys(attributes)) {
    if (typeof key !== "string") throw new TypeError("Attribute names must be strings");
    const name = key.toLowerCase();
    if (!NAME.test(name) || /^on/.test(name) || name === "srcdoc" || seen.has(name)) throw new TypeError(`Invalid host attribute: ${key}`);
    seen.add(name);
    const value = attributes[key];
    if (value === false || value === null || value === undefined) continue;
    if (!["string", "number", "boolean"].includes(typeof value) || (typeof value === "number" && !Number.isFinite(value))) {
      throw new TypeError(`Invalid value for attribute: ${key}`);
    }
    const written = value === true ? "" : String(value);
    if (written.includes("\0")) throw new TypeError(`NUL in attribute: ${key}`);
    text += ` ${name}="${escape(written)}"`;
  }
  return text;
};

/** What `scaffoldTree` reads of the host's attributes. */
const treeOptions = (attributes: ScaffoldRenderAttributes): { layout?: string; pane?: string; supporting?: string; labels?: Partial<Record<ScaffoldPane, string>> } => {
  const lower = new Map(Object.entries(attributes).map(([key, value]) => [key.toLowerCase(), value]));
  const labels: Partial<Record<ScaffoldPane, string>> = {};
  for (const pane of ["list", "detail", "main", "supporting", "feed"] as const) {
    const label = lower.get(`${pane}-label`);
    if (typeof label === "string") labels[pane] = label;
  }
  const text = (name: string): string | undefined => {
    const value = lower.get(name);
    return typeof value === "string" || typeof value === "number" ? String(value) : undefined;
  };
  return { layout: text("layout"), pane: text("pane"), supporting: text("supporting"), labels };
};

/** The registered shadow stylesheet's text; the built entry imports its module first. */
const sheetText = (): string => {
  const text = styleText("scaffold");
  if (text === undefined) throw new TypeError("Missing scaffold CSS module: import material/elements/css/scaffold");
  return text;
};

/**
 * The declarative root's inner markup: the host's rule, the stylesheet and the
 * tree, in that order. `scaffoldTemplate` wraps it; the framework adapters put
 * it in a `<template>` of their own.
 */
export function scaffoldRoot(attributes: ScaffoldRenderAttributes = {}): string {
  return `<style>${SCAFFOLD_HOST_STYLES}\n${sheetText()}</style>${scaffoldTree(treeOptions(attributes))}`;
}

/**
 * The declarative root, `<template shadowrootmode="open">` and nothing more:
 * no focus delegation, so a press in the frame's margin focuses nothing.
 */
export function scaffoldTemplate(attributes: ScaffoldRenderAttributes = {}, options: ScaffoldRenderOptions = {}): string {
  prefixOf(options);
  return `<template shadowrootmode="open">${scaffoldRoot(attributes)}</template>`;
}

/**
 * The page rule as a `<style>` element: the host's first light child, so a bar
 * in `top` is in the flow at first paint, in the document or in the app's own
 * shadow root. It is rendered on the client too, so a framework's hydration
 * compares it.
 */
export function scaffoldPageStyle(prefix: string = DEFAULT_PREFIX): string {
  if (typeof prefix !== "string" || !PREFIX.test(prefix)) throw new TypeError("Invalid tag prefix");
  return `<style>${scaffoldPageRules(prefix)}</style>`;
}

/**
 * A whole `<m-scaffold>`, ready to be put in a page: the host with what the app
 * gave, its declarative root, the page rule and the app's children.
 */
export function renderScaffold(attributes: ScaffoldRenderAttributes = {}, children = "", options: ScaffoldRenderOptions = {}): string {
  const prefix = prefixOf(options);
  const tag = `${prefix}-${TAG}`;
  if (typeof children !== "string") throw new TypeError("Children must be an HTML string");
  return `<${tag}${attributeText(attributes)}>${scaffoldTemplate(attributes, options)}${scaffoldPageStyle(prefix)}${children}</${tag}>`;
}
