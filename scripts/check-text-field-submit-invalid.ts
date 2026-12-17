#!/usr/bin/env bun
/**
 * Accessibility check for #1480: a form submit blocked by an empty required
 * text field shows the error look (`.mtrl-text-field--error`) and sets
 * `aria-invalid="true"`, and a subsequent successful submit clears both,
 * across Chromium, Firefox and WebKit for both `<m-text-field>` (FormSpec)
 * and the factory `createTextField`.
 *
 * Reference:
 * - M3 text fields guidelines, errors (https://m3.material.io/components/text-fields/guidelines,
 *   read 2026-12-10): when input fails validation, the text field enters the
 *   error state with error styling until the error is resolved.
 *
 * Build first (`bun run build`), then run `bun run scripts/check-text-field-submit-invalid.ts`.
 */
import { firefox, webkit, type Browser, type BrowserContext } from "playwright";
import { launchChromium } from "./browser-profile";

interface StateSnapshot {
  errorClass: boolean;
  ariaInvalid: string | null;
  submits: number;
}

interface CaseResult {
  engine: string;
  kind: "element" | "factory";
  before: StateSnapshot;
  afterBlocked: StateSnapshot;
  afterValid: StateSnapshot;
}

const server = Bun.serve({
  hostname: "127.0.0.1",
  port: 0,
  fetch(request) {
    const url = new URL(request.url);
    if (url.pathname.startsWith("/dist/")) {
      return new Response(Bun.file(`.${url.pathname}`));
    }
    return new Response(
      `<!doctype html>
<html data-theme="baseline" data-theme-mode="light">
<head>
  <meta charset="utf-8" />
  <link rel="stylesheet" href="/dist/styles.css" />
</head>
<body>
  <form id="el-form" style="margin-bottom: 64px">
    <m-text-field id="el-field" name="email" label="Email" required></m-text-field>
    <button id="el-submit" type="submit" style="margin-top: 64px">Send</button>
  </form>

  <form id="fn-form">
    <div id="fn-mount"></div>
    <button id="fn-submit" type="submit" style="margin-top: 64px">Go</button>
  </form>

  <script type="module">
    import { defineTextField } from "/dist/elements/text-field.js";
    import createTextField from "/dist/components/text-field/index.js";

    defineTextField();
    await customElements.whenDefined("m-text-field");

    const elForm = document.getElementById("el-form");
    const elField = document.getElementById("el-field");
    let elSubmits = 0;
    elForm.addEventListener("submit", (e) => {
      e.preventDefault();
      elSubmits++;
    });

    const fnForm = document.getElementById("fn-form");
    const fnField = createTextField({ name: "city", label: "City", required: true });
    document.getElementById("fn-mount").append(fnField.element);
    let fnSubmits = 0;
    fnForm.addEventListener("submit", (e) => {
      e.preventDefault();
      fnSubmits++;
    });

    window.__state = {
      element: () => {
        const root = elField.shadowRoot?.querySelector(".mtrl-text-field");
        const input = elField.shadowRoot?.querySelector("input, textarea");
        return {
          errorClass: Boolean(root?.classList.contains("mtrl-text-field--error")),
          ariaInvalid: input?.getAttribute("aria-invalid") ?? null,
          submits: elSubmits,
        };
      },
      factory: () => ({
        errorClass: fnField.element.classList.contains("mtrl-text-field--error"),
        ariaInvalid: fnField.input.getAttribute("aria-invalid"),
        submits: fnSubmits,
      }),
      fillElement: (v) => { elField.value = v; },
      fillFactory: (v) => { fnField.setValue(v); },
    };
    window.__ready = true;
  </script>
</body>
</html>`,
      { headers: { "Content-Type": "text/html" } },
    );
  },
});

const baseUrl = `http://127.0.0.1:${server.port}/`;

interface HarnessWindow {
  __state: {
    element: () => StateSnapshot;
    factory: () => StateSnapshot;
    fillElement: (v: string) => void;
    fillFactory: (v: string) => void;
  };
  __ready?: boolean;
}

async function runEngine(name: string, launch: () => Promise<Browser | BrowserContext>): Promise<{ results: CaseResult[]; failures: string[] }> {
  const results: CaseResult[] = [];
  const failures: string[] = [];
  const browser = await launch();
  try {
    const page = await browser.newPage();
    page.on("pageerror", err => failures.push(`${name} [pageerror]: ${err.message}`));
    await page.goto(baseUrl, { waitUntil: "networkidle" });
    await page.waitForFunction(() => (window as unknown as HarnessWindow).__ready === true);

    for (const kind of ["element", "factory"] as const) {
      const submitId = kind === "element" ? "#el-submit" : "#fn-submit";
      const before = await page.evaluate(k => (window as unknown as HarnessWindow).__state[k](), kind);

      await page.click(submitId);
      const afterBlocked = await page.evaluate(k => (window as unknown as HarnessWindow).__state[k](), kind);

      await page.evaluate(k => {
        const s = (window as unknown as HarnessWindow).__state;
        if (k === "element") s.fillElement("ada@example.com");
        else s.fillFactory("Paris");
      }, kind);
      await page.click(submitId);
      const afterValid = await page.evaluate(k => (window as unknown as HarnessWindow).__state[k](), kind);

      results.push({ engine: name, kind, before, afterBlocked, afterValid });

      if (before.errorClass || before.ariaInvalid !== null || before.submits !== 0) {
        failures.push(`${name} [${kind}] before: ${JSON.stringify(before)}`);
      }
      if (!afterBlocked.errorClass || afterBlocked.ariaInvalid !== "true" || afterBlocked.submits !== 0) {
        failures.push(`${name} [${kind}] afterBlocked: ${JSON.stringify(afterBlocked)}`);
      }
      if (afterValid.errorClass || afterValid.ariaInvalid !== null || afterValid.submits !== 1) {
        failures.push(`${name} [${kind}] afterValid: ${JSON.stringify(afterValid)}`);
      }
    }
  } finally {
    await browser.close();
  }
  return { results, failures };
}

const allResults: CaseResult[] = [];
const allFailures: string[] = [];
try {
  for (const [name, launch] of [
    ["chromium", launchChromium],
    ["firefox", () => firefox.launch()],
    ["webkit", () => webkit.launch()],
  ] as const) {
    const { results, failures } = await runEngine(name, launch);
    allResults.push(...results);
    allFailures.push(...failures);
  }
} finally {
  server.stop(true);
}

console.log("| Engine | Kind | Before (err/invalid) | After blocked submit | After valid submit |");
console.log("| --- | --- | --- | --- | --- |");
for (const r of allResults) {
  const fmt = (s: StateSnapshot) => `error=${s.errorClass}, aria-invalid=${s.ariaInvalid ?? "null"}, submits=${s.submits}`;
  console.log(`| ${r.engine} | ${r.kind} | ${fmt(r.before)} | ${fmt(r.afterBlocked)} | ${fmt(r.afterValid)} |`);
}

if (allFailures.length) {
  for (const line of allFailures) console.error(`FAIL ${line}`);
  process.exit(1);
}
console.log("Passed text-field blocked-submit invalid state check in Chromium, Firefox and WebKit.");
