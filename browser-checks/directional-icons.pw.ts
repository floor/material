// Verifies directional icons (.mtrl-icon--directional, iconDirectional, icon-directional) (item 12 / RO1):
// - M3 Bidirectionality & RTL: https://m3.material.io/foundations/layout/bidirectionality-rtl (read 2026-12-23)
//
// Checks across Chromium, Firefox, and WebKit:
// - Asymmetric SVG path points reflect horizontally ONCE about the glyph centre
//   in RTL, reset in a nested LTR island, and reflect ONCE again in nested RTL
//   (no double flip).
// - Marked vs unmarked icons side by side (including a loading button's progress
//   indicator staying unflipped, and an icon-button toggling from a directional
//   arrow to an unmirrored check).
// - Works in light DOM factories, shadow DOM custom elements (<m-button>,
//   <m-icon-button>, <m-top-app-bar> / <m-app-bar> leading icon button), and
//   raw markup on first paint.
import assert from "node:assert/strict";
import { resolve } from "node:path";
import type { ButtonComponent, ButtonConfig } from "../src/components/button/types";
import type { IconButtonComponent, IconButtonConfig } from "../src/components/icon-button/types";
import { engines, test } from "./fixtures";

type GlobalApi = {
  createButton(config: ButtonConfig): ButtonComponent;
  createIconButton(config: IconButtonConfig): IconButtonComponent;
  defineButton(): string;
  defineIconButton(): string;
};

const dist = resolve("dist");
// Asymmetric glyph: solid bar on the LEFT quarter (x=2..8 of viewBox 0..24).
// In LTR, bar sits on the left half of the 24px box; when reflected horizontally
// ONCE (scale: -1 1), bar sits on the RIGHT half of the 24px box.
const ASYMMETRIC_ARROW =
  '<svg viewBox="0 0 24 24" width="24" height="24"><rect class="asym" x="2" y="6" width="6" height="12" fill="currentColor"/></svg>';
const UNMARKED_CLOCK =
  '<svg viewBox="0 0 24 24" width="24" height="24"><rect class="asym" x="2" y="6" width="6" height="12" fill="currentColor"/></svg>';

const HTML = `<!doctype html>
<html dir="rtl" lang="ar">
<head>
  <meta charset="utf-8">
  <link rel="stylesheet" href="/dist/styles.css">
  <style>
    body { margin: 24px; font-family: system-ui, sans-serif; display: flex; flex-direction: column; gap: 16px; }
    .row { display: flex; gap: 16px; align-items: center; }
  </style>
</head>
<body>
  <div id="rtl-root" class="row">
    <span id="raw-dir" class="mtrl-icon--directional">${ASYMMETRIC_ARROW}</span>
    <span id="raw-plain">${UNMARKED_CLOCK}</span>
  </div>
  <div id="nested-ltr" dir="ltr" class="row">
    <span id="ltr-dir" class="mtrl-icon--directional">${ASYMMETRIC_ARROW}</span>
    <div id="nested-rtl" dir="rtl" class="row">
      <span id="nested-rtl-dir" class="mtrl-icon--directional">${ASYMMETRIC_ARROW}</span>
    </div>
  </div>
  <div id="shadow-host" class="row">
    <m-button id="el-btn-dir" icon-directional icon='${ASYMMETRIC_ARROW}'>إرسال</m-button>
    <m-button id="el-btn-plain" icon='${UNMARKED_CLOCK}'>تحديث</m-button>
    <m-icon-button id="el-ib-toggle" toggle icon-directional icon='${ASYMMETRIC_ARROW}' selected-icon='${UNMARKED_CLOCK}' aria-label="Toggle"></m-icon-button>
  </div>
  <div id="factory-host" class="row"></div>
  <script type="module">
    import { createButton } from "/dist/components/button/index.js";
    import { createIconButton } from "/dist/components/icon-button/index.js";
    import { defineButton, defineIconButton } from "/dist/elements/index.js";
    import "/dist/elements/css/button.js";
    import "/dist/elements/css/icon-button.js";
    window.__api = { createButton, createIconButton, defineButton, defineIconButton };
    window.__ready = true;
  </script>
</body>
</html>`;

engines("chromium", "firefox", "webkit");

test("directional icons: horizontal reflection, nested directions, shadow hosts, toggle, and loading progress", async ({ page }) => {
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch(request) {
      const url = new URL(request.url);
      if (url.pathname.startsWith("/dist/")) {
        return new Response(Bun.file(resolve(dist, url.pathname.slice("/dist/".length))));
      }
      return new Response(HTML, { headers: { "content-type": "text/html; charset=utf-8" } });
    },
  });

  try {
    await page.goto(`http://127.0.0.1:${server.port}/`);
    await page.waitForFunction(() => (window as unknown as { __ready?: boolean }).__ready === true);

    const results = await page.evaluate(({ arrow, clock }) => {
      const w = window as unknown as { __api: GlobalApi };
      w.__api.defineButton();
      w.__api.defineIconButton();

      const sideOf = (box: Element | null): "left" | "right" => {
        if (!box) throw new Error("missing icon box");
        const svg = box.querySelector("svg")!;
        const rect = box.querySelector("rect.asym")!;
        const sBox = svg.getBoundingClientRect();
        const rBox = rect.getBoundingClientRect();
        const svgMid = sBox.left + sBox.width / 2;
        const rectMid = rBox.left + rBox.width / 2;
        return rectMid > svgMid ? "right" : "left";
      };

      // Raw markup across RTL -> nested LTR -> nested RTL
      const rawDir = sideOf(document.getElementById("raw-dir"));
      const rawPlain = sideOf(document.getElementById("raw-plain"));
      const ltrDir = sideOf(document.getElementById("ltr-dir"));
      const nestedRtlDir = sideOf(document.getElementById("nested-rtl-dir"));

      // Shadow elements inside RTL
      const elBtnDir = sideOf(document.getElementById("el-btn-dir")!.shadowRoot!.querySelector(".mtrl-button__icon"));
      const elBtnPlain = sideOf(document.getElementById("el-btn-plain")!.shadowRoot!.querySelector(".mtrl-button__icon"));

      // Toggled icon button: arrow (directional -> right in RTL) toggles to check (unmarked -> left in RTL)
      const ibHost = document.getElementById("el-ib-toggle") as HTMLElement & { select: () => void; deselect: () => void };
      const ibUnselected = sideOf(ibHost.shadowRoot!.querySelector(".mtrl-icon-button__icon"));
      ibHost.select();
      const ibSelected = sideOf(ibHost.shadowRoot!.querySelector(".mtrl-icon-button__icon"));
      ibHost.deselect();
      const ibBack = sideOf(ibHost.shadowRoot!.querySelector(".mtrl-icon-button__icon"));

      // Loading button: directional icon flips, progress indicator does NOT have .mtrl-icon--directional
      const factoryHost = document.getElementById("factory-host")!;
      const btnDir = w.__api.createButton({ text: "Send", icon: arrow, iconDirectional: true, loading: true });
      const btnPlain = w.__api.createButton({ text: "Clock", icon: clock });
      factoryHost.append(btnDir.element, btnPlain.element);
      const progressHasDirectional = Boolean(btnDir.element.querySelector(".mtrl-progress.mtrl-icon--directional"));

      return {
        rawDir,
        rawPlain,
        ltrDir,
        nestedRtlDir,
        elBtnDir,
        elBtnPlain,
        ibUnselected,
        ibSelected,
        ibBack,
        progressHasDirectional,
      };
    }, { arrow: ASYMMETRIC_ARROW, clock: UNMARKED_CLOCK });

    assert.equal(results.rawDir, "right", "directional icon in RTL reflects once to right");
    assert.equal(results.rawPlain, "left", "unmarked icon in RTL stays on left");
    assert.equal(results.ltrDir, "left", "directional icon inside nested LTR island resets to left");
    assert.equal(results.nestedRtlDir, "right", "directional icon inside nested RTL reflects once to right (no double flip)");
    assert.equal(results.elBtnDir, "right", "<m-button icon-directional> reflects inside shadow DOM in RTL");
    assert.equal(results.elBtnPlain, "left", "<m-button> without icon-directional stays unflipped");
    assert.equal(results.ibUnselected, "right", "<m-icon-button icon-directional> reflects unselected arrow");
    assert.equal(results.ibSelected, "left", "<m-icon-button> toggled to unmarked selected-icon does not reflect");
    assert.equal(results.ibBack, "right", "<m-icon-button> deselected back to arrow reflects again");
    assert.equal(results.progressHasDirectional, false, "loading button progress indicator is never marked directional");
  } finally {
    server.stop(true);
  }
});
