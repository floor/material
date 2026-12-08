import assert from "node:assert/strict";
import { resolve } from "node:path";
import { chromium, firefox, webkit, type Page } from "playwright";
import { renderElement } from "../dist/ssr/index.js";

const dist = resolve(process.env.UPGRADE_CONTROL_DIST ?? resolve(import.meta.dir, "../dist"));
const cases = {
  checkbox: ["checkbox", "defineCheckbox", {}, "Check"],
  switch: ["switch", "defineSwitch", {}, "Switch"],
  radios: ["radios", "defineRadios", { value: "alpha" },
    '<m-radio value="alpha">Alpha</m-radio><m-radio value="beta">Beta</m-radio>'],
  text: ["text-field", "defineTextField", { label: "Text", value: "Seed text here" }, ""],
  textarea: ["text-field", "defineTextField", { label: "Multiline", type: "multiline", value: "Seed multiline" }, ""],
  password: ["text-field", "defineTextField", { label: "Password", type: "password" }, ""],
} as const;
type Kind = keyof typeof cases;
const selection: [number, number, string] = [2, 6, "backward"];

type Reading = {
  target: string;
  inside: boolean;
  visible: boolean;
  range: [number | null, number | null, string | null] | null;
  checked: string[];
  focusReads: string[];
  replacement: boolean;
  nativeKind: string | undefined;
  submittedAtFocus: string | null;
  fieldValue: string | null;
  scroll: [number, number];
  syntheticEvents: string[];
  preventScrollOnRefocus: boolean | null;
  edit: boolean;
  focusedKey: string | null;
};

declare global {
  interface Window {
    controlFocus: {
      read(): Reading;
      open(): Promise<void>;
      moveOutside(): void;
      moveDuringUpgrade(remove: boolean): void;
      moveOnRestoredFocus(): void;
      focusBuiltControl(): void;
      suspendDocumentFocus(): void;
      changePendingValue(value: string): void;
      scrollAway(): void;
      passwordPath(mode: "revealed" | "own-property" | "attribute" | "new-kind"): void;
      select(): void;
    };
  }
}

const instrument = String.raw`
const outer = document.querySelector("#outer");
const scope = outer?.shadowRoot ?? document;
const host = scope.querySelector("#subject");
const root = host.shadowRoot;
const original = root.querySelector("input,textarea");
let protect = original.type === "password";
const text = host.localName === "m-text-field";
const focusReads = [];
const outside = scope.querySelector("#outside");
const pane = scope.querySelector("#pane");
const syntheticEvents = [];
let preventScrollOnRefocus = null;
for (const type of ["input", "change"]) scope.addEventListener(type, event => {
  if (!event.isTrusted) syntheticEvents.push(type);
}, true);
let submittedAtFocus = null;
root.addEventListener("focus", event => {
  if (event.target !== original && !protect)
    submittedAtFocus = new FormData(host.closest("form")).get("subject");
}, true);
function watchPassword(node) {
  for (const key of ["value","defaultValue","selectionStart","selectionEnd","selectionDirection","scrollTop","scrollLeft","setSelectionRange"]) {
    Object.defineProperty(node, key, {configurable:true,get() {
      focusReads.push(key);
      throw new Error("Password read: " + key);
    }});
  }
}
if (protect) watchPassword(original);
function read() {
  const active = root.activeElement;
  const field = active ?? root.querySelector("input,textarea");
  const inside = !!active;
  const target = inside ? active.localName : scope.activeElement === outside ? "outside" : "page";
  return {
    target, inside, visible: !!active?.matches(":focus-visible"),
    range: text && !protect && field
      ? [field.selectionStart,field.selectionEnd,field.selectionDirection] : null,
    checked: [...root.querySelectorAll("input:checked")].map(node => node.getAttribute("value") || ""),
    focusReads: [...focusReads], replacement: !original.isConnected,
    nativeKind: field?.type, submittedAtFocus,
    fieldValue: text && !protect ? field?.value ?? null : null,
    scroll: [window.scrollY, pane?.scrollTop ?? 0], syntheticEvents: [...syntheticEvents], preventScrollOnRefocus,
    edit: text && !protect && field?.value === "Pre-upgrade edit",
    focusedKey: host.localName === "m-radios" && active ? active.getAttribute("value") : null
  };
}
scope.querySelector("#before").addEventListener("keydown", event => {
  if (event.key === "Enter") { event.preventDefault(); original.focus(); }
});
// Force focus during a real pointer action on engines that leave these native
// choice controls unfocused on click.
root.addEventListener("pointerdown", event => {
  event.preventDefault();
  original.focus({focusVisible:false});
}, {once:true});
window.controlFocus = {
  read,
  open: async () => (await import("/dist/elements/" + host.dataset.module + ".js"))[host.dataset.define](),
  moveOutside: () => outside.focus(),
  moveDuringUpgrade(remove) {
    const attach = Element.prototype.attachShadow;
    Element.prototype.attachShadow = function (options) {
      if (this !== host) return attach.call(this, options);
      Element.prototype.attachShadow = attach;
      outside.focus();
      if (remove) outside.remove();
      return attach.call(this, options);
    };
  },
  moveOnRestoredFocus() {
    root.addEventListener("focus", event => {
      if (event.target !== original) outside.focus();
    }, true);
  },
  focusBuiltControl() {
    const other = document.createElement("button");
    other.type = "button";
    other.textContent = "Application focus";
    // Suppress the move notification so only the active-element check can
    // see the new button. Install this listener before the handoff starts.
    window.addEventListener("focus", event => {
      if (event.composedPath()[0] === other) event.stopImmediatePropagation();
    }, true);
    const append = root.append;
    root.append = function (...nodes) {
      append.apply(this, nodes);
      if (!root.querySelector("input")) return;
      root.append = append;
      append.call(this, other);
      other.focus();
    };
  },
  suspendDocumentFocus() {
    // The native clear leaves the body active. In the same stack, simulate
    // a browsing-context focus loss without moving focus within this page.
    const attach = Element.prototype.attachShadow;
    Element.prototype.attachShadow = function (options) {
      if (this !== host) return attach.call(this, options);
      Element.prototype.attachShadow = attach;
      const result = attach.call(this, options);
      Object.defineProperty(document, "hasFocus", { configurable: true, value: () => false });
      return result;
    };
  },
  changePendingValue(value) { host.value = value; },
  scrollAway() {
    const focus = HTMLElement.prototype.focus;
    HTMLElement.prototype.focus = function (options) {
      if (this !== original && this.getRootNode() === root) preventScrollOnRefocus = options?.preventScroll ?? false;
      focus.call(this, options);
    };
    pane.scrollTop = 20;
    window.scrollTo({top:200,behavior:"instant"});
  },
  passwordPath(mode) {
    if (mode === "revealed") { original.type = "text"; host.setAttribute("type", "text"); return; }
    protect = true;
    if (mode === "own-property") host.type = " password ";
    else host.setAttribute("type", mode === "new-kind" ? "password" : " PaSsWoRd ");
    watchPassword(original);
  },
  select: () => original.setSelectionRange(2,6,"backward"),
};
`;

const server = Bun.serve({
  hostname: "127.0.0.1", port: 0,
  fetch(request) {
    const url = new URL(request.url);
    if (url.pathname.startsWith("/dist/")) {
      const path = resolve(dist, url.pathname.slice(6));
      return path.startsWith(dist + "/") ? new Response(Bun.file(path)) : new Response(null, { status: 404 });
    }
    const kind = url.pathname.slice(1) as Kind;
    const spec = cases[kind];
    if (!spec) return new Response(null, { status: 404 });
    const [element, define, attrs, children] = spec;
    const markup = renderElement("m-" + element,
      { ...attrs, ...(url.searchParams.has("readonly") ? { readonly: true } : {}),
        id: "subject", name: "subject", "data-module": element, "data-define": define }, children);
    const fixture = '<button id="before">Before</button><form>' + markup + '</form><button id="outside">Outside</button>';
    const body = url.searchParams.has("scroll") ? '<div id="pane"><div id="tall">' + fixture + '</div></div>' :
      url.searchParams.has("nested") ? '<div id="outer"><template shadowrootmode="open">' +
      '<style>button { display: inline-block }</style>' + fixture + '</template></div>' : fixture;
    return new Response(`<!doctype html><html data-theme="baseline"><meta charset="utf-8">
<link rel="stylesheet" href="/dist/styles.css"><link rel="stylesheet" href="/dist/elements/preupgrade.css">
<style>
html:has(#pane) { overflow-y: auto; scroll-behavior: auto; overflow-anchor: none; }
body:has(#pane) { min-height: 1600px; overflow: visible; overflow-anchor: none; }
#pane { margin-top: 420px; height: 150px; overflow: auto; overflow-anchor: none; }
#tall { min-height: 850px; padding-top: 420px; box-sizing: border-box; }
</style>
<body>${body}<script>${instrument}</script>`, { headers: { "Content-Type": "text/html" } });
  },
});

const read = (page: Page) => page.evaluate(() => window.controlFocus.read());
async function keyFocus(page: Page): Promise<void> {
  const before = page.locator("#before");
  await before.focus();
  for (const key of ["Tab", "Alt+Tab", "Enter"]) {
    await page.keyboard.press(key);
    if ((await read(page)).inside) return;
    await before.focus();
  }
  assert.fail("Keyboard focus did not enter the server control");
}

const failures: string[] = [];
for (const browserType of [chromium, firefox, webkit]) {
  const browser = await browserType.launch();
  const page = await browser.newPage();
  const pageErrors: string[] = [];
  page.on("pageerror", error => pageErrors.push(error.message));
  const check = async (name: string, kind: Kind, body: () => Promise<void>, layout = ""): Promise<void> => {
    try {
      pageErrors.length = 0;
      await page.goto(new URL(kind + layout, server.url).href);
      await body();
      assert.deepEqual(pageErrors, []);
    } catch (error) {
      failures.push(`${browserType.name()} ${name}: ${String(error)}`);
    }
  };
  const upgrade = async (): Promise<Reading> => {
    await page.evaluate(() => window.controlFocus.open());
    const reading = await read(page);
    assert.deepEqual(reading.syntheticEvents, [], "no synthetic input or change on upgrade");
    return reading;
  };
  try {
    for (const kind of Object.keys(cases) as Kind[]) {
      await check(kind + " keyboard", kind, async () => {
        await keyFocus(page);
        const before = await read(page);
        assert.equal(before.visible, true, "keyboard focus-visible established");
        const after = await upgrade();
        assert.equal(after.replacement, true, "server control replaced");
        assert.equal(after.target, before.target, "focus reached the replacement");
        assert.equal(after.visible, before.visible, "focus-visible stayed");
        assert.deepEqual(after.focusReads, []);
      });
    }

    for (const kind of ["checkbox", "switch", "radios"] as const) {
      await check(kind + " pointer", kind, async () => {
        const control = kind === "radios" ? page.locator("#subject label").first() :
          page.locator("#subject input").first();
        await control.click();
        const before = await read(page);
        assert.equal(before.inside, true);
        assert.equal(before.visible, false, "pointer focus has no ring");
        const after = await upgrade();
        assert.equal(after.inside, true, "focus reached the replacement");
        assert.equal(after.visible, false, "no pointer ring added");
      });
    }

    await check("radio retains the focused option key", "radios", async () => {
      await keyFocus(page);
      await page.keyboard.press("ArrowRight");
      const before = await read(page);
      assert.equal(before.focusedKey, "beta");
      const after = await upgrade();
      assert.equal(after.focusedKey, "beta");
      assert.deepEqual(after.checked, before.checked);
    });

    await check("radio focus is independent of checked state", "radios", async () => {
      await keyFocus(page);
      await page.locator('#subject input[value="beta"]').focus();
      const before = await read(page);
      assert.equal(before.focusedKey, "beta");
      assert.deepEqual(before.checked, ["alpha"]);
      const after = await upgrade();
      assert.equal(after.focusedKey, "beta");
      assert.deepEqual(after.checked, ["alpha"]);
    });

    for (const kind of ["text", "textarea"] as const) {
      await check(kind + " edit and selection", kind, async () => {
        await keyFocus(page);
        await page.keyboard.press("ControlOrMeta+A");
        await page.keyboard.insertText("Pre-upgrade edit");
        await page.evaluate(() => window.controlFocus.select());
        const after = await upgrade();
        assert.equal(after.inside, true, "focus reached the replacement");
        assert.equal(after.edit, true);
        assert.equal(after.submittedAtFocus, "Pre-upgrade edit");
        assert.deepEqual(after.range, selection);
      });
      await check(kind + " selection without text edit", kind, async () => {
        await keyFocus(page);
        await page.evaluate(() => window.controlFocus.select());
        const after = await upgrade();
        assert.deepEqual(after.range, selection);
        assert.equal(after.edit, false);
        assert.equal(after.submittedAtFocus, kind === "text" ? "Seed text here" : "Seed multiline");
      });
      await check(kind + " read-only focus", kind, async () => {
        const field = page.locator('#subject [part~="input"]');
        const seed = await field.inputValue();
        await keyFocus(page);
        assert.equal(await field.evaluate(control => {
          const native = control as HTMLInputElement | HTMLTextAreaElement;
          native.value = "Temporary DOM value";
          native.setSelectionRange(2, 6, "backward");
          return native.readOnly;
        }), true);
        const before = await read(page);
        assert.equal(before.visible, true);
        const after = await upgrade();
        assert.equal(after.target, before.target);
        assert.equal(after.visible, before.visible);
        assert.equal(after.fieldValue, seed);
        assert.notDeepEqual(after.range, selection);
        assert.equal(await field.evaluate(control => (control as HTMLInputElement | HTMLTextAreaElement).readOnly), true);
      }, "?readonly");
    }

    await check("nested shadow restores focus", "checkbox", async () => {
      await keyFocus(page);
      assert.equal((await upgrade()).inside, true);
    }, "?nested");
    await check("focus moved before upgrade", "text", async () => {
      await keyFocus(page);
      await page.evaluate(() => window.controlFocus.moveOutside());
      assert.equal((await upgrade()).target, "outside");
    });
    for (const remove of [false, true]) {
      await check("nested focus moved during upgrade " + (remove ? "then removed" : ""), "checkbox", async () => {
        await keyFocus(page);
        await page.evaluate(remove => window.controlFocus.moveDuringUpgrade(remove), remove);
        assert.equal((await upgrade()).target, remove ? "page" : "outside");
      }, "?nested");
    }

    await check("a focus listener can move from the replacement", "checkbox", async () => {
      await keyFocus(page);
      await page.evaluate(() => window.controlFocus.moveOnRestoredFocus());
      assert.equal((await upgrade()).target, "outside");
    });

    await check("already-focused built control keeps focus", "checkbox", async () => {
      await keyFocus(page);
      await page.evaluate(() => window.controlFocus.focusBuiltControl());
      assert.equal((await upgrade()).target, "button");
    });
    await check("a document without focus does not receive focus", "checkbox", async () => {
      await keyFocus(page);
      await page.evaluate(() => window.controlFocus.suspendDocumentFocus());
      assert.equal((await upgrade()).target, "page");
    });
    await check("a new application value does not inherit the source selection", "text", async () => {
      await keyFocus(page);
      await page.evaluate(() => {
        window.controlFocus.select();
        window.controlFocus.changePendingValue("Another application value");
      });
      const after = await upgrade();
      assert.equal(after.fieldValue, "Another application value");
      assert.notDeepEqual(after.range, selection);
      assert.equal(after.inside, true);
    });
    await check("focus restore does not scroll the page or its pane", "checkbox", async () => {
      await keyFocus(page);
      await page.evaluate(() => window.controlFocus.scrollAway());
      const before = await read(page);
      assert.deepEqual(before.scroll, [200, 20], "fixture scroll before the upgrade");
      const after = await upgrade();
      assert.equal(after.inside, true);
      assert.equal(after.preventScrollOnRefocus, true);
      assert.deepEqual(after.scroll, before.scroll, "refocus leaves both offsets alone");
    }, "?scroll");

    for (const mode of ["revealed", "own-property", "attribute", "new-kind"] as const) {
      await check("password path " + mode, mode === "revealed" ? "password" : "text", async () => {
        await keyFocus(page);
        await page.evaluate(mode => window.controlFocus.passwordPath(mode), mode);
        const before = await read(page);
        const after = await upgrade();
        assert.deepEqual(after.focusReads, []);
        assert.equal(after.inside, before.nativeKind === after.nativeKind, "focus moves only to the same kind of control");
      });
    }
  } finally {
    await browser.close();
  }
}
server.stop(true);
assert.deepEqual(failures, [], failures.join("\n"));
console.log("Form control upgrade focus passed in Chromium, Firefox and WebKit.");
