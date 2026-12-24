// Connected (grouped) text fields check (#1915).
//
// Sources (m3.material.io/components/text-fields, carbon 2026-12-17_12-20-16, read 2026-12-18):
// - Specs Figure 1 (block 26): outer corners 16dp, inner connected corners 4dp, gap 2dp.
// - Guidelines (blocks 33-34): while a field shows its error it is disconnected from
//   its neighbours, so the corners on both sides of the break return to 16dp, and
//   return to 4dp when the error clears.
//
// Verifies factory (createTextFieldGroup) and element (<m-text-field-group>) in
// Chromium and WebKit: horizontal and vertical layouts, filled and outlined
// variants, 2px gap, 16px/4px corners, error disconnect and reconnect (via both
// attribute and setError), RTL mirroring, a select between two fields, and group
// ARIA semantics.
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import * as sass from "sass";
import { settle } from "../scripts/browser-settle";
import { baseStyles, componentStyles } from "../scripts/style-manifest";
import { engines, test, type Browser, type BrowserContext, type Page } from "./fixtures";

engines("chromium", "webkit");

const root = resolve(import.meta.dir, "..");
const compile = (...entries: string[]): string => sass.compileString(
  entries.map((entry) => `@use "${entry}";`).join("\n"),
  { loadPaths: [resolve(root, "src/styles")], style: "compressed", logger: sass.Logger.silent },
).css;

const compileM = (...entries: string[]): string => sass.compileString(
  `@use "config" with ($prefix: "m");\n${entries.map((entry) => `@use "${entry}";`).join("\n")}`,
  { loadPaths: [resolve(root, "src/styles")], style: "compressed", logger: sass.Logger.silent },
).css;

let sheets: Record<"ripple" | "text-field" | "menu" | "select", string>;
let pageCss: string;
let sheetsM: Record<"ripple" | "text-field" | "menu" | "select", string>;
let pageCssM: string;
let elementsJs: string;
let componentJs = "";
let mJs = "";
let server: ReturnType<typeof Bun.serve>;

const pageHtmlFor = (mode: "default" | "m"): string => {
  const css = mode === "m" ? pageCssM : pageCss;
  const fieldClass = mode === "m" ? "m-text-field" : "mtrl-text-field";
  const body = mode === "m"
    ? `  const mod = await import("/m.js");
  mod.setPrefix("m");
  const tf = mod.tf;
  const elements = mod.elements;
  elements.registerStyles(${JSON.stringify(sheetsM)});
  if (typeof elements.defineTextField === "function") elements.defineTextField();
  if (typeof elements.defineTextFieldGroup === "function") elements.defineTextFieldGroup();
  elements.defineSelect();
  window.tfGroup = {
    createTextField: tf.createTextField,
    createSelect: tf.createSelect,
    createTextFieldGroup: tf.createTextFieldGroup,
    hasElement: typeof elements.defineTextFieldGroup === "function",
  };`
    : `  const tf = await import("/component.js");
  const elements = await import("/elements.js");
  elements.registerStyles(${JSON.stringify(sheets)});
  if (typeof elements.defineTextField === "function") elements.defineTextField();
  if (typeof elements.defineTextFieldGroup === "function") elements.defineTextFieldGroup();
  elements.defineSelect();
  window.tfGroup = {
    createTextField: tf.createTextField,
    createSelect: tf.createSelect,
    createTextFieldGroup: tf.createTextFieldGroup,
    hasElement: typeof elements.defineTextFieldGroup === "function",
  };`;
  return `<!doctype html><html data-theme="baseline"><head><meta charset="utf-8"><style>${css}
  body { margin: 0; padding: 24px; }
  #stage { width: 640px; }
</style></head><body><div id="stage"></div><script type="module">
${body}
  window._fieldClass = ${JSON.stringify(fieldClass)};
  window.ready = true;
</script></body></html>`;
};

test.beforeAll(async () => {
const baseCss = compile(...baseStyles);
sheets = {
  ripple: compile("utilities/ripple"),
  "text-field": compile(componentStyles["text-field"].source),
  menu: compile(componentStyles.menu.source),
  select: compile(componentStyles.select.source),
};
pageCss = `${baseCss}\n${sheets.ripple}\n${sheets["text-field"]}\n${sheets.menu}\n${sheets.select}`;
sheetsM = {
  ripple: compileM("utilities/ripple"),
  "text-field": compileM(componentStyles["text-field"].source),
  menu: compileM(componentStyles.menu.source),
  select: compileM(componentStyles.select.source),
};
pageCssM = `${compileM(...baseStyles)}\n${sheetsM.ripple}\n${sheetsM["text-field"]}\n${sheetsM.menu}\n${sheetsM.select}`;

const elementsBuilt = await Bun.build({
  entrypoints: [resolve(root, "src/elements/index.ts")],
  target: "browser",
  format: "esm",
});
assert(elementsBuilt.success, String(elementsBuilt.logs));
elementsJs = await elementsBuilt.outputs[0]!.text();

const tmp = mkdtempSync(join(tmpdir(), "text-field-group-check-"));
try {
  const componentEntry = join(tmp, "component.ts");
  writeFileSync(componentEntry, [
    `export * from ${JSON.stringify(resolve(root, "src/components/text-field/index.ts"))};`,
    `export { createSelect } from ${JSON.stringify(resolve(root, "src/components/select/index.ts"))};`,
  ].join("\n"));
  const componentBuilt = await Bun.build({ entrypoints: [componentEntry], target: "browser", format: "esm" });
  assert(componentBuilt.success, String(componentBuilt.logs));
  componentJs = await componentBuilt.outputs[0]!.text();

  const entry = join(tmp, "entry.ts");
  writeFileSync(entry, [
    `import * as tf from ${JSON.stringify(componentEntry)};`,
    `import * as elements from ${JSON.stringify(resolve(root, "src/elements/index.ts"))};`,
    `import { setPrefix } from ${JSON.stringify(resolve(root, "src/core/config.ts"))};`,
    `export { tf, elements, setPrefix };`,
  ].join("\n"));
  const mBuilt = await Bun.build({ entrypoints: [entry], target: "browser", format: "esm" });
  assert(mBuilt.success, String(mBuilt.logs));
  mJs = await mBuilt.outputs[0]!.text();
} finally {
  rmSync(tmp, { recursive: true, force: true });
}

server = Bun.serve({
  hostname: "127.0.0.1",
  port: 0,
  fetch(request) {
    const { pathname } = new URL(request.url);
    if (pathname === "/component.js") return new Response(componentJs, { headers: { "Content-Type": "text/javascript" } });
    if (pathname === "/elements.js") return new Response(elementsJs, { headers: { "Content-Type": "text/javascript" } });
    if (pathname === "/m.js") return new Response(mJs, { headers: { "Content-Type": "text/javascript" } });
    if (pathname === "/") return new Response(pageHtmlFor("default"), { headers: { "Content-Type": "text/html" } });
    if (pathname === "/m") return new Response(pageHtmlFor("m"), { headers: { "Content-Type": "text/html" } });
    return new Response(null, { status: 404 });
  },
});
});
test.afterAll(() => {
  server.stop(true);
});

interface Corners {
  tl: number;
  tr: number;
  br: number;
  bl: number;
}

interface FieldMeasure {
  corners: Corners;
  left: number;
  right: number;
  top: number;
  bottom: number;
}

interface ScenarioResult {
  role: string | null;
  ariaLabel: string | null;
  fields: FieldMeasure[];
}

const failures: string[] = [];
const check = (cond: boolean, msg: string): void => {
  if (!cond) failures.push(msg);
};

const assertCorners = (label: string, actual: Corners, expected: [number, number, number, number]): void => {
  const [tl, tr, br, bl] = expected;
  const ok =
    Math.abs(actual.tl - tl) <= 0.5 &&
    Math.abs(actual.tr - tr) <= 0.5 &&
    Math.abs(actual.br - br) <= 0.5 &&
    Math.abs(actual.bl - bl) <= 0.5;
  check(ok, `${label}: corners [${actual.tl},${actual.tr},${actual.br},${actual.bl}] expected [${tl},${tr},${br},${bl}]`);
};

const assertGap = (label: string, actual: number, expected: number): void => {
  check(Math.abs(actual - expected) <= 0.5, `${label}: gap ${actual.toFixed(2)}px expected ${expected}px`);
};

const runEngine = async (engine: "chromium" | "webkit", host: Browser | BrowserContext, mode: "default" | "m"): Promise<void> => {
  const ownsContext = "newContext" in host;
  const context: BrowserContext = ownsContext
    ? await host.newContext({ viewport: { width: 900, height: 800 } })
    : host;
  const page: Page = await context.newPage();
  try {
    await page.goto(mode === "m" ? `${server.url.href}m` : server.url.href, { waitUntil: "load" });
    await page.waitForFunction(() => (window as unknown as { ready?: boolean }).ready === true);

    const apiPresent = await page.evaluate(() => {
      const w = window as unknown as { tfGroup: { createTextFieldGroup?: unknown; hasElement: boolean } };
      return {
        factory: typeof w.tfGroup.createTextFieldGroup === "function",
        element: w.tfGroup.hasElement,
      };
    });
    check(apiPresent.factory, `${engine}: createTextFieldGroup is not exported`);
    check(apiPresent.element, `${engine}: defineTextFieldGroup is not exported`);
    if (!apiPresent.factory || !apiPresent.element) return;

    const readCorners = async (
      api: "factory" | "element",
      variant: "filled" | "outlined",
      orientation: "horizontal" | "vertical",
      dir: "ltr" | "rtl",
    ): Promise<{
      initial: ScenarioResult;
      midError: FieldMeasure[];
      midCleared: FieldMeasure[];
      firstError: FieldMeasure[];
      firstCleared: FieldMeasure[];
      methodError?: FieldMeasure[];
      methodCleared?: FieldMeasure[];
    }> => {
      await page.evaluate(({ api, variant, orientation, dir }) => {
        const stage = document.getElementById("stage")!;
        stage.innerHTML = "";
        stage.dir = dir;
        const w = window as unknown as {
          tfGroup: {
            createTextField: (cfg: Record<string, unknown>) => {
              element: HTMLElement;
              setError: (err: boolean, msg?: string) => void;
            };
            createTextFieldGroup: (cfg: Record<string, unknown>) => {
              element: HTMLElement;
            };
          };
          _fields?: Array<{ setError: (err: boolean, msg?: string) => void }>;
          _els?: Array<HTMLElement & { setError?: (err: boolean, msg?: string) => void }>;
          _group?: HTMLElement;
        };

        if (api === "factory") {
          const f0 = w.tfGroup.createTextField({ label: "First", variant });
          const f1 = w.tfGroup.createTextField({ label: "Second", variant });
          const f2 = w.tfGroup.createTextField({ label: "Third", variant });
          const group = w.tfGroup.createTextFieldGroup({
            orientation,
            fields: [f0, f1, f2],
            ariaLabel: "Connected fields",
          });
          stage.appendChild(group.element);
          w._fields = [f0, f1, f2];
          w._group = group.element;
        } else {
          const group = document.createElement("m-text-field-group");
          group.setAttribute("orientation", orientation);
          group.setAttribute("aria-label", "Connected fields");
          const els = ["First", "Second", "Third"].map((label) => {
            const el = document.createElement("m-text-field");
            el.setAttribute("label", label);
            el.setAttribute("variant", variant);
            group.appendChild(el);
            return el;
          });
          stage.appendChild(group);
          w._els = els;
          w._group = group;
        }
      }, { api, variant, orientation, dir });

      await settle(page);

      const measure = async (): Promise<ScenarioResult> =>
        page.evaluate(({ api, variant }) => {
          const w = window as unknown as { _group: HTMLElement; _els?: HTMLElement[] };
          const groupRoot = api === "element"
            ? (w._group.shadowRoot?.querySelector("[role='group']") as HTMLElement | null)
            : w._group;
          const fieldClass = (window as unknown as { _fieldClass?: string })._fieldClass ?? "mtrl-text-field";
          const fieldRoots: HTMLElement[] = api === "factory"
            ? Array.from(w._group.children) as HTMLElement[]
            : (w._els ?? []).map((el) => el.shadowRoot?.querySelector(`.${fieldClass}`) as HTMLElement);

          const fields = fieldRoots.map((rootEl) => {
            const painted = variant === "outlined"
              ? (rootEl.querySelector(`.${fieldClass}__outline-notch`) as HTMLElement ?? rootEl)
              : (rootEl.querySelector(`.${fieldClass}__input`) as HTMLElement ?? rootEl);
            const cs = getComputedStyle(painted);
            const rect = (rootEl.querySelector(`.${fieldClass}__field`) ?? rootEl).getBoundingClientRect();
            return {
              corners: {
                tl: parseFloat(cs.borderTopLeftRadius),
                tr: parseFloat(cs.borderTopRightRadius),
                br: parseFloat(cs.borderBottomRightRadius),
                bl: parseFloat(cs.borderBottomLeftRadius),
              },
              left: rect.left,
              right: rect.right,
              top: rect.top,
              bottom: rect.bottom,
            };
          });
          return {
            role: groupRoot?.getAttribute("role") ?? null,
            ariaLabel: groupRoot?.getAttribute("aria-label") ?? null,
            fields,
          };
        }, { api, variant });

      const initial = await measure();

      // Middle field error
      await page.evaluate(({ api }) => {
        const w = window as unknown as {
          _fields?: Array<{ setError: (e: boolean, m?: string) => void }>;
          _els?: HTMLElement[];
        };
        if (api === "factory") w._fields![1]!.setError(true, "Invalid");
        else w._els![1]!.setAttribute("error", "");
      }, { api });
      await settle(page);
      const midError = (await measure()).fields;

      // Clear middle field error
      await page.evaluate(({ api }) => {
        const w = window as unknown as {
          _fields?: Array<{ setError: (e: boolean, m?: string) => void }>;
          _els?: HTMLElement[];
        };
        if (api === "factory") w._fields![1]!.setError(false);
        else w._els![1]!.removeAttribute("error");
      }, { api });
      await settle(page);
      const midCleared = (await measure()).fields;

      // First field error
      await page.evaluate(({ api }) => {
        const w = window as unknown as {
          _fields?: Array<{ setError: (e: boolean, m?: string) => void }>;
          _els?: HTMLElement[];
        };
        if (api === "factory") w._fields![0]!.setError(true, "Required");
        else w._els![0]!.setAttribute("error", "");
      }, { api });
      await settle(page);
      const firstError = (await measure()).fields;

      // Clear first field error
      await page.evaluate(({ api }) => {
        const w = window as unknown as {
          _fields?: Array<{ setError: (e: boolean, m?: string) => void }>;
          _els?: HTMLElement[];
        };
        if (api === "factory") w._fields![0]!.setError(false);
        else w._els![0]!.removeAttribute("error");
      }, { api });
      await settle(page);
      const firstCleared = (await measure()).fields;

      let methodError: FieldMeasure[] | undefined;
      let methodCleared: FieldMeasure[] | undefined;
      if (api === "element") {
        await page.evaluate(() => {
          const w = window as unknown as { _els: Array<HTMLElement & { setError: (e: boolean, m?: string) => void }> };
          w._els[1]!.setError(true, "Via method");
        });
        await settle(page);
        methodError = (await measure()).fields;

        await page.evaluate(() => {
          const w = window as unknown as { _els: Array<HTMLElement & { setError: (e: boolean, m?: string) => void }> };
          w._els[1]!.setError(false);
        });
        await settle(page);
        methodCleared = (await measure()).fields;
      }

      return { initial, midError, midCleared, firstError, firstCleared, methodError, methodCleared };
    };

    for (const api of ["factory", "element"] as const) {
      for (const variant of ["filled", "outlined"] as const) {
        // Horizontal LTR
        const h = await readCorners(api, variant, "horizontal", "ltr");
        const tagH = `${engine} ${api} ${variant} horizontal`;
        check(h.initial.role === "group", `${tagH}: role=${h.initial.role} expected group`);
        check(h.initial.ariaLabel === "Connected fields", `${tagH}: aria-label=${h.initial.ariaLabel}`);
        assertGap(`${tagH} gap 0-1`, h.initial.fields[1]!.left - h.initial.fields[0]!.right, 2);
        assertGap(`${tagH} gap 1-2`, h.initial.fields[2]!.left - h.initial.fields[1]!.right, 2);
        assertCorners(`${tagH} initial[0]`, h.initial.fields[0]!.corners, [16, 4, 4, 16]);
        assertCorners(`${tagH} initial[1]`, h.initial.fields[1]!.corners, [4, 4, 4, 4]);
        assertCorners(`${tagH} initial[2]`, h.initial.fields[2]!.corners, [4, 16, 16, 4]);

        // Middle error disconnects all 3
        assertCorners(`${tagH} midError[0]`, h.midError[0]!.corners, [16, 16, 16, 16]);
        assertCorners(`${tagH} midError[1]`, h.midError[1]!.corners, [16, 16, 16, 16]);
        assertCorners(`${tagH} midError[2]`, h.midError[2]!.corners, [16, 16, 16, 16]);
        // Clearing reconnects
        assertCorners(`${tagH} midCleared[0]`, h.midCleared[0]!.corners, [16, 4, 4, 16]);
        assertCorners(`${tagH} midCleared[1]`, h.midCleared[1]!.corners, [4, 4, 4, 4]);
        assertCorners(`${tagH} midCleared[2]`, h.midCleared[2]!.corners, [4, 16, 16, 4]);

        // First error disconnects 0-1 while 1-2 stay connected
        assertCorners(`${tagH} firstError[0]`, h.firstError[0]!.corners, [16, 16, 16, 16]);
        assertCorners(`${tagH} firstError[1]`, h.firstError[1]!.corners, [16, 4, 4, 16]);
        assertCorners(`${tagH} firstError[2]`, h.firstError[2]!.corners, [4, 16, 16, 4]);
        assertCorners(`${tagH} firstCleared[0]`, h.firstCleared[0]!.corners, [16, 4, 4, 16]);
        assertCorners(`${tagH} firstCleared[1]`, h.firstCleared[1]!.corners, [4, 4, 4, 4]);

        if (api === "element" && h.methodError && h.methodCleared) {
          assertCorners(`${tagH} methodError[0]`, h.methodError[0]!.corners, [16, 16, 16, 16]);
          assertCorners(`${tagH} methodError[1]`, h.methodError[1]!.corners, [16, 16, 16, 16]);
          assertCorners(`${tagH} methodError[2]`, h.methodError[2]!.corners, [16, 16, 16, 16]);
          assertCorners(`${tagH} methodCleared[0]`, h.methodCleared[0]!.corners, [16, 4, 4, 16]);
          assertCorners(`${tagH} methodCleared[1]`, h.methodCleared[1]!.corners, [4, 4, 4, 4]);
          assertCorners(`${tagH} methodCleared[2]`, h.methodCleared[2]!.corners, [4, 16, 16, 4]);
        }

        // Vertical LTR
        const v = await readCorners(api, variant, "vertical", "ltr");
        const tagV = `${engine} ${api} ${variant} vertical`;
        assertGap(`${tagV} gap 0-1`, v.initial.fields[1]!.top - v.initial.fields[0]!.bottom, 2);
        assertGap(`${tagV} gap 1-2`, v.initial.fields[2]!.top - v.initial.fields[1]!.bottom, 2);
        assertCorners(`${tagV} initial[0]`, v.initial.fields[0]!.corners, [16, 16, 4, 4]);
        assertCorners(`${tagV} initial[1]`, v.initial.fields[1]!.corners, [4, 4, 4, 4]);
        assertCorners(`${tagV} initial[2]`, v.initial.fields[2]!.corners, [4, 4, 16, 16]);
        assertCorners(`${tagV} midError[0]`, v.midError[0]!.corners, [16, 16, 16, 16]);
        assertCorners(`${tagV} midError[1]`, v.midError[1]!.corners, [16, 16, 16, 16]);
        assertCorners(`${tagV} midError[2]`, v.midError[2]!.corners, [16, 16, 16, 16]);
        assertCorners(`${tagV} midCleared[0]`, v.midCleared[0]!.corners, [16, 16, 4, 4]);
        assertCorners(`${tagV} midCleared[1]`, v.midCleared[1]!.corners, [4, 4, 4, 4]);
        assertCorners(`${tagV} midCleared[2]`, v.midCleared[2]!.corners, [4, 4, 16, 16]);
      }

      // RTL horizontal (filled)
      const rtl = await readCorners(api, "filled", "horizontal", "rtl");
      const tagR = `${engine} ${api} filled horizontal rtl`;
      assertGap(`${tagR} gap 0-1`, rtl.initial.fields[0]!.left - rtl.initial.fields[1]!.right, 2);
      assertGap(`${tagR} gap 1-2`, rtl.initial.fields[1]!.left - rtl.initial.fields[2]!.right, 2);
      assertCorners(`${tagR} initial[0]`, rtl.initial.fields[0]!.corners, [4, 16, 16, 4]);
      assertCorners(`${tagR} initial[1]`, rtl.initial.fields[1]!.corners, [4, 4, 4, 4]);
      assertCorners(`${tagR} initial[2]`, rtl.initial.fields[2]!.corners, [16, 4, 4, 16]);

      // Outlined LTR hover surface: Hebrew text on the first field must not flip its corners.
      await page.evaluate(({ api }) => {
        const stage = document.getElementById("stage")!;
        stage.innerHTML = "";
        stage.dir = "ltr";
        const w = window as unknown as {
          tfGroup: {
            createTextField: (cfg: Record<string, unknown>) => { element: HTMLElement; input?: HTMLInputElement };
            createTextFieldGroup: (cfg: Record<string, unknown>) => { element: HTMLElement };
          };
          _els?: HTMLElement[];
          _group?: HTMLElement;
        };
        if (api === "factory") {
          const f0 = w.tfGroup.createTextField({ label: "First", variant: "outlined" });
          const f1 = w.tfGroup.createTextField({ label: "Second", variant: "outlined" });
          const input = (f0.input ?? f0.element.querySelector("input"))!;
          input.value = "שלום עולם";
          input.dispatchEvent(new Event("input", { bubbles: true }));
          const group = w.tfGroup.createTextFieldGroup({ orientation: "horizontal", fields: [f0, f1], ariaLabel: "Connected fields" });
          stage.appendChild(group.element);
          w._group = group.element;
        } else {
          const group = document.createElement("m-text-field-group");
          group.setAttribute("orientation", "horizontal");
          group.setAttribute("aria-label", "Connected fields");
          const els = ["First", "Second"].map((label) => {
            const el = document.createElement("m-text-field");
            el.setAttribute("label", label);
            el.setAttribute("variant", "outlined");
            group.appendChild(el);
            return el;
          });
          stage.appendChild(group);
          w._els = els;
        }
      }, { api });
      await settle(page);
      if (api === "element") {
        await page.evaluate(() => {
          const el = (window as unknown as { _els?: HTMLElement[] })._els![0]!;
          const fieldClass = (window as unknown as { _fieldClass?: string })._fieldClass ?? "mtrl-text-field";
          const input = el.shadowRoot?.querySelector(`.${fieldClass}__input`) as HTMLInputElement | null;
          if (input) {
            input.value = "שלום עולם";
            input.dispatchEvent(new Event("input", { bubbles: true }));
          }
        });
        await settle(page);
      }
      const hoverPoint = await page.evaluate(({ api }) => {
        const fieldClass = (window as unknown as { _fieldClass?: string })._fieldClass ?? "mtrl-text-field";
        const w = window as unknown as { _group?: HTMLElement; _els?: HTMLElement[] };
        const rootEl = api === "factory"
          ? ((w._group?.children[0] as HTMLElement | undefined) ?? null)
          : ((w._els?.[0]?.shadowRoot?.querySelector(`.${fieldClass}`) as HTMLElement | undefined) ?? null);
        const input = rootEl?.querySelector(`.${fieldClass}__input`) as HTMLElement | null;
        if (!input) return null;
        const rect = input.getBoundingClientRect();
        return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
      }, { api });
      check(hoverPoint !== null, `${engine} ${api} outlined horizontal ltr Hebrew hover input missing`);
      if (hoverPoint) await page.mouse.move(hoverPoint.x, hoverPoint.y);
      await settle(page);
      const hoverCorners = await page.evaluate(({ api }) => {
        const fieldClass = (window as unknown as { _fieldClass?: string })._fieldClass ?? "mtrl-text-field";
        const w = window as unknown as { _group?: HTMLElement; _els?: HTMLElement[] };
        const rootEl = api === "factory"
          ? ((w._group?.children[0] as HTMLElement | undefined) ?? null)
          : ((w._els?.[0]?.shadowRoot?.querySelector(`.${fieldClass}`) as HTMLElement | undefined) ?? null);
        const input = rootEl?.querySelector(`.${fieldClass}__input`) as HTMLElement | null;
        if (!input) return null;
        const cs = getComputedStyle(input);
        return {
          tl: parseFloat(cs.borderTopLeftRadius),
          tr: parseFloat(cs.borderTopRightRadius),
          br: parseFloat(cs.borderBottomRightRadius),
          bl: parseFloat(cs.borderBottomLeftRadius),
        };
      }, { api });
      check(hoverCorners !== null, `${engine} ${api} outlined horizontal ltr Hebrew hover surface missing input`);
      if (hoverCorners) assertCorners(`${engine} ${api} outlined horizontal ltr Hebrew hover surface`, hoverCorners, [16, 4, 4, 16]);
    }

    // Element rebuild & form.reset() cases (middle field required, vertical stack):
    // 1) submit empty -> disconnects (16/16)
    // 2) form.reset() then submit empty again -> still disconnects (16/16)
    // 3) change label attribute then setError(true) -> disconnects (16/16)
    // 4) setError(true) then change label attribute (rebuilt clean) -> reconnects (4/4)
    {
      await page.evaluate(() => {
        const stage = document.getElementById("stage")!;
        stage.innerHTML = "";
        stage.dir = "ltr";
        const form = document.createElement("form");
        form.addEventListener("submit", (e) => e.preventDefault());
        const group = document.createElement("m-text-field-group");
        group.setAttribute("orientation", "vertical");
        const els = ["First", "Middle", "Last"].map((label, i) => {
          const el = document.createElement("m-text-field");
          el.setAttribute("label", label);
          el.setAttribute("name", `f${i}`);
          if (i === 1) el.setAttribute("required", "");
          group.appendChild(el);
          return el;
        });
        form.appendChild(group);
        stage.appendChild(form);
        const w = window as unknown as { _form?: HTMLFormElement; _els?: HTMLElement[] };
        w._form = form;
        w._els = els;
      });
      await settle(page);

      const readMidCorners = async (): Promise<Corners> =>
        page.evaluate(() => {
          const w = window as unknown as { _els: HTMLElement[]; _fieldClass: string };
          const rootEl = w._els[1]!.shadowRoot?.querySelector(`.${w._fieldClass}`) as HTMLElement;
          const painted = rootEl.querySelector(`.${w._fieldClass}__input`) as HTMLElement ?? rootEl;
          const cs = getComputedStyle(painted);
          return {
            tl: parseFloat(cs.borderTopLeftRadius),
            tr: parseFloat(cs.borderTopRightRadius),
            br: parseFloat(cs.borderBottomRightRadius),
            bl: parseFloat(cs.borderBottomLeftRadius),
          };
        });

      const triggerSubmit = async (): Promise<void> => {
        await page.evaluate(() => {
          const w = window as unknown as { _form: HTMLFormElement };
          w._form.reportValidity();
        });
        await settle(page);
      };

      // 1) First submit empty -> middle disconnects
      await triggerSubmit();
      assertCorners(`${engine} element form first submit`, await readMidCorners(), [16, 16, 16, 16]);

      // 2) form.reset(), then submit empty again -> middle must still disconnect
      await page.evaluate(() => {
        const w = window as unknown as { _form: HTMLFormElement };
        w._form.reset();
      });
      await settle(page);
      await triggerSubmit();
      assertCorners(`${engine} element form.reset then submit`, await readMidCorners(), [16, 16, 16, 16]);

      // 3) change label (rebuilds inner .mtrl-text-field), then setError(true) -> must disconnect
      await page.evaluate(() => {
        const w = window as unknown as { _els: Array<HTMLElement & { setError: (e: boolean, m?: string) => void }> };
        w._els[1]!.setAttribute("label", "Middle renamed");
      });
      await settle(page);
      await page.evaluate(() => {
        const w = window as unknown as { _els: Array<HTMLElement & { setError: (e: boolean, m?: string) => void }> };
        w._els[1]!.setError(true, "Invalid");
      });
      await settle(page);
      assertCorners(`${engine} element label change then setError(true)`, await readMidCorners(), [16, 16, 16, 16]);

      // 4) setError(true), then change label (rebuilt clean) -> must reconnect
      await page.evaluate(() => {
        const w = window as unknown as { _els: HTMLElement[] };
        w._els[1]!.setAttribute("label", "Middle clean");
      });
      await settle(page);
      assertCorners(`${engine} element setError(true) then label change`, await readMidCorners(), [4, 4, 4, 4]);
    }

    // Accessible name via aria-labelledby across shadow DOM boundary
    {
      await page.evaluate(() => {
        const stage = document.getElementById("stage")!;
        stage.innerHTML = "";
        stage.dir = "ltr";
        const heading = document.createElement("h2");
        heading.id = "group-heading";
        heading.textContent = "Shipping name";
        const group = document.createElement("m-text-field-group");
        group.id = "labelled-group";
        group.setAttribute("aria-labelledby", "group-heading");
        const f1 = document.createElement("m-text-field");
        f1.setAttribute("label", "First");
        const f2 = document.createElement("m-text-field");
        f2.setAttribute("label", "Last");
        group.append(f1, f2);
        stage.append(heading, group);
      });
      await settle(page);

      const snapshot = await page.locator("#labelled-group").ariaSnapshot();
      check(
        snapshot.includes('group "Shipping name"'),
        `${engine} element aria-labelledby accessible name: expected 'group "Shipping name"' in ariaSnapshot, got:\n${snapshot}`,
      );

      // Editing the referenced label text updates the accessible name live.
      await page.evaluate(() => {
        document.getElementById("group-heading")!.textContent = "Billing name";
      });
      await settle(page);
      const edited = await page.locator("#labelled-group").ariaSnapshot();
      check(
        edited.includes('group "Billing name"'),
        `${engine} element aria-labelledby follows label text edit: expected 'group "Billing name"' in ariaSnapshot, got:\n${edited}`,
      );

      // A label element inserted after upgrade names the group, taking precedence over aria-label.
      await page.evaluate(() => {
        const stage = document.getElementById("stage")!;
        const group = document.createElement("m-text-field-group");
        group.id = "late-labelled-group";
        group.setAttribute("aria-labelledby", "late-group-heading");
        group.setAttribute("aria-label", "Fallback name");
        stage.appendChild(group);
      });
      await settle(page);
      const beforeLate = await page.locator("#late-labelled-group").ariaSnapshot();
      check(
        beforeLate.includes('group "Fallback name"'),
        `${engine} element aria-labelledby fallback while the label is missing: expected 'group "Fallback name"' in ariaSnapshot, got:\n${beforeLate}`,
      );
      await page.evaluate(() => {
        const late = document.createElement("h2");
        late.id = "late-group-heading";
        late.textContent = "Shipping address";
        document.getElementById("stage")!.appendChild(late);
      });
      await settle(page);
      const afterLate = await page.locator("#late-labelled-group").ariaSnapshot();
      check(
        afterLate.includes('group "Shipping address"'),
        `${engine} element aria-labelledby follows a label inserted after upgrade: expected 'group "Shipping address"' in ariaSnapshot, got:\n${afterLate}`,
      );
    }

    // Prefix rows: the default is a stack, orientation updates change the group classes and
    // layout, and the extra-small shape token drives inner corners.
    {
      const fieldClass = (await page.evaluate(() => (window as unknown as { _fieldClass: string })._fieldClass));
      const groupClass = `${fieldClass}-group`;
      const shapePrefix = fieldClass === "m-text-field" ? "m" : "mtrl";
      await page.evaluate(() => {
        const stage = document.getElementById("stage")!;
        stage.innerHTML = "";
        stage.dir = "ltr";
        const group = document.createElement("m-text-field-group");
        const els = ["First", "Second", "Third"].map((label) => {
          const el = document.createElement("m-text-field");
          el.setAttribute("label", label);
          group.appendChild(el);
          return el;
        });
        stage.appendChild(group);
        const w = window as unknown as { _els?: HTMLElement[]; _group?: HTMLElement };
        w._els = els;
        w._group = group;
      });
      await settle(page);
      const measureLayout = async () => page.evaluate(() => {
        const w = window as unknown as { _group: HTMLElement; _els: HTMLElement[]; _fieldClass: string };
        const rootGroup = w._group.shadowRoot!.querySelector("[role='group']")!;
        const rects = w._els.map((el) => {
          const rootEl = el.shadowRoot!.querySelector(`.${w._fieldClass}`) as HTMLElement;
          const r = (rootEl.querySelector(`.${w._fieldClass}__field`) ?? rootEl).getBoundingClientRect();
          return { left: r.left, right: r.right, top: r.top, bottom: r.bottom };
        });
        return { className: rootGroup.className, rects };
      });
      const vertical = await measureLayout();
      check(vertical.className.includes(`${groupClass}--vertical`), `${engine} ${mode} orientation vertical class: ${vertical.className}`);
      check(vertical.rects[1]!.top >= vertical.rects[0]!.bottom - 0.5, `${engine} ${mode} orientation vertical layout`);

      await page.evaluate(() => {
        const w = window as unknown as { _group: HTMLElement };
        w._group.setAttribute("orientation", "horizontal");
      });
      await settle(page);
      const horizontal = await measureLayout();
      check(horizontal.className.includes(`${groupClass}--horizontal`), `${engine} ${mode} orientation horizontal class: ${horizontal.className}`);
      check(!horizontal.className.includes(`${groupClass}--vertical`), `${engine} ${mode} orientation horizontal keeps vertical class: ${horizontal.className}`);
      check(horizontal.rects[1]!.left >= horizontal.rects[0]!.right - 0.5, `${engine} ${mode} orientation horizontal layout`);

      await page.evaluate(({ shapePrefix: p }) => {
        document.documentElement.style.setProperty(`--${p}-sys-shape-corner-extra-small`, "8px");
      }, { shapePrefix });
      await settle(page);
      const shaped = await page.evaluate(() => {
        const w = window as unknown as { _els: HTMLElement[]; _fieldClass: string };
        const rootEl = w._els[1]!.shadowRoot!.querySelector(`.${w._fieldClass}`) as HTMLElement;
        const painted = rootEl.querySelector(`.${w._fieldClass}__input`) as HTMLElement ?? rootEl;
        const cs = getComputedStyle(painted);
        return { tl: parseFloat(cs.borderTopLeftRadius), tr: parseFloat(cs.borderTopRightRadius), br: parseFloat(cs.borderBottomRightRadius), bl: parseFloat(cs.borderBottomLeftRadius) };
      });
      assertCorners(`${engine} ${mode} shape token 8px`, shaped, [8, 8, 8, 8]);
      await page.evaluate(({ shapePrefix: p }) => {
        document.documentElement.style.removeProperty(`--${p}-sys-shape-corner-extra-small`);
      }, { shapePrefix });
    }

    // A select is a text field with a menu, so it connects like one, in both
    // APIs: stacked by default between two text fields.
    for (const api of ["factory", "element"] as const) {
      await page.evaluate((api) => {
        const stage = document.getElementById("stage")!;
        stage.dir = "ltr";
        if (api === "element") {
          stage.innerHTML = `<m-text-field-group aria-label="Address"><m-text-field label="Street"></m-text-field>
            <m-select label="Country" value="fr"><m-select-option value="fr">France</m-select-option><m-select-option value="ca">Canada</m-select-option></m-select>
            <m-text-field label="Zip"></m-text-field></m-text-field-group>`;
          return;
        }
        type Create = (config: Record<string, unknown>) => { element: HTMLElement };
        const { createTextField, createSelect, createTextFieldGroup } = (window as unknown as {
          tfGroup: Record<"createTextField" | "createSelect" | "createTextFieldGroup", Create>;
        }).tfGroup;
        stage.replaceChildren(createTextFieldGroup({
          ariaLabel: "Address",
          fields: [
            createTextField({ label: "Street" }),
            createSelect({ label: "Country", value: "fr", options: [{ id: "fr", text: "France" }, { id: "ca", text: "Canada" }] }),
            createTextField({ label: "Zip" }),
          ],
        }).element);
      }, api);
      await settle(page);
      const withSelect = await page.evaluate(() => {
        const fieldClass = (window as unknown as { _fieldClass: string })._fieldClass;
        const group = document.getElementById("stage")!.firstElementChild!;
        return [...group.children].map((el) => {
          const painted = (el.shadowRoot ?? el).querySelector(`.${fieldClass}__input`) as HTMLInputElement;
          const cs = getComputedStyle(painted);
          const r = el.getBoundingClientRect();
          return {
            role: painted.getAttribute("role"),
            value: painted.value,
            width: r.width,
            top: r.top,
            bottom: r.bottom,
            corners: { tl: parseFloat(cs.borderTopLeftRadius), tr: parseFloat(cs.borderTopRightRadius), br: parseFloat(cs.borderBottomRightRadius), bl: parseFloat(cs.borderBottomLeftRadius) },
          };
        });
      });
      const tag = `${engine} ${mode} ${api}`;
      check(withSelect.length === 3, `${tag} group holds ${withSelect.length} fields, expected 3`);
      const [street, country, zip] = withSelect;
      check(country!.role === "combobox" && country!.value === "France", `${tag} select in the group shows its value: ${JSON.stringify(country)}`);
      assertCorners(`${tag} field above the select`, street!.corners, [16, 16, 4, 4]);
      assertCorners(`${tag} select in the group`, country!.corners, [4, 4, 4, 4]);
      assertCorners(`${tag} field below the select`, zip!.corners, [4, 4, 16, 16]);
      assertGap(`${tag} above the select`, country!.top - street!.bottom, 2);
      assertGap(`${tag} below the select`, zip!.top - country!.bottom, 2);
      check(Math.abs(country!.width - street!.width) <= 0.5, `${tag} select width ${country!.width} matches the field's ${street!.width}`);
    }
  } finally {
    await page.close();
    if (ownsContext) await context.close();
  }
};

test("text field group", async ({ launch, browserName }) => {
  failures.length = 0;
  const engine = browserName as "chromium" | "webkit";
  const host = await launch(engine === "chromium" ? { viewport: { width: 900, height: 800 } } : {});
  for (const mode of ["default", "m"] as const) await runEngine(engine, host, mode);

  if (failures.length > 0) {
    for (const f of failures) console.error(`FAIL: ${f}`);
    throw new Error(failures.join("\n"));
  }
  console.log(`text-field-group:check passed (${engine}, factory + element, horizontal + vertical + rtl + error disconnect/reconnect + select in the group)`);
});
