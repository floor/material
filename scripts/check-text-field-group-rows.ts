// Connected text-field group on two axes — card form rows check (#2064, design 2026-12-30).
//
// M3 sources read 2026-12-22 (m3.material.io, via Playwright):
// - Guidelines "Do: Group three or fewer text fields together" image shows the
//   card form on two axes: card number on top, MM / YY and CVC side by side.
// - Specs "Corner radius specifications and spacing for connected fields"
//   diagram: outer corners 16dp, meeting corners 4dp, gap 2dp (standard: 20dp).
//
// The element keeps one visible default slot and emits the grid placement and
// corner custom properties in a single shadow style; caller fields are never
// written. This check measures visible boxes, gaps and physical radii in
// Chromium, Firefox and WebKit, LTR and RTL, 1+2 and 2+3, factory and element,
// and covers mutations, errors, named/hidden/foreign children, custom prefixes,
// clearing rows, nonce/blocked styles, and SSR before upgrade/after hydration
// (direct and React, Vue, Solid, Svelte).
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { firefox, webkit, type Browser, type BrowserContext, type Page } from "playwright";
import * as sass from "sass";
import { launchChromium } from "./browser-profile";
import { settle } from "./browser-settle";
import { baseStyles, componentStyles } from "./style-manifest";
import type { TextFieldElement, TextFieldSpec } from "../src/elements/text-field";

const root = resolve(import.meta.dir, "..");
const compile = (...entries: string[]): string => sass.compileString(
  entries.map((entry) => `@use "${entry}";`).join("\n"),
  { loadPaths: [resolve(root, "src/styles")], style: "compressed", logger: sass.Logger.silent },
).css;

const pageCss = `${compile(...baseStyles)}\n${compile("utilities/ripple")}\n${compile(componentStyles["text-field"].source)}`;
const sheets = {
  ripple: compile("utilities/ripple"),
  "text-field": compile(componentStyles["text-field"].source),
};

const elementsBuilt = await Bun.build({
  entrypoints: [resolve(root, "src/elements/index.ts")],
  target: "browser",
  format: "esm",
});
assert(elementsBuilt.success, String(elementsBuilt.logs));
const elementsJs = await elementsBuilt.outputs[0]!.text();

const tmp = mkdtempSync(join(tmpdir(), "text-field-group-rows-check-"));
symlinkSync(resolve(root, "node_modules"), join(tmp, "node_modules"), "dir");
let componentJs = "";
const componentEntry = join(tmp, "component.ts");
writeFileSync(componentEntry, `export * from ${JSON.stringify(resolve(root, "src/components/text-field/index.ts"))};\n`);
const componentBuilt = await Bun.build({ entrypoints: [componentEntry], target: "browser", format: "esm" });
assert(componentBuilt.success, String(componentBuilt.logs));
componentJs = await componentBuilt.outputs[0]!.text();

const shell = (body = '<div id="stage"></div>', extraHead = "", styleNonce = ""): string =>
  `<!doctype html><html data-theme="baseline"><head><meta charset="utf-8"><style${styleNonce ? ` nonce="${styleNonce}"` : ""}>${pageCss}
  body { margin: 0; padding: 24px; }
  #stage, #root { width: 640px; }
</style>${extraHead}</head><body>${body}</body></html>`;

const hydratePages = new Map<string, string>();
const hydrateClients = new Map<string, string>();
const cspApps = new Set(["direct-csp"]);

const server = Bun.serve({
  hostname: "127.0.0.1",
  port: 0,
  fetch(request) {
    const url = new URL(request.url);
    const { pathname } = url;
    if (pathname === "/component.js") return new Response(componentJs, { headers: { "Content-Type": "text/javascript" } });
    if (pathname === "/elements.js") return new Response(elementsJs, { headers: { "Content-Type": "text/javascript" } });
    if (pathname.startsWith("/hydrate/")) {
      const rest = pathname.slice("/hydrate/".length);
      if (rest.endsWith(".js")) {
        const app = rest.slice(0, -3);
        const js = hydrateClients.get(app);
        if (js === undefined) return new Response(null, { status: 404 });
        return new Response(js, { headers: { "Content-Type": "text/javascript" } });
      }
      const page = hydratePages.get(rest);
      if (page === undefined) return new Response(null, { status: 404 });
      const headers: Record<string, string> = { "Content-Type": "text/html" };
      if (cspApps.has(rest)) headers["Content-Security-Policy"] = "default-src 'self'; style-src 'nonce-rows-nonce'";
      return new Response(page, { headers });
    }
    if (pathname === "/") {
      return new Response(shell(`<div id="stage"></div><script type="module">
  const tf = await import("/component.js");
  const elements = await import("/elements.js");
  elements.registerStyles(${JSON.stringify(sheets)});
  elements.defineTextField();
  elements.defineTextFieldGroup();
  elements.defineTextField({ prefix: "x-tf" });
  elements.defineTextFieldGroup({ prefix: "x-tf" });
  window.tfGroup = {
    createTextField: tf.createTextField,
    createTextFieldGroup: tf.createTextFieldGroup,
  };
  window.ready = true;
</script>`), { headers: { "Content-Type": "text/html" } });
    }
    if (pathname === "/empty") return new Response(shell(), { headers: { "Content-Type": "text/html" } });
    return new Response(shell(`<div id="root">${decodeURIComponent(url.searchParams.get("markup") ?? "")}</div>`), { headers: { "Content-Type": "text/html" } });
  },
});

interface Corners { tl: number; tr: number; br: number; bl: number; }
interface FieldMeasure { corners: Corners; left: number; right: number; top: number; bottom: number; width: number; height: number; }
interface GroupMeasure {
  container: { left: number; right: number; top: number; bottom: number; width: number };
  fields: FieldMeasure[];
}

const failures: string[] = [];
const check = (cond: boolean, msg: string): void => { if (!cond) failures.push(msg); };
const near = (a: number, b: number, tol = 0.75): boolean => Math.abs(a - b) <= tol;
const assertCorners = (label: string, actual: Corners, expected: [number, number, number, number]): void => {
  const [tl, tr, br, bl] = expected;
  const ok = [actual.tl, actual.tr, actual.br, actual.bl].every((v, i) => near(v, [tl, tr, br, bl][i]!, 0.6));
  check(ok, `${label}: corners [${actual.tl},${actual.tr},${actual.br},${actual.bl}] expected [${tl},${tr},${br},${bl}]`);
};

type CornerTuple = [number, number, number, number];

// Explicit physical radii [tl, tr, br, bl] expected in each scenario, written
// out rather than derived from the same rule the element implements.
const CLEAN_1_2_LTR: CornerTuple[] = [[16, 16, 4, 4], [4, 4, 4, 16], [4, 4, 16, 4]];
const CLEAN_1_2_RTL: CornerTuple[] = [[16, 16, 4, 4], [4, 4, 16, 4], [4, 4, 4, 16]];
const CLEAN_2_2_LTR: CornerTuple[] = [[16, 4, 4, 4], [4, 16, 4, 4], [4, 4, 4, 16], [4, 4, 16, 4]];
const CLEAN_2_3_LTR: CornerTuple[] = [[16, 4, 4, 4], [4, 16, 4, 4], [4, 4, 4, 16], [4, 4, 4, 4], [4, 4, 16, 4]];
const CLEAN_2_3_RTL: CornerTuple[] = [[4, 16, 4, 4], [16, 4, 4, 4], [4, 4, 16, 4], [4, 4, 4, 4], [4, 4, 4, 16]];
const ERROR_1_2_MM_LTR: CornerTuple[] = [[16, 16, 4, 4], [16, 16, 16, 16], [4, 4, 16, 16]];
const ERROR_1_2_MM_RTL: CornerTuple[] = [[16, 16, 4, 4], [16, 16, 16, 16], [4, 4, 16, 16]];
const ERROR_1_2_BOTH: CornerTuple[] = [[16, 16, 16, 16], [16, 16, 16, 16], [16, 16, 16, 16]];
const ERROR_2_2_A_LTR: CornerTuple[] = [[16, 16, 16, 16], [16, 16, 4, 4], [16, 4, 4, 16], [4, 4, 16, 4]];
const ERROR_2_2_A_RTL: CornerTuple[] = [[16, 16, 16, 16], [16, 16, 4, 4], [4, 16, 16, 4], [4, 4, 4, 16]];
const ERROR_2_3_A_LTR: CornerTuple[] = [[16, 16, 16, 16], [16, 16, 4, 4], [16, 4, 4, 16], [4, 4, 4, 4], [4, 4, 16, 4]];
const ERROR_2_3_A_RTL: CornerTuple[] = [[16, 16, 16, 16], [16, 16, 4, 4], [4, 16, 16, 4], [4, 4, 4, 4], [4, 4, 4, 16]];

const expectedGeometry = (
  container: GroupMeasure["container"], rows: readonly number[], dir: "ltr" | "rtl",
): { boxes: Array<{ left: number; right: number; width: number }> } => {
  const W = container.width;
  const boxes: Array<{ left: number; right: number; width: number }> = [];
  for (const count of rows) {
    const width = (W + 2) / count - 2;
    for (let j = 0; j < count; j++) {
      const offset = (j * (W + 2)) / count;
      const left = dir === "ltr" ? container.left + offset : container.right - offset - width;
      boxes.push({ left, right: left + width, width });
    }
  }
  return { boxes };
};

const runEngine = async (engine: "chromium" | "firefox" | "webkit", host: Browser | BrowserContext): Promise<void> => {
  const ownsContext = "newContext" in host;
  const context: BrowserContext = ownsContext ? await host.newContext({ viewport: { width: 900, height: 900 } }) : host;
  const page: Page = await context.newPage();
  page.on("pageerror", (error) => failures.push(`${engine}: pageerror ${error.message}`));
  page.on("console", (message) => { if (message.type() === "error") failures.push(`${engine}: console ${message.text()}`); });
  try {
    await page.goto(server.url.href, { waitUntil: "load" });
    await page.waitForFunction(() => (window as unknown as { ready?: boolean }).ready === true);

    const build = async (
      api: "factory" | "element", dir: "ltr" | "rtl", rows: number[],
      options: { prefix?: string } = {},
    ): Promise<void> => {
      await page.evaluate(({ api, dir, rows, prefix }) => {
        const stage = document.getElementById("stage")!;
        stage.innerHTML = "";
        stage.dir = dir;
        const tagPrefix = prefix ?? "m";
        const fieldTag = `${tagPrefix}-text-field`;
        const groupTag = `${tagPrefix}-text-field-group`;
        const w = window as unknown as {
          tfGroup: {
            createTextField: (cfg: Record<string, unknown>) => { element: HTMLElement; setError: (e: boolean, m?: string) => void };
            createTextFieldGroup: (cfg: Record<string, unknown>) => { element: HTMLElement };
          };
          _fields?: Array<{ element: HTMLElement; setError: (e: boolean, m?: string) => void }>;
          _els?: Array<HTMLElement & { setError?: (e: boolean, m?: string) => void }>;
          _group?: HTMLElement;
        };
        w._fields = undefined;
        w._els = undefined;
        const total = rows.reduce((a, b) => a + b, 0);
        const labels = Array.from({ length: total }, (_, i) => `Field ${i + 1}`);
        if (api === "factory") {
          const fields = labels.map((label) => w.tfGroup.createTextField({ label }));
          const group = w.tfGroup.createTextFieldGroup({ fields, rows, ariaLabel: "Card" });
          stage.appendChild(group.element);
          w._fields = fields;
          w._group = group.element;
        } else {
          const group = document.createElement(groupTag);
          group.setAttribute("rows", rows.join(","));
          group.setAttribute("aria-label", "Card");
          const els = labels.map((label, i) => {
            const el = document.createElement(fieldTag) as HTMLElement & { setError?: (e: boolean, m?: string) => void };
            el.setAttribute("label", label);
            el.setAttribute("name", `field-${i}`);
            el.setAttribute("data-authored", `authored-${i}`);
            group.appendChild(el);
            return el;
          });
          stage.appendChild(group);
          w._els = els;
          w._group = group;
        }
      }, { api, dir, rows, prefix: options.prefix });
      await settle(page);
    };

    const measure = async (api: "factory" | "element"): Promise<GroupMeasure> =>
      page.evaluate((api) => {
        const w = window as unknown as { _group: HTMLElement; _els?: HTMLElement[] };
        const fieldClass = "mtrl-text-field";
        const group = w._group;
        const container = api === "factory"
          ? group
          : (group.shadowRoot?.querySelector(`.${fieldClass}-group`) as HTMLElement);
        const containerRect = container.getBoundingClientRect();
        const elementFields = (w._els ?? []).slice().sort((a, b) =>
          Array.prototype.indexOf.call(group.children, a) - Array.prototype.indexOf.call(group.children, b));
        const fieldRoots: HTMLElement[] = api === "factory"
          ? Array.from(group.querySelectorAll(`.${fieldClass}`)) as HTMLElement[]
          : elementFields.map((el) => el.shadowRoot?.querySelector(`.${fieldClass}`) as HTMLElement);
        return {
          container: { left: containerRect.left, right: containerRect.right, top: containerRect.top, bottom: containerRect.bottom, width: containerRect.width },
          fields: fieldRoots.map((rootEl) => {
            const painted = (rootEl.querySelector(`.${fieldClass}__input`) ?? rootEl) as HTMLElement;
            const cs = getComputedStyle(painted);
            const fieldBox = (rootEl.querySelector(`.${fieldClass}__field`) ?? rootEl) as HTMLElement;
            const rect = fieldBox.getBoundingClientRect();
            const rootRect = rootEl.getBoundingClientRect();
            return {
              corners: {
                tl: parseFloat(cs.borderTopLeftRadius),
                tr: parseFloat(cs.borderTopRightRadius),
                br: parseFloat(cs.borderBottomRightRadius),
                bl: parseFloat(cs.borderBottomLeftRadius),
              },
              left: rect.left, right: rect.right, width: rect.width,
              top: rootRect.top, bottom: rootRect.bottom, height: rootRect.height,
            };
          }),
        };
      }, api);

    const setError = async (api: "factory" | "element", index: number, on: boolean): Promise<void> => {
      await page.evaluate(({ api, index, on }) => {
        const w = window as unknown as { _fields?: Array<{ setError: (e: boolean, m?: string) => void }>; _els?: Array<HTMLElement & { setError?: (e: boolean, m?: string) => void }> };
        if (api === "factory") {
          w._fields![index]!.setError(on, on ? "Required" : "");
        } else {
          const el = w._els![index]!;
          if (typeof el.setError === "function") el.setError(on, on ? "Required" : "");
          else el.toggleAttribute("error", on);
        }
      }, { api, index, on });
      await settle(page);
    };

    const checkLayout = (
      label: string, measured: GroupMeasure, rows: number[], dir: "ltr" | "rtl", expectedCorners: CornerTuple[],
    ): void => {
      const { fields, container } = measured;
      check(fields.length === rows.reduce((a, b) => a + b, 0), `${label}: measured ${fields.length} fields`);
      if (fields.length !== rows.reduce((a, b) => a + b, 0)) return;
      const expected = expectedGeometry(container, rows, dir);
      let index = 0;
      let rowTop = container.top;
      const rowBottoms: number[] = [];
      for (let r = 0; r < rows.length; r++) {
        const count = rows[r]!;
        let rowBottom = rowTop;
        for (let j = 0; j < count; j++, index++) {
          const f = fields[index]!;
          const box = expected.boxes[index]!;
          check(near(f.width, box.width, 0.7), `${label} field ${index}: width ${f.width.toFixed(2)} expected ${box.width.toFixed(2)}`);
          check(near(f.left, box.left, 0.7), `${label} field ${index}: left ${f.left.toFixed(2)} expected ${box.left.toFixed(2)}`);
          check(near(f.right, box.right, 0.7), `${label} field ${index}: right ${f.right.toFixed(2)} expected ${box.right.toFixed(2)}`);
          check(near(f.top, rowTop, 0.7), `${label} field ${index}: top ${f.top.toFixed(2)} expected ${rowTop.toFixed(2)}`);
          assertCorners(`${label} field ${index}`, f.corners, expectedCorners[index]!);
          rowBottom = Math.max(rowBottom, f.bottom);
        }
        rowBottoms.push(rowBottom);
        rowTop = rowBottom + 2;
      }
      // Inline gap inside each row is 2px; row gap is 2px.
      index = 0;
      for (let r = 0; r < rows.length; r++) {
        const count = rows[r]!;
        for (let j = 0; j + 1 < count; j++) {
          const a = fields[index + j]!;
          const b = fields[index + j + 1]!;
          const gap = dir === "ltr" ? b.left - a.right : a.left - b.right;
          check(near(gap, 2, 0.7), `${label} row ${r} gap ${j}: ${gap.toFixed(2)}px expected 2px`);
        }
        index += count;
      }
      if (rows.length > 1) {
        const firstNext = fields[rows[0]!]!;
        check(near(firstNext.top - rowBottoms[0]!, 2, 0.7), `${label}: row gap expected 2px`);
      }
    };

    for (const dir of ["ltr", "rtl"] as const) {
      for (const rows of [[1, 2], [2, 3]] as const) {
        const rowsKey = rows.join("+");
        // Factory and element: geometry and physical radii match, and element
        // leaves authored attributes untouched.
        await build("factory", dir, [...rows]);
        const factory = await measure("factory");
        checkLayout(`${engine} factory ${rowsKey} ${dir}`, factory, [...rows], dir,
          rowsKey === "1+2" ? (dir === "ltr" ? CLEAN_1_2_LTR : CLEAN_1_2_RTL) : (dir === "ltr" ? CLEAN_2_3_LTR : CLEAN_2_3_RTL));

        await build("element", dir, [...rows]);
        const element = await measure("element");
        checkLayout(`${engine} element ${rowsKey} ${dir}`, element, [...rows], dir,
          rowsKey === "1+2" ? (dir === "ltr" ? CLEAN_1_2_LTR : CLEAN_1_2_RTL) : (dir === "ltr" ? CLEAN_2_3_LTR : CLEAN_2_3_RTL));
        for (let i = 0; i < rows.reduce((a, b) => a + b, 0); i++) {
          const a = factory.fields[i]!;
          const b = element.fields[i]!;
          check(near(a.width, b.width, 0.7) && near(a.left, b.left, 0.7) && near(a.top, b.top, 0.7),
            `${engine} ${rowsKey} ${dir} field ${i}: element box [${b.left},${b.top},${b.width}] vs factory [${a.left},${a.top},${a.width}]`);
          assertCorners(`${engine} ${rowsKey} ${dir} field ${i} parity`, b.corners,
            [a.corners.tl, a.corners.tr, a.corners.br, a.corners.bl]);
        }
        const untouched = await page.evaluate(() => {
          const w = window as unknown as { _group: HTMLElement; _els: HTMLElement[] };
          const host = w._group;
          const root = host.shadowRoot!;
          const fields = w._els;
          return {
            slots: root.querySelectorAll("slot").length,
            slotName: root.querySelector("slot")?.getAttribute("name"),
            slotDisplay: getComputedStyle(root.querySelector("slot")!).display,
            wrappers: root.querySelectorAll(".mtrl-text-field-group__row").length,
            styleCount: root.querySelectorAll("style[data-mtrl-rows]").length,
            css: root.querySelector("style[data-mtrl-rows]")?.textContent ?? "",
            authored: fields.map((el) => ({
              slot: el.getAttribute("slot"),
              style: el.getAttribute("style"),
              className: el.className,
              label: el.getAttribute("label"),
              name: el.getAttribute("name"),
              authored: el.getAttribute("data-authored"),
            })),
            hostRows: host.getAttribute("rows"),
          };
        });
        check(untouched.slots === 1, `${engine} ${rowsKey} ${dir}: expected one visible slot, got ${untouched.slots}`);
        check(untouched.slotName === null, `${engine} ${rowsKey} ${dir}: default slot must be unnamed`);
        check(untouched.slotDisplay === "contents", `${engine} ${rowsKey} ${dir}: slot display ${untouched.slotDisplay}`);
        check(untouched.wrappers === 0, `${engine} ${rowsKey} ${dir}: row wrappers must stay absent`);
        check(untouched.styleCount === 1, `${engine} ${rowsKey} ${dir}: expected one rows style`);
        check(untouched.css.includes("@supports selector(:nth-child(1 of *))"), `${engine} ${rowsKey} ${dir}: rows style guard missing`);
        check(untouched.css.includes(`slot::slotted(:nth-child(${rows.reduce((a, b) => a + b, 0)} of m-text-field:`), `${engine} ${rowsKey} ${dir}: last nth rule missing`);
        untouched.authored.forEach((field, i) => {
          check(field.slot === null, `${engine} ${rowsKey} ${dir} field ${i}: slot written ${field.slot}`);
          check(field.style === null, `${engine} ${rowsKey} ${dir} field ${i}: style written ${field.style}`);
          check(field.className === "" || field.className === "mtrl-rtl", `${engine} ${rowsKey} ${dir} field ${i}: class written ${field.className}`);
          check(field.label === `Field ${i + 1}` && field.name === `field-${i}` && field.authored === `authored-${i}`,
            `${engine} ${rowsKey} ${dir} field ${i}: authored attrs changed`);
        });
      }

      // Error toggles on 1+2 for factory and element.
      const errorRows = [1, 2];
      await build("factory", dir, errorRows);
      await setError("factory", 1, true);
      checkLayout(`${engine} factory 1+2 ${dir} error MM`, await measure("factory"), errorRows, dir,
        dir === "ltr" ? ERROR_1_2_MM_LTR : ERROR_1_2_MM_RTL);
      await setError("factory", 2, true);
      checkLayout(`${engine} factory 1+2 ${dir} error both`, await measure("factory"), errorRows, dir, ERROR_1_2_BOTH);
      await setError("factory", 1, false);
      await setError("factory", 2, false);

      await build("element", dir, errorRows);
      await setError("element", 1, true);
      const errEl = await measure("element");
      checkLayout(`${engine} element 1+2 ${dir} error MM`, errEl, errorRows, dir,
        dir === "ltr" ? ERROR_1_2_MM_LTR : ERROR_1_2_MM_RTL);
      await setError("element", 2, true);
      checkLayout(`${engine} element 1+2 ${dir} error both`, await measure("element"), errorRows, dir, ERROR_1_2_BOTH);
      await setError("element", 1, false);
      await setError("element", 2, false);
      checkLayout(`${engine} element 1+2 ${dir} errors cleared`, await measure("element"), errorRows, dir,
        dir === "ltr" ? CLEAN_1_2_LTR : CLEAN_1_2_RTL);

      for (const [pattern, expectedLtr, expectedRtl] of [
        [[2, 2], ERROR_2_2_A_LTR, ERROR_2_2_A_RTL],
        [[2, 3], ERROR_2_3_A_LTR, ERROR_2_3_A_RTL],
      ] as const) {
        const expected = dir === "ltr" ? expectedLtr : expectedRtl;
        for (const api of ["factory", "element"] as const) {
          await build(api, dir, [...pattern]);
          await setError(api, 0, true);
          checkLayout(`${engine} ${api} ${pattern.join("+")} ${dir} error A`, await measure(api), [...pattern], dir, [...expected]);
        }
      }
    }

    // Focus, edits and the group name while rows are active.
    await build("element", "ltr", [1, 2]);
    {
      const tag = `${engine} element rows focus/edit/name`;
      const result = await page.evaluate(async () => {
        const w = window as unknown as { _group: HTMLElement; _els: HTMLElement[] };
        const host = w._group;
        const field = w._els[0]!;
        const input = field.shadowRoot!.querySelector("input")!;
        input.focus();
        input.value = "4242";
        input.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
        input.dispatchEvent(new Event("change", { bubbles: true, composed: true }));
        await new Promise<void>((done) => requestAnimationFrame(() => done()));
        const second = w._els[1]!.shadowRoot!.querySelector("input")!;
        const root = host.shadowRoot!.querySelector('[role="group"]')!;
        return {
          inputFocused: field.shadowRoot!.activeElement === input || document.activeElement === host || document.activeElement === field,
          value: input.value,
          second: second.value,
          styled: field.hasAttribute("style"),
          slotted: field.hasAttribute("slot"),
          label: root.getAttribute("aria-label"),
          childOrder: Array.from(host.children).map((c) => c.getAttribute("name")),
        };
      });
      check(result.inputFocused, `${tag}: focus did not remain in the field`);
      check(result.value === "4242", `${tag}: edit value ${result.value}`);
      check(result.second === "", `${tag}: sibling edit`);
      check(!result.styled && !result.slotted, `${tag}: field mutated while editing`);
      check(result.label === "Card", `${tag}: group name ${result.label}`);
      check(JSON.stringify(result.childOrder) === JSON.stringify(["field-0", "field-1", "field-2"]), `${tag}: DOM order ${JSON.stringify(result.childOrder)}`);
    }

    // Move a field in one task between equal and different row positions.
    {
      const tag = `${engine} element move in one task`;
      await build("element", "ltr", [1, 2]);
      await page.evaluate(() => {
        const w = window as unknown as { _group: HTMLElement };
        const host = w._group;
        host.appendChild(host.children[0]!); // card moves from a 1-field row to the 2-field row
      });
      await settle(page);
      // DOM order is now B, C, A with rows 1,2: B / C A.
      const movedLayout = await measure("element");
      checkLayout(`${tag} 1+2`, { ...movedLayout, fields: movedLayout.fields }, [1, 2], "ltr", CLEAN_1_2_LTR);
      // Check labels follow the order: field 0 should be B (width W), fields 1,2 C/A (half width).
      const labelOrder = await page.evaluate(() => Array.from((window as unknown as { _group: HTMLElement })._group.children).map((c) => c.getAttribute("label")));
      check(JSON.stringify(labelOrder) === JSON.stringify(["Field 2", "Field 3", "Field 1"]), `${tag}: order ${JSON.stringify(labelOrder)}`);
      const style = await page.evaluate(() => (window as unknown as { _group: HTMLElement })._group.shadowRoot!.querySelector("style[data-mtrl-rows]")!.textContent!);
      check(style.includes("slot::slotted(:nth-child(3 of m-text-field:"), `${tag}: style did not update to three fields`);
      const untouched = await page.evaluate(() => Array.from((window as unknown as { _els: HTMLElement[] })._els).every((el) => !el.hasAttribute("slot") && !el.hasAttribute("style")));
      check(untouched, `${tag}: move wrote fields`);

      await build("element", "ltr", [2, 2]);
      await page.evaluate(() => {
        const w = window as unknown as { _group: HTMLElement };
        const host = w._group;
        host.appendChild(host.children[0]!); // A moves from row 0 col 0 to row 1 col 1 (same row count)
      });
      await settle(page);
      checkLayout(`${tag} 2+2`, await measure("element"), [2, 2], "ltr", CLEAN_2_2_LTR);
      const labelOrder2 = await page.evaluate(() => Array.from((window as unknown as { _group: HTMLElement })._group.children).map((c) => c.getAttribute("label")));
      check(JSON.stringify(labelOrder2) === JSON.stringify(["Field 2", "Field 3", "Field 4", "Field 1"]), `${tag} 2+2: order ${JSON.stringify(labelOrder2)}`);
    }

    // Named children keep billing / row-0, mismatch falls back and recovers.
    {
      const tag = `${engine} element named and mismatch`;
      await page.evaluate(() => {
        const stage = document.getElementById("stage")!;
        stage.innerHTML = "";
        stage.dir = "ltr";
        const group = document.createElement("m-text-field-group");
        group.setAttribute("rows", "1,2");
        group.setAttribute("aria-label", "Card");
        const named = (label: string, slot: string) => {
          const el = document.createElement("m-text-field");
          el.setAttribute("label", label);
          el.setAttribute("slot", slot);
          return el;
        };
        const billing = named("Billing", "billing");
        const row0 = named("Authored row", "row-0");
        const fields = ["A", "B", "C"].map((label) => {
          const el = document.createElement("m-text-field");
          el.setAttribute("label", label);
          el.setAttribute("name", label.toLowerCase());
          group.append(el);
          return el;
        });
        group.prepend(billing, row0);
        stage.appendChild(group);
        Object.assign(window, { _group: group, _els: fields, _named: [billing, row0] });
      });
      await settle(page);
      const initial = await measure("element");
      checkLayout(`${tag} active`, initial, [1, 2], "ltr", CLEAN_1_2_LTR);
      const namedAttrs = await page.evaluate(() => {
        const w = window as unknown as { _group: HTMLElement; _named: HTMLElement[] };
        return {
          attrs: w._named.map((el) => ({ slot: el.getAttribute("slot"), style: el.getAttribute("style") })),
          rawSlots: Array.from(w._group.children).map((c) => c.getAttribute("slot")),
        };
      });
      check(namedAttrs.attrs[0]!.slot === "billing" && namedAttrs.attrs[1]!.slot === "row-0", `${tag}: named slots changed ${JSON.stringify(namedAttrs.attrs)}`);
      check(namedAttrs.attrs.every((a) => a.style === null), `${tag}: named style written ${JSON.stringify(namedAttrs.attrs)}`);
      // Remove a participating field: row sum mismatches, ordinary axis returns.
      await page.evaluate(() => {
        const w = window as unknown as { _group: HTMLElement; _els: HTMLElement[] };
        w._els[2]!.remove();
      });
      await settle(page);
      const fallback = await page.evaluate(() => {
        const w = window as unknown as { _group: HTMLElement; _named: HTMLElement[]; _els: HTMLElement[] };
        const host = w._group;
        const root = host.shadowRoot!;
        const fields = w._els.slice(0, 2);
        return {
          hasRowsStyle: root.querySelector("style[data-mtrl-rows]") !== null,
          groupDisplay: getComputedStyle(root.querySelector('[role="group"]')!).display,
          slotDisplay: getComputedStyle(root.querySelector("slot")!).display,
          named: w._named.map((el) => el.getAttribute("slot")),
          styles: fields.map((el) => el.getAttribute("style")),
          boxes: fields.map((el) => {
            const rootEl = el.shadowRoot!.querySelector(".mtrl-text-field")!;
            const r = rootEl.getBoundingClientRect();
            return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width };
          }),
          container: root.querySelector(".mtrl-text-field-group")!.getBoundingClientRect().toJSON(),
        };
      });
      check(!fallback.hasRowsStyle, `${tag}: rows style survived mismatch`);
      check(fallback.groupDisplay === "flex", `${tag}: fallback display ${fallback.groupDisplay}`);
      check(fallback.slotDisplay !== "none", `${tag}: slot hidden on fallback`);
      check(fallback.named[0] === "billing" && fallback.named[1] === "row-0", `${tag}: named slots lost on fallback ${JSON.stringify(fallback.named)}`);
      check(near(fallback.boxes[0]!.width, fallback.container.width, 0.7) && near(fallback.boxes[1]!.width, fallback.container.width, 0.7),
        `${tag}: fallback fields not full width`);
      check(near(fallback.boxes[1]!.top - fallback.boxes[0]!.bottom, 2, 0.7), `${tag}: fallback row gap`);
      // Recovery: re-append the field in one task.
      await page.evaluate(() => {
        const w = window as unknown as { _group: HTMLElement; _els: HTMLElement[] };
        w._group.appendChild(w._els[2]!);
      });
      await settle(page);
      checkLayout(`${tag} recovered`, await measure("element"), [1, 2], "ltr", CLEAN_1_2_LTR);
      const recovered = await page.evaluate(() => {
        const w = window as unknown as { _group: HTMLElement; _named: HTMLElement[]; _els: HTMLElement[] };
        return {
          hasRowsStyle: w._group.shadowRoot!.querySelector("style[data-mtrl-rows]") !== null,
          named: w._named.map((el) => el.getAttribute("slot")),
          styles: w._els.slice(0, 3).map((el) => el.getAttribute("style")),
        };
      });
      check(recovered.hasRowsStyle, `${tag}: recovery missing rows style`);
      check(recovered.named[0] === "billing" && recovered.named[1] === "row-0", `${tag}: named slots lost on recovery`);
      check(recovered.styles.every((s) => s === null), `${tag}: recovery left inline styles ${JSON.stringify(recovered.styles)}`);
      // Move a named child out: its slot stays authored.
      const movedNamed = await page.evaluate(() => {
        const w = window as unknown as { _named: HTMLElement[] };
        const outside = document.createElement("div");
        document.body.appendChild(outside);
        outside.appendChild(w._named[1]!);
        return w._named[1]!.getAttribute("slot");
      });
      await settle(page);
      check(movedNamed === "row-0", `${tag}: moving named field changed slot ${movedNamed}`);

      // A no-rows group with one named and one default child.
      await page.evaluate(() => {
        const stage = document.getElementById("stage")!;
        stage.innerHTML = "";
        const group = document.createElement("m-text-field-group");
        const named = document.createElement("m-text-field");
        named.setAttribute("label", "Billing");
        named.setAttribute("slot", "billing");
        const a = document.createElement("m-text-field");
        a.setAttribute("label", "A");
        const b = document.createElement("m-text-field");
        b.setAttribute("label", "B");
        group.append(named, a, b);
        stage.appendChild(group);
        Object.assign(window, { _group: group, _els: [a, b], _named: [named] });
      });
      await settle(page);
      const plain = await page.evaluate(() => {
        const w = window as unknown as { _group: HTMLElement; _els: HTMLElement[]; _named: HTMLElement[] };
        const root = w._group.shadowRoot!;
        return {
          hasRowsStyle: root.querySelector("style[data-mtrl-rows]") !== null,
          namedSlot: w._named[0]!.getAttribute("slot"),
          namedStyle: w._named[0]!.getAttribute("style"),
          aEs: w._els[0]!.style.getPropertyValue("--mtrl-text-field-corner-es"),
          bSs: w._els[1]!.style.getPropertyValue("--mtrl-text-field-corner-ss"),
        };
      });
      check(!plain.hasRowsStyle, `${tag}: no-rows group emitted rows style`);
      check(plain.namedSlot === "billing" && plain.namedStyle === null, `${tag}: no-rows named child ${JSON.stringify(plain)}`);
      check(plain.aEs.includes("extra-small") && plain.bSs.includes("extra-small"), `${tag}: no-rows default corners ${plain.aEs} / ${plain.bSs}`);
    }

    // Hidden fields, type=hidden, native hidden inputs, comments; re-entry.
    {
      const tag = `${engine} element hidden/type/comment`;
      await page.evaluate(() => {
        const stage = document.getElementById("stage")!;
        stage.innerHTML = "";
        stage.dir = "ltr";
        const group = document.createElement("m-text-field-group");
        group.setAttribute("rows", "1,2");
        const fields = ["A", "B", "C"].map((label) => {
          const el = document.createElement("m-text-field");
          el.setAttribute("label", label);
          group.append(el);
          return el;
        });
        const hiddenField = document.createElement("m-text-field");
        hiddenField.setAttribute("label", "Hidden");
        hiddenField.setAttribute("hidden", "");
        const typeHidden = document.createElement("m-text-field");
        typeHidden.setAttribute("label", "Type hidden");
        typeHidden.setAttribute("type", "hidden");
        const native = document.createElement("input");
        native.setAttribute("type", "hidden");
        native.setAttribute("name", "token");
        group.append(document.createTextNode(" \n "), document.createComment("note"), hiddenField, native, typeHidden, document.createTextNode("\t"));
        stage.appendChild(group);
        Object.assign(window, { _group: group, _els: fields, _hiddenField: hiddenField, _typeHidden: typeHidden, _native: native });
      });
      await settle(page);
      checkLayout(`${tag} active`, await measure("element"), [1, 2], "ltr", CLEAN_1_2_LTR);
      const hiddenState = await page.evaluate(() => {
        const w = window as unknown as { _group: HTMLElement; _hiddenField: HTMLElement; _typeHidden: HTMLElement; _native: HTMLElement; _els: HTMLElement[] };
        const root = w._group.shadowRoot!;
        const css = root.querySelector("style[data-mtrl-rows]")!.textContent!;
        return {
          css,
          hiddenDisplay: getComputedStyle(w._hiddenField).display,
          typeDisplay: getComputedStyle(w._typeHidden).display,
          hiddenStyle: w._hiddenField.getAttribute("style"),
          typeStyle: w._typeHidden.getAttribute("style"),
          hiddenSlot: w._hiddenField.getAttribute("slot"),
          typeSlot: w._typeHidden.getAttribute("slot"),
          hiddenBox: w._hiddenField.getBoundingClientRect().toJSON(),
          typeBox: w._typeHidden.getBoundingClientRect().toJSON(),
          nativeBox: w._native.getBoundingClientRect().toJSON(),
          fieldsUntouched: w._els.every((el) => !el.hasAttribute("style") && !el.hasAttribute("slot")),
        };
      });
      check(hiddenState.css.includes("m-text-field:is([hidden],[type=\"hidden\" i])"), `${tag}: suppression selector missing`);
      check(hiddenState.hiddenDisplay === "none" && hiddenState.typeDisplay === "none", `${tag}: excluded fields displayed ${hiddenState.hiddenDisplay}/${hiddenState.typeDisplay}`);
      check(hiddenState.hiddenStyle === null && hiddenState.typeStyle === null && hiddenState.hiddenSlot === null && hiddenState.typeSlot === null, `${tag}: excluded fields mutated`);
      check(hiddenState.hiddenBox.width === 0 && hiddenState.typeBox.width === 0 && hiddenState.nativeBox.width === 0, `${tag}: hidden boxes not suppressed`);
      check(hiddenState.fieldsUntouched, `${tag}: participating fields mutated`);
      // Unhide in one task: row sum mismatches, ordinary axis returns; hide again recovers.
      await page.evaluate(() => (window as unknown as { _hiddenField: HTMLElement })._hiddenField.removeAttribute("hidden"));
      await settle(page);
      const unhidden = await page.evaluate(() => {
        const w = window as unknown as { _group: HTMLElement; _hiddenField: HTMLElement };
        return {
          hasRowsStyle: w._group.shadowRoot!.querySelector("style[data-mtrl-rows]") !== null,
          display: getComputedStyle(w._hiddenField).display,
          width: w._hiddenField.getBoundingClientRect().width,
        };
      });
      check(!unhidden.hasRowsStyle && unhidden.width > 100, `${tag}: unhide did not fall back (${JSON.stringify(unhidden)})`);
      await page.evaluate(() => (window as unknown as { _hiddenField: HTMLElement })._hiddenField.setAttribute("hidden", ""));
      await settle(page);
      checkLayout(`${tag} re-hidden`, await measure("element"), [1, 2], "ltr", CLEAN_1_2_LTR);
      // type=hidden -> text also mismatches, then recovers.
      await page.evaluate(() => (window as unknown as { _typeHidden: HTMLElement })._typeHidden.setAttribute("type", "text"));
      await settle(page);
      const typed = await page.evaluate(() => (window as unknown as { _group: HTMLElement })._group.shadowRoot!.querySelector("style[data-mtrl-rows]") !== null);
      check(!typed, `${tag}: type change did not fall back`);
      await page.evaluate(() => (window as unknown as { _typeHidden: HTMLElement })._typeHidden.setAttribute("type", "hidden"));
      await settle(page);
      checkLayout(`${tag} re-typed`, await measure("element"), [1, 2], "ltr", CLEAN_1_2_LTR);
    }

    // Foreign content, forwarded slot, nonblank text fall back to the axis.
    {
      const tag = `${engine} element ordinary fallback`;
      for (const [name] of [
        ["foreign", () => { const d = document.createElement("div"); d.className = "foreign"; return d; }],
        ["forwarded slot", () => document.createElement("slot")],
        ["nonblank text", () => document.createTextNode("Label")],
      ] as const) {
        await page.evaluate(({ childKind }) => {
          const stage = document.getElementById("stage")!;
          stage.innerHTML = "";
          stage.dir = "ltr";
          const group = document.createElement("m-text-field-group");
          group.setAttribute("rows", "1,1");
          const a = document.createElement("m-text-field"); a.setAttribute("label", "A");
          const b = document.createElement("m-text-field"); b.setAttribute("label", "B");
          const node = childKind === "foreign"
            ? Object.assign(document.createElement("div"), { className: "foreign" })
            : childKind === "forwarded slot" ? document.createElement("slot") : document.createTextNode("Label");
          group.append(a, node, b);
          stage.appendChild(group);
          Object.assign(window, { _group: group, _els: [a, b] });
        }, { childKind: name });
        await settle(page);
        const state = await page.evaluate(() => {
          const w = window as unknown as { _group: HTMLElement; _els: HTMLElement[] };
          const root = w._group.shadowRoot!;
          return {
            hasRowsStyle: root.querySelector("style[data-mtrl-rows]") !== null,
            display: getComputedStyle(root.querySelector('[role="group"]')!).display,
            boxes: w._els.map((el) => {
              const r = el.shadowRoot!.querySelector(".mtrl-text-field")!.getBoundingClientRect();
              return { width: r.width, left: r.left, top: r.top, bottom: r.bottom };
            }),
            containerWidth: root.querySelector(".mtrl-text-field-group")!.getBoundingClientRect().width,
            styles: w._els.map((el) => el.getAttribute("style")),
          };
        });
        check(!state.hasRowsStyle, `${tag} ${name}: rows style present`);
        check(state.display === "flex", `${tag} ${name}: display ${state.display}`);
        check(state.boxes.every((b) => near(b.width, state.containerWidth, 0.7)), `${tag} ${name}: fields not full width`);
        check(state.boxes[1]!.top >= state.boxes[0]!.bottom + 1, `${tag} ${name}: stacked gap`);
        check(state.styles.every((s) => s !== null), `${tag} ${name}: ordinary corners missing`);
      }
    }

    // Clearing rows releases owned overrides and keeps a caller's authored one.
    {
      const tag = `${engine} element clearing rows/owned overrides`;
      await page.evaluate(() => {
        const stage = document.getElementById("stage")!;
        stage.innerHTML = "";
        stage.dir = "ltr";
        const group = document.createElement("m-text-field-group");
        group.setAttribute("rows", "1,1");
        const a = document.createElement("m-text-field"); a.setAttribute("label", "A");
        const b = document.createElement("m-text-field"); b.setAttribute("label", "B");
        a.style.setProperty("--mtrl-text-field-corner-ss", "7px");
        b.style.setProperty("--mtrl-text-field-corner-ss", "9px");
        group.append(a, b);
        stage.appendChild(group);
        Object.assign(window, { _group: group, _els: [a, b] });
      });
      await settle(page);
      checkLayout(`${tag} active`, await measure("element"), [1, 1], "ltr", [[7, 16, 4, 4], [9, 4, 16, 16]]);
      const inRows = await page.evaluate(() => {
        const w = window as unknown as { _els: HTMLElement[] };
        return { a: w._els[0]!.style.getPropertyValue("--mtrl-text-field-corner-ss"), b: w._els[1]!.style.getPropertyValue("--mtrl-text-field-corner-ss") };
      });
      check(inRows.a === "7px" && inRows.b === "9px", `${tag}: authored props changed in rows ${JSON.stringify(inRows)}`);
      // Clear rows: ordinary vertical corners override b (owned) but a's start-start stays authored.
      await page.evaluate(() => (window as unknown as { _group: HTMLElement })._group.removeAttribute("rows"));
      await settle(page);
      const cleared = await page.evaluate(() => {
        const w = window as unknown as { _group: HTMLElement; _els: HTMLElement[] };
        return {
          hasRowsStyle: w._group.shadowRoot!.querySelector("style[data-mtrl-rows]") !== null,
          a: w._els[0]!.style.getPropertyValue("--mtrl-text-field-corner-ss"),
          b: w._els[1]!.style.getPropertyValue("--mtrl-text-field-corner-ss"),
          aEs: w._els[0]!.style.getPropertyValue("--mtrl-text-field-corner-es"),
          bEs: w._els[1]!.style.getPropertyValue("--mtrl-text-field-corner-es"),
          display: getComputedStyle(w._group.shadowRoot!.querySelector('[role="group"]')!).display,
        };
      });
      check(!cleared.hasRowsStyle, `${tag}: rows style after clearing`);
      check(cleared.display === "flex", `${tag}: display after clearing ${cleared.display}`);
      check(cleared.a === "7px", `${tag}: authored a changed ${cleared.a}`);
      check(cleared.b.includes("extra-small"), `${tag}: b ordinary corner not applied ${cleared.b}`);
      check(cleared.aEs.includes("extra-small"), `${tag}: a ordinary end corner missing`);
      // Rows again: b's owned override is released, restoring the authored 9px.
      await page.evaluate(() => (window as unknown as { _group: HTMLElement })._group.setAttribute("rows", "1,1"));
      await settle(page);
      const restored = await page.evaluate(() => {
        const w = window as unknown as { _els: HTMLElement[] };
        return { a: w._els[0]!.style.getPropertyValue("--mtrl-text-field-corner-ss"), b: w._els[1]!.style.getPropertyValue("--mtrl-text-field-corner-ss"), bEs: w._els[1]!.style.getPropertyValue("--mtrl-text-field-corner-es") };
      });
      check(restored.a === "7px" && restored.b === "9px", `${tag}: authored props not restored ${JSON.stringify(restored)}`);
      check(restored.bEs === "", `${tag}: owned b corner still inline ${restored.bEs}`);
    }

    // Custom tag prefix uses the escaped slotted filter and lays out the same.
    {
      const tag = `${engine} element custom prefix`;
      await build("element", "ltr", [1, 2], { prefix: "x-tf" });
      checkLayout(`${tag} 1+2`, await measure("element"), [1, 2], "ltr", CLEAN_1_2_LTR);
      const custom = await page.evaluate(() => {
        const w = window as unknown as { _group: HTMLElement; _els: HTMLElement[] };
        const css = w._group.shadowRoot!.querySelector("style[data-mtrl-rows]")?.textContent ?? "";
        return {
          css,
          untouched: w._els.every((el) => !el.hasAttribute("style") && !el.hasAttribute("slot")),
        };
      });
      check(custom.css.includes("x-tf-text-field:is(:not([slot]),[slot=\"\"]):not([hidden],[type=\"hidden\" i])"), `${tag}: x-tf filter missing`);
      check(custom.untouched, `${tag}: fields written`);
    }

    // Blocked styles leave the ordinary axis intact.
    {
      const tag = `${engine} element blocked rows style`;
      await build("element", "ltr", [1, 2]);
      await page.evaluate(() => {
        const root = (window as unknown as { _group: HTMLElement })._group.shadowRoot!;
        root.querySelector("style[data-mtrl-rows]")!.remove();
      });
      await settle(page);
      const blocked = await page.evaluate(() => {
        const w = window as unknown as { _group: HTMLElement; _els: HTMLElement[] };
        const root = w._group.shadowRoot!;
        return {
          display: getComputedStyle(root.querySelector('[role="group"]')!).display,
          slotDisplay: getComputedStyle(root.querySelector("slot")!).display,
          boxes: w._els.map((el) => {
            const r = el.shadowRoot!.querySelector(".mtrl-text-field")!.getBoundingClientRect();
            return { width: r.width, left: r.left, top: r.top, bottom: r.bottom };
          }),
          containerWidth: root.querySelector(".mtrl-text-field-group")!.getBoundingClientRect().width,
        };
      });
      check(blocked.display === "flex", `${tag}: blocked axis display ${blocked.display}`);
      check(blocked.slotDisplay !== "none", `${tag}: slot hidden without style`);
      check(blocked.boxes.every((b) => near(b.width, blocked.containerWidth, 0.7)), `${tag}: blocked fields not full width`);
      check(near(blocked.boxes[1]!.top - blocked.boxes[0]!.bottom, 2, 0.7), `${tag}: blocked vertical gap`);
    }
  } finally {
    await page.close();
    if (ownsContext) await context.close();
  }
};


// ---------------------------------------------------------------------------
// SSR before upgrade and after hydration: direct renderElement plus the React,
// Vue, Solid and Svelte adapters. The server markup is built in this process;
// client bundles hydrate the same tree in the browser.
// ---------------------------------------------------------------------------
const labels = ["Credit card number", "MM / YY", "CVC"];
const groupProps = { rows: "1,2", "aria-label": "Card" };
const fieldsMarkup = labels.map((label) => `<m-text-field label="${label}"></m-text-field>`).join("");

const bundleEntry = async (
  name: string, source: string, target: "browser" | "bun" = "browser", plugins: Bun.BunPlugin[] = [], dir = tmp,
): Promise<string> => {
  const file = join(dir, `${name}.ts`);
  writeFileSync(file, source);
  const result = await Bun.build({
    entrypoints: [file],
    target,
    format: "esm",
    conditions: ["development"],
    plugins,
    define: {
      "process.env.NODE_ENV": '"development"',
      __VUE_OPTIONS_API__: "true",
      __VUE_PROD_DEVTOOLS__: "false",
      __VUE_PROD_HYDRATION_MISMATCH_DETAILS__: "true",
    },
  });
  assert(result.success, `${name}: ${result.logs.map(String).join("\n")}`);
  return result.outputs[0]!.text();
};

const { registerStyles } = await import("../src/elements/styles");
registerStyles(sheets);
const { textFieldElement } = await import("../src/elements/text-field");
const { textFieldGroupElement } = await import("../src/elements/text-field-group");
const { renderElement } = await import("../src/ssr");

const absSrc = (path: string): string => JSON.stringify(resolve(root, path));
const sheetsJson = JSON.stringify(sheets);

// Direct element upgrade: declarative shadow root before the script, rebuilt
// shadow root after define.
const directMarkup = renderElement("m-text-field-group", groupProps, fieldsMarkup, { nonce: "rows-nonce" });
hydratePages.set("direct", shell(`<div id="root">${directMarkup}</div>`));
hydratePages.set("direct-csp", shell(`<div id="root">${directMarkup}</div>`, "", "rows-nonce"));
const directClientCode = await bundleEntry("direct-client", `
import { registerStyles } from ${absSrc("src/elements/styles.ts")};
import { defineTextField } from ${absSrc("src/elements/text-field.ts")};
import { defineTextFieldGroup } from ${absSrc("src/elements/text-field-group.ts")};
registerStyles(${sheetsJson});
defineTextField();
defineTextFieldGroup();
window.__hydrateReady = true;
`);
hydrateClients.set("direct", directClientCode);
hydrateClients.set("direct-csp", directClientCode);

const cspRecoveries = ["remove-before", "remove-after", "add-rows"] as const;
for (const recovery of cspRecoveries) {
  const ordinary = recovery === "add-rows";
  const props = ordinary ? { "aria-label": "Card" } : groupProps;
  const fields = ordinary ? fieldsMarkup : `${fieldsMarkup}<m-text-field label="Extra"></m-text-field>`;
  const markup = renderElement("m-text-field-group", props, fields, { nonce: "rows-nonce" });
  const app = `csp-rows-${recovery}`;
  cspApps.add(app);
  hydratePages.set(app, shell(`<div id="root">${markup}</div>`, "", "rows-nonce"));
}

// React.
await import("../src/ssr/react");
const React = await import("react");
const { renderToString: renderReact } = await import("react-dom/server");
const { createComponent: createReact } = await import("../src/react/create");
const ReactField = createReact<TextFieldSpec, TextFieldElement>(textFieldElement.spec, textFieldElement.define, "TextField");
const ReactGroup = createReact(textFieldGroupElement.spec, textFieldGroupElement.define, "TextFieldGroup");
const reactMarkup = renderReact(React.createElement(ReactGroup, groupProps,
  ...labels.map((label) => React.createElement(ReactField, { key: label, label }))));
hydratePages.set("react", shell(`<div id="root">${reactMarkup}</div>`));
hydrateClients.set("react", await bundleEntry("react-client", `
import * as React from "react";
import { hydrateRoot } from "react-dom/client";
import { registerStyles } from ${absSrc("src/elements/styles.ts")};
import { createComponent } from ${absSrc("src/react/create.ts")};
import { textFieldElement } from ${absSrc("src/elements/text-field.ts")};
import { textFieldGroupElement } from ${absSrc("src/elements/text-field-group.ts")};
registerStyles(${sheetsJson});
const Field = createComponent(textFieldElement.spec, textFieldElement.define, "TextField");
const Group = createComponent(textFieldGroupElement.spec, textFieldGroupElement.define, "TextFieldGroup");
const labels = ${JSON.stringify(labels)};
hydrateRoot(document.getElementById("root"), React.createElement(Group, ${JSON.stringify(groupProps)},
  ...labels.map((label) => React.createElement(Field, { key: label, label }))));
window.__hydrateReady = true;
`));

// Vue.
await import("../src/ssr/vue");
const { createSSRApp, h } = await import("vue");
const { renderToString: renderVue } = await import("@vue/server-renderer");
const { createComponent: createVue } = await import("../src/vue/create");
const VueField = createVue(textFieldElement.spec, textFieldElement.define, "MTextField");
const VueGroup = createVue(textFieldGroupElement.spec, textFieldGroupElement.define, "MTextFieldGroup");
const vueMarkup = await renderVue(createSSRApp({
  render: () => h(VueGroup, groupProps, () => labels.map((label) => h(VueField, { key: label, label }))),
}));
hydratePages.set("vue", shell(`<div id="root">${vueMarkup}</div>`));
hydrateClients.set("vue", await bundleEntry("vue-client", `
import { createSSRApp, h } from "vue";
import { registerStyles } from ${absSrc("src/elements/styles.ts")};
import { createComponent } from ${absSrc("src/vue/create.ts")};
import { textFieldElement } from ${absSrc("src/elements/text-field.ts")};
import { textFieldGroupElement } from ${absSrc("src/elements/text-field-group.ts")};
registerStyles(${sheetsJson});
const Field = createComponent(textFieldElement.spec, textFieldElement.define, "MTextField");
const Group = createComponent(textFieldGroupElement.spec, textFieldGroupElement.define, "MTextFieldGroup");
const labels = ${JSON.stringify(labels)};
createSSRApp({ render: () => h(Group, ${JSON.stringify(groupProps)}, () => labels.map((label) => h(Field, { key: label, label }))) }).mount("#root");
window.__hydrateReady = true;
`));

// Solid.
await import("../src/ssr/solid");
const { renderToString: renderSolid, generateHydrationScript } = await import("solid-js/web");
const { createComponent: createSolidComponent } = await import("solid-js");
const { createComponent: createSolid } = await import("../src/solid/create");
const SolidField = createSolid(textFieldElement.spec, textFieldElement.define, "TextField");
const SolidGroup = createSolid(textFieldGroupElement.spec, textFieldGroupElement.define, "TextFieldGroup");
const solidMarkup = renderSolid(() => createSolidComponent(SolidGroup, {
  ...groupProps,
  children: labels.map((label) => createSolidComponent(SolidField, { label })),
}));
hydratePages.set("solid", shell(`<div id="root">${solidMarkup}</div>`, generateHydrationScript()));
hydrateClients.set("solid", await bundleEntry("solid-client", `
import { hydrate } from "solid-js/web";
import { createComponent as createSolidComponent } from "solid-js";
import { registerStyles } from ${absSrc("src/elements/styles.ts")};
import { createComponent } from ${absSrc("src/solid/create.ts")};
import { textFieldElement } from ${absSrc("src/elements/text-field.ts")};
import { textFieldGroupElement } from ${absSrc("src/elements/text-field-group.ts")};
registerStyles(${sheetsJson});
const Field = createComponent(textFieldElement.spec, textFieldElement.define, "TextField");
const Group = createComponent(textFieldGroupElement.spec, textFieldGroupElement.define, "TextFieldGroup");
const labels = ${JSON.stringify(labels)};
hydrate(() => createSolidComponent(Group, {
  ...${JSON.stringify(groupProps)},
  children: labels.map((label) => createSolidComponent(Field, { label })),
}), document.getElementById("root"));
window.__hydrateReady = true;
`));

// Svelte: source-generated components using the Svelte runtime adapter,
// compiled for server and client by Svelte's compiler.
await import("../src/ssr/svelte");
const svelteDir = join(tmp, "svelte");
mkdirSync(svelteDir, { recursive: true });
writeFileSync(join(svelteDir, "Group.svelte"), `<script>
  import { adapter, shadowMarkup } from ${absSrc("src/svelte/runtime.ts")};
  import { textFieldGroupElement, defineTextFieldGroup } from ${absSrc("src/elements/text-field-group.ts")};
  const runtime = adapter(textFieldGroupElement.spec, defineTextFieldGroup);
  const action = runtime.action;
  let { children, ...props } = $props();
  const shadow = $derived(shadowMarkup(runtime, props, children, {}));
  const attributes = $derived(runtime.attributes(props, {}, shadow));
</script>
<svelte:element this={runtime.tag} {...attributes} use:action={{ props, live: {}, set: {} }}>{#if shadow}{@html shadow}{/if}{@render children?.()}</svelte:element>
`);
writeFileSync(join(svelteDir, "Field.svelte"), `<script>
  import { adapter, shadowMarkup } from ${absSrc("src/svelte/runtime.ts")};
  import { textFieldElement, defineTextField } from ${absSrc("src/elements/text-field.ts")};
  const runtime = adapter(textFieldElement.spec, defineTextField);
  const action = runtime.action;
  let { children, ...props } = $props();
  const shadow = $derived(shadowMarkup(runtime, props, children, {}));
  const attributes = $derived(runtime.attributes(props, {}, shadow));
</script>
<svelte:element this={runtime.tag} {...attributes} use:action={{ props, live: {}, set: {} }}>{#if shadow}{@html shadow}{/if}{@render children?.()}</svelte:element>
`);
writeFileSync(join(svelteDir, "App.svelte"), `<script>
  import Group from "./Group.svelte";
  import Field from "./Field.svelte";
  const labels = ${JSON.stringify(labels)};
</script>
<Group rows="1,2" aria-label="Card">
  {#each labels as label (label)}
    <Field {label} />
  {/each}
</Group>
`);
const { compile: compileSvelte } = await import("svelte/compiler");
const sveltePlugin = (generate: "server" | "client"): Bun.BunPlugin => ({
  name: "svelte-group-rows",
  setup(build) {
    build.onLoad({ filter: /\.svelte$/ }, async ({ path }) => {
      const compiled = compileSvelte(readFileSync(path, "utf8"), { filename: path, generate, dev: true });
      const warnings = compiled.warnings as Array<{ message: string }>;
      assert(warnings.length === 0, `${path} (${generate}): ${warnings.map((w) => w.message).join("; ")}`);
      return { contents: compiled.js.code, loader: "js" };
    });
  },
});
const svelteServerEntry = join(svelteDir, "server.ts");
writeFileSync(svelteServerEntry, `
import { render } from "svelte/server";
import App from "./App.svelte";
export const renderApp = (): string => render(App).body;
`);
const svelteServerCode = await bundleEntry("svelte-server-entry", readFileSync(svelteServerEntry, "utf8"), "bun", [sveltePlugin("server")], svelteDir);
const svelteServerPath = join(tmp, "svelte-server-bundle.js");
writeFileSync(svelteServerPath, svelteServerCode);
const { renderApp } = await import(svelteServerPath);
const svelteMarkup = renderApp();
hydratePages.set("svelte", shell(`<div id="root">${svelteMarkup}</div>`));
const svelteClientEntry = join(svelteDir, "client.ts");
writeFileSync(svelteClientEntry, `
import { registerStyles } from ${absSrc("src/elements/styles.ts")};
import { hydrate } from "svelte";
import App from "./App.svelte";
registerStyles(${sheetsJson});
hydrate(App, { target: document.getElementById("root") });
window.__hydrateReady = true;
`);
hydrateClients.set("svelte", await bundleEntry("svelte-client-entry", readFileSync(svelteClientEntry, "utf8"), "browser", [sveltePlugin("client")], svelteDir));

interface HydratedMeasure {
  container: { left: number; right: number; top: number; bottom: number; width: number };
  fields: FieldMeasure[];
  stylePresent: boolean;
  styleNonce: string | null;
  slots: number;
  slotName: string | null;
  slotDisplay: string;
  wrappers: number;
  hostRows: string | null;
  hostLabel: string | null;
  authored: Array<{ slot: string | null; style: string | null; hasInlineStyle: boolean; className: string; label: string | null }>;
}

const measureHydrated = async (page: Page): Promise<HydratedMeasure> =>
  page.evaluate(() => {
    const host = document.getElementById("root")!.querySelector<HTMLElement>("m-text-field-group")!;
    const root = host.shadowRoot!;
    const container = root.querySelector<HTMLElement>(".mtrl-text-field-group")!;
    const containerRect = container.getBoundingClientRect();
    const style = root.querySelector<HTMLStyleElement>("style[data-mtrl-rows]");
    const fields = Array.from(host.children).filter((el) => el.localName === "m-text-field") as HTMLElement[];
    const slot = root.querySelector("slot");
    return {
      container: { left: containerRect.left, right: containerRect.right, top: containerRect.top, bottom: containerRect.bottom, width: containerRect.width },
      fields: fields.map((field) => {
        const rootEl = field.shadowRoot?.querySelector<HTMLElement>(".mtrl-text-field");
        if (!rootEl) return { corners: { tl: 0, tr: 0, br: 0, bl: 0 }, left: 0, right: 0, top: 0, bottom: 0, width: 0, height: 0 };
        const painted = (rootEl.querySelector(".mtrl-text-field__input") ?? rootEl) as HTMLElement;
        const cs = getComputedStyle(painted);
        const box = (rootEl.querySelector(".mtrl-text-field__field") ?? rootEl) as HTMLElement;
        const rect = box.getBoundingClientRect();
        return {
          corners: {
            tl: parseFloat(cs.borderTopLeftRadius),
            tr: parseFloat(cs.borderTopRightRadius),
            br: parseFloat(cs.borderBottomRightRadius),
            bl: parseFloat(cs.borderBottomLeftRadius),
          },
          left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom, width: rect.width, height: rect.height,
        };
      }),
      stylePresent: style !== null,
      styleNonce: style?.nonce ?? null,
      slots: root.querySelectorAll("slot").length,
      slotName: slot?.getAttribute("name") ?? null,
      slotDisplay: slot ? getComputedStyle(slot).display : "",
      wrappers: root.querySelectorAll(".mtrl-text-field-group__row").length,
      hostRows: host.getAttribute("rows"),
      hostLabel: root.querySelector('[role="group"]')?.getAttribute("aria-label") ?? null,
      authored: fields.map((field) => ({
        slot: field.getAttribute("slot"),
        style: field.getAttribute("style"),
        hasInlineStyle: field.style.length > 0,
        className: field.className,
        label: field.getAttribute("label"),
      })),
    };
  });

const checkHydrated = (label: string, m: HydratedMeasure, rows: readonly number[], dir: "ltr" | "rtl", allowBlockedServerStyle = false): void => {
  check(m.fields.length === rows.reduce((a, b) => a + b, 0), `${label}: measured ${m.fields.length} fields with shadow roots`);
  if (m.fields.length !== rows.reduce((a, b) => a + b, 0)) return;
  const expected = expectedGeometry(m.container, [...rows], dir);
  let rowTop = m.container.top;
  let index = 0;
  for (const count of rows) {
    let rowBottom = rowTop;
    for (let j = 0; j < count; j++, index++) {
      const field = m.fields[index]!;
      const box = expected.boxes[index]!;
      check(near(field.width, box.width, 0.7), `${label} field ${index}: width ${field.width.toFixed(2)} expected ${box.width.toFixed(2)}`);
      check(near(field.left, box.left, 0.7), `${label} field ${index}: left ${field.left.toFixed(2)} expected ${box.left.toFixed(2)}`);
      check(near(field.right, box.right, 0.7), `${label} field ${index}: right ${field.right.toFixed(2)} expected ${box.right.toFixed(2)}`);
      check(near(field.top, rowTop, 0.7), `${label} field ${index}: top ${field.top.toFixed(2)} expected ${rowTop.toFixed(2)}`);
      assertCorners(`${label} field ${index}`, field.corners, CLEAN_1_2_LTR[index]!);
      rowBottom = Math.max(rowBottom, field.bottom);
    }
    rowTop = rowBottom + 2;
  }
  check(near(m.fields[1]!.top - m.fields[0]!.bottom, 2, 0.7), `${label}: row gap 2px`);
  check(near(m.fields[2]!.left - m.fields[1]!.right, 2, 0.7), `${label}: inline gap 2px`);
  check(m.stylePresent, `${label}: rows style missing`);
  check(m.slots === 1 && m.slotName === null && m.slotDisplay === "contents", `${label}: slot state ${m.slots}/${m.slotName}/${m.slotDisplay}`);
  check(m.wrappers === 0, `${label}: row wrapper present`);
  check(m.hostRows === "1,2" && m.hostLabel === "Card", `${label}: host rows/label ${m.hostRows}/${m.hostLabel}`);
  m.authored.forEach((field, i) => {
    const styleCleared = allowBlockedServerStyle ? !field.hasInlineStyle : field.style === null;
    check(field.slot === null && styleCleared, `${label} field ${i}: attributes written slot=${field.slot} style=${field.style}`);
    check(field.className === "", `${label} field ${i}: class written ${field.className}`);
    check(field.label === labels[i], `${label} field ${i}: label ${field.label}`);
  });
};

const hydrateApp = async (engine: string, context: BrowserContext, app: string): Promise<void> => {
  const page = await context.newPage();
  if (app === "direct-csp") {
    await page.addInitScript(() => {
      const state = { violations: [] as string[] };
      (window as unknown as { __cspViolations: string[] }).__cspViolations = state.violations;
      document.addEventListener("securitypolicyviolation", (event) => {
        state.violations.push(event.violatedDirective);
      });
    });
  }
  const errors: string[] = [];
  const warnings: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
    else if (message.type() === "warning") warnings.push(message.text());
  });
  try {
    await page.goto(`${server.url.href}hydrate/${app}`, { waitUntil: "load" });
    await page.evaluate(() => document.fonts.ready);
    await page.evaluate(() => new Promise<void>((done) => requestAnimationFrame(() => done())));
    const before = await measureHydrated(page);
    checkHydrated(`${engine} hydration ${app} before upgrade`, before, [1, 2], "ltr");
    if (app === "direct" || app === "direct-csp") check(before.styleNonce === "rows-nonce", `${engine} hydration ${app} before upgrade: nonce ${before.styleNonce}`);
    await page.evaluate(async (path) => { await import(path); }, `/hydrate/${app}.js`);
    await page.waitForFunction(() => (window as unknown as { __hydrateReady?: boolean }).__hydrateReady === true, undefined, { timeout: 15000 });
    await page.waitForFunction(() => {
      const host = document.querySelector("m-text-field-group");
      const fields = host ? Array.from(host.children).filter((child) => child.localName === "m-text-field") : [];
      return fields.length === 3 && fields.every((field) => Boolean(field.shadowRoot?.querySelector(".mtrl-text-field")));
    }, undefined, { timeout: 15000 });
    await settle(page);
    const after = await measureHydrated(page);
    checkHydrated(`${engine} hydration ${app} after hydration`, after, [1, 2], "ltr");
    if (app === "direct" || app === "direct-csp") check(after.styleNonce === "rows-nonce", `${engine} hydration ${app} after upgrade: nonce ${after.styleNonce}`);
    if (app === "direct-csp") {
      const violations = await page.evaluate(() => (window as unknown as { __cspViolations?: string[] }).__cspViolations ?? []);
      const styleViolations = violations.filter((directive) => directive.startsWith("style-src"));
      check(styleViolations.length === 0, `${engine} hydration direct-csp: CSP style violations ${JSON.stringify(styleViolations)}`);
    }
    for (const error of errors) failures.push(`${engine} hydration ${app}: page error ${error}`);
    for (const warning of warnings) {
      if (/hydrat|mismatch|error/i.test(warning)) failures.push(`${engine} hydration ${app}: warning ${warning}`);
    }
  } finally {
    await page.close();
  }
};

const checkCspRecovery = async (engine: string, context: BrowserContext, recovery: typeof cspRecoveries[number]): Promise<void> => {
  const page = await context.newPage();
  const label = `${engine} CSP rows ${recovery}`;
  try {
    await page.goto(`${server.url.href}hydrate/csp-rows-${recovery}`);
    const before = await measureHydrated(page);
    check(!before.stylePresent, `${label}: server should have no rows sheet`);
    await page.evaluate(async (mode) => {
      const group = document.querySelector("m-text-field-group")!;
      const violations: string[] = [];
      Object.assign(window, { __cspViolations: violations });
      document.addEventListener("securitypolicyviolation", event => violations.push(event.effectiveDirective));
      if (mode === "remove-before") group.lastElementChild!.remove();
      const entry = "/hydrate/direct-csp.js";
      await import(entry);
      if (mode === "remove-after") group.lastElementChild!.remove();
      if (mode === "add-rows") group.setAttribute("rows", "1,2");
    }, recovery);
    await settle(page);
    const after = await measureHydrated(page);
    // The policy can leave the server attribute in HTML while rejecting it in the CSSOM.
    checkHydrated(label, after, [1, 2], "ltr", recovery === "remove-before");
    check(after.styleNonce === "rows-nonce", `${label}: recovered rows nonce ${JSON.stringify(after.styleNonce)}`);
    const violations = await page.evaluate(() => (window as unknown as { __cspViolations: string[] }).__cspViolations);
    check(!violations.some(directive => directive === "style-src-elem" || directive === "style-src"),
      `${label}: CSP style violations ${JSON.stringify(violations)}`);
  } finally {
    await page.close();
  }
};

try {
  rmSync(tmp, { recursive: true, force: true });
} catch {
  // The checks do not need the scratch directory once the bundles are strings.
}

const requested = process.argv.find((arg) => arg.startsWith("--engine="))?.slice("--engine=".length);
if (process.argv.includes("--engine") || (requested !== undefined && !["chromium", "firefox", "webkit"].includes(requested))) {
  throw new Error("Use --engine=chromium, --engine=firefox or --engine=webkit");
}
const selectedEngines = (requested ? [requested] : ["chromium", "firefox", "webkit"]) as Array<"chromium" | "firefox" | "webkit">;

try {
  for (const engine of selectedEngines) {
    const browser = engine === "chromium"
      ? await launchChromium({ viewport: { width: 900, height: 900 } })
      : await ({ firefox, webkit } as const)[engine].launch({ headless: true });
    try {
      await runEngine(engine, browser);
      const context = engine === "chromium" && "browser" in browser && typeof (browser as BrowserContext).newPage === "function"
        ? browser as unknown as BrowserContext
        : await (browser as Browser).newContext({ viewport: { width: 900, height: 900 } });
      try {
        for (const app of ["direct", "direct-csp", "react", "vue", "solid", "svelte"]) {
          await hydrateApp(engine, context, app);
        }
        for (const recovery of cspRecoveries) await checkCspRecovery(engine, context, recovery);
      } finally {
        if (context !== browser) await context.close();
      }
    } finally {
      await browser.close();
    }
  }
} finally {
  server.stop(true);
}

if (failures.length > 0) {
  for (const failure of failures) console.error(`FAIL: ${failure}`);
  process.exit(1);
}
console.log("text-field-group-rows:check passed (chromium + firefox + webkit, factory + element, LTR + RTL, 1+2 and 2+3, visible boxes/gaps/radii, untouched fields, errors, hidden/named/foreign children, moves, mismatch recovery, clearing rows, custom prefix, nonce/blocked styles, and direct/React/Vue/Solid/Svelte SSR before upgrade and after hydration)");
