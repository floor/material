// test/ssr/svelte-shadow.fixture.ts
// Spawned by svelte-shadow.test.ts. No DOM shim: this process is the server.
import { expect, test } from "bun:test";
import { compile } from "svelte/compiler";
import { componentSource } from "../../scripts/svelte-package";
import { buttonElement, cardElement, carouselElement, sliderElement, tabsElement } from "../../src/elements";
import { adapter, createPlainAdapter, shadowMarkup } from "../../src/svelte/runtime";
import { namedSlots } from "../../src/svelte/slots";
import { describe } from "../../src/elements/adapter";

type Push = { push: (html: string) => void };

test("a bridge with only the old renderer leaves a new button unmarked", () => {
  const globals = globalThis as unknown as Record<symbol, unknown>;
  const key = Symbol.for("mtrl.ssr");
  const previous = globals[key];
  globals[key] = { svelte: () => { throw new Error("Old renderer called"); } };
  try {
    const button = createPlainAdapter(buttonElement.spec, () => "m-button", describe(buttonElement.spec));
    const props = { disabled: true };
    const shadow = shadowMarkup(button, props, undefined, {});
    expect(shadow).toBe("");
    expect(button.attributes(props, {}, shadow)).not.toHaveProperty("data-mtrl-ssr");
  } finally {
    if (previous === undefined) delete globals[key];
    else globals[key] = previous;
  }
});

test("an unregistered server returns no template; registration renders one and opt-outs render none", async () => {
  const button = adapter(buttonElement.spec, () => "m-button");
  const props = { variant: "filled", disabled: true, onclick: () => undefined };
  expect(shadowMarkup(button, props, undefined, {})).toBe("");

  await import("../../scripts/fixtures/ssr-css");
  await import("../../src/ssr/svelte");
  const bridge = (globalThis as unknown as Record<symbol, { shadow?: unknown; svelte?: unknown }>)[Symbol.for("mtrl.ssr")];
  expect(typeof bridge.shadow).toBe("function");
  expect(typeof bridge.svelte).toBe("function");

  const html = shadowMarkup(button, props, undefined, {});
  expect(html.startsWith('<template shadowrootmode="open" shadowrootdelegatesfocus="">')).toBe(true);
  expect(html.endsWith("</template>")).toBe(true);
  expect(html).toContain("mtrl-button");
  expect(html).toContain("disabled");
  expect(html).not.toContain("onclick");

  const ordinary = {
    label: "Save",
    disabled: true,
    title: "Name",
    popover: "auto",
    inputmode: "numeric",
    enterkeyhint: "send",
    itemprop: "name",
    nonce: "abc",
    is: "x-y",
    onclick: "window.__xss=1",
    srcdoc: "<script>bad()</script>",
  };
  expect(button.attributes(ordinary, {}, html)["data-mtrl-ssr"]).toBe("");
  expect(button.attributes(ordinary, {}, "")["data-mtrl-ssr"]).toBeUndefined();
  const spread = button.attributes(ordinary, {});
  expect(spread.popover).toBe("auto");
  expect(spread.inputmode).toBe("numeric");
  expect(spread.enterkeyhint).toBe("send");
  expect(spread.itemprop).toBe("name");
  expect(spread.nonce).toBe("abc");
  expect(spread.is).toBe("x-y");
  expect(spread.onclick).toBe("window.__xss=1");
  expect(spread.srcdoc).toContain("script");
  expect(spread.title).toBe("Name");
  const ordinaryHtml = shadowMarkup(button, ordinary, undefined, {});
  expect(ordinaryHtml).toContain('<template shadowrootmode="open" shadowrootdelegatesfocus="">');
  expect(ordinaryHtml).toContain("mtrl-button");
  expect(ordinaryHtml).toContain("disabled");
  for (const token of ["popover", "inputmode", "enterkeyhint", "itemprop", "nonce", 'is="x-y"', "onclick", "srcdoc"]) {
    expect(ordinaryHtml, token).not.toContain(token);
  }
  expect(() => shadowMarkup(button, { title: "a\0b" }, undefined, {})).toThrow(/NUL/);

  const card = adapter(cardElement.spec, () => "m-card");
  const nestedLight = (renderer: Push) => { renderer.push('<m-button popover="auto" id="inner">Nested</m-button>'); };
  const nested = shadowMarkup(card, { id: "card" }, nestedLight as never, {});
  const plain = createPlainAdapter(cardElement.spec, () => "m-card", describe(cardElement.spec), namedSlots(cardElement.spec.slots));
  expect(shadowMarkup(plain, { id: "card" }, nestedLight as never, {})).toBe(nested);
  expect(plain.attributes({ id: "card" }, {}, nested)).toEqual(card.attributes({ id: "card" }, {}, nested));
  expect(nested).toContain('<template shadowrootmode="open" shadowrootdelegatesfocus="">');
  expect(nested).not.toContain("popover");

  const light = (renderer: Push) => { renderer.push("<span>Light content</span>"); };
  const carousel = adapter(carouselElement.spec, () => "m-carousel");
  const carouselHtml = shadowMarkup(carousel, { "aria-label": "Photos" }, light as never, {});
  expect(carouselHtml).toContain('shadowrootmode="open"');
  expect(carousel.attributes({ "aria-label": "Photos" }, {}, carouselHtml)["data-mtrl-ssr"]).toBe("");

  const tabs = adapter(tabsElement.spec, () => "m-tabs");
  const tabsLight = (renderer: Push) => {
    renderer.push('<m-tab value="a">Flights</m-tab><m-tab value="b">Trips</m-tab>');
  };
  const tabsHtml = shadowMarkup(tabs, { value: "a" }, tabsLight as never, {});
  expect(tabsHtml).toContain('<template shadowrootmode="open" shadowrootdelegatesfocus="">');
  expect(tabsHtml).toContain("Flights");
  expect(tabsHtml).toContain("Trips");
});

test("a live upper slider handle sets the server attribute and shadow without a lower value", async () => {
  await import("../../scripts/fixtures/ssr-css");
  await import("../../src/ssr/svelte");
  const slider = adapter(sliderElement.spec, () => "m-slider");
  const props = { range: true };
  const live = { secondValue: 75 };
  const attributes = slider.attributes(props, live);
  const shadow = shadowMarkup(slider, props, undefined, live);
  expect([attributes["second-value"], shadow.match(/aria-valuenow="\d+"/g)]).toEqual([
    "75", ['aria-valuenow="0"', 'aria-valuenow="75"'],
  ]);
});

test("the generated slider renders only an upper value on the server", async () => {
  await import("../../scripts/fixtures/ssr-css");
  await import("../../src/ssr/svelte");
  const source = componentSource("slider", "slider", [], sliderElement.spec)
    .replaceAll("../elements/", "./src/elements/")
    .replace("./runtime.js", "./src/svelte/runtime.ts")
    .replaceAll(".js\"", ".ts\"");
  const { js } = compile(source, { filename: "Slider.svelte", generate: "server" });
  const built = await Bun.build({
    entrypoints: ["virtual:slider"], target: "bun",
    plugins: [{
      name: "generated-slider",
      setup(build) {
        build.onResolve({ filter: /^virtual:slider$/ }, () => ({ path: "slider", namespace: "fixture" }));
        build.onLoad({ filter: /.*/, namespace: "fixture" }, () => ({
          contents: js.code, loader: "js", resolveDir: process.cwd(),
        }));
      },
    }],
  });
  const { default: Slider } = await import("data:text/javascript;base64," + Buffer.from(await built.outputs[0]!.arrayBuffer()).toString("base64"));
  const { render } = await import("svelte/server");
  const { body } = render(Slider, { props: { range: true, secondValue: 75 } });
  expect(body).toContain('second-value="75"');
  expect(body.match(/aria-valuenow="\d+"/g)).toEqual(['aria-valuenow="0"', 'aria-valuenow="75"']);
});

test("a detached child render failure omits the shadow and warns once per host in development", async () => {
  await import("../../scripts/fixtures/ssr-css");
  await import("../../src/ssr/svelte");
  const tabs = adapter(tabsElement.spec, () => "m-tabs");
  const original = console.warn;
  const warnings: string[] = [];
  console.warn = (...args) => { warnings.push(args.map(String).join(" ")); };
  try {
    const missing = (): never => { throw new Error("Required context is missing"); };
    expect(shadowMarkup(tabs, { id: "context-tabs" }, missing as never, {})).toBe("");
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toMatch(/<m-tabs id="context-tabs">.*no shadow root/i);
    expect(warnings[0]).toContain("Required context is missing");
  } finally { console.warn = original; }
});

test("an invalid spec slot escapes the detached render catch", async () => {
  await import("../../scripts/fixtures/ssr-css");
  await import("../../src/ssr/svelte");
  const bridge = (globalThis as unknown as Record<symbol, { svelte: (
    tag: string, attributes: Record<string, unknown>, children: undefined,
    slots: Array<[string, (renderer: Push) => void]>, prefix: string,
  ) => string }>)[Symbol.for("mtrl.ssr")];
  const snippet = (renderer: Push) => renderer.push("Invalid slot content");
  const original = console.warn;
  const warnings: string[] = [];
  console.warn = (...args) => { warnings.push(args.map(String).join(" ")); };
  try {
    expect(() => bridge.svelte("m-tabs", {}, undefined, [["bad slot", snippet]], "mtrl")).toThrow("Invalid slot: bad slot");
    expect(warnings).toHaveLength(0);
  } finally { console.warn = original; }
});
