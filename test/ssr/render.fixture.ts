// test/ssr/render.fixture.ts
import { expect, test } from "bun:test";
import "./css.fixture";
import { parseHTML } from "linkedom";
import { cases } from "../../scripts/fixtures/preupgrade-cases";
import { elements, cardElement, buttonElement } from "../../src/elements";
import { registerStyles, RENDERED_HOST_ATTRIBUTE, styleText } from "../../src/elements/styles";
import { SHADOW_BASE_STYLES, hostStyleText, type ElementSpec, type ElementComponent } from "../../src/elements/define";
import { pruneStyles } from "../../src/ssr/prune-styles";
import { configureHTML } from "../../src/core/dom/html";
const { renderElement } = await import("../../src/ssr");

const containerSpec = cardElement.spec as ElementSpec<ElementComponent>;
const optedOut = new Set<string>();
const parsed = (html: string) => parseHTML(`<html><body>${html}</body></html>`).document.body.firstElementChild!;
test("scroll-field SSR uses the CSS row pitch for every size", () => {
  for (const size of ["auto", "small", "medium", "large"]) {
    const html = renderElement("m-scroll-field", { size, values: "XS,S,M,L,XL,XXL", value: "L" });
    const shadow = parsed(html).querySelector("template")!.content;
    const offsets = Array.from(shadow.querySelectorAll(".mtrl-scroll-field__item"), row =>
      Number(/translate3d\(0, calc\(var\(--mtrl-scroll-field-pitch, 100%\) \* (-?\d+)\), 0\)/.exec(row.getAttribute("style") ?? "")?.[1]),
    ).sort((a, b) => a - b);
    expect(offsets, size).toEqual([-2, -1, 0, 1, 2]);
  }
});

test("card SSR keeps its main link separate from slotted actions", () => {
  const host = parsed(renderElement("m-card", {
    href: "/trip?day=1&night=2", target: "_blank", rel: "noopener", clickable: true,
  }, '<h3 slot="headline">Rome</h3><button slot="actions">Share</button>'));
  const root = host.querySelector("template")!.content.querySelector('[part="card"]')!;
  const link = root.querySelector("a")!;
  expect(link.getAttribute("href")).toBe("/trip?day=1&night=2");
  expect(link.getAttribute("target")).toBe("_blank");
  expect(link.getAttribute("rel")).toBe("noopener");
  expect(link.getAttribute("aria-labelledby")).toBe(root.querySelector(".mtrl-card__header-title")!.id);
  expect(root.querySelector("h3")).toBeNull();
  expect(host.querySelector('h3[slot="headline"]')?.textContent).toBe("Rome");
  expect(root.hasAttribute("role")).toBe(false);
  expect(root.hasAttribute("tabindex")).toBe(false);
  expect(link.querySelector("slot")).toBeNull();
  expect(host.querySelector('button[slot="actions"]')?.textContent).toBe("Share");

  const disabled = parsed(renderElement("m-card", { href: "/trip", disabled: true }, "Rome"));
  expect(disabled.querySelector("template")!.content.querySelector("a")?.hasAttribute("href")).toBe(false);
});
test("initial loading renders busy and disabled without starting late progress work", async () => {
  const errors: unknown[] = [];
  const onError = (error: unknown) => errors.push(error);
  process.on("unhandledRejection", onError);
  try {
    const html = renderElement("m-button", { loading: true }, "Save");
    const control=parsed(html).querySelector('template')!.content.querySelector('button')!;
    expect(control.getAttribute('aria-busy')).toBe('true');
    expect(control.hasAttribute('disabled')).toBe(true);
    expect(html).toContain('Save');
    expect(html).toContain('shadowrootmode');
    await new Promise(resolve=>setTimeout(resolve,30));
    expect(errors).toEqual([]);
  } finally { process.off("unhandledRejection", onError); }
});
test("all 36 default fixtures render repeatedly, without late work", async () => {
  const errors: unknown[] = [];
  const onError = (error: unknown) => errors.push(error);
  process.on("unhandledRejection", onError);
  const original = console.error;
  console.error = onError;
  try {
    for (let repeat = 0; repeat < 2; repeat++) for (const { element, html } of cases.filter(c => c.variant === "default")) {
      const host = parsed(html);
      const output = renderElement(`m-${element}`, Object.fromEntries(Array.from(host.attributes, a => [a.name, a.value])), host.innerHTML);
      if (optedOut.has(element)) {
        expect(Array.from(parsed(output).children).some(child => child.localName === "template" && child.hasAttribute("shadowrootmode")), element).toBe(false);
        continue;
      }
      expect(output, element).toContain('<template shadowrootmode="open" shadowrootdelegatesfocus="">');
    }
    await Promise.resolve();
    await new Promise(resolve => setTimeout(resolve, 1000));
    expect(errors).toEqual([]);
  } finally { console.error = original; process.off("unhandledRejection", onError); }
});
test("attributes, slot fallbacks, prefix, setup and nested roots", () => {
  const html = renderElement("ui-card", { "aria-label": "Tools", "data-n": 12, hidden: false }, '<ui-button label="Save" disabled></ui-button>', { prefix: "ui" });
  expect(html).toContain('aria-label="Tools"');
  expect(html).toContain('data-n="12"');
  expect(html).not.toContain('hidden=');
  expect(html.match(/shadowrootmode/g)).toHaveLength(2);
  expect(html).toContain('<slot>Save</slot>');
  expect(html).toContain('mtrl-button');
  expect(html).toContain('disabled=""');
  expect(html).toContain('mtrl-card');
  expect(html.match(/aria-label="Tools"/g)).toHaveLength(2);
  expect(html.match(new RegExp(`${RENDERED_HOST_ATTRIBUTE}=""`, "g"))).toHaveLength(2);
});
test("a rendered host carries the pre-upgrade attribute; an opted-out host does not", () => {
  const button = renderElement("m-button", {}, "Save");
  expect(button).toContain(` ${RENDERED_HOST_ATTRIBUTE}=""`);
  expect(button).toContain(`<style>${hostStyleText(buttonElement.spec)}\n`);
  expect(button).not.toContain("all:unset");
  const menu = renderElement("m-menu", {}, "<m-menu-item>A<m-menu-item>B</m-menu-item></m-menu-item>");
  expect(menu).not.toContain(RENDERED_HOST_ATTRIBUTE);
  const links = renderElement("m-button", {}, "", { styles: "link", cssBase: "/css" });
  expect(links).toContain(` ${RENDERED_HOST_ATTRIBUTE}=""`);
  expect(links).not.toContain("<style>");
});
test("a prefilled multiline text field renders alone", () => {
  const field = renderElement("m-text-field", { label: "Name", type: "multiline", value: "Ada" });
  expect(field).toContain('<textarea');
  expect(field).toContain('Ada</textarea>');
  expect(field).toContain('mtrl-text-field--multiline');
});
test("a prefilled multiline text field renders inside a card", () => {
  const card = renderElement("m-card", {}, '<m-text-field label="Name" type="multiline" value="Ada"></m-text-field>');
  expect(card.match(/shadowrootmode="open"/g)).toHaveLength(2);
  expect(card).toContain('Ada</textarea>');
});
test("a raised label's first paint centres its box and leaves the sheet's scale", async () => {
  const { raisedLabelPaint } = await import("../../src/ssr/styles");
  const paint = raisedLabelPaint("mtrl");
  expect(paint).toContain("box-sizing: border-box");
  expect(paint).toContain("width: calc((100% - var(--mtrl-text-field-label-room-start) - var(--mtrl-text-field-label-room-end)) / 0.75);");
  expect(paint).toContain("transform-origin: top center");
  expect(paint).toContain("text-align: start");
  expect(paint).toContain("padding-inline-end: calc((100% - var(--mtrl-text-field-label-room-start) - var(--mtrl-text-field-label-room-end)) / 3);");
  expect(paint).toContain("margin-inline: calc((100% - var(--mtrl-text-field-label-room-start) - var(--mtrl-text-field-label-room-end)) / 0.75 * -0.125);");
  expect(paint).not.toMatch(/nowrap|ellipsis|overflow:/);
  expect(paint).toContain("--mtrl-text-field-label-room-end: 0px;");
  const room = 280 - 16;
  expect(room / 0.75 - room / 3).toBe(room);
  expect(paint).toContain(".mtrl-text-field--filled");
  expect(paint).toContain(".mtrl-text-field--baseline");
  expect(paint).toContain(".mtrl-text-field--outlined");
  expect(paint).toContain(".mtrl-text-field--focused");
  expect(paint).toContain("--mtrl-text-field-outlined-floated-start");
  expect(paint).not.toMatch(/font-size|font-weight|letter-spacing|line-height|scale\(|transform:/);
  expect(paint).not.toContain("--mtrl-density");
  const styleOf = (html: string): string => html.slice(html.indexOf("<style>"), html.indexOf("</style>"));
  const rows: Array<[string, string]> = [
    ["filled", renderElement("m-text-field", { label: "Name", value: "Ada" })],
    ["outlined", renderElement("m-text-field", { label: "Name", value: "Ada", variant: "outlined" })],
    ["baseline", renderElement("m-text-field", { label: "Name", value: "Ada", variant: "baseline" })],
    ["textarea", renderElement("m-text-field", { label: "Name", type: "multiline", value: "Ada" })],
    ["select", renderElement("m-select", { label: "Pet", value: "cat" }, '<m-select-option value="cat">Cat</m-select-option>')],
  ];
  for (const [name, html] of rows) {
    expect(styleOf(html), name).toContain(paint);
    expect(styleOf(html).slice(styleOf(html).indexOf(paint)), name).not.toMatch(/font-size|line-height|transform:/);
  }
  expect(rows[3]![1]).toContain("<textarea");
  // 37.5% of the floated line (16px / 0.75) is 8px. The sheet keeps that term;
  // the first-paint box does not replace the transform.
  expect((16 / 0.75) * 0.375).toBe(8);
  const legacy = styleOf(rows[1]![1]);
  expect(legacy).toContain("var(--mtrl-text-field-outlined-legacy, 0) * 37.5%");
  expect(legacy).toContain("--mtrl-text-field-outlined-floated-start");
  expect(styleOf(renderElement("m-text-field", {}))).not.toContain("transform-origin: top center");
  const linked = renderElement("m-text-field", { label: "Name", value: "Ada" }, "", { styles: "link", cssBase: "/css" });
  expect(linked).not.toContain("top center");
});
test("declarations and ordinary templates stay inert", () => {
  const html = renderElement("m-tabs", {}, '<m-tab value="a">A</m-tab><template><m-button>Inert</m-button></template>');
  expect(html.match(/shadowrootmode/g)).toHaveLength(1);
  expect(html).toContain('<template><m-button>Inert</m-button></template>');
});
test("host and child snapshots precede setup mutations", () => {
  const original = containerSpec.setup;
  containerSpec.setup = (host, c) => {
    const cleanup = original?.(host, c);
    host.setAttribute("data-mutated", "yes");
    host.firstElementChild?.setAttribute("data-mutated", "yes");
    return cleanup;
  };
  try { expect(renderElement("m-card", {}, '<m-button>Save</m-button>')).not.toContain('data-mutated'); }
  finally { containerSpec.setup = original; }
});
test("styles use registry overrides and browser order", () => {
  const old = styleText("button")!;
  // A class the default render carries: an override that cannot match is
  // dropped with the rules it replaces, which is the pruner's contract.
  registerStyles({ button: ".mtrl-button{outline:0}" });
  try {
    const html = renderElement("m-button");
    const sheet = /<style>([^]*)<\/style>/.exec(html)![1];
    expect(sheet.startsWith(hostStyleText(buttonElement.spec)), "host sheet first").toBe(true);
    expect(sheet.indexOf("@keyframes mtrl-ripple-expand"), "ripple before the registry override").toBeLessThan(
      sheet.indexOf(".mtrl-button{outline:0}"));
    expect(sheet.endsWith(".mtrl-button{outline:0}"), "the override is the button sheet").toBe(true);
    expect(html.match(/<style>/g)).toHaveLength(1);
    const links = renderElement("m-button", {}, "", { styles: "link", cssBase: "/css/" });
    expect([...links.matchAll(/href="([^"]+)"/g)].map(m => m[1])).toEqual([
      "/css/hosts/button.css", "/css/ripple.css", "/css/progress.css", "/css/button.css",
    ]);
  } finally { registerStyles({ button: old }); }
});
test("invalid inputs reject before mounting", () => {
  for (const tag of ["m-tab", "m-unknown", "button", "ui-button", "m-button>"]) expect(() => renderElement(tag)).toThrow(TypeError);
  expect(() => renderElement("m-button", {}, "", { prefix: "BAD" })).toThrow(TypeError);
  expect(() => renderElement("m-button", { tabindex: Infinity })).toThrow(TypeError);
  for (const [name, value] of [["popover", "auto"], ["inputmode", "numeric"], ["enterkeyhint", "send"], ["itemprop", "name"], ["nonce", "abc"], ["is", "x-y"]] as const) {
    expect(() => renderElement("m-button", { [name]: value })).toThrow(`Invalid host attribute: ${name}`);
  }
  expect(() => renderElement("m-card", {}, '<m-button popover="auto"></m-button>')).toThrow(/Invalid host attribute: popover/);
  expect(() => renderElement("m-button", {}, '<template shadowrootmode="open"></template>')).toThrow(TypeError);
  expect(() => renderElement("m-button", {}, '<m-button>'.repeat(64) + '</m-button>'.repeat(64))).toThrow(RangeError);
});
test("setup and cleanup failures keep their cause and restore globals", () => {
  const before = Object.getOwnPropertyDescriptor(globalThis, "document");
  const original = buttonElement.spec.create;
  const failure = new Error("destroy failed");
  buttonElement.spec.create = config => {
    const c = original(config);
    const destroy = c.destroy;
    c.destroy = () => { destroy(); throw failure; };
    return c;
  };
  try {
    let caught: unknown;
    try { renderElement("m-button"); } catch (error) { caught = error; }
    expect((caught as Error & { cause: unknown }).cause).toBe(failure);
    expect((caught as Error).message).toContain("m-button");
  } finally { buttonElement.spec.create = original; }
  expect(Object.getOwnPropertyDescriptor(globalThis, "document")).toEqual(before);
  configureHTML({ sanitize() { return renderElement("m-button"); } });
  try { expect(() => renderElement("m-button", {}, "text")).toThrow("reentered"); }
  finally { configureHTML(null); }
  expect(Object.getOwnPropertyDescriptor(globalThis, "document")).toEqual(before);
});
test("fixture inventory is exactly the registry", () => {
  expect(cases.filter(c => c.variant === "default").map(c => c.element).sort()).toEqual(Object.values(elements).map(e => e.spec.name).sort());
});
test("generated nested hosts and factory style nodes are preserved", () => {
  const original = containerSpec.setup;
  containerSpec.setup = (host, c) => {
    const cleanup = original?.(host, c);
    const style = document.createElement("style"); style.textContent = ".factory{color:red}";
    const button = document.createElement("m-button"); button.setAttribute("label", "Generated");
    c.element.append(style, button);
    return cleanup;
  };
  try {
    const html = renderElement("m-card");
    expect(html.match(/shadowrootmode/g)).toHaveLength(2);
    expect(html).toContain('<style>.factory{color:red}</style>');
    expect(html).toContain('<slot>Generated</slot>');
  } finally { containerSpec.setup = original; }
});

test("eligible link and inline sequences match browser adoption names", () => {
  for (const { spec } of Object.values(elements)) {
    if (optedOut.has(spec.name)) continue;
    const names = [...SHADOW_BASE_STYLES, ...spec.styles];
    const html = renderElement(`m-${spec.name}`, {}, "", { styles: "link", cssBase: "/css" });
    const urls = [...html.matchAll(/href="([^"]+)"/g)].map(match => match[1]);
    expect(urls, spec.name).toEqual([`hosts/${spec.name}`, ...names].map(name => `/css/${name}.css`));
    const inline = renderElement(`m-${spec.name}`);
    expect(inline, spec.name).toContain(` ${RENDERED_HOST_ATTRIBUTE}=""`);
    const full = [styleText(`host:${spec.name}`) ?? hostStyleText(spec), ...names.map(styleText)].join("\n");
    const sheet = /<style>([^]*)<\/style>/.exec(inline)![1];
    // The inline sheet is the joined sources in adoption order, without the
    // rules the emitted markup cannot match. The host sheet is never pruned:
    // its selectors carry `:host` and `:not(`.
    const present = new Set<string>();
    for (const node of Array.from(parsed(inline).querySelector("template")!.content.querySelectorAll("*"))) {
      for (const name of Array.from((node as Element).classList)) present.add(name);
    }
    expect(sheet, spec.name).toBe(pruneStyles(full, present));
    expect(sheet.startsWith(hostStyleText(spec)), spec.name).toBe(true);
  }
});
test("missing registered styles fail clearly", () => {
  const previous = styleText("button")!;
  registerStyles({ button: undefined as unknown as string });
  try { expect(() => renderElement("m-button")).toThrow("Missing SSR CSS module: button"); }
  finally { registerStyles({ button: previous }); }
});

test("only encountered tags are defined, after the HTML policy, with templates inert", () => {
  const original = containerSpec.create;
  let defined: string[] = [];
  containerSpec.create = config => {
    defined = Object.values(elements).map(({ spec }) => `ui-${spec.name}`).filter(tag => !!customElements.get(tag));
    return original(config);
  };
  configureHTML({ sanitize: html => html.replaceAll("ui-card", "ui-button") });
  try {
    const html = renderElement("ui-card", {}, '<ui-card>Save</ui-card><ui-button>Again</ui-button><template><ui-dialog></ui-dialog></template>', { prefix: "ui" });
    expect(defined.sort()).toEqual(["ui-button", "ui-card"]);
    expect(html.match(/shadowrootmode/g)).toHaveLength(3);
    expect(html).toContain('<template><ui-dialog></ui-dialog></template>');
  } finally { containerSpec.create = original; configureHTML(null); }
});

test("menu items and search suggestions are included in the synchronous server tree", () => {
  const menu = parsed(renderElement("m-menu", {}, '<m-menu-item value="copy">Copy</m-menu-item><m-menu-item divider></m-menu-item><m-menu-item value="paste" disabled>Paste</m-menu-item>'));
  const menuTree = menu.querySelector("template")!.content;
  expect(Array.from(menuTree.querySelectorAll('[role="menuitem"]'), item => [item.textContent, item.getAttribute("tabindex")])).toEqual([["Copy", "0"], ["Paste", "-1"]]);
  expect(menuTree.querySelectorAll('[role="separator"]')).toHaveLength(1);
  // A menu with no selection has nothing to announce as chosen, and neither
  // role menuitem nor the server tree carries a checked or selected state: the
  // items stay menuitem, as the client renders them before a setSelected, and
  // as they become menuitemradio once one arrives
  // (scripts/check-menu-item-checked.ts holds the selected case in Chromium).
  expect(menuTree.querySelectorAll('[aria-selected], [aria-checked], [role="menuitemradio"]')).toHaveLength(0);

  const search = parsed(renderElement("m-search", { value: "app" }, '<m-search-suggestion value="apple">Apple</m-search-suggestion><m-search-suggestion>Banana</m-search-suggestion>'));
  const searchTree = search.querySelector("template")!.content;
  expect(Array.from(searchTree.querySelectorAll('[role="option"]'), item => item.textContent)).toEqual(["Apple", "Banana"]);
  expect(searchTree.querySelector("strong")?.textContent).toBe("App");
});

test("a closed dialog and snackbar render inert in the server tree", () => {
  // The closed state is `inert` on the surface, so a server-rendered closed
  // dialog or snackbar is out of the accessibility tree and the Tab order
  // before hydration too; an open one is not marked.
  const dialog = parsed(renderElement("m-dialog", { headline: "Closed" }, "<p>Body</p>"));
  const dialogSurface = dialog.querySelector("template")!.content.querySelector(".mtrl-dialog")!;
  expect(dialogSurface.hasAttribute("inert")).toBe(true);

  const snackbar = parsed(renderElement("m-snackbar", { message: "Saved", action: "Undo" }, ""));
  const snackbarSurface = snackbar.querySelector("template")!.content.querySelector(".mtrl-snackbar")!;
  expect(snackbarSurface.hasAttribute("inert")).toBe(true);
});

test("an open dialog keeps its settled surface and slots in the declarative shadow root", () => {
  const host = parsed(renderElement("m-dialog", { open: true },
    '<h2 slot="headline">Discard draft?</h2><p>Your changes will be lost.</p><button slot="actions">Discard</button>'));
  const root = host.querySelector("template")!.content;
  const dialog = root.querySelector("dialog[open]")!;
  expect(dialog).not.toBeNull();
  expect(dialog.classList.contains("mtrl-dialog--visible")).toBe(true);
  expect(dialog.hasAttribute("inert")).toBe(false);
  expect(dialog.hasAttribute("aria-hidden")).toBe(false);
  const title = dialog.querySelector('[part="header-title"]')!;
  expect(title).not.toBeNull();
  expect(title.getAttribute("style") ?? "").not.toMatch(/display:\s*none/);
  const footer = dialog.querySelector('[part="footer"]')!;
  expect(footer).not.toBeNull();
  expect(footer.getAttribute("style") ?? "").not.toMatch(/display:\s*none/);
  expect([...dialog.querySelectorAll("slot")].map(slot => slot.getAttribute("name"))).toEqual(["icon", "headline", null, "actions"]);
});

test("a toolbar renders its shadow root and writes no roving tabindex", () => {
  const icon = "<svg viewBox='0 0 24 24'><path d='M4 4h16v16H4z'/></svg>";
  const html = renderElement(
    "m-toolbar",
    { "aria-label": "Roving" },
    `<m-menu slot="overflow"><m-menu-item value="a">Align</m-menu-item></m-menu>` +
      `<m-icon-button disabled aria-label="First" icon="${icon}"></m-icon-button>` +
      `<div id="wrap"><button type="button" id="inner">Inner</button></div>` +
      `<span id="plain">Note</span>`,
  );
  const host = parsed(html);
  expect(Array.from(host.children).some((child) => child.localName === "template" && child.hasAttribute("shadowrootmode"))).toBe(true);
  const menu = host.querySelector("m-menu");
  const disabled = host.querySelector("m-icon-button");
  const wrap = host.querySelector("div");
  const inner = host.querySelector("button");
  const plain = host.querySelector("span");
  expect(menu?.getAttribute("slot")).toBe("overflow");
  for (const node of [menu, disabled, wrap, inner, plain]) {
    expect(node, "row present").not.toBeNull();
    expect(node!.hasAttribute("tabindex"), node!.localName).toBe(false);
  }
});

test("drawer links and initial disclosure state render in the declarative shadow root", () => {
  const children = '<m-drawer-item value="navigation">Navigation<m-drawer-item value="drawer" href="/drawer">Drawer</m-drawer-item></m-drawer-item>'
    + '<m-drawer-item value="other" label="Other"><m-drawer-item href="/other">Other destination</m-drawer-item></m-drawer-item>';
  const html = renderElement("m-drawer", { open: true, value: "drawer" }, children);
  const host = parsed(html);
  const root = host.querySelector("template")!.content;
  const button = root.querySelector("#mtrl-drawer-sec-navigation-btn")!;
  const panel = root.querySelector("#mtrl-drawer-sec-navigation-panel")!;
  expect(button.getAttribute("aria-expanded")).toBe("true");
  expect(button.getAttribute("aria-controls")).toBe(panel.id);
  // The chevron button is named by its section; the header row is the label.
  const header = root.querySelector<HTMLElement>("#mtrl-drawer-sec-navigation-header")!;
  expect(button.getAttribute("aria-label")).toBe("Navigation");
  expect(button.parentElement).toBe(header);
  expect(header.querySelector(".mtrl-drawer__item-label")?.textContent).toBe("Navigation");
  expect(panel.getAttribute("aria-labelledby")).toBe(header.querySelector(".mtrl-drawer__item-label")!.id);
  expect(panel.hasAttribute("inert")).toBe(false);
  expect(panel.querySelector("a")?.getAttribute("href")).toBe("/drawer");
  expect(panel.querySelector("a")?.getAttribute("aria-current")).toBe("page");
  expect(root.querySelector("#mtrl-drawer-sec-other-panel")?.hasAttribute("inert")).toBe(true);
  expect(host.querySelector('m-drawer-item[value="navigation"]')?.hasAttribute("expanded")).toBe(false);
  expect(html).toBe(renderElement("m-drawer", { open: true, value: "drawer" }, children));
});

test("navigation drawer expand-on-active opens an active selectable section and item override works", () => {
  const children = '<m-navigation-drawer-item value="shape" href="/shape">Shape'
    + '<m-navigation-drawer-item value="shape-child">Child</m-navigation-drawer-item></m-navigation-drawer-item>'
    + '<m-navigation-drawer-item value="off" href="/off" expand-on-active="false">Off'
    + '<m-navigation-drawer-item value="off-child">Child</m-navigation-drawer-item></m-navigation-drawer-item>';
  const openHtml = renderElement("m-navigation-drawer", { open: true, value: "shape", "expand-on-active": true }, children);
  const openRoot = parsed(openHtml).querySelector("template")!.content;
  expect(openRoot.querySelector("#mtrl-drawer-sec-shape-btn")?.getAttribute("aria-expanded")).toBe("true");
  expect(openRoot.querySelector("#mtrl-drawer-sec-shape-panel")?.hasAttribute("inert")).toBe(false);
  expect(openRoot.querySelector("#mtrl-drawer-sec-off-btn")?.getAttribute("aria-expanded")).toBe("false");

  const offHtml = renderElement("m-navigation-drawer", { open: true, value: "off", "expand-on-active": true }, children);
  const offRoot = parsed(offHtml).querySelector("template")!.content;
  expect(offRoot.querySelector("#mtrl-drawer-sec-shape-btn")?.getAttribute("aria-expanded")).toBe("false");
  expect(offRoot.querySelector("#mtrl-drawer-sec-off-btn")?.getAttribute("aria-expanded")).toBe("false");
  expect(offRoot.querySelector("#mtrl-drawer-sec-off-panel")?.hasAttribute("inert")).toBe(true);

  const optIn = renderElement("m-navigation-drawer", { open: true, value: "off" }, children.replace(
    'value="off" href="/off"', 'value="off" href="/off" expand-on-active=""',
  ));
  const optInRoot = parsed(optIn).querySelector("template")!.content;
  expect(optInRoot.querySelector("#mtrl-drawer-sec-off-btn")?.getAttribute("aria-expanded")).toBe("true");
  expect(optInRoot.querySelector("#mtrl-drawer-sec-off-panel")?.hasAttribute("inert")).toBe(false);
});

test("the FAB menu renders its FAB and the settled open presentation", () => {
  for (const [presentation, drawnMenu] of [["auto", "menu"], ["menu", "menu"], ["list", "list"]]) {
    for (const open of [false, true]) {
      const host = parsed(renderElement("ui-fab-menu", {
        open, presentation, "aria-label": "Compose",
        icon: '<svg viewBox="0 0 24 24"><path d="M4 4h16v16H4z"/></svg>',
      }, '<ui-fab-menu-item value="reply">Reply</ui-fab-menu-item><ui-fab-menu-item label="Forward"></ui-fab-menu-item>', { prefix: "ui" }));
      const template = host.querySelector("template")!;
      expect(template.getAttribute("shadowrootmode")).toBe("open");
      const shadow = template.content;
      const button = shadow.querySelector("button.mtrl-fab-menu__fab")!;
      expect(button.getAttribute("aria-label")).toBe("Compose");
      expect(button.getAttribute("aria-expanded")).toBe(String(open));
      expect(button.querySelector(".mtrl-fab__icon svg")).not.toBeNull();
      const list = shadow.querySelector(".mtrl-fab-menu__list")!;
      expect(list.hasAttribute("inert")).toBe(!open || drawnMenu === "menu");
      expect(list.textContent).toBe("ReplyForward");
      const surface = shadow.querySelector(".mtrl-menu--visible");
      if (open && drawnMenu === "menu") {
        expect(surface?.textContent).toBe("ReplyForward");
        expect(surface?.id).toBe(button.getAttribute("aria-controls") ?? "");
      } else {
        expect(surface).toBeNull();
        expect(shadow.querySelector(".mtrl-fab-menu--open") !== null).toBe(open);
      }
    }
  }
  expect(() => renderElement("m-fab-menu", { onclick: "bad" })).toThrow(TypeError);
  expect(() => renderElement("m-fab-menu", { size: Infinity })).toThrow(TypeError);
});
