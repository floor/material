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
import { shadowHost } from "../core/dom/shadow-host";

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

interface SheetStore {
  s: Map<string, CSSStyleSheet>;
  l: Map<string, CSSStyleSheet[]>;
}

// Constructed sheets belong to the document that constructed them, and can
// only be adopted by shadow roots in that document. Each document therefore
// gets its own sheets and sheet lists; a root with no document (the style
// fallback tests) shares the fallback store.
let documentStores = new WeakMap<Document, SheetStore>();
let fallbackStore: SheetStore = { s: new Map(), l: new Map() };

const storeFor = (document: Document | undefined): SheetStore => {
  if (!document) return fallbackStore;
  let store = documentStores.get(document);
  if (!store) documentStores.set(document, store = { s: new Map(), l: new Map() });
  return store;
};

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
  documentStores = new WeakMap();
  fallbackStore = { s: new Map(), l: new Map() };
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

interface SheetRealm {
  Sheet?: typeof CSSStyleSheet;
  adoptable: boolean;
  document?: Document;
}

const realmOf = (root: ShadowRoot): SheetRealm => {
  const document = root.ownerDocument ?? shadowHost(root)?.ownerDocument;
  const view = document?.defaultView as (Window & typeof globalThis) | null | undefined;
  const Sheet = document
    ? view?.CSSStyleSheet
    : (typeof CSSStyleSheet === "function" ? CSSStyleSheet : undefined);
  const Proto = document
    ? view?.ShadowRoot
    : (typeof ShadowRoot === "function" ? ShadowRoot : undefined);
  const adoptable = !!Sheet && "replaceSync" in Sheet.prototype && !!Proto && "adoptedStyleSheets" in Proto.prototype;
  return { Sheet, adoptable, document };
};

const sheetFor = (store: SheetStore, Sheet: typeof CSSStyleSheet, name: string, text: string): CSSStyleSheet => {
  const key = PREFIX === DEFAULT_CLASS_PREFIX ? name : `${PREFIX}\0${name}`;
  let sheet = store.s.get(key);
  if (!sheet) {
    sheet = new Sheet();
    sheet.replaceSync(text);
    store.s.set(key, sheet);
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
 * The sheet list is memoized per document and entry list: one element class
 * maps its names to sheets once per document, and every instance in that
 * document assigns the same list — the setter copies it into the root's own
 * frozen array. A sheet constructed in one document cannot be adopted by a
 * shadow root in another, so a moved element adopts sheets made in its new
 * document.
 */
export const applyStyles = (root: ShadowRoot, names: readonly string[]): void => {
  const known = styleNames(names).filter((name) => sources.has(name));
  const realm = realmOf(root);
  // An adopted root can keep fallback nodes from its previous document.
  for (let child = root.firstElementChild; child;) {
    const next = child.nextElementSibling;
    if (fallbackStyles.has(child)) child.remove();
    child = next;
  }
  if (realm.adoptable && realm.Sheet) {
    // JSON, not a join: a name may itself contain the join character, and
    // ["a\nb"] must never alias ["a", "b"].
    const key = PREFIX === DEFAULT_CLASS_PREFIX ? JSON.stringify(known) : `${PREFIX}\0${JSON.stringify(known)}`;
    const store = storeFor(realm.document);
    let list = store.l.get(key);
    if (!list) {
      list = known.map((name) => sheetFor(store, realm.Sheet!, name, styleText(name) as string));
      store.l.set(key, list);
    }
    root.adoptedStyleSheets = list;
    return;
  }
  if (root.adoptedStyleSheets?.length) root.adoptedStyleSheets = [];
  const target = realm.document ?? document;
  for (const name of known) {
    const style = target.createElement("style");
    style.textContent = styleText(name) as string;
    fallbackStyles.add(style);
    root.append(style);
  }
};
