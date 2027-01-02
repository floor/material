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
import { declaredPaneBars, PANE_BARS } from "../../core/layout/scaffold/pane-bars";
import { parseLayoutAttribute, presetNameOf, serializeLayout, type LayoutDefinition } from "../../core/layout/scaffold/layouts";
import { planLayout } from "../../core/layout/scaffold/geometry";
import { LAYOUT_ATTRIBUTE, layoutRules } from "../../core/layout/scaffold/layout-rules";
import { getHTMLPolicy } from "../../core/dom/html";
import { stylesheetBase, type ScaffoldStylesheetUrl } from "../../core/dom/stylesheet-options";
import { DEFAULT_PREFIX, styleText } from "../../elements/styles";
import { SCAFFOLD_HOST_STYLES, scaffoldPageRules, scaffoldTree, type ScaffoldTreeOptions } from "./element";
import { parsePaneWidth } from "../../core/layout/scaffold/drag-handle";
import { EXTRA_WIDTH, FIXED_PANE_WIDTH, INITIAL_WIDTHS_ATTRIBUTE, paneWidth, paneWidthRules, paneWidths, TWO_PANE_MIN_WIDTH, warnPaneWidth, WIDTHS_ATTRIBUTE, widthKey } from "../../core/layout/scaffold/pane-widths";
import type { ScaffoldPane } from "../../core/layout/scaffold/types";

/**
 * The host's attributes. The scaffold's own (`layout`, `pane`, `supporting-position`,
 * the pane widths and the five `*-label`s) also shape the tree; every other valid attribute
 * (`id`, `class`, `style`, `data-*`, `aria-*`, globals) is written on the host
 * as given. `true` writes an empty attribute; `false`, `null` and `undefined`
 * omit it.
 */
export interface ScaffoldRenderAttributes {
  readonly layout?: string | number | boolean | LayoutDefinition | null | undefined;
  readonly [name: string]: string | number | boolean | LayoutDefinition | null | undefined;
}

/**
 * `prefix` is the tag prefix, `m` by default — the same option
 * `renderElement` takes.
 * `styles` defaults to `"inline"`. Use `"link"` with the URL of the published
 * `elements/css` directory as `cssBase` to share the host and scaffold sheets.
 *
 * `trustedChildren` is markup written after `children` as given, never through
 * the HTML policy. It is for markup the app composed and trusts; user content
 * never goes there.
 */
export interface ScaffoldRenderOptions {
  readonly prefix?: string;
  readonly trustedChildren?: string;
  readonly styles?: "inline" | "link";
  readonly cssBase?: string;
  /** Publishes generated scaffold rules and returns an allowed stylesheet URL. Link mode only. */
  readonly stylesheetUrl?: ScaffoldStylesheetUrl;
}

const TAG = "scaffold";
const PREFIX = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;
const NAME = /^[a-z][a-z0-9_.:-]*$/;
// The escaping the default renderer writes: text escaped, a carriage return
// kept through the parser as a character reference, quotes escaped.
const escapeText = (text: string): string =>
  text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/\r/g, "&#13;");
const escapeAttribute = (text: string): string => escapeText(text).replace(/"/g, "&quot;").replace(/'/g, "&#39;");

const OPTIONS = new Set(["prefix", "trustedChildren", "styles", "cssBase", "stylesheetUrl"]);

/** A children input: a string, refused otherwise, with no coercion. */
const childrenOf = (value: unknown, what: string): string => {
  if (typeof value !== "string") throw new TypeError(`${what} must be an HTML string`);
  return value;
};

/** Validate options from one snapshot before writing markup. */
const optionsOf = (options: ScaffoldRenderOptions) => {
  if (!options || typeof options !== "object" || Array.isArray(options)) throw new TypeError("Invalid render options");
  let prefix: unknown = DEFAULT_PREFIX;
  let trusted = "";
  let styles: unknown;
  let cssBase: unknown;
  let hasCssBase = false;
  let stylesheetUrl: ScaffoldStylesheetUrl | undefined;
  for (const key of Reflect.ownKeys(options)) {
    if (typeof key !== "string" || !OPTIONS.has(key)) throw new TypeError(`Invalid render option: ${String(key)}`);
    if (key === "prefix") {
      const value = options.prefix;
      if (value !== undefined) prefix = value;
    } else if (key === "trustedChildren") {
      const value = options.trustedChildren;
      if (value !== undefined) trusted = childrenOf(value, "trustedChildren");
    } else if (key === "styles") {
      styles = options.styles;
    } else if (key === "cssBase") {
      hasCssBase = true;
      cssBase = options.cssBase;
    } else {
      stylesheetUrl = options.stylesheetUrl;
    }
  }
  if (typeof prefix !== "string" || !PREFIX.test(prefix)) throw new TypeError("Invalid tag prefix");
  if (stylesheetUrl !== undefined && (styles !== "link" || typeof stylesheetUrl !== "function")) {
    throw new TypeError("stylesheetUrl must be a function used with styles: link");
  }
  return { prefix, trusted, stylesheetUrl, cssBase: stylesheetBase(styles, cssBase, hasCssBase) };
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
    if (name === TWO_PANE_MIN_WIDTH || name === FIXED_PANE_WIDTH || name === EXTRA_WIDTH) {
      const width = paneWidth(value);
      if (width !== undefined) values.set(name, String(width));
      else if (!warnedWidth) {
        warnedWidth = true;
        warnPaneWidth();
      }
      continue;
    }
    if (name === "layout" && typeof value === "object") {
      const text = serializeLayout(value as LayoutDefinition);
      if (text === undefined) continue;
      if (text.includes("\0")) throw new TypeError(`NUL in attribute: ${key}`);
      values.set(name, text);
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

/** What `scaffoldTree` reads of the same snapshot. */
const treeOptions = (values: ReadonlyMap<string, string>): ScaffoldTreeOptions & { layout: LayoutDefinition } => {
  const labels: Partial<Record<ScaffoldPane, string>> = {};
  for (const pane of ["list", "detail", "main", "supporting", "feed", "primary", "secondary", "extra"] as const) {
    const label = values.get(`${pane}-label`);
    if (label !== undefined) labels[pane] = label;
  }
  const layout = parseLayoutAttribute(values.get("layout"));
  const preset = presetNameOf(layout);
  const min = values.get(TWO_PANE_MIN_WIDTH);
  const fixed = values.get(FIXED_PANE_WIDTH);
  const widths = preset && layout.panes.length === 2 ? paneWidths(min, fixed) : undefined;
  const resizable = values.has("resizable");
  const initialPaneWidth = resizable ? parsePaneWidth(values.get("pane-width")) : undefined;
  return {
    layout,
    pane: values.get("pane"),
    supportingPosition: values.get("supporting-position"),
    labels: preset ? labels : undefined,
    widths,
    resizable,
    paneWidth: initialPaneWidth,
    handleLabel: values.get("handle-label"),
    margins: values.get("margins"),
    safeAreas: values.has("safe-areas"),
    reflow: values.has("reflow"),
    alignPaneBars: values.has("align-pane-bars"),
    paneBars: declaredPaneBars(values.get(PANE_BARS)),
    extraOpen: values.has("extra-open"),
    extraWidth: paneWidth(values.get(EXTRA_WIDTH)),
    navigation: values.get("navigation"),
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

type ResolvedStyles = Pick<ReturnType<typeof optionsOf>, "cssBase" | "stylesheetUrl">;

const stylesheetLink = (url: string, attributes = ""): string =>
  `<link rel="stylesheet"${attributes} href="${escapeAttribute(url)}">`;

const generatedLink = (styles: ResolvedStyles, css: string, scope: "page" | "shadow", attributes = ""): string => {
  if (!styles.stylesheetUrl) throw new TypeError(`Linked scaffold ${scope} rules require stylesheetUrl`);
  const url = styles.stylesheetUrl(css, scope);
  stylesheetBase("link", url, true);
  return stylesheetLink(url, attributes);
};

/** The root and the template, written from a snapshot this call already took. */
const writeRoot = (values: ReadonlyMap<string, string>, styles: ResolvedStyles): string => {
  const options = treeOptions(values);
  const { widths } = options;
  const plan = planLayout(options.layout, widths);
  const navigation = options.navigation === "auto";
  const navMarker = navigation ? " data-scaffold-nav-widths" : "";
  const marker = widths ? ` ${WIDTHS_ATTRIBUTE}="${widthKey(widths, plan.breakpoints)}"${navMarker}` : "";
  const rules = widths ? paneWidthRules(widths, navigation, plan.breakpoints) : "";
  const generated = plan.preset ? undefined : layoutRules(plan);
  const layoutMarker = generated ? ` ${LAYOUT_ATTRIBUTE}="${generated.key}"` : "";
  let initialWidths = "";
  const tree = scaffoldTree(options, plan, generated, styles.cssBase === undefined ? undefined : declarations => {
    initialWidths = `[${INITIAL_WIDTHS_ATTRIBUTE}]{${declarations}}`;
    return ` ${INITIAL_WIDTHS_ATTRIBUTE}=""`;
  });
  const sheets = styles.cssBase === undefined
    ? `<style${marker}>${SCAFFOLD_HOST_STYLES}\n${sheetText()}${rules}</style>` +
      (generated ? `<style${layoutMarker}>${generated.css}</style>` : "")
    : stylesheetLink(`${styles.cssBase}/hosts/scaffold.css`) + stylesheetLink(`${styles.cssBase}/scaffold.css`) +
      (rules ? generatedLink(styles, rules, "shadow", marker) : "") +
      (generated ? generatedLink(styles, generated.css, "shadow", layoutMarker) : "") +
      (initialWidths ? generatedLink(styles, initialWidths, "shadow") : "");
  return `${sheets}${tree}`;
};

const writeTemplate = (values: ReadonlyMap<string, string>, styles: ResolvedStyles): string =>
  `<template shadowrootmode="open">${writeRoot(values, styles)}</template>`;

/**
 * The declarative root's inner markup: the host's rule, the stylesheet and the
 * tree, in that order. `scaffoldTemplate` wraps it; the framework adapters put
 * it in a `<template>` of their own.
 */
export function scaffoldRoot(attributes: ScaffoldRenderAttributes = {}, options: ScaffoldRenderOptions = {}): string {
  return writeRoot(snapshot(attributes), optionsOf(options));
}

/**
 * The declarative root, `<template shadowrootmode="open">` and nothing more:
 * no focus delegation, so a press in the frame's margin focuses nothing.
 */
export function scaffoldTemplate(attributes: ScaffoldRenderAttributes = {}, options: ScaffoldRenderOptions = {}): string {
  return writeTemplate(snapshot(attributes), optionsOf(options));
}

/**
 * The page rule as a style element or stylesheet link, placed as the host's first light child so a bar
 * in `top` is in the flow at first paint, in the document or in the app's own
 * shadow root. It is rendered on the client too, so a framework's hydration
 * compares it. When writing markup by hand, pass `auto` for `navigation="auto"`
 * so the rail can open before scripts run. The shared linked sheet always
 * includes the conditional rule.
 */
export function scaffoldPageStyle(prefix: string = DEFAULT_PREFIX, paneBars?: string, options: ScaffoldRenderOptions = {}, auto = false): string {
  if (typeof prefix !== "string" || !PREFIX.test(prefix)) throw new TypeError("Invalid tag prefix");
  return writePageStyle(prefix, paneBars, optionsOf(options), auto);
}

function writePageStyle(prefix: string, paneBars: string | undefined, styles: ResolvedStyles, auto: boolean): string {
  const css = scaffoldPageRules(prefix, paneBars, auto);
  if (styles.cssBase === undefined) return `<style>${css}</style>`;
  // The shared sheet covers both modes. Its pair selector only matches auto.
  return css === scaffoldPageRules(DEFAULT_PREFIX, undefined, auto)
    ? stylesheetLink(`${styles.cssBase}/scaffold-page.css`) : generatedLink(styles, css, "page");
}

/**
 * A whole `<m-scaffold>`, ready to be put in a page: the host with what the app
 * gave, its declarative root, the page rule and the app's children. Declare
 * bar slots with `"pane-bars": "list-top detail-top"` to show them before
 * upgrade. An empty declared slot still reserves its pane's place in that row.
 */
export function renderScaffold(attributes: ScaffoldRenderAttributes = {}, children = "", options: ScaffoldRenderOptions = {}): string {
  const resolved = optionsOf(options);
  const { prefix, trusted } = resolved;
  const body = childrenOf(children, "Children");
  const values = snapshot(attributes);
  const light = throughPolicy(body);
  const tag = `${prefix}-${TAG}`;
  return `<${tag}${attributeText(values)}>${writeTemplate(values, resolved)}${writePageStyle(prefix, values.get(PANE_BARS), resolved, values.get("navigation") === "auto")}${light}${trusted}</${tag}>`;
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
