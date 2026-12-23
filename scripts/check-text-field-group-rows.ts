// Connected text-field group on two axes — card form rows check (#2064).
//
// M3 sources read 2026-12-22 (m3.material.io, via Playwright):
// - Guidelines "Do: Group three or fewer text fields together" image shows the
//   card form on two axes: card number on top, MM / YY and CVC side by side.
// - Specs "Corner radius specifications and spacing for connected fields"
//   diagram: outer corners 16dp, meeting corners 4dp, gap 2dp (standard: 20dp).
//
// Measures computed corner radii and gaps of rows="1,2" / rows: [1,2] in
// Chromium, Firefox and WebKit, LTR and RTL, plus the error-separation case.
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { firefox, webkit, type Browser, type BrowserContext, type Page } from "playwright";
import * as sass from "sass";
import { launchChromium } from "./browser-profile";
import { settle } from "./browser-settle";
import { baseStyles, componentStyles } from "./style-manifest";

const root = resolve(import.meta.dir, "..");
const compile = (...entries: string[]): string => sass.compileString(
  entries.map((entry) => `@use "${entry}";`).join("\n"),
  { loadPaths: [resolve(root, "src/styles")], style: "compressed", logger: sass.Logger.silent },
).css;

const pageCss = `${compile(...baseStyles)}\n${compile("utilities/ripple")}\n${compile(componentStyles["text-field"].source)}`;

const elementsBuilt = await Bun.build({
  entrypoints: [resolve(root, "src/elements/index.ts")],
  target: "browser",
  format: "esm",
});
assert(elementsBuilt.success, String(elementsBuilt.logs));
const elementsJs = await elementsBuilt.outputs[0]!.text();

const tmp = mkdtempSync(join(tmpdir(), "text-field-group-rows-check-"));
let componentJs = "";
try {
  const componentEntry = join(tmp, "component.ts");
  writeFileSync(componentEntry, `export * from ${JSON.stringify(resolve(root, "src/components/text-field/index.ts"))};\n`);
  const componentBuilt = await Bun.build({ entrypoints: [componentEntry], target: "browser", format: "esm" });
  assert(componentBuilt.success, String(componentBuilt.logs));
  componentJs = await componentBuilt.outputs[0]!.text();
} finally {
  rmSync(tmp, { recursive: true, force: true });
}

const pageHtml = `<!doctype html><html data-theme="baseline"><head><meta charset="utf-8"><style>${pageCss}
  body { margin: 0; padding: 24px; }
  #stage { width: 640px; }
</style></head><body><div id="stage"></div><script type="module">
  const tf = await import("/component.js");
  const elements = await import("/elements.js");
  elements.registerStyles({ ripple: "", "text-field": ${JSON.stringify(compile(componentStyles["text-field"].source))} });
  elements.defineTextField();
  elements.defineTextFieldGroup();
  window.tfGroup = {
    createTextField: tf.createTextField,
    createTextFieldGroup: tf.createTextFieldGroup,
    hasElement: typeof elements.defineTextFieldGroup === "function",
  };
  window._fieldClass = "mtrl-text-field";
  window.ready = true;
</script></body></html>`;

const server = Bun.serve({
  hostname: "127.0.0.1",
  port: 0,
  fetch(request) {
    const { pathname } = new URL(request.url);
    if (pathname === "/component.js") return new Response(componentJs, { headers: { "Content-Type": "text/javascript" } });
    if (pathname === "/elements.js") return new Response(elementsJs, { headers: { "Content-Type": "text/javascript" } });
    return new Response(pageHtml, { headers: { "Content-Type": "text/html" } });
  },
});

interface Corners { tl: number; tr: number; br: number; bl: number; }
interface FieldMeasure { corners: Corners; left: number; right: number; top: number; bottom: number; }

const failures: string[] = [];
const check = (cond: boolean, msg: string): void => { if (!cond) failures.push(msg); };
const assertCorners = (label: string, actual: Corners, expected: [number, number, number, number]): void => {
  const [tl, tr, br, bl] = expected;
  const ok = [actual.tl, actual.tr, actual.br, actual.bl].every((v, i) => Math.abs(v - [tl, tr, br, bl][i]!) <= 0.5);
  check(ok, `${label}: corners [${actual.tl},${actual.tr},${actual.br},${actual.bl}] expected [${tl},${tr},${br},${bl}]`);
};
const assertGap = (label: string, actual: number, expected: number): void => {
  check(Math.abs(actual - expected) <= 0.5, `${label}: gap ${actual.toFixed(2)}px expected ${expected}px`);
};

const runEngine = async (engine: string, host: Browser | BrowserContext): Promise<void> => {
  const ownsContext = "newContext" in host;
  const context: BrowserContext = ownsContext ? await host.newContext({ viewport: { width: 900, height: 800 } }) : host;
  const page: Page = await context.newPage();
  try {
    await page.goto(server.url.href, { waitUntil: "load" });
    await page.waitForFunction(() => (window as unknown as { ready?: boolean }).ready === true);

    const build = async (api: "factory" | "element", dir: "ltr" | "rtl"): Promise<void> => {
      await page.evaluate(({ api, dir }) => {
        const stage = document.getElementById("stage")!;
        stage.innerHTML = "";
        stage.dir = dir;
        const w = window as unknown as {
          tfGroup: {
            createTextField: (cfg: Record<string, unknown>) => { element: HTMLElement; setError: (e: boolean, m?: string) => void };
            createTextFieldGroup: (cfg: Record<string, unknown>) => { element: HTMLElement };
            hasElement: boolean;
          };
          _fields?: Array<{ element: HTMLElement; setError: (e: boolean, m?: string) => void }>;
          _els?: Array<HTMLElement & { setError?: (e: boolean, m?: string) => void }>;
          _group?: HTMLElement;
        };
        w._fields = undefined;
        w._els = undefined;
        if (api === "factory") {
          const fields = ["Credit card number", "MM / YY", "CVC"].map((label) => w.tfGroup.createTextField({ label }));
          const group = w.tfGroup.createTextFieldGroup({ fields, rows: [1, 2], ariaLabel: "Card" });
          stage.appendChild(group.element);
          w._fields = fields;
          w._group = group.element;
        } else {
          const group = document.createElement("m-text-field-group");
          group.setAttribute("rows", "1,2");
          group.setAttribute("aria-label", "Card");
          const els = ["Credit card number", "MM / YY", "CVC"].map((label) => {
            const el = document.createElement("m-text-field") as HTMLElement & { setError?: (e: boolean, m?: string) => void };
            el.setAttribute("label", label);
            group.appendChild(el);
            return el;
          });
          stage.appendChild(group);
          w._els = els;
          w._group = group;
        }
      }, { api, dir });
      await settle(page);
    };

    const measure = async (api: "factory" | "element"): Promise<FieldMeasure[]> =>
      page.evaluate((api) => {
        const w = window as unknown as { _group: HTMLElement; _els?: HTMLElement[] };
        const fieldClass = (window as unknown as { _fieldClass?: string })._fieldClass ?? "mtrl-text-field";
        const fieldRoots: HTMLElement[] = api === "factory"
          ? Array.from((w._group as HTMLElement).querySelectorAll(`:scope > * > .${fieldClass}, :scope > .${fieldClass}`)) as HTMLElement[]
          : (w._els ?? []).map((el) => el.shadowRoot?.querySelector(`.${fieldClass}`) as HTMLElement);
        return fieldRoots.map((rootEl) => {
          const painted = (rootEl.querySelector(`.${fieldClass}__input`) ?? rootEl) as HTMLElement;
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
      }, api);

    const setError = async (index: number, on: boolean): Promise<void> => {
      await page.evaluate(({ index, on }) => {
        const w = window as unknown as { _fields?: Array<{ setError: (e: boolean, m?: string) => void }>; _els?: Array<{ setError?: (e: boolean, m?: string) => void }> };
        const target = w._fields ? w._fields[index] : w._els?.[index];
        if (target?.setError) target.setError(on, on ? "Required" : "");
        else if (w._els?.[index]) (w._els[index] as HTMLElement).toggleAttribute("error", on);
      }, { index, on });
      await settle(page);
    };

    for (const api of ["factory", "element"] as const) {
      for (const dir of ["ltr", "rtl"] as const) {
        await build(api, dir);
        const f = await measure(api);
        const tag = `${engine} ${api} ${dir}`;
        check(f.length === 3, `${tag}: measured ${f.length} fields, expected 3`);
        if (f.length !== 3) continue;
        const [card, mm, cvc] = f;
        if (dir === "ltr") {
          assertCorners(`${tag} card number`, card!.corners, [16, 16, 4, 4]);
          assertCorners(`${tag} MM / YY`, mm!.corners, [4, 4, 4, 16]);
          assertCorners(`${tag} CVC`, cvc!.corners, [4, 4, 16, 4]);
        } else {
          assertCorners(`${tag} card number`, card!.corners, [16, 16, 4, 4]);
          assertCorners(`${tag} MM / YY`, mm!.corners, [4, 4, 16, 4]);
          assertCorners(`${tag} CVC`, cvc!.corners, [4, 4, 4, 16]);
        }
        // 2dp gaps: between the rows and inside the second row.
        assertGap(`${tag} gap row0-row1`, mm!.top - card!.bottom, 2);
        // Inline gap between the two row-1 fields, independent of direction.
        assertGap(`${tag} gap in row1`, Math.abs(Math.min(mm!.right, cvc!.right) - Math.max(mm!.left, cvc!.left)), 2);
        check(Math.abs(card!.left - Math.min(mm!.left, cvc!.left)) <= 0.5 && Math.abs(card!.right - Math.max(mm!.right, cvc!.right)) <= 0.5,
          `${tag}: row edges align (card spans the full row)`);

        // Error case: MM / YY in error separates; card stays connected below.
        await setError(1, true);
        const e = await measure(api);
        const [ecard, emm, ecvc] = e;
        assertCorners(`${tag} errored MM / YY stands apart`, emm!.corners, [16, 16, 16, 16]);
        assertCorners(`${tag} card keeps bottom 4dp`, ecard!.corners, dir === "ltr" ? [16, 16, 4, 4] : [16, 16, 4, 4]);
        const cvcStart = dir === "ltr" ? ecvc!.corners.bl : ecvc!.corners.br;
        check(Math.abs(cvcStart - 16) <= 0.5, `${tag}: CVC inline-start corner returns to 16dp, got ${cvcStart}`);
        await setError(1, false);
        const r = await measure(api);
        assertCorners(`${tag} MM / YY reconnects`, r[1]!.corners, dir === "ltr" ? [4, 4, 4, 16] : [4, 4, 16, 4]);
      }
    }

    // Dynamic child changes while rows is active (element API): the host's
    // childList must reach rebind — remove and append fall back to the single
    // axis when the rows no longer sum to the child count, reorder reassigns
    // the row slot names.
    await build("element", "ltr");
    {
      const tag = `${engine} element ltr mutations`;
      const groupState = async (): Promise<{ rowWrappers: number; rowsClass: boolean; slots: (string | null)[]; corners: number[][] }> =>
        page.evaluate(() => {
          const w = window as unknown as { _group: HTMLElement };
          const host = w._group;
          const group = host.shadowRoot?.querySelector(".mtrl-text-field-group") as HTMLElement | null;
          const fieldClass = (window as unknown as { _fieldClass?: string })._fieldClass ?? "mtrl-text-field";
          return {
            rowWrappers: host.shadowRoot?.querySelectorAll(".mtrl-text-field-group__row").length ?? -1,
            rowsClass: group?.classList.contains("mtrl-text-field-group--rows") ?? false,
            slots: Array.from(host.children).map((c) => c.getAttribute("slot")),
            corners: Array.from(host.children).map((c) => {
              const rootEl = (c as HTMLElement).shadowRoot?.querySelector(`.${fieldClass}`) as HTMLElement;
              const painted = (rootEl.querySelector(`.${fieldClass}__input`) ?? rootEl) as HTMLElement;
              const cs = getComputedStyle(painted);
              return [cs.borderTopLeftRadius, cs.borderTopRightRadius, cs.borderBottomRightRadius, cs.borderBottomLeftRadius].map((v) => parseFloat(v));
            }),
          };
        });
      const cornerEq = (c: number[], expected: number[]): boolean => c.every((v, i) => Math.abs(v - expected[i]!) <= 0.5);

      // Remove the middle field: rows [1,2] no longer sum to 2 children, so
      // the group falls back to the single axis and the two remaining fields
      // stay connected (stacked: outer 16dp, meeting 4dp).
      await page.evaluate(() => {
        const w = window as unknown as { _group: HTMLElement };
        w._group.children[1]?.remove();
      });
      await settle(page);
      let s = await groupState();
      check(s.rowWrappers === 0 && !s.rowsClass, `${tag}: remove drops the rows layout (rowWrappers=${s.rowWrappers}, rowsClass=${s.rowsClass})`);
      check(s.slots.every((v) => v === null), `${tag}: remove clears row slot names, got ${JSON.stringify(s.slots)}`);
      check(cornerEq(s.corners[0]!, [16, 16, 4, 4]) && cornerEq(s.corners[1]!, [4, 4, 16, 16]),
        `${tag}: remove falls back to stacked corners, got ${JSON.stringify(s.corners)}`);

      // Rebuild, then reorder: last field moves to the front.
      await build("element", "ltr");
      await page.evaluate(() => {
        const w = window as unknown as { _group: HTMLElement };
        const host = w._group;
        host.insertBefore(host.children[2]!, host.children[0]!);
      });
      await settle(page);
      s = await groupState();
      check(s.rowWrappers === 2 && s.rowsClass, `${tag}: reorder keeps the rows layout (rowWrappers=${s.rowWrappers})`);
      check(JSON.stringify(s.slots) === JSON.stringify(["row-0", "row-1", "row-1"]), `${tag}: reorder reassigns row slots, got ${JSON.stringify(s.slots)}`);
      check(cornerEq(s.corners[0]!, [16, 16, 4, 4]) && cornerEq(s.corners[1]!, [4, 4, 4, 16]) && cornerEq(s.corners[2]!, [4, 4, 16, 4]),
        `${tag}: reorder moves the corners with the fields, got ${JSON.stringify(s.corners)}`);

      // Append a fourth field: rows [1,2] no longer sum to 4 children, so the
      // group falls back to the single axis; four fields stack and connect.
      await build("element", "ltr");
      await page.evaluate(() => {
        const w = window as unknown as { _group: HTMLElement };
        const el = document.createElement("m-text-field");
        el.setAttribute("label", "Extra");
        w._group.appendChild(el);
      });
      await settle(page);
      await page.waitForTimeout(50);
      await settle(page);
      s = await groupState();
      check(s.rowWrappers === 0 && !s.rowsClass, `${tag}: append drops the rows layout (rowWrappers=${s.rowWrappers}, rowsClass=${s.rowsClass})`);
      check(s.slots.every((v) => v === null), `${tag}: append clears row slot names, got ${JSON.stringify(s.slots)}`);
      check(s.corners.length === 4
        && cornerEq(s.corners[0]!, [16, 16, 4, 4]) && cornerEq(s.corners[1]!, [4, 4, 4, 4])
        && cornerEq(s.corners[2]!, [4, 4, 4, 4]) && cornerEq(s.corners[3]!, [4, 4, 16, 16]),
        `${tag}: append falls back to stacked corners, got ${JSON.stringify(s.corners)}`);

      // Reparent: moving a field out of a rows group must restore the slot
      // value the group assigned (none here) — otherwise the field is not
      // assigned to the new host's default slot and collapses to 0 px.
      await build("element", "ltr");
      await page.evaluate(() => {
        const w = window as unknown as { _group: HTMLElement; _moved?: HTMLElement };
        const field = w._group.children[1] as HTMLElement;
        const outer = document.createElement("div");
        outer.attachShadow({ mode: "open" }).innerHTML = "<slot></slot>";
        document.body.appendChild(outer);
        outer.appendChild(field);
        w._moved = field;
      });
      await page.waitForTimeout(50);
      await settle(page);
      const moved = await page.evaluate(() => {
        const w = window as unknown as { _moved?: HTMLElement };
        const field = w._moved!;
        const fieldClass = (window as unknown as { _fieldClass?: string })._fieldClass ?? "mtrl-text-field";
        const rect = field.shadowRoot?.querySelector(`.${fieldClass}__field`)?.getBoundingClientRect();
        return { slot: field.getAttribute("slot"), assigned: Boolean(field.assignedSlot), width: rect?.width ?? 0 };
      });
      check(moved.slot === null, `${tag}: reparented field slot restored, got ${JSON.stringify(moved.slot)}`);
      check(moved.assigned, `${tag}: reparented field is assigned in the new host`);
      check(moved.width > 100, `${tag}: reparented field keeps its width, got ${moved.width.toFixed(1)}px`);
      s = await groupState();
      check(s.rowWrappers === 0 && s.slots.every((v) => v === null),
        `${tag}: reparent falls back to single axis, slots ${JSON.stringify(s.slots)}`);

      // A group without rows must leave a caller's own slot attribute alone.
      await page.evaluate(() => {
        const stage = document.getElementById("stage")!;
        stage.innerHTML = "";
        const group = document.createElement("m-text-field-group");
        group.setAttribute("aria-label", "Plain");
        const el = document.createElement("m-text-field");
        el.setAttribute("label", "Solo");
        el.setAttribute("slot", "row-custom");
        group.appendChild(el);
        stage.appendChild(group);
      });
      await settle(page);
      const kept = await page.evaluate(() =>
        (document.querySelector("m-text-field-group")?.children[0] as HTMLElement | undefined)?.getAttribute("slot") ?? null);
      check(kept === "row-custom", `${tag}: no-rows group leaves a caller slot alone, got ${JSON.stringify(kept)}`);

      // SSR-upgrade-then-reparent: SSR serializes slot="row-N" onto the light
      // children, so they arrive already matching. The group must adopt them
      // as its own, otherwise reparenting leaks the row slot and the field
      // collapses to 0 px in the new host.
      await page.evaluate(() => {
        const stage = document.getElementById("stage")!;
        stage.innerHTML = "";
        stage.dir = "ltr";
        const group = document.createElement("m-text-field-group");
        group.setAttribute("rows", "1,2");
        group.setAttribute("aria-label", "Card");
        const labels = [["Credit card number", "row-0"], ["MM / YY", "row-1"], ["CVC", "row-1"]] as const;
        for (const [label, slotName] of labels) {
          const el = document.createElement("m-text-field");
          el.setAttribute("label", label);
          el.setAttribute("slot", slotName);
          group.appendChild(el);
        }
        stage.appendChild(group);
        (window as unknown as { _group?: HTMLElement })._group = group;
      });
      await page.waitForTimeout(50);
      await settle(page);
      await page.evaluate(() => {
        const w = window as unknown as { _group: HTMLElement; _moved?: HTMLElement };
        const field = w._group.children[1] as HTMLElement;
        const outer = document.createElement("div");
        outer.attachShadow({ mode: "open" }).innerHTML = "<slot></slot>";
        document.body.appendChild(outer);
        outer.appendChild(field);
        w._moved = field;
      });
      await page.waitForTimeout(50);
      await settle(page);
      const ssrMoved = await page.evaluate(() => {
        const w = window as unknown as { _moved?: HTMLElement };
        const field = w._moved!;
        const fieldClass = (window as unknown as { _fieldClass?: string })._fieldClass ?? "mtrl-text-field";
        const rect = field.shadowRoot?.querySelector(`.${fieldClass}__field`)?.getBoundingClientRect();
        return { slot: field.getAttribute("slot"), assigned: Boolean(field.assignedSlot), width: rect?.width ?? 0 };
      });
      check(ssrMoved.slot === null, `${tag}: ssr-upgraded field slot restored on reparent, got ${JSON.stringify(ssrMoved.slot)}`);
      check(ssrMoved.assigned, `${tag}: ssr-upgraded reparented field is assigned in the new host`);
      check(ssrMoved.width > 100, `${tag}: ssr-upgraded reparented field keeps its width, got ${ssrMoved.width.toFixed(1)}px`);
    }
  } finally {
    await page.close();
    if (ownsContext) await context.close();
  }
};

const chromiumHost = await launchChromium({ viewport: { width: 900, height: 800 } });
const ff = await firefox.launch({ headless: true });
const wk = await webkit.launch({ headless: true });
try {
  await Promise.all([
    runEngine("chromium", chromiumHost),
    runEngine("firefox", ff),
    runEngine("webkit", wk),
  ]);
} finally {
  await Promise.all([chromiumHost.close(), ff.close(), wk.close()]);
  server.stop(true);
}

if (failures.length > 0) {
  for (const f of failures) console.error(`FAIL: ${f}`);
  process.exit(1);
}
console.log("text-field-group-rows:check passed (chromium + firefox + webkit, factory + element, LTR + RTL, card-form corners/gaps, error separation, remove/reorder/append/reparent/ssr-upgrade-reparent while rows active, caller slot preserved without rows)");
