// test/ssr/text-field-group-rows.fixture.ts
//
// SSR parity for two-axis rows: <m-text-field-group rows="1,2"> with flat
// children keeps the caller's fields untouched and carries the grid placement
// and corner custom properties in one shadow style. Covers direct renderElement
// and the React, Vue, Solid and Svelte adapters, plus nonce, link mode, custom
// prefixes, hidden/named children, comments and the ordinary-axis fallback.
import { expect, test } from "bun:test";
import "./css.fixture";
import { parseHTML } from "linkedom";
import { textFieldGroupElement, textFieldElement } from "../../src/elements";
import { registerStyles } from "../../src/elements/styles";
import { renderElement } from "../../src/ssr";

registerStyles({ ripple: "", "text-field": "" });
void textFieldElement;
void textFieldGroupElement;

const fieldsHtml =
  '<m-text-field label="Credit card number"></m-text-field>' +
  '<m-text-field label="MM / YY"></m-text-field>' +
  '<m-text-field label="CVC"></m-text-field>';

type TemplateElement = Element & { content: Element };
const parsed = (html: string): Element => parseHTML(`<html><body>${html}</body></html>`).document.body.firstElementChild!;
const shadowTemplate = (html: string): TemplateElement => {
  const root = parsed(html);
  return Array.from(root.children).find((child) => child.localName === "template" && child.hasAttribute("shadowrootmode"))! as TemplateElement;
};
const fieldElements = (root: Element, tag = "m-text-field"): Element[] =>
  Array.from(root.children).filter((child) => child.localName === tag) as Element[];
const rowsStyle = (template: TemplateElement): Element | null => template.content.querySelector("style[data-mtrl-rows]");
const slotElements = (template: TemplateElement): Element[] => Array.from(template.content.querySelectorAll("slot"));

const expectRowsMarkup = (html: string, { fieldTag = "m-text-field", fieldCount = 3, rows = "1,2" } = {}): void => {
  const host = parsed(html);
  expect(host.getAttribute("rows")).toBe(rows);
  const fields = fieldElements(host, fieldTag);
  expect(fields).toHaveLength(fieldCount);
  for (const field of fields) {
    expect(field.getAttribute("slot")).toBeNull();
    expect(field.getAttribute("style")).toBeNull();
  }
  const template = shadowTemplate(html);
  expect(template).toBeDefined();
  const slots = slotElements(template);
  expect(slots).toHaveLength(1);
  expect(slots[0]!.getAttribute("name")).toBeNull();
  expect(slots[0]!.getAttribute("style")).toBeNull();
  expect(template.content.querySelectorAll(".mtrl-text-field-group__row").length).toBe(0);
  expect(template.content.querySelectorAll("style[data-mtrl-rows]").length).toBe(1);
  const css = rowsStyle(template)!.textContent ?? "";
  expect(css).toContain("@supports selector(:nth-child(1 of *))");
  expect(css).toContain(`${fieldTag}:is(:not([slot]),[slot=""]):not([hidden],[type="hidden" i])`);
  expect(css).toContain("slot::slotted(:nth-child(1 of ");
  expect(css).toContain("grid-template-columns:minmax(0, 1fr)");
};

test("direct SSR renders rows=\"1,2\" as shadow grid CSS and leaves authored fields untouched", () => {
  const authored =
    '<m-text-field label="Credit card number" name="card" data-note="keep"></m-text-field>' +
    '<m-text-field label="MM / YY" name="exp"></m-text-field>' +
    '<m-text-field label="CVC" name="cvc"></m-text-field>' +
    '<m-text-field label="Vault" name="vault" hidden></m-text-field>';
  // Four default-slot fields, one excluded hidden, so rows="1,2" sums to 3.
  const html = renderElement("m-text-field-group", { rows: "1,2", "aria-label": "Card" }, authored);
  const host = parsed(html);
  expect(host.getAttribute("rows")).toBe("1,2");
  expect(host.getAttribute("aria-label")).toBe("Card");
  const fields = fieldElements(host);
  expect(fields).toHaveLength(4);
  for (const field of fields) {
    expect(field.getAttribute("slot")).toBeNull();
    expect(field.getAttribute("style")).toBeNull();
  }
  expect(fields[0]!.getAttribute("name")).toBe("card");
  expect(fields[0]!.getAttribute("data-note")).toBe("keep");
  expect(fields[3]!.hasAttribute("hidden")).toBe(true);
  const template = shadowTemplate(html);
  const css = rowsStyle(template)!.textContent ?? "";
  expect(css.replace(/\s+/g, "")).toContain("slot::slotted(m-text-field[hidden],m-text-field[type=\"hidden\"i]){display:none}");
  // Hidden field excluded: the three visible fields get rules 1..3, not 4.
  expect(css).toContain("slot::slotted(:nth-child(2 of ");
  expect(css).toContain("slot::slotted(:nth-child(3 of ");
  expect(css).not.toContain("slot::slotted(:nth-child(4 of ");
});

test("direct SSR rows match in LTR/RTL markup, with comments, hidden inputs and named children", () => {
  const authored =
    "<!-- note --> <input type=\"hidden\" name=\"token\" value=\"x\">" +
    '<m-text-field label="Card"></m-text-field>' +
    '<m-text-field label="Billing" slot="billing"></m-text-field>' +
    '<m-text-field label="MM / YY"></m-text-field>' +
    '<m-text-field label="CVC"></m-text-field>';
  const html = renderElement("m-text-field-group", { rows: "1,2" }, authored);
  const host = parsed(html);
  const fields = fieldElements(host);
  expect(fields).toHaveLength(4);
  expect(fields[1]!.getAttribute("slot")).toBe("billing");
  expect(fields[1]!.getAttribute("style")).toBeNull();
  expect(fields[0]!.getAttribute("slot")).toBeNull();
  expect(fields[2]!.getAttribute("slot")).toBeNull();
  expect(host.querySelector('input[type="hidden"]')!.getAttribute("name")).toBe("token");
  const css = rowsStyle(shadowTemplate(html))!.textContent ?? "";
  expect(css).not.toContain("slot::slotted(:nth-child(4 of ");
  expect(css).toContain("slot::slotted(:nth-child(3 of ");
});

test("direct SSR custom prefix escapes the slotted filter", () => {
  const html = renderElement("x-tf-text-field-group", { rows: "1,2" },
    '<x-tf-text-field label="Card"></x-tf-text-field>' +
    '<x-tf-text-field label="MM / YY"></x-tf-text-field>' +
    '<x-tf-text-field label="CVC"></x-tf-text-field>', { prefix: "x-tf" });
  expectRowsMarkup(html, { fieldTag: "x-tf-text-field" });
});

test("direct SSR nonce is stamped on the dynamic rows style, including link mode", () => {
  for (const options of [{ nonce: "rows-nonce-1" }, { styles: "link" as const, cssBase: "/css", nonce: "rows-nonce-2" }]) {
    const html = renderElement("m-text-field-group", { rows: "1,2" }, fieldsHtml, options);
    const style = rowsStyle(shadowTemplate(html))!;
    expect(style.getAttribute("nonce")).toBe(options.nonce);
    for (const match of html.matchAll(/<style\b[^>]*>/g)) expect(match[0]).toContain(`nonce="${options.nonce}"`);
  }
});

test("direct SSR invalid rows, nonblank text, foreign content and forwarded slots fall back to the ordinary axis", () => {
  const cases: Array<[string, string, string]> = [
    ["mismatch", "1,3", fieldsHtml],
    ["nonblank text", "1,1", `<m-text-field></m-text-field>Label<m-text-field></m-text-field>`],
    ["foreign content", "1,1", `<m-text-field></m-text-field><div></div><m-text-field></m-text-field>`],
    ["forwarded slot", "1,1", `<m-text-field></m-text-field><slot></slot><m-text-field></m-text-field>`],
  ];
  for (const [name, rows, children] of cases) {
    const html = renderElement("m-text-field-group", { rows }, children);
    const template = shadowTemplate(html);
    expect(rowsStyle(template), name).toBeNull();
    const fields = fieldElements(parsed(html));
    expect(fields.length, name).toBeGreaterThan(0);
    // Ordinary vertical corner properties are still carried (legacy behavior).
    expect(fields[0]!.getAttribute("style") ?? "", name).toContain("--mtrl-text-field-corner-es");
  }
});

test("direct SSR no-rows group keeps named child slot and default child corners", () => {
  const html = renderElement("m-text-field-group", { "aria-label": "Plain" },
    '<m-text-field label="Billing" slot="billing"></m-text-field>' +
    '<m-text-field label="Name"></m-text-field>' +
    '<m-text-field label="Email"></m-text-field>');
  const host = parsed(html);
  const fields = fieldElements(host);
  expect(fields[0]!.getAttribute("slot")).toBe("billing");
  expect(fields[0]!.getAttribute("style")).toBeNull();
  expect(fields[1]!.getAttribute("style") ?? "").toContain("--mtrl-text-field-corner-es");
  expect(fields[2]!.getAttribute("style") ?? "").toContain("--mtrl-text-field-corner-ss");
  expect(rowsStyle(shadowTemplate(html))).toBeNull();
});

test("React, Vue, Solid and Svelte SSR emit the same shadow rows style with untouched fields", async () => {
  await import("../../scripts/fixtures/ssr-css");
  await import("../../src/ssr/react");
  await import("../../src/ssr/vue");
  await import("../../src/ssr/solid");
  await import("../../src/ssr/svelte");

  const labels = ["Credit card number", "MM / YY", "CVC"];
  const props = { rows: "1,2", "aria-label": "Card" };

  // React
  const React = await import("react");
  const { renderToString } = await import("react-dom/server");
  const { createComponent: createReact } = await import("../../src/react/create");
  const ReactField = createReact(textFieldElement.spec, textFieldElement.define, "TextField") as unknown as
    React.ComponentType<Record<string, unknown>>;
  const ReactGroup = createReact(textFieldGroupElement.spec, textFieldGroupElement.define, "TextFieldGroup") as unknown as
    React.ComponentType<Record<string, unknown>>;
  const reactHtml = renderToString(React.createElement(ReactGroup, props,
    ...labels.map((label) => React.createElement(ReactField, { key: label, label }))));
  expectRowsMarkup(reactHtml);

  // Vue
  const { createSSRApp, h } = await import("vue");
  const { renderToString: renderVue } = await import("@vue/server-renderer");
  const { createComponent: createVue } = await import("../../src/vue/create");
  const VueField = createVue(textFieldElement.spec, textFieldElement.define, "MTextField");
  const VueGroup = createVue(textFieldGroupElement.spec, textFieldGroupElement.define, "MTextFieldGroup");
  const vueHtml = await renderVue(createSSRApp({
    render: () => h(VueGroup, props, () => labels.map((label) => h(VueField, { key: label, label }))),
  }));
  expectRowsMarkup(vueHtml);

  // Solid
  const { createComponent: createSolidComponent } = await import("solid-js");
  const { renderToString: renderSolid } = await import("solid-js/web");
  const { createComponent: createSolid } = await import("../../src/solid/create");
  const SolidField = createSolid(textFieldElement.spec, textFieldElement.define, "TextField") as unknown as
    import("solid-js").Component<Record<string, unknown>>;
  const SolidGroup = createSolid(textFieldGroupElement.spec, textFieldGroupElement.define, "TextFieldGroup") as unknown as
    import("solid-js").Component<Record<string, unknown>>;
  const solidHtml = renderSolid(() => createSolidComponent(SolidGroup, {
    ...props,
    children: labels.map((label) => createSolidComponent(SolidField, { label })),
  }));
  expectRowsMarkup(solidHtml);

  // Svelte
  const { adapter, shadowMarkup } = await import("../../src/svelte/runtime");
  const svelteGroup = adapter(textFieldGroupElement.spec, () => "m-text-field-group");
  const svelteChildren = (renderer: { push: (html: string) => void }) => {
    for (const label of labels) renderer.push(`<m-text-field label="${label}"></m-text-field>`);
  };
  const svelteShadow = shadowMarkup(svelteGroup, props, svelteChildren as never, {});
  const svelteHtml = `<m-text-field-group rows="1,2" aria-label="Card">${svelteShadow}` +
    labels.map((label) => `<m-text-field label="${label}"></m-text-field>`).join("") + "</m-text-field-group>";
  expectRowsMarkup(svelteHtml);
});
