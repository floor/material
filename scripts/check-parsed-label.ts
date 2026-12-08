// Four-element parsed-label gate, shadow-tree equality matrix, and Zeus's four cases.
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { firefox, webkit, type Browser, type BrowserContext, type Page } from "playwright";
import { launchChromium } from "./browser-profile";

const ICON = '<svg data-test-icon width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="5"/></svg>';

const entryCode = `
import { defineButton } from ${JSON.stringify(resolve("src/elements/button.ts"))};
import { defineExtendedFab } from ${JSON.stringify(resolve("src/elements/extended-fab.ts"))};
import { defineCheckbox } from ${JSON.stringify(resolve("src/elements/checkbox.ts"))};
import { defineSwitch } from ${JSON.stringify(resolve("src/elements/switch.ts"))};
import createButton from ${JSON.stringify(resolve("src/components/button/index.ts"))};
import createExtendedFab from ${JSON.stringify(resolve("src/components/extended-fab/index.ts"))};
import { BUTTON_VARIANTS, BUTTON_SIZES } from ${JSON.stringify(resolve("src/components/button/constants.ts"))};
import { EXTENDED_FAB_VARIANTS, EXTENDED_FAB_SIZES } from ${JSON.stringify(resolve("src/components/extended-fab/constants.ts"))};

const TAGS = new Set(["m-button", "m-extended-fab", "m-checkbox", "m-switch"]);
const counts = new WeakMap();
const innerToHost = new WeakMap();

const attachShadow = Element.prototype.attachShadow;
Element.prototype.attachShadow = function (init) {
  const root = attachShadow.call(this, init);
  if (TAGS.has(this.localName)) {
    const field = Object.getOwnPropertyDescriptor(this, "component");
    if (!field?.configurable) throw new Error(this.localName + " component field is not configurable");
    const record = {
      builds: 0,
      firstComponent: null,
      finalComponent: null,
      firstControl: null,
      hostStyleReads: 0,
      hostDirMatches: 0,
      innerRippleStyleReads: 0,
    };
    counts.set(this, record);
    let component = field.value;
    Object.defineProperty(this, "component", {
      configurable: true,
      enumerable: field.enumerable,
      get: () => component,
      set: (next) => {
        if (next != null && next !== component) {
          record.builds++;
          if (!record.firstComponent) {
            record.firstComponent = next;
            record.firstControl = next.element ?? null;
          }
          record.finalComponent = next;
          if (next.element) innerToHost.set(next.element, this);
        }
        component = next;
      },
    });
  }
  return root;
};

const origGetComputedStyle = window.getComputedStyle.bind(window);
window.getComputedStyle = (element, pseudo) => {
  if (pseudo == null) {
    const hostRecord = counts.get(element);
    if (hostRecord) hostRecord.hostStyleReads++;
    const owner = innerToHost.get(element);
    if (owner) {
      const rec = counts.get(owner);
      if (rec) rec.innerRippleStyleReads++;
    }
  }
  return origGetComputedStyle(element, pseudo);
};

const origMatches = Element.prototype.matches;
Element.prototype.matches = function (selectors) {
  const rec = counts.get(this);
  if (rec && /:dir\\((rtl|ltr)\\)/.test(selectors)) rec.hostDirMatches++;
  return origMatches.call(this, selectors);
};

const params = new URL(location.href).searchParams;
const mode = params.get("case") ?? "parsed";
let definedWhileLoading = false;

const defineAll = () => {
  defineButton();
  defineExtendedFab();
  defineCheckbox();
  defineSwitch();
};

if (mode !== "late-upgrade") {
  defineAll();
  definedWhileLoading = document.readyState === "loading";
}

const afterPaint = async () => {
  for (let i = 0; i < 2; i++) await new Promise(requestAnimationFrame);
};

const visibleText = (node) => {
  if (node.nodeType === Node.TEXT_NODE) return node.textContent ?? "";
  if (node instanceof Element && node.matches("svg, [aria-hidden=true]")) return "";
  if (node instanceof HTMLSlotElement) {
    const assigned = node.assignedNodes({ flatten: true });
    if (assigned.length) return assigned.map(visibleText).join("");
  }
  return Array.from(node.childNodes, visibleText).join("");
};

const snapshotTree = (root) => {
  const ids = new Map();
  const normId = (val) => {
    if (!val) return null;
    if (!ids.has(val)) ids.set(val, "$id" + ids.size);
    return ids.get(val);
  };
  const normIdList = (val) =>
    val ? val.trim().split(/\\s+/).map(normId).join(" ") : null;
  const walk = (el) => {
    const directText = Array.from(el.childNodes)
      .filter((n) => n.nodeType === Node.TEXT_NODE)
      .map((n) => n.textContent ?? "")
      .join("");
    const assignedText =
      el instanceof HTMLSlotElement
        ? el.assignedNodes({ flatten: true }).map((n) => n.textContent ?? "").join("")
        : null;
    return {
      tag: el.localName,
      classes: Array.from(el.classList).sort(),
      part: el.getAttribute("part"),
      ariaHidden: el.getAttribute("aria-hidden"),
      ariaLabel: el.getAttribute("aria-label"),
      ariaLabelledBy: normIdList(el.getAttribute("aria-labelledby")),
      ariaDescribedBy: normIdList(el.getAttribute("aria-describedby")),
      id: normId(el.getAttribute("id")),
      htmlFor: el.localName === "label" ? normId(el.getAttribute("for")) : null,
      directText,
      assignedText,
      children: Array.from(el.children).map(walk),
    };
  };
  return Array.from(root.children).map(walk);
};

const readHost = (host) => {
  const rec = counts.get(host);
  if (!rec) throw new Error(host.id + " never upgraded");
  const root = host.shadowRoot;
  const control = root.firstElementChild;
  return {
    tag: host.localName,
    label: visibleText(control).trim(),
    builds: rec.builds,
    sameComponent: rec.firstComponent === rec.finalComponent,
    sameControl: rec.firstControl === control,
    hostStyleReads: rec.hostStyleReads,
    hostDirMatches: rec.hostDirMatches,
    innerRippleStyleReads: rec.innerRippleStyleReads,
  };
};

window.runParsedLabelCase = async () => {
  if (document.readyState === "loading") {
    await new Promise((r) => document.addEventListener("DOMContentLoaded", () => r(), { once: true }));
  }
  const fixture = document.getElementById("fixtures");

  if (mode === "appended") {
    const frag = document.createDocumentFragment();
    for (const tag of ["m-button", "m-extended-fab", "m-checkbox", "m-switch"]) {
      for (let i = 0; i < 10; i++) {
        const el = document.createElement(tag);
        el.id = tag + "-" + i;
        el.textContent = "Label " + (i + 1);
        frag.append(el);
      }
    }
    fixture.append(frag);
  }

  if (mode === "late-upgrade") {
    const unupgraded = Array.from(fixture.children).every((el) => !el.shadowRoot);
    defineAll();
    await afterPaint();
    return { definedWhileLoading, unupgraded, rows: Array.from(fixture.children).map(readHost) };
  }

  if (mode === "parsed" || mode === "parsed-attr" || mode === "appended") {
    await afterPaint();
    return { definedWhileLoading, rows: Array.from(fixture.children).map(readHost) };
  }

  if (mode === "matrix") {
    const icon = ${JSON.stringify(ICON)};
    const diffs = [];
    const syncPartFailures = [];
    const checkPair = (name, eager, late) => {
      const a = JSON.stringify(snapshotTree(eager.shadowRoot));
      const b = JSON.stringify(snapshotTree(late.shadowRoot));
      if (a !== b) diffs.push({ name, eager: a, late: b });
    };

    const buttonVariants = Object.values(BUTTON_VARIANTS);
    const buttonSizes = Object.values(BUTTON_SIZES);
    const fabVariants = Object.values(EXTENDED_FAB_VARIANTS);
    const fabSizes = Object.values(EXTENDED_FAB_SIZES);

    for (const iconMode of ["none", "start", "end"]) {
      for (const variant of buttonVariants) {
        for (const size of buttonSizes) {
          const setup = (el) => {
            el.setAttribute("variant", variant);
            el.setAttribute("size", size);
            if (iconMode !== "none") {
              el.setAttribute("icon", icon);
              el.setAttribute("icon-position", iconMode);
            }
          };

          const eagerText = document.createElement("m-button");
          setup(eagerText);
          eagerText.textContent = "Save";
          const lateText = document.createElement("m-button");
          setup(lateText);
          fixture.append(eagerText, lateText);
          lateText.append(document.createTextNode("Save"));
          await Promise.resolve();
          await Promise.resolve();
          checkPair("button text " + iconMode + "/" + variant + "/" + size, eagerText, lateText);

          const eagerAttr = document.createElement("m-button");
          setup(eagerAttr);
          eagerAttr.setAttribute("label", "Save");
          const lateAttr = document.createElement("m-button");
          setup(lateAttr);
          fixture.append(eagerAttr, lateAttr);
          lateAttr.setAttribute("label", "Save");
          if (!lateAttr.shadowRoot.querySelector("[part~=label]")) {
            syncPartFailures.push("button attr " + iconMode + "/" + variant + "/" + size);
          }
          checkPair("button attr " + iconMode + "/" + variant + "/" + size, eagerAttr, lateAttr);

          const lateProp = document.createElement("m-button");
          setup(lateProp);
          fixture.append(lateProp);
          lateProp.label = "Save";
          if (!lateProp.shadowRoot.querySelector("[part~=label]")) {
            syncPartFailures.push("button prop " + iconMode + "/" + variant + "/" + size);
          }
          checkPair("button prop " + iconMode + "/" + variant + "/" + size, eagerAttr, lateProp);

          const baseCfg = { variant, size, ...(iconMode === "none" ? {} : { icon, iconPosition: iconMode }) };
          const fEager = createButton({ ...baseCfg, text: "Save" });
          const fLate = createButton(baseCfg);
          fLate.setText("Save");
          const w1 = document.createElement("div"); w1.append(fEager.element);
          const w2 = document.createElement("div"); w2.append(fLate.element);
          if (JSON.stringify(snapshotTree(w1)) !== JSON.stringify(snapshotTree(w2))) {
            diffs.push({ name: "factory button " + iconMode + "/" + variant + "/" + size });
          }
          fixture.replaceChildren();
        }
      }

      for (const variant of fabVariants) {
        for (const size of fabSizes) {
          const setup = (el) => {
            el.setAttribute("variant", variant);
            el.setAttribute("size", size);
            if (iconMode !== "none") {
              el.setAttribute("icon", icon);
              el.setAttribute("icon-position", iconMode);
            }
          };

          const eagerText = document.createElement("m-extended-fab");
          setup(eagerText);
          eagerText.textContent = "Create";
          const lateText = document.createElement("m-extended-fab");
          setup(lateText);
          fixture.append(eagerText, lateText);
          lateText.append(document.createTextNode("Create"));
          await Promise.resolve();
          await Promise.resolve();
          checkPair("fab text " + iconMode + "/" + variant + "/" + size, eagerText, lateText);

          const eagerAttr = document.createElement("m-extended-fab");
          setup(eagerAttr);
          eagerAttr.setAttribute("label", "Create");
          const lateAttr = document.createElement("m-extended-fab");
          setup(lateAttr);
          fixture.append(eagerAttr, lateAttr);
          lateAttr.setAttribute("label", "Create");
          if (!lateAttr.shadowRoot.querySelector("[part~=label]")) {
            syncPartFailures.push("fab attr " + iconMode + "/" + variant + "/" + size);
          }
          checkPair("fab attr " + iconMode + "/" + variant + "/" + size, eagerAttr, lateAttr);

          const baseCfg = { variant, size, ...(iconMode === "none" ? {} : { icon, iconPosition: iconMode }) };
          const fEager = createExtendedFab({ ...baseCfg, text: "Create" });
          const fLate = createExtendedFab(baseCfg);
          fLate.setText("Create");
          const w1 = document.createElement("div"); w1.append(fEager.element);
          const w2 = document.createElement("div"); w2.append(fLate.element);
          if (JSON.stringify(snapshotTree(w1)) !== JSON.stringify(snapshotTree(w2))) {
            diffs.push({ name: "factory fab " + iconMode + "/" + variant + "/" + size });
          }
          fixture.replaceChildren();
        }
      }
    }

    // Checkbox: label-position start and end
    for (const pos of ["start", "end"]) {
      const eagerText = document.createElement("m-checkbox");
      eagerText.setAttribute("label-position", pos);
      eagerText.textContent = "Accept";
      const lateText = document.createElement("m-checkbox");
      lateText.setAttribute("label-position", pos);
      fixture.append(eagerText, lateText);
      lateText.append(document.createTextNode("Accept"));
      await Promise.resolve();
      await Promise.resolve();
      checkPair("checkbox text " + pos, eagerText, lateText);

      const eagerAttr = document.createElement("m-checkbox");
      eagerAttr.setAttribute("label-position", pos);
      eagerAttr.setAttribute("label", "Accept");
      const lateAttr = document.createElement("m-checkbox");
      lateAttr.setAttribute("label-position", pos);
      fixture.append(eagerAttr, lateAttr);
      lateAttr.setAttribute("label", "Accept");
      if (!lateAttr.shadowRoot.querySelector("[part~=label]")) {
        syncPartFailures.push("checkbox attr " + pos);
      }
      checkPair("checkbox attr " + pos, eagerAttr, lateAttr);
      fixture.replaceChildren();
    }

    // Switch: plain and with supporting-text
    for (const supporting of [false, true]) {
      const setup = (el) => { if (supporting) el.setAttribute("supporting-text", "Helper"); };
      const eagerText = document.createElement("m-switch");
      setup(eagerText);
      eagerText.textContent = "Notifications";
      const lateText = document.createElement("m-switch");
      setup(lateText);
      fixture.append(eagerText, lateText);
      lateText.append(document.createTextNode("Notifications"));
      await Promise.resolve();
      await Promise.resolve();
      checkPair("switch text supporting=" + supporting, eagerText, lateText);

      const eagerAttr = document.createElement("m-switch");
      setup(eagerAttr);
      eagerAttr.setAttribute("label", "Notifications");
      const lateAttr = document.createElement("m-switch");
      setup(lateAttr);
      fixture.append(eagerAttr, lateAttr);
      lateAttr.setAttribute("label", "Notifications");
      if (!lateAttr.shadowRoot.querySelector("[part~=label]")) {
        syncPartFailures.push("switch attr supporting=" + supporting);
      }
      checkPair("switch attr supporting=" + supporting, eagerAttr, lateAttr);
      fixture.replaceChildren();
    }

    return { diffs, syncPartFailures };
  }

  if (mode === "zeus") {
    const icon = ${JSON.stringify(ICON)};
    const results = {};
    for (const tag of ["m-button", "m-extended-fab"]) {
      // (a) two chunks
      const a = document.createElement(tag);
      fixture.append(a);
      const tA = document.createTextNode("Save");
      a.append(tA);
      await afterPaint();
      tA.appendData(" now");
      await afterPaint();
      results[tag + ":a"] = readHost(a);

      // (b1) whitespace + second Text node
      const b1 = document.createElement(tag);
      b1.append(document.createTextNode("   "));
      fixture.append(b1);
      b1.append(document.createTextNode("Save"));
      await afterPaint();
      results[tag + ":b1"] = readHost(b1);

      // (b2) whitespace extended in place via characterData
      const b2 = document.createElement(tag);
      const ws = document.createTextNode("   ");
      b2.append(ws);
      fixture.append(b2);
      ws.appendData("Save");
      await afterPaint();
      results[tag + ":b2"] = readHost(b2);

      // (c) icon child before text
      const c = document.createElement(tag);
      c.setAttribute("icon", icon);
      fixture.append(c);
      const span = document.createElement("span");
      span.setAttribute("aria-hidden", "true");
      c.append(span);
      await afterPaint();
      const iconHiddenBefore = c.shadowRoot.querySelector("[part~=icon]")?.getAttribute("aria-hidden");
      c.append(document.createTextNode("Save"));
      await afterPaint();
      const iconHiddenAfter = c.shadowRoot.querySelector("[part~=icon]")?.getAttribute("aria-hidden");
      results[tag + ":c"] = { ...readHost(c), iconHiddenBefore, iconHiddenAfter };

      // (d) remove text again
      const d = document.createElement(tag);
      d.setAttribute("icon", icon);
      fixture.append(d);
      const tD = document.createTextNode("Save");
      d.append(tD);
      await afterPaint();
      const slotBefore = d.shadowRoot.querySelector("slot");
      tD.remove();
      await afterPaint();
      const hiddenAfterRemove = d.shadowRoot.querySelector("[part~=icon]")?.getAttribute("aria-hidden");
      d.setAttribute("label", "Fallback");
      await afterPaint();
      const hiddenWithFallback = d.shadowRoot.querySelector("[part~=icon]")?.getAttribute("aria-hidden");
      const slotAfter = d.shadowRoot.querySelector("slot");
      results[tag + ":d"] = {
        ...readHost(d),
        sameSlot: slotBefore === slotAfter,
        hiddenAfterRemove,
        hiddenWithFallback,
      };
    }

    // (b2) on checkbox and switch
    for (const tag of ["m-checkbox", "m-switch"]) {
      const b2 = document.createElement(tag);
      const ws = document.createTextNode("   ");
      b2.append(ws);
      fixture.append(b2);
      ws.appendData("Accept");
      await afterPaint();
      results[tag + ":b2"] = readHost(b2);
    }

    // Focus & listener survival on m-button
    const foc = document.createElement("m-button");
    fixture.append(foc);
    const btn = foc.shadowRoot.querySelector("button");
    let clicked = 0;
    btn.addEventListener("click", () => { clicked++; });
    btn.focus();
    foc.append(document.createTextNode("Focused"));
    await afterPaint();
    btn.click();
    results["focus"] = {
      activeMatch: foc.shadowRoot.activeElement === btn,
      clicked,
      ...readHost(foc),
    };

    return results;
  }

  return null;
};
`;

const built = await Bun.build({
  entrypoints: ["parsed-label-entry.ts"],
  target: "browser",
  format: "iife",
  plugins: [{
    name: "virtual-entry",
    setup(build) {
      build.onResolve({ filter: /^parsed-label-entry\.ts$/ }, () => ({
        path: resolve("parsed-label-entry.ts"),
      }));
      build.onLoad({ filter: /parsed-label-entry\.ts$/ }, () => ({
        contents: entryCode,
        loader: "ts",
      }));
    },
  }],
});
assert(built.success, String(built.logs));
const bundleJs = await built.outputs[0]!.text();

const makeParsedMarkup = (attrOnly: boolean) => {
  const tags = ["m-button", "m-extended-fab", "m-checkbox", "m-switch"];
  const lines: string[] = [];
  for (const tag of tags) {
    for (let i = 0; i < 20; i++) {
      lines.push(
        attrOnly
          ? `<${tag} id="${tag}-${i}" label="Label ${i + 1}"></${tag}>`
          : `<${tag} id="${tag}-${i}">Label ${i + 1}</${tag}>`,
      );
    }
  }
  return lines.join("\n");
};

const server = Bun.serve({
  hostname: "127.0.0.1",
  port: 0,
  fetch(req) {
    const url = new URL(req.url);
    if (url.pathname === "/entry.js") {
      return new Response(bundleJs, { headers: { "Content-Type": "text/javascript" } });
    }
    if (url.pathname === "/fixture") {
      const mode = url.searchParams.get("case") ?? "parsed";
      let markup = "";
      if (mode === "parsed" || mode === "late-upgrade") markup = makeParsedMarkup(false);
      else if (mode === "parsed-attr") markup = makeParsedMarkup(true);
      return new Response(
        `<!doctype html><meta charset="utf-8"><title>${mode}</title>` +
          `<style>#fixtures{direction:rtl}</style>` +
          `<script src="/entry.js"></script>` +
          `<main id="fixtures">${markup}</main>`,
        { headers: { "Content-Type": "text/html; charset=utf-8" } },
      );
    }
    return new Response(null, { status: 404 });
  },
});

async function runCase(page: Page, mode: string) {
  const errors: string[] = [];
  const onError = (e: Error) => errors.push(e.message);
  page.on("pageerror", onError);
  try {
    await page.goto(new URL(`/fixture?case=${mode}`, server.url).href);
    const result = await page.evaluate(() => (window as unknown as { runParsedLabelCase: () => Promise<unknown> }).runParsedLabelCase());
    assert.deepEqual(errors, [], `${mode}: page errors`);
    return result;
  } finally {
    page.off("pageerror", onError);
  }
}

type HostRow = {
  tag: string;
  label: string;
  builds: number;
  sameComponent: boolean;
  sameControl: boolean;
  hostStyleReads: number;
  hostDirMatches: number;
  innerRippleStyleReads: number;
};

try {
  for (const engine of ["chromium", "firefox", "webkit"] as const) {
    const browser: Browser | BrowserContext =
      engine === "chromium" ? await launchChromium() : await ({ firefox, webkit })[engine].launch({ headless: true });
    try {
      const page = await browser.newPage();

      // 1. Parsed text, parsed attribute, appended, late-upgrade
      for (const mode of ["parsed", "parsed-attr", "appended", "late-upgrade"] as const) {
        const res = (await runCase(page, mode)) as { definedWhileLoading: boolean; unupgraded?: boolean; rows: HostRow[] };
        assert.equal(res.definedWhileLoading, mode !== "late-upgrade", `${engine} ${mode}: definedWhileLoading`);
        if (mode === "late-upgrade") assert.equal(res.unupgraded, true, `${engine} late-upgrade: unupgraded`);
        for (const tag of ["m-button", "m-extended-fab", "m-checkbox", "m-switch"]) {
          const rows = res.rows.filter((r) => r.tag === tag);
          assert(rows.length > 0, `${engine} ${mode}: missing ${tag}`);
          assert(rows.every((r, i) => r.label === `Label ${i + 1}`), `${engine} ${mode} ${tag}: labels`);
          const builds = Array.from(new Set(rows.map((r) => r.builds)));
          const hostReads = Array.from(new Set(rows.map((r) => r.hostStyleReads)));
          const rippleReads = Array.from(new Set(rows.map((r) => r.innerRippleStyleReads)));
          console.log(
            `${engine} ${mode} ${tag}: n=${rows.length} builds=[${builds}] sameComp=${rows.every((r) => r.sameComponent)} hostStyleReads=[${hostReads}] rippleReads=[${rippleReads}]`,
          );
          const expectedRipple = tag === "m-button" || tag === "m-extended-fab" ? 1 : 0;
          assert(
            rows.every(
              (r) =>
                r.builds === 1 &&
                r.sameComponent &&
                r.sameControl &&
                r.hostStyleReads === 1 &&
                r.innerRippleStyleReads === expectedRipple,
            ),
            `${engine} ${mode} ${tag}: expected 1 build, 1 host style read, ${expectedRipple} ripple read(s)`,
          );
        }
      }

      // 2. Shadow-tree equality matrix
      const matrix = (await runCase(page, "matrix")) as { diffs: unknown[]; syncPartFailures: string[] };
      console.log(`${engine} matrix: diffs=${matrix.diffs.length} syncPartFailures=${matrix.syncPartFailures.length}`);
      assert.deepEqual(matrix.diffs, [], `${engine} matrix diffs`);
      assert.deepEqual(matrix.syncPartFailures, [], `${engine} sync part failures`);

      // 3. Zeus's four cases + focus survival
      const zeus = (await runCase(page, "zeus")) as Record<string, Record<string, unknown>>;
      for (const tag of ["m-button", "m-extended-fab"]) {
        assert.equal(zeus[`${tag}:a`]!.builds, 1, `${engine} ${tag}:a builds`);
        assert.equal(zeus[`${tag}:a`]!.label, "Save now", `${engine} ${tag}:a label`);
        assert.equal(zeus[`${tag}:b1`]!.builds, 1, `${engine} ${tag}:b1 builds`);
        assert.equal(zeus[`${tag}:b1`]!.label, "Save", `${engine} ${tag}:b1 label`);
        assert.equal(zeus[`${tag}:b2`]!.builds, 1, `${engine} ${tag}:b2 builds`);
        assert.equal(zeus[`${tag}:b2`]!.label, "Save", `${engine} ${tag}:b2 label`);
        assert.equal(zeus[`${tag}:c`]!.builds, 1, `${engine} ${tag}:c builds`);
        assert.equal(zeus[`${tag}:c`]!.iconHiddenBefore, null, `${engine} ${tag}:c iconHiddenBefore`);
        assert.equal(zeus[`${tag}:c`]!.iconHiddenAfter, "true", `${engine} ${tag}:c iconHiddenAfter`);
        assert.equal(zeus[`${tag}:d`]!.builds, 1, `${engine} ${tag}:d builds`);
        assert.equal(zeus[`${tag}:d`]!.sameSlot, true, `${engine} ${tag}:d sameSlot`);
        assert.equal(zeus[`${tag}:d`]!.hiddenAfterRemove, null, `${engine} ${tag}:d hiddenAfterRemove`);
        assert.equal(zeus[`${tag}:d`]!.hiddenWithFallback, "true", `${engine} ${tag}:d hiddenWithFallback`);
      }
      for (const tag of ["m-checkbox", "m-switch"]) {
        assert.equal(zeus[`${tag}:b2`]!.label, "Accept", `${engine} ${tag}:b2 label`);
      }
      assert.equal(zeus["focus"]!.builds, 1, `${engine} focus builds`);
      assert.equal(zeus["focus"]!.sameComponent, true, `${engine} focus sameComponent`);
      assert.equal(zeus["focus"]!.activeMatch, true, `${engine} focus activeMatch`);
      assert.equal(zeus["focus"]!.clicked, 1, `${engine} focus clicked`);
      console.log(`${engine} zeus: all cases (a, b1, b2×4, c, d, focus) passed`);
    } finally {
      await browser.close();
    }
  }
} finally {
  server.stop(true);
}

console.log("Parsed label check passed.");
