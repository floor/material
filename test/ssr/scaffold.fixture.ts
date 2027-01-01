// test/ssr/scaffold.fixture.ts
//
// `renderElement` draws `<m-scaffold>` once the scaffold's server entry is
// loaded: the same declarative root and page rule as `renderScaffold`, with
// the scaffold's light children rendered as every other element's are.
import { expect, test } from "bun:test";
import "./css.fixture";
import { parseHTML } from "linkedom";
import { registerStyles } from "../../src/elements/styles";
import { configureHTML } from "../../src/core/dom/html";
import { renderElement } from "../../src/ssr";

const globals = globalThis as unknown as Record<symbol, unknown>;
const KEY = Symbol.for("mtrl.scaffold.ssr");
const parsed = (html: string) => parseHTML(`<html><body>${html}</body></html>`).document.body.firstElementChild!;
const shadowOf = (host: Element) => Array.from(host.children).find(child => child.localName === "template" && child.hasAttribute("shadowrootmode"));

test("without the scaffold's server entry, the tag stays unknown and names the entry", () => {
  expect(globals[KEY]).toBeUndefined();
  expect(() => renderElement("m-scaffold")).toThrow("material/components/scaffold/server");
  // Nested, it is written as authored, and its children still render.
  const html = renderElement("m-card", {}, '<m-scaffold layout="feed"><m-button label="Go"></m-button></m-scaffold>');
  expect(html).toContain('<m-scaffold layout="feed"><m-button');
  expect(html.match(/shadowrootmode/g)).toHaveLength(2);
});

test("with the entry loaded, the scaffold renders with renderScaffold's root", async () => {
  const { renderScaffold, scaffoldRoot, scaffoldPageStyle } = await import("../../src/components/scaffold/server");
  registerStyles({ scaffold: "m-scaffold{display:grid}" });
  const attributes = { layout: "list-detail", pane: "detail", id: "app", "list-label": "Mail" };

  const html = renderElement("m-scaffold", attributes);
  expect(html).toBe(renderScaffold(attributes));

  const host = parsed(html);
  expect(host.localName).toBe("m-scaffold");
  expect(host.id).toBe("app");
  expect(shadowOf(host)!.innerHTML).toBe(parsed(`<div><template shadowrootmode="open">${scaffoldRoot(attributes)}</template></div>`).firstElementChild!.innerHTML);
  expect(html).toContain(scaffoldPageStyle());
});

test("the scaffold's children are rendered elements, after the page rule", async () => {
  const { scaffoldPageStyle } = await import("../../src/components/scaffold/server");
  const html = renderElement("m-scaffold", { layout: "feed" }, '<m-button slot="top" label="Save"></m-button><p>Text</p>');
  const host = parsed(html);
  const kids = Array.from(host.children).map(child => child.localName);
  expect(kids).toEqual(["template", "style", "m-button", "p"]);
  expect(html.indexOf(scaffoldPageStyle())).toBeLessThan(html.indexOf("<m-button"));
  // The button carries its own declarative root.
  expect(shadowOf(host.querySelector("m-button")!)).toBeDefined();
  expect(html).toContain("<slot>Save</slot>");
});

test("renderElement forwards linked styles to nested scaffolds and keeps their page rule", async () => {
  const { renderScaffold } = await import("../../src/components/scaffold/server");
  const options = { styles: "link", cssBase: "/css" } as const;
  expect(renderElement("m-scaffold", { layout: "list-detail" }, "", options))
    .toBe(renderScaffold({ layout: "list-detail" }, "", options));
  const auto = { navigation: "auto" };
  expect(renderElement("m-scaffold", auto)).toBe(renderScaffold(auto));
  expect(renderElement("m-scaffold", auto, "", options)).toBe(renderScaffold(auto, "", options));
  const html = renderElement("m-card", {}, '<m-scaffold layout="list-detail"></m-scaffold>', { ...options, nonce: "test" });
  const scaffold = parsed(html).querySelector("m-scaffold")!;
  const root = (shadowOf(scaffold) as HTMLTemplateElement).content;
  expect(Array.from(root.querySelectorAll('link[rel="stylesheet"][nonce="test"]'), link => link.getAttribute("href")))
    .toEqual(["/css/hosts/scaffold.css", "/css/scaffold.css"]);
  expect(Array.from(scaffold.children).filter(node => node.localName === "link").map(node => [node.getAttribute("href"), node.getAttribute("nonce")]))
    .toEqual([["/css/scaffold-page.css", "test"]]);
  expect(html).not.toContain("<style");
  const generated = renderElement("m-scaffold", { layout: '{"panes":[{"name":"inbox","width":260},{"name":"message","width":"flex"}]}', "pane-bars": "inbox-top" }, "", {
    ...options, scaffoldStylesheetUrl: (_css, scope) => `/${scope}.css`,
  });
  expect(generated).toContain('href="/shadow.css"');
  expect(generated).toContain('href="/page.css"');
  expect(generated).not.toContain("<style");
});

test("a scaffold nested in another element renders its root there too", () => {
  const html = renderElement("m-card", {}, '<m-scaffold layout="feed"><m-button label="Go"></m-button></m-scaffold>');
  const scaffold = parsed(html).querySelector("m-scaffold")!;
  expect(shadowOf(scaffold)).toBeDefined();
  expect(shadowOf(scaffold.querySelector("m-button")!)).toBeDefined();
});

test("a custom prefix renders its own scaffold, and only that one", async () => {
  const { scaffoldPageStyle } = await import("../../src/components/scaffold/server");
  const html = renderElement("x-scaffold", { layout: "feed" }, "", { prefix: "x" });
  expect(html.startsWith("<x-scaffold")).toBe(true);
  expect(html).toContain(scaffoldPageStyle("x"));
  expect(() => renderElement("m-scaffold", {}, "", { prefix: "x" })).toThrow("Unknown renderable tag");
});

test("the HTML policy reaches the scaffold's children, never its own root", () => {
  configureHTML({ sanitize: (html: string) => html.replace(/<script[\s\S]*?<\/script>/g, "") });
  try {
    const html = renderElement("m-scaffold", { layout: "feed" }, "<p>Kept</p><script>alert(1)</script>");
    expect(html).toContain("<p>Kept</p>");
    expect(html).not.toContain("<script>");
    expect(html).toContain("<style>");
  } finally { configureHTML(null); }
});

test("invalid scaffold attributes and a second root are refused", () => {
  expect(() => renderElement("m-scaffold", { onclick: "x" })).toThrow(TypeError);
  expect(() => renderElement("m-scaffold", {}, '<template shadowrootmode="open"></template>')).toThrow("already declares a shadow root");
});
