// src/elements/styles.ts
/**
 * Stylesheets for the shadow roots of the elements.
 *
 * Each element adopts the CSS of its component and the component's style
 * dependencies, the same entries the selective stylesheets are built from
 * (`scripts/style-manifest.ts`). One sheet per entry per page, shared by every
 * instance.
 *
 * @module elements
 */

import { DEFAULT_CLASS_PREFIX, PREFIX } from "../core/config";

/** The tag prefix: `<m-switch>`. The pre-upgrade CSS is built for it. */
export const DEFAULT_PREFIX = "m";

const sources = new Map<string, string>();
const rewritten = new Map<string, string>();
const fallbackStyles = new WeakSet<Node>();

const isIdentChar = (code: number): boolean =>
  (code >= 48 && code <= 57) || // 0-9
  (code >= 65 && code <= 90) || // A-Z
  (code >= 97 && code <= 122) || // a-z
  code === 95 || // _
  code === 45; // -

/**
 * Rewrites default-prefixed class names, custom properties, and keyframes
 * (`mtrl-*`, `--mtrl-*`) to `prefix` while preserving quoted strings,
 * `url(...)` values, and internal `data-mtrl-*` attributes.
 *
 * Returns `css` untouched on the default prefix so the default path incurs
 * zero allocations and stays byte-identical.
 */
export const rewriteStylePrefix = (css: string, prefix: string): string => {
  if (prefix === DEFAULT_CLASS_PREFIX) return css;
  const from = `${DEFAULT_CLASS_PREFIX}-`;
  const fromLen = from.length;
  const to = `${prefix}-`;
  const len = css.length;
  let out = "";
  let last = 0;
  let i = 0;

  while (i < len) {
    const ch = css.charCodeAt(i);
    // Preserve /* ... */ comments, including any quote characters they hold.
    if (ch === 47 && i + 1 < len && css.charCodeAt(i + 1) === 42) {
      const end = css.indexOf("*/", i + 2);
      i = end === -1 ? len : end + 2;
      continue;
    }
    // Preserve quoted strings ("..." or '...')
    if (ch === 34 || ch === 39) {
      i++;
      while (i < len) {
        const c = css.charCodeAt(i);
        if (c === 92) { i += 2; continue; } // backslash escape
        if (c === ch) { i++; break; }
        i++;
      }
      continue;
    }
    // Preserve unquoted url(...)
    if (
      (ch === 117 || ch === 85) && // u/U
      i + 4 <= len &&
      css.slice(i, i + 4).toLowerCase() === "url(" &&
      (i === 0 || !isIdentChar(css.charCodeAt(i - 1)))
    ) {
      i += 4;
      while (i < len) {
        const c = css.charCodeAt(i);
        if (c === 34 || c === 39) {
          const q = c;
          i++;
          while (i < len) {
            const sc = css.charCodeAt(i);
            if (sc === 92) { i += 2; continue; }
            if (sc === q) { i++; break; }
            i++;
          }
          continue;
        }
        if (c === 41) { i++; break; } // )
        i++;
      }
      continue;
    }
    // Match `${DEFAULT_CLASS_PREFIX}-`
    if (ch === from.charCodeAt(0) && css.startsWith(from, i)) {
      const prev1 = i > 0 ? css.charCodeAt(i - 1) : 0;
      const prev2 = i > 1 ? css.charCodeAt(i - 2) : 0;
      const isCustomProp = prev1 === 45 && prev2 === 45; // --mtrl-
      const isBoundary = !isIdentChar(prev1); // .mtrl-, @keyframes mtrl-, etc.
      if (isCustomProp || isBoundary) {
        out += css.slice(last, i) + to;
        i += fromLen;
        last = i;
        continue;
      }
    }
    i++;
  }
  return last === 0 ? css : out + css.slice(last);
};

/** Internal registry access; preserves application registrations and overrides. */
export const styleText = (name: string): string | undefined => {
  const raw = sources.get(name);
  if (raw === undefined || PREFIX === DEFAULT_CLASS_PREFIX) return raw;
  const key = `${PREFIX}\0${name}`;
  let cached = rewritten.get(key);
  if (cached === undefined) {
    cached = rewriteStylePrefix(raw, PREFIX);
    rewritten.set(key, cached);
  }
  return cached;
};

/** Identifies only fallback nodes inserted by applyStyles, never authored styles. */
export const isFallbackStyle = (node: Node): boolean => fallbackStyles.has(node);

const sheets = new Map<string, CSSStyleSheet>();

/**
 * Registers the CSS text of style entries, keyed as in `componentStyles`.
 * Must run before the elements that use them are created.
 *
 * @experimental The element authoring API (`defineElement`, `ElementSpec`,
 * `registerStyles`, `hasStyles`, `SHADOW_BASE_STYLES`) is outside semantic
 * versioning in 3.x: it may change in a minor release. The elements the
 * library defines, and their attributes, properties and events, are not.
 */
export const registerStyles = (css: Record<string, string>): void => {
  for (const [name, text] of Object.entries(css)) {
    sources.set(name, text);
  }
  rewritten.clear();
  sheets.clear();
  sheetLists.clear();
};

/**
 * Whether CSS is registered under a name.
 *
 * @experimental The element authoring API (`defineElement`, `ElementSpec`,
 * `registerStyles`, `hasStyles`, `SHADOW_BASE_STYLES`) is outside semantic
 * versioning in 3.x: it may change in a minor release. The elements the
 * library defines, and their attributes, properties and events, are not.
 */
export const hasStyles = (name: string): boolean => sources.has(name);

const canAdopt = (): boolean =>
  typeof CSSStyleSheet === "function" &&
  "replaceSync" in CSSStyleSheet.prototype &&
  typeof ShadowRoot === "function" &&
  "adoptedStyleSheets" in ShadowRoot.prototype;

const sheetFor = (name: string, text: string): CSSStyleSheet => {
  const key = PREFIX === DEFAULT_CLASS_PREFIX ? name : `${PREFIX}\0${name}`;
  let sheet = sheets.get(key);
  if (!sheet) {
    sheet = new CSSStyleSheet();
    sheet.replaceSync(text);
    sheets.set(key, sheet);
  }
  return sheet;
};

// ---------------------------------------------------------------------------
// Pre-upgrade styles (ssr.md, Phase A): `:not(:defined)` rules that give an
// element its box before its script upgrades it. They ship as stylesheets
// (`material/elements/preupgrade.css` and `material/elements/preupgrade/<name>.css`),
// not from the element CSS modules. Built for the default prefix;
// `preupgradeStyles(prefix)` retags them.

const PREUPGRADE_LAYER = "mtrl.preupgrade";

/**
 * On a host the server rendered with a declarative shadow root.
 * The `data-mtrl-*` namespace is the library's own: this attribute, and the
 * elements' `marker` reflections (define.ts), which no component or page
 * writes. Component `data-*` names (`data-id`, `data-density`, `data-theme`)
 * are that component's own state, and a page's `data-ssr` must not be this
 * contract. Inert after upgrade, because the rollback rule is `:not(:defined)`.
 */
export const RENDERED_HOST_ATTRIBUTE = "data-mtrl-ssr";

/**
 * Last rule of every pre-upgrade sheet, inside `mtrl.preupgrade`.
 * `:not(#\0)` is an id selector (specificity 1,0,0) that matches every element,
 * so each selector outranks every pre-upgrade selector of the same subject
 * (the host, its `::before` and `::after`, and a direct child), none of which
 * has an id. The child subject is `:defined` (specificity 1,3,0). Every
 * built-in element is defined, so a slotted `div` or `span` is rolled back.
 * An undefined custom element is not: a carousel, a FAB menu, or a menu that
 * opted out keeps its own pre-upgrade rule. A rendered mtrl child carries
 * this attribute and is covered by the host selector. The deepest pre-upgrade
 * subject is a direct child, including a following sibling of one (`> * + *`);
 * none styles a grandchild or a child's pseudo-element. `all` does not reset
 * custom properties; the element rules set none. Not tag-specific, so
 * retagging for another prefix leaves it as it is.
 */
export const preupgradeRollback = (): string => {
  const selector = `[${RENDERED_HOST_ATTRIBUTE}]:not(:defined):not(#\\0)`;
  return `${selector},${selector}::before,${selector}::after,${selector} > :defined{all:revert-layer}`;
};

/**
 * Pre-upgrade CSS, built for the default prefix, for another one: every tag
 * selector `m-*` becomes `<prefix>-*`. The rules name tags only in selectors
 * (`m-tabs:not(:defined)>*`), and no value starts a word with `m-`.
 */
export const retagPreupgrade = (css: string, prefix: string): string =>
  prefix === DEFAULT_PREFIX ? css : css.replace(/(^|[\s,>+~({}])m-(?=[a-z])/g, `$1${prefix}-`);

/** The rules as one layered stylesheet, for each prefix. The rollback is once, after them. */
export const preupgradeSheet = (css: string, prefixes: Iterable<string> = [DEFAULT_PREFIX]): string => {
  // Rewrite the class prefix on the m- tag CSS first: retagging first would
  // let the rewriter turn a retagged mtrl-button selector into m-button.
  const rewritten = PREFIX === DEFAULT_CLASS_PREFIX ? css : rewriteStylePrefix(css, PREFIX);
  const rules = Array.from(prefixes, (prefix) => retagPreupgrade(rewritten, prefix)).join("");
  return `@layer ${PREUPGRADE_LAYER}{${rules}${preupgradeRollback()}}`;
};

/** Appends the opt-in compatibility sheet after all component styles. */
export const styleNames = (names: readonly string[]): readonly string[] =>
  sources.has("compat-3.16") ? [...names, "compat-3.16"] : names;

/**
 * Applies the registered entries to a shadow root, in the given order.
 * Falls back to `<style>` elements where constructable stylesheets are missing.
 * The sheet list is memoized per entry list: one element class maps its names
 * to sheets once, and every instance assigns the same list — the setter copies
 * it into the root's own frozen array.
 */
const sheetLists = new Map<string, CSSStyleSheet[]>();
export const applyStyles = (root: ShadowRoot, names: readonly string[]): void => {
  const known = styleNames(names).filter((name) => sources.has(name));
  if (canAdopt()) {
    // JSON, not a join: a name may itself contain the join character, and
    // ["a\nb"] must never alias ["a", "b"].
    const key = PREFIX === DEFAULT_CLASS_PREFIX ? JSON.stringify(known) : `${PREFIX}\0${JSON.stringify(known)}`;
    let list = sheetLists.get(key);
    if (!list) sheetLists.set(key, (list = known.map((name) => sheetFor(name, styleText(name) as string))));
    root.adoptedStyleSheets = list;
    return;
  }
  for (const name of known) {
    const style = document.createElement("style");
    style.textContent = styleText(name) as string;
    fallbackStyles.add(style);
    root.append(style);
  }
};

const deferredStyles = new Map<string, () => Promise<unknown>>();
const loadingStyles = new Map<string, Promise<void>>();
const fallbackNames = new WeakMap<Node, Set<string>>();

/**
 * Registers how an element loads a style sheet it does not need until its
 * first use. Its generated CSS module maps each deferred style to its leaf.
 *
 * @internal
 */
export const registerDeferredStyle = (name: string, load: () => Promise<unknown>): void => {
  deferredStyles.set(name, load);
};

/**
 * Loads a deferred style when it is not registered yet and adopts it once
 * into the given root, keeping any sheets the root already has.
 *
 * @internal
 */
export const adoptStyle = async (root: Node, name: string): Promise<void> => {
  if (!hasStyles(name)) {
    const load = deferredStyles.get(name);
    if (!load) throw new Error(`Missing style: ${name}`);
    let wait = loadingStyles.get(name);
    if (!wait) {
      wait = load().then(() => undefined);
      loadingStyles.set(name, wait);
      wait.then(() => loadingStyles.delete(name), () => loadingStyles.delete(name));
    }
    await wait;
    if (!hasStyles(name)) throw new Error(`Missing style: ${name}`);
  }
  const text = styleText(name);
  if (text === undefined) throw new Error(`Missing style: ${name}`);
  if (canAdopt() && "adoptedStyleSheets" in root) {
    const target = root as ShadowRoot;
    const sheet = sheetFor(name, text);
    if (!target.adoptedStyleSheets.includes(sheet)) {
      target.adoptedStyleSheets = [...target.adoptedStyleSheets, sheet];
    }
    return;
  }
  let names = fallbackNames.get(root);
  if (!names) fallbackNames.set(root, (names = new Set()));
  if (names.has(name)) return;
  names.add(name);
  const style = document.createElement("style");
  style.textContent = text;
  fallbackStyles.add(style);
  (root as ShadowRoot).append(style);
};
