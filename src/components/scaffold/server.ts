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
import { getHTMLPolicy } from "../../core/dom/html";
import { DEFAULT_PREFIX, styleText } from "../../elements/styles";
import { SCAFFOLD_HOST_STYLES, scaffoldPageRules, scaffoldTree, type ScaffoldTreeOptions } from "./element";
import { FIXED_PANE_WIDTH, paneWidth, paneWidthRules, paneWidths, TWO_PANE_MIN_WIDTH, warnPaneWidth, WIDTHS_ATTRIBUTE, widthKey } from "./pane-widths";
import type { ScaffoldPane } from "./types";

/**
 * The host's attributes. The scaffold's own (`layout`, `pane`, `supporting-position`,
 * the pane widths and the five `*-label`s) also shape the tree; every other valid attribute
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
 *
 * `trustedChildren` is markup written after `children` as given, never through
 * the HTML policy. It is for markup the app composed and trusts; user content
 * never goes there.
 */
export interface ScaffoldRenderOptions {
  readonly prefix?: string;
  readonly trustedChildren?: string;
}

const TAG = "scaffold";
const PREFIX = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;
const NAME = /^[a-z][a-z0-9_.:-]*$/;
// The escaping the default renderer writes: text escaped, a carriage return
// kept through the parser as a character reference, quotes escaped.
const escapeText = (text: string): string =>
  text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/\r/g, "&#13;");
const escapeAttribute = (text: string): string => escapeText(text).replace(/"/g, "&quot;").replace(/'/g, "&#39;");

const OPTIONS = new Set(["prefix", "trustedChildren"]);

/** A children input: a string, refused otherwise, with no coercion. */
const childrenOf = (value: unknown, what: string): string => {
  if (typeof value !== "string") throw new TypeError(`${what} must be an HTML string`);
  return value;
};

/** Options, read once: unknown keys, the prefix and trustedChildren. */
const optionsOf = (options: ScaffoldRenderOptions): { prefix: string; trusted: string } => {
  if (!options || typeof options !== "object" || Array.isArray(options)) throw new TypeError("Invalid render options");
  let prefix: unknown = DEFAULT_PREFIX;
  let trusted = "";
  for (const key of Reflect.ownKeys(options)) {
    if (typeof key !== "string" || !OPTIONS.has(key)) throw new TypeError(`Invalid render option: ${String(key)}`);
    if (key === "prefix") {
      const value = options.prefix;
      if (value !== undefined) prefix = value;
    } else {
      const value = options.trustedChildren;
      if (value !== undefined) trusted = childrenOf(value, "trustedChildren");
    }
  }
  if (typeof prefix !== "string" || !PREFIX.test(prefix)) throw new TypeError("Invalid tag prefix");
  return { prefix, trusted };
};

/**
 * One normalised snapshot of the attributes: lower-cased names, each value's
 * final text, validated once. The host's markup and the tree are both written
 * from it, so a non-enumerable property, a number or `true`, and a carriage
 * return cannot differ between them.
 */
const snapshot = (attributes: ScaffoldRenderAttributes): ReadonlyMap<string, string> => {
  if (!attributes || typeof attributes !== "object" || Array.isArray(attributes)) throw new TypeError("Attributes must be a record");
  const values = new Map<string, string>();
  const seen = new Set<string>();
  let warnedWidth = false;
  for (const key of Reflect.ownKeys(attributes)) {
    if (typeof key !== "string") throw new TypeError("Attribute names must be strings");
    const name = key.toLowerCase();
    if (!NAME.test(name) || /^on/.test(name) || name === "srcdoc" || seen.has(name)) throw new TypeError(`Invalid host attribute: ${key}`);
    seen.add(name);
    const value = attributes[key];
    if (value === false || value === null || value === undefined) continue;
    if (name === TWO_PANE_MIN_WIDTH || name === FIXED_PANE_WIDTH) {
      const width = paneWidth(value);
      if (width !== undefined) values.set(name, String(width));
      else if (!warnedWidth) {
        warnedWidth = true;
        warnPaneWidth();
      }
      continue;
    }
    if (!["string", "number", "boolean"].includes(typeof value) || (typeof value === "number" && !Number.isFinite(value))) {
      throw new TypeError(`Invalid value for attribute: ${key}`);
    }
    const text = value === true ? "" : String(value);
    if (text.includes("\0")) throw new TypeError(`NUL in attribute: ${key}`);
    values.set(name, text);
  }
  return values;
};

/** The host's attributes as markup, in the order they were given. */
const attributeText = (values: ReadonlyMap<string, string>): string =>
  Array.from(values, ([name, value]) => ` ${name}="${escapeAttribute(value)}"`).join("");

/** Pane-bar slot names recognized in server-rendered children. */
const PANE_BAR_SLOT_SET = new Set([
  "list-top", "list-bottom", "detail-top", "detail-bottom",
  "main-top", "main-bottom", "supporting-top", "supporting-bottom",
  "feed-top", "feed-bottom", "primary-top", "primary-bottom", "secondary-top", "secondary-bottom",
]);

const VOID_TAGS = new Set([
  "area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "param", "source", "track", "wbr",
]);
const RAW_TEXT_TAGS = new Set(["script", "style", "textarea", "title"]);
// Assembled so no source literal starts like a custom property, which the
// style tests read as a prefix-less one.
const COMMENT_END = "-" + "->";

const NAMED_REFERENCES: Readonly<Record<string, string>> = {
  amp: "&", lt: "<", gt: ">", quot: '"', apos: "'",
};

/** An attribute value with its character references resolved, as the parser would read it. */
const decodeReferences = (value: string): string =>
  value.replace(/&(?:#(\d+)|#[xX]([0-9a-fA-F]+)|([A-Za-z][A-Za-z0-9]*));/g, (match, dec: string | undefined, hex: string | undefined, named: string | undefined) => {
    if (dec !== undefined) return String.fromCodePoint(Number(dec));
    if (hex !== undefined) return String.fromCodePoint(parseInt(hex, 16));
    return NAMED_REFERENCES[named ?? ""] ?? match;
  });

/**
 * Collects pane-bar slot names written anywhere in the light DOM markup, so a
 * server-rendered pane bar is assigned before upgrade. This is a superset on
 * purpose: the server is not an HTML parser, so it cannot know the parser's
 * direct-child tree (optional end tags, character references). It scans start
 * tags at any depth for a `slot` attribute, its name compared
 * case-insensitively, its value decoded as the parser would; comments, text
 * and raw-text contents are skipped. A wrapper nothing is assigned to costs
 * no space, and upgrade removes it, as it does today.
 */
const paneBarSlotsIn = (html: string): Set<string> | undefined => {
  if (!/slot/i.test(html)) return undefined;
  let found: Set<string> | undefined;
  let index = 0;
  const length = html.length;
  while (index < length) {
    const lt = html.indexOf("<", index);
    if (lt === -1) break;
    if (html.startsWith("<!--", lt)) {
      const end = html.indexOf(COMMENT_END, lt + 4);
      index = end === -1 ? length : end + COMMENT_END.length;
      continue;
    }
    if (html.startsWith("<!", lt) || html.startsWith("<?", lt)) {
      const end = html.indexOf(">", lt);
      index = end === -1 ? length : end + 1;
      continue;
    }
    let cursor = lt + 1;
    const closing = html[cursor] === "/";
    if (closing) cursor += 1;
    const nameStart = cursor;
    while (cursor < length && /[A-Za-z0-9:-]/.test(html[cursor]!)) cursor += 1;
    const tagName = html.slice(nameStart, cursor).toLowerCase();
    if (tagName === "") {
      index = cursor + 1;
      continue;
    }
    const attributes: { name: string; value: string }[] = [];
    let selfClosing = false;
    while (cursor < length) {
      while (cursor < length && /\s/.test(html[cursor]!)) cursor += 1;
      if (cursor >= length) break;
      if (html[cursor] === ">") {
        cursor += 1;
        break;
      }
      if (html[cursor] === "/" && html[cursor + 1] === ">") {
        selfClosing = true;
        cursor += 2;
        break;
      }
      const attributeStart = cursor;
      while (cursor < length && !/[\s=>/]/.test(html[cursor]!)) cursor += 1;
      const attributeName = html.slice(attributeStart, cursor);
      let value = "";
      const afterName = cursor;
      while (cursor < length && /\s/.test(html[cursor]!)) cursor += 1;
      if (html[cursor] === "=") {
        cursor += 1;
        while (cursor < length && /\s/.test(html[cursor]!)) cursor += 1;
        const quote = html[cursor];
        if (quote === '"' || quote === "'") {
          const end = html.indexOf(quote, cursor + 1);
          value = html.slice(cursor + 1, end === -1 ? length : end);
          cursor = end === -1 ? length : end + 1;
        } else {
          const valueStart = cursor;
          while (cursor < length && !/[\s>]/.test(html[cursor]!)) cursor += 1;
          value = html.slice(valueStart, cursor);
        }
      } else {
        cursor = afterName;
      }
      if (attributeName !== "") attributes.push({ name: attributeName, value });
    }
    if (closing) {
      index = cursor;
      continue;
    }
    const slot = attributes.find((attribute) => attribute.name.toLowerCase() === "slot");
    if (slot) {
      const value = decodeReferences(slot.value);
      if (PANE_BAR_SLOT_SET.has(value)) {
        found ??= new Set();
        found.add(value);
      }
    }
    index = cursor;
    if (selfClosing || VOID_TAGS.has(tagName)) continue;
    if (RAW_TEXT_TAGS.has(tagName)) {
      const end = html.toLowerCase().indexOf(`</${tagName}`, cursor);
      if (end === -1) break;
      index = html.indexOf(">", end) + 1;
      if (index === 0) break;
      continue;
    }
  }
  return found;
};

/** What `scaffoldTree` reads of the same snapshot. */
const treeOptions = (values: ReadonlyMap<string, string>, paneBars?: ReadonlySet<string>): ScaffoldTreeOptions => {
  const labels: Partial<Record<ScaffoldPane, string>> = {};
  for (const pane of ["list", "detail", "main", "supporting", "feed", "primary", "secondary"] as const) {
    const label = values.get(`${pane}-label`);
    if (label !== undefined) labels[pane] = label;
  }
  const layout = values.get("layout");
  const min = values.get(TWO_PANE_MIN_WIDTH);
  const fixed = values.get(FIXED_PANE_WIDTH);
  const widths = layout === "feed" || layout === "single-pane" || (min === undefined && fixed === undefined)
    ? undefined : paneWidths(min, fixed);
  return {
    layout,
    pane: values.get("pane"),
    supportingPosition: values.get("supporting-position"),
    labels,
    widths,
    margins: values.get("margins"),
    safeAreas: values.has("safe-areas"),
    alignPaneBars: values.has("align-pane-bars"),
    ...(paneBars ? { paneBars } : {}),
  };
};

/**
 * The registered shadow stylesheet's text; the built entry imports its module
 * first. Written raw, so it is refused when it could close its `<style>` or
 * carry NUL — registerStyles is public — as the default renderer refuses it.
 */
/**
 * The app's HTML policy, when one is set, applied to `children` only: the
 * template, the page rule and the host's attributes are the library's own
 * text. The policy is read from the same module `material` exports
 * `configureHTML` from — there is no state of this entry's own. Its return is
 * written as text, and an empty children string skips it as the default
 * renderer's sink does; a null or undefined return is refused here, where that
 * sink throws.
 */
const throughPolicy = (html: string): string => {
  const policy = getHTMLPolicy();
  // An empty string writes no markup: the default renderer's sink skips the
  // policy for it, and so does this one.
  if (!policy || html === "") return html;
  const result = policy.sanitize(html) as unknown;
  if (typeof result === "string") return result;
  if (result === null || result === undefined) throw new TypeError("The HTML policy returned no markup");
  return String(result);
};

const sheetText = (): string => {
  const text = styleText("scaffold");
  if (text === undefined) throw new TypeError("Missing scaffold CSS module: import material/elements/css/scaffold");
  if (text.includes("\0") || /<\/style/i.test(text)) throw new TypeError("Unsafe raw text in <style>");
  return text;
};

/** The root and the template, written from a snapshot this call already took. */
const writeRoot = (values: ReadonlyMap<string, string>, paneBars?: ReadonlySet<string>): string => {
  const options = treeOptions(values, paneBars);
  const { widths } = options;
  const marker = widths ? ` ${WIDTHS_ATTRIBUTE}="${widthKey(widths)}"` : "";
  const rules = widths ? paneWidthRules(widths) : "";
  return `<style${marker}>${SCAFFOLD_HOST_STYLES}\n${sheetText()}${rules}</style>${scaffoldTree(options)}`;
};

const writeTemplate = (values: ReadonlyMap<string, string>, paneBars?: ReadonlySet<string>): string =>
  `<template shadowrootmode="open">${writeRoot(values, paneBars)}</template>`;

/**
 * The declarative root's inner markup: the host's rule, the stylesheet and the
 * tree, in that order. `scaffoldTemplate` wraps it; the framework adapters put
 * it in a `<template>` of their own.
 */
export function scaffoldRoot(attributes: ScaffoldRenderAttributes = {}, children: string | ReadonlySet<string> = ""): string {
  const paneBars = typeof children === "string"
    ? paneBarSlotsIn(children)
    : children.size > 0 ? children : undefined;
  return writeRoot(snapshot(attributes), paneBars);
}

/**
 * The declarative root, `<template shadowrootmode="open">` and nothing more:
 * no focus delegation, so a press in the frame's margin focuses nothing.
 */
export function scaffoldTemplate(attributes: ScaffoldRenderAttributes = {}, options: ScaffoldRenderOptions = {}): string {
  optionsOf(options);
  return writeTemplate(snapshot(attributes));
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
  const { prefix, trusted } = optionsOf(options);
  const body = childrenOf(children, "Children");
  const values = snapshot(attributes);
  const light = throughPolicy(body);
  const paneBars = paneBarSlotsIn(light + trusted);
  const tag = `${prefix}-${TAG}`;
  return `<${tag}${attributeText(values)}>${writeTemplate(values, paneBars)}${scaffoldPageStyle(prefix)}${light}${trusted}</${tag}>`;
}

type Framework = "react" | "vue" | "solid";
type BridgeRender = (tag: string, ...args: unknown[]) => unknown;
type Bridge = Partial<Record<Framework, BridgeRender>>;
type InstalledAnswer = { readonly tags: Set<string>; readonly render: BridgeRender };

const globals = globalThis as unknown as Record<symbol, unknown>;
const installed = new Map<Framework, WeakMap<BridgeRender, InstalledAnswer>>();

function installAnswer(framework: Framework, tag: string): void {
  const bridge = globals[Symbol.for("mtrl.ssr")] as Bridge | undefined;
  const base = bridge?.[framework];
  if (!bridge || !base) return;

  let answers = installed.get(framework);
  if (!answers) {
    answers = new WeakMap();
    installed.set(framework, answers);
  }
  let answer = answers.get(base);
  if (!answer) {
    const tags = new Set<string>();
    const render: BridgeRender = (name, ...args) => {
      if (!tags.has(name)) return base(name, ...args);
      if (framework === "vue") return "";
      return framework === "solid" ? args[1] : undefined;
    };
    answer = { tags, render };
    answers.set(base, answer);
    answers.set(render, answer);
  }
  answer.tags.add(tag);
  bridge[framework] = answer.render;
}

// Opt-in adapter entries read the writer during server rendering. The writer
// imports no shared SSR bridge and never changes the default shadow renderer.
globals[Symbol.for("mtrl.scaffold.ssr")] = {
  root: scaffoldRoot,
  pageStyle: scaffoldPageStyle,
  install: installAnswer,
};
