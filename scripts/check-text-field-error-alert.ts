#!/usr/bin/env bun
/**
 * Accessibility check for #1509: text field error supporting text exposes
 * `role="alert"` in the accessibility tree only while the error is shown,
 * identically in the factory and custom element across Chromium, Firefox
 * and WebKit.
 *
 * Reference:
 * - M3 text fields accessibility (https://m3.material.io/components/text-fields/accessibility,
 *   read 2026-12-10): "When there is an error, 'alert' is applied to the role
 *   and the error message to the text label."
 *
 * Build first (`bun run build`), then run `bun run scripts/check-text-field-error-alert.ts`.
 */
import assert from "node:assert/strict";
import { firefox, webkit, type Browser, type BrowserContext } from "playwright";
import { launchChromium } from "./browser-profile";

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
  <meta charset="utf-8">
  <link rel="stylesheet" href="/dist/styles.css">
</head>
<body>
  <div id="factory-host"></div>
  <div id="element-host"></div>
  <script type="module">
    import { createTextField } from '/dist/components/text-field/index.js';
    import { defineTextField } from '/dist/elements/text-field.js';
    defineTextField();

    const fWithHelper = createTextField({ label: 'Email', supportingText: 'We never share it' });
    const fBare = createTextField({ label: 'Username' });
    const fInitialError = createTextField({ label: 'Code', supportingText: 'Required', error: true });
    document.querySelector('#factory-host').append(fWithHelper.element, fBare.element, fInitialError.element);

    const elWithHelper = document.createElement('m-text-field');
    elWithHelper.setAttribute('label', 'Email element');
    elWithHelper.setAttribute('supporting-text', 'Helper text');
    const elBare = document.createElement('m-text-field');
    elBare.setAttribute('label', 'Username element');
    const elInitialError = document.createElement('m-text-field');
    elInitialError.setAttribute('label', 'Code element');
    elInitialError.setAttribute('supporting-text', 'Initial error');
    elInitialError.setAttribute('error', '');
    document.querySelector('#element-host').append(elWithHelper, elBare, elInitialError);

    window.__fields = { fWithHelper, fBare, fInitialError, elWithHelper, elBare, elInitialError };
    window.__ready = true;
  </script>
</body>
</html>`,
      { headers: { "Content-Type": "text/html" } },
    );
  },
});

const baseUrl = `http://127.0.0.1:${server.port}/`;

async function runEngine(name: string, launch: () => Promise<Browser | BrowserContext>): Promise<string[]> {
  const failures: string[] = [];
  const browser = await launch();
  try {
    const page = await browser.newPage();
    page.on("pageerror", err => failures.push(`${name} [pageerror]: ${err.message}`));
    await page.goto(baseUrl, { waitUntil: "networkidle" });
    await page.waitForFunction(() => (window as unknown as { __ready?: boolean }).__ready === true);

    const expectAlerts = async (step: string, expected: string[]): Promise<void> => {
      const texts = (await page.getByRole("alert").allTextContents()).map(t => t.trim());
      try {
        assert.deepEqual(texts, expected);
      } catch {
        failures.push(`${name} [${step}]: alerts=${JSON.stringify(texts)}, expected=${JSON.stringify(expected)}`);
      }
    };

    interface FieldHandle {
      setError: (error: boolean, message?: string) => void;
      element: HTMLElement;
    }
    interface ElementFieldHandle extends HTMLElement {
      setError: (error: boolean, message?: string) => void;
    }
    interface FieldsWindow {
      __fields: {
        fWithHelper: FieldHandle;
        fBare: FieldHandle;
        fInitialError: FieldHandle;
        elWithHelper: ElementFieldHandle;
        elBare: ElementFieldHandle;
        elInitialError: ElementFieldHandle;
      };
    }

    // 1. Initial render: only the two fields created with error=true have role=alert; helper-only fields do not.
    await expectAlerts("initial", ["Required", "Initial error"]);

    // 2. Clear initial errors -> 0 alerts in the accessibility tree.
    await page.evaluate(() => {
      const f = (window as unknown as FieldsWindow).__fields;
      f.fInitialError.setError(false, "");
      f.elInitialError.removeAttribute("error");
    });
    await expectAlerts("after-clear-initial", []);

    // 3. Set error via API on factory + element (both with-helper and bare).
    await page.evaluate(() => {
      const f = (window as unknown as FieldsWindow).__fields;
      f.fWithHelper.setError(true, "Invalid email");
      f.fBare.setError(true, "Username taken");
      f.elWithHelper.setAttribute("error", "");
      f.elWithHelper.setAttribute("supporting-text", "Bad email");
      f.elBare.setError(true, "Missing username");
    });
    await expectAlerts("after-set-error", ["Invalid email", "Username taken", "Bad email", "Missing username"]);

    // 4. Update error text while error is active.
    await page.evaluate(() => {
      const f = (window as unknown as FieldsWindow).__fields;
      f.fWithHelper.setError(true, "Use a valid domain");
      f.elWithHelper.setAttribute("supporting-text", "Domain required");
    });
    await expectAlerts("after-update-error", ["Use a valid domain", "Username taken", "Domain required", "Missing username"]);

    // 5. Clear errors -> 0 alerts; helper text stays non-alert.
    await page.evaluate(() => {
      const f = (window as unknown as FieldsWindow).__fields;
      f.fWithHelper.setError(false);
      f.fBare.setError(false);
      f.elWithHelper.removeAttribute("error");
      f.elBare.setError(false);
    });
    await expectAlerts("after-clear-all", []);

    // Verify displaced helper text restored on factory without alert role.
    const helperText = await page.evaluate(() => {
      const f = (window as unknown as FieldsWindow).__fields;
      const el = f.fWithHelper.element.querySelector(".mtrl-text-field__helper");
      return { text: el?.textContent ?? null, role: el?.getAttribute("role") ?? null };
    });
    if (helperText.text !== "We never share it" || helperText.role !== null) {
      failures.push(`${name} [restored-helper]: ${JSON.stringify(helperText)}`);
    }

    if (!failures.length) console.log(`${name}: 5/5 accessibility-tree alert checks passed (factory + element)`);
  } finally {
    await browser.close();
  }
  return failures;
}

const allFailures: string[] = [];
try {
  allFailures.push(...await runEngine("chromium", launchChromium));
  allFailures.push(...await runEngine("firefox", () => firefox.launch()));
  allFailures.push(...await runEngine("webkit", () => webkit.launch()));
} finally {
  server.stop(true);
}

if (allFailures.length) {
  for (const line of allFailures) console.error(`FAIL ${line}`);
  process.exit(1);
}
console.log("Passed text-field error alert accessibility check in Chromium, Firefox and WebKit.");
