// test/ssr/react-shadow.fixture.ts
// Spawned by react-shadow.test.ts. No DOM shim: this process is the server.
import { expect, test } from "bun:test";
import * as React from "react";
import { renderToString } from "react-dom/server";
import { buttonElement, cardElement, scrollFieldElement, type ButtonElement, type ButtonSpec, type CardElement, type CardSpec } from "../../src/elements";
import { createComponent } from "../../src/react/create";
import { buttonIcon } from "../../src/react/direct-slot";
import { sliderElement, type SliderElement, type SliderSpec } from "../../src/elements/slider";
import { assertGlobalHost, GLOBAL_ATTRS_WITH_IS } from "../../scripts/fixtures/ssr-global-host";

const Button = createComponent<ButtonSpec, ButtonElement>(buttonElement.spec, () => "m-button", "MButton", false, buttonIcon);
const Card = createComponent<CardSpec, CardElement>(cardElement.spec, () => "m-card", "MCard");

const checkBooleanIcons = () => {
  const render = (icon: boolean | React.ReactElement) =>
    renderToString(Reflect.apply(React.createElement, React, [Button, { icon, value: false }, "Search"]));
  for (const icon of [false, true]) {
    const html = render(icon);
    expect(html).not.toMatch(/<m-button[^>]*\bicon=/);
    expect(html).not.toContain('slot="icon"');
    expect(html).toContain('value="false"');
  }
  expect(render(React.createElement("svg"))).toContain('<svg slot="icon"');
};

test("boolean Button icons are absent without the bridge", checkBooleanIcons);

test("a live Button icon reaches light DOM before the bridge is installed", () => {
  const glyph = React.createElement("svg", { "aria-hidden": true });
  // Exercise the runtime independently of the installed declarations.
  const html = renderToString(Reflect.apply(React.createElement, React, [Button, { icon: glyph }, "Search"]));
  expect(html).toContain('<svg aria-hidden="true" slot="icon"');
  expect(html).not.toContain("[object Object]");
});

const hostProps: React.ComponentProps<typeof Button> = {
  id: "globals",
  label: "Save",
  disabled: true,
  popover: "auto",
  inputMode: "numeric",
  enterKeyHint: "send",
  itemProp: "name",
  nonce: "abc",
  is: "x-y",
};

const nestedHostProps: React.ComponentProps<typeof Button> = {
  id: "inner",
  popover: "auto",
  label: "Nested",
};

test("ordinary host attributes render through the React bridge and stay out of the shadow markup", async () => {
  const plain = renderToString(React.createElement(Button, hostProps));
  expect(plain).not.toContain("shadowrootmode");
  expect(plain).not.toContain("data-mtrl-ssr");
  expect(plain).toContain('popover="auto"');
  expect(plain.toLowerCase()).toContain('inputmode="numeric"');

  await import("../../scripts/fixtures/ssr-css");
  await import("../../src/ssr/react");
  const { renderElement } = await import("../../src/ssr");
  expect(() => renderElement("m-button", { popover: "auto" })).toThrow(/Invalid host attribute: popover/);
  expect(() => renderElement("m-card", {}, '<m-button nonce="abc"></m-button>')).toThrow(/Invalid host attribute: nonce/);

  const html = renderToString(React.createElement(Button, hostProps));
  expect(html).toContain('data-mtrl-ssr=""');
  assertGlobalHost(html, GLOBAL_ATTRS_WITH_IS);
  expect(html).toContain("disabled");

  const nested = renderToString(React.createElement(Card, { id: "card" },
    React.createElement(Button, nestedHostProps)));
  expect(nested).toMatch(/<(?:m-button)[^>]*\bid="inner"[^>]*>/);
  const innerAt = nested.indexOf('id="inner"');
  const innerTemplate = nested.slice(innerAt).match(/<template shadowrootmode="open"[^>]*>([\s\S]*?)<\/template>/);
  expect(innerTemplate).not.toBeNull();
  expect(innerTemplate![1]).toContain("mtrl-button");
  expect(innerTemplate![1]).not.toContain("popover");
  expect(nested.slice(nested.lastIndexOf("<", innerAt), nested.indexOf("<template", innerAt))).toMatch(/popover="auto"/);
});

test("a live upper slider handle sets the server attribute and shadow without a lower value", async () => {
  await import("../../scripts/fixtures/ssr-css");
  await import("../../src/ssr/react");
  const Slider = createComponent<SliderSpec, SliderElement>(sliderElement.spec, () => "m-slider", "MSlider");
  const html = renderToString(React.createElement(Slider, { range: true, secondValue: 75 }));
  expect([html.match(/second-value="\d+"/)?.[0], html.match(/aria-valuenow="\d+"/g)]).toEqual([
    'second-value="75"', ['aria-valuenow="0"', 'aria-valuenow="75"'],
  ]);
});

test("live scroll field label placement reaches the server host and shadow", async () => {
  await import("../../scripts/fixtures/ssr-css");
  await import("../../src/ssr/react");
  const props = { label: "Size", labelPosition: "bottom", labelAlign: "center" };
  const Field = createComponent(scrollFieldElement.spec, () => "m-scroll-field", "MScrollField");
  const html = renderToString(React.createElement(Field, props));
  const [host, shadow] = html.split("<template");
  expect(host).toContain('label-position="bottom"');
  expect(host).toContain('label-align="center"');
  expect(shadow).toMatch(/class="[^"]*mtrl-scroll-field--label-bottom[^"]*mtrl-scroll-field--label-center/);
});

test("boolean Button icons are absent with the bridge", checkBooleanIcons);

test("the bridge reserves a slot without rendering a provider-owned glyph twice", async () => {
  await import("../../scripts/fixtures/ssr-css");
  await import("../../src/ssr/react");
  const Context = React.createContext<string | null>(null);
  let renders = 0;
  const Glyph = ({ slot }: { slot?: string }) => {
    const id = React.useContext(Context);
    if (!id) throw new Error("Missing provider");
    renders++;
    return React.createElement("svg", { id, slot });
  };
  const node = Reflect.apply(React.createElement, React, [Button, { icon: React.createElement(Glyph) }, "Search"]);
  const html = renderToString(React.createElement(Context.Provider, { value: "search-glyph" }, node));
  const template = html.match(/<template shadowrootmode="open"[^>]*>([\s\S]*?)<\/template>/)![1]!;
  expect(template).toContain('<slot name="icon"');
  expect(template).not.toContain("search-glyph");
  expect(template).not.toContain('<span slot="icon"');
  expect(html).toContain('<svg id="search-glyph" slot="icon"');
  expect(renders).toBe(1);
});
