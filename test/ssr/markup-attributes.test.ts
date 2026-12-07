// test/ssr/markup-attributes.test.ts
import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import "./css.fixture";
import { configureHTML } from "../../src/core/dom/html";
import { declarations, elements } from "../../src/elements";
import createMenu from "../../src/components/menu";
import { renderElement } from "../../src/ssr";
import { withServerScope } from "../../src/ssr/server-dom";
import { changelogSection } from "../../scripts/release-notes";

const PROBE = "<mtrl-markup-probe></mtrl-markup-probe>";
const PROBE_ATTR = "&lt;mtrl-markup-probe&gt;&lt;/mtrl-markup-probe&gt;";

/** Declaration child → the element that reads it. */
const parents: Record<string, string> = {
  tab: "tabs",
  radio: "radios",
  "navigation-bar-item": "navigation-bar",
  "navigation-rail-item": "navigation-rail",
  "drawer-item": "drawer",
  "navigation-drawer-item": "navigation-drawer",
  "button-group-item": "button-group",
  chip: "chips",
  "list-item": "list",
  "carousel-item": "carousel",
  "menu-item": "menu",
  "fab-menu-item": "fab-menu",
  "select-option": "select",
  "search-suggestion": "search",
};

interface Spec {
  name: string;
  attributes?: Record<string, { type: string }>;
}

const specs = new Map<string, Spec>(Object.values(elements).map((entry) => [entry.spec.name, entry.spec]));
const decls = Object.values(declarations);

const has = (spec: Spec | undefined, name: string): boolean => spec?.attributes?.[name] !== undefined;

/** True when this render wrote the probe string through the HTML sink. */
const sank = (tag: string, attributes: Record<string, string>, children = ""): boolean => {
  let hit = false;
  configureHTML({
    sanitize(html) {
      if (html === PROBE) hit = true;
      return html;
    },
  });
  try {
    renderElement(tag, attributes, children);
  } catch {
    // An enabling attribute the element rejects is not a markup path.
  } finally {
    configureHTML(null);
  }
  return hit;
};

/**
 * True when a menu item carrying this string writes it through the HTML sink.
 * A declaration the parent hands to a menu as an item (the select's options
 * become menu items) has no reader of its own: the menu is the reader.
 */
const sankMenuItem = (attributes: Record<string, string>): boolean => {
  let hit = false;
  configureHTML({
    sanitize(html) {
      if (html === PROBE) hit = true;
      return html;
    },
  });
  try {
    withServerScope(() => {
      const opener = document.createElement("button");
      document.body.appendChild(opener);
      createMenu({ opener, items: [{ id: "a", text: "Item", ...attributes }] }).destroy();
    });
  } catch {
    // A menu item the menu rejects is not a markup path.
  } finally {
    configureHTML(null);
  }
  return hit;
};

/**
 * Declaration children whose parent reads them into a menu it loads later:
 * the select creates its menu on the first open (components/menu/on-demand.ts),
 * so the server render no longer builds it and the parent render alone cannot
 * show the path. The menu's own item rendering is what writes the string.
 */
const menuReaders: Record<string, (attributes: Record<string, string>) => boolean> = {
  "select-option": sankMenuItem,
};

const hostAttempts = (spec: Spec, name: string): Record<string, string>[] => {
  const attempts: Record<string, string>[] = [{ [name]: PROBE }];
  const add = (extra: Record<string, string>): void => {
    if (Object.keys(extra).every((key) => has(spec, key))) attempts.push({ [name]: PROBE, ...extra });
  };
  // Modes the default fixtures leave off, where a string is still written as HTML.
  add({ expanded: "" });
  add({ toggle: "", selected: "" });
  add({ size: "M", value: "40" });
  add({ size: "M", value: "0" });
  add({ open: "" });
  add({ variant: "input" });
  if (has(spec, "avatar-label") && name !== "avatar-label") {
    for (const attempt of attempts) attempt["avatar-label"] = "Person";
  }
  return attempts;
};

const childMarkup = (name: string, attribute: string, extra = ""): string => {
  const spec = decls.find((decl) => decl.name === name);
  const label = attribute === "label" || attribute === "headline"
    ? ""
    : has(spec, "headline")
      ? `headline="Item"`
      : has(spec, "label")
        ? `label="Item"`
        : "";
  const icon = attribute !== "icon" && has(spec, "icon") ? `icon="x"` : "";
  const value = has(spec, "value") ? `value="a"` : "";
  return `<m-${name} ${value} ${label} ${icon} ${extra} ${attribute}="${PROBE_ATTR}"></m-${name}>`;
};

const parentAttributes = (parent: Spec, extra: Record<string, string>): Record<string, string> => {
  const attributes: Record<string, string> = { "aria-label": "Probe" };
  for (const [key, value] of Object.entries(extra)) {
    if (has(parent, key)) attributes[key] = value;
  }
  return attributes;
};

/**
 * Attribute/element pairs whose string is written with setHTML. Derived by
 * rendering every string attribute on every spec; there is no `html` attribute
 * type to read instead.
 */
const markupAttributes = (): string[] => {
  const found = new Set<string>();
  for (const spec of specs.values()) {
    for (const [name, attribute] of Object.entries(spec.attributes ?? {})) {
      if (attribute.type !== "string") continue;
      if (hostAttempts(spec, name).some((attributes) => sank(`m-${spec.name}`, attributes))) found.add(`${spec.name} ${name}`);
    }
  }
  for (const decl of decls) {
    const parentName = parents[decl.name];
    if (!parentName) throw new Error(`No parent for declaration ${decl.name}`);
    const parent = specs.get(parentName);
    if (!parent) throw new Error(`No spec for ${parentName}`);
    for (const [name, attribute] of Object.entries(decl.attributes)) {
      if (attribute.type !== "string") continue;
      const children = [
        childMarkup(decl.name, name),
        childMarkup(decl.name, name, has(decl, "variant") ? `variant="input"` : ""),
        childMarkup(decl.name, name, has(decl, "selected") ? "selected" : ""),
      ];
      const hostModes = [{}, { value: "a" }, { expanded: "" }, { open: "" }, { selection: "single" }];
      let hit = hostModes.some((mode) => children.some((markup) => sank(`m-${parent.name}`, parentAttributes(parent, mode), markup)));
      if (!hit && has(decl, "icon") && has(decl, "selected") && has(decl, "selected-icon") && (name === "icon" || name === "selected-icon")) {
        const probe = name === "icon" ? `icon="${PROBE_ATTR}"` : `icon="x" ${name}="${PROBE_ATTR}"`;
        const iconOnly = `<m-${decl.name} value="a" aria-label="Item" selected ${probe}></m-${decl.name}>`;
        hit = sank(`m-${parent.name}`, parentAttributes(parent, { selection: "single", value: "a" }), iconOnly);
      }
      if (!hit) hit = menuReaders[decl.name]?.({ [name]: PROBE }) ?? false;
      if (hit) found.add(`${decl.name} ${name}`);
    }
  }
  return [...found].sort();
};

const referencePath = "test/fixtures/readme-contracts.md";

const documentedAttributes = (): string[] => {
  const reference = readFileSync(referencePath, "utf8");
  const section = reference.split("<!-- markup-attributes -->")[1]?.split("<!-- /markup-attributes -->")[0];
  expect(section, "The documentation reference is missing the markup-attributes list").toBeTruthy();
  return [...section!.matchAll(/^- `([^`]+)` on `<m-([^>]+)>`/gm)].map((match) => `${match[2]} ${match[1]}`).sort();
};

test("the documentation reference names the scaffold server entry’s children and trustedChildren", () => {
  const reference = readFileSync(referencePath, "utf8");
  const section = reference.split("## Markup and sanitizing")[1] ?? "";
  expect(section).toContain("`renderScaffold`");
  expect(section).toContain("`trustedChildren`");
  expect(section).toContain("never through the policy");
  expect(section).toContain("user content never goes there");
});

test("the documentation reference lists the attributes that take markup, and only those", () => {
  const declared = decls.map((decl) => decl.name).sort();
  expect(Object.keys(parents).sort()).toEqual(declared);
  expect(documentedAttributes()).toEqual(markupAttributes());
}, 60_000);

// Keep the runtime statements in the reference and the bridge limits in the
// changelog and sources. The README links readers to the server rendering guide.
test("server rendering docs name unsupported runtimes, Suspense fallbacks, and each bridge's context limit", () => {
  const readme = readFileSync("README.md", "utf8");
  const reference = readFileSync(referencePath, "utf8");
  const changelog = readFileSync("changelog/3.0.md", "utf8");
  const react = readFileSync("src/ssr/react.ts", "utf8");
  const svelte = readFileSync("src/ssr/svelte.ts", "utf8");
  const release = changelogSection(changelog, "3.0.0");
  expect(release).toContain("Worker and edge runtimes are unsupported in `material` 3.0.0");
  expect(reference).toContain("Under the `workerd` and `worker` export conditions, the SSR entry and all four bridges also resolve to their server entries ahead of browser.");
  expect(reference).toContain("This does not establish support for every edge runtime.");
  for (const text of [reference, release]) {
    expect(text).toContain("material/ssr is server-only");
  }
  expect(readme).toContain("https://md3.io/develop/server-rendering/");
  expect(release).toContain("a button has no label slot with an empty fallback but has one with a text fallback");
  const shadowRoot = "server-rendered shadow root is built in a separate render, without the context of providers above the component";
  for (const text of [release, react, svelte]) {
    expect(text).toContain(shadowRoot);
    expect(text).toContain("The Vue and Solid bridges see the provided value in both the shadow root and light DOM.");
  }
  expect(release).toContain("The React and Svelte bridges build the server-rendered shadow root without the context");
  for (const text of [readme, reference]) {
    expect(text).not.toContain("The Solid, Vue and Svelte bridges are not affected.");
  }
});
