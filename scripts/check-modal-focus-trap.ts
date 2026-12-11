#!/usr/bin/env bun
/**
 * Accessibility check for #1510: Tab and Shift+Tab inside modal navigation
 * rail, modal date picker dialog, and modal time picker dialog stay inside
 * the open surface and wrap at both ends across Chromium, Firefox and WebKit,
 * while Escape still returns focus to the trigger.
 *
 * Build first (`bun run build`), then run `bun run scripts/check-modal-focus-trap.ts`.
 */
import { firefox, webkit, type Browser, type BrowserContext } from "playwright";
import { launchChromium } from "./browser-profile";

interface SurfaceResult {
  engine: string;
  surface: string;
  stopCount: number;
  tabFromLast: { inSurface: boolean; wrapped: boolean; active: string };
  shiftTabFromFirst: { inSurface: boolean; wrapped: boolean; active: string };
  escapeReturned: boolean;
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
  <button id="outside-before" type="button">Outside before</button>
  <button id="trigger-rail" type="button">Open rail</button>
  <button id="trigger-datepicker" type="button">Open datepicker</button>
  <button id="trigger-timepicker" type="button">Open timepicker</button>
  <div id="mount"></div>
  <button id="outside-after" type="button">Outside after</button>
  <script type="module">
    import createNavigationRail from "/dist/components/navigation-rail/index.js";
    import createDatePicker from "/dist/components/datepicker/index.js";
    import createTimePicker from "/dist/components/timepicker/index.js";

    const mount = document.getElementById("mount");

    const rail = createNavigationRail({
      layout: "modal",
      items: [
        { id: "home", label: "Home", icon: "<span>H</span>" },
        { id: "search", label: "Search", icon: "<span>S</span>" },
        { id: "library", label: "Library", icon: "<span>L</span>" },
      ],
    });
    mount.append(rail.element);

    const datepicker = createDatePicker({
      variant: "modal",
      label: "Date",
      value: new Date(2026, 5, 15),
    });
    mount.append(datepicker.element);

    const timepicker = createTimePicker({
      value: "09:30",
    });
    mount.append(timepicker.element);

    window.__surfaces = {
      "navigation-rail": {
        trigger: document.getElementById("trigger-rail"),
        open: () => rail.expand(),
        close: () => rail.collapse(),
        dialog: () => rail.element,
      },
      "datepicker": {
        trigger: document.getElementById("trigger-datepicker"),
        open: () => datepicker.open(),
        close: () => datepicker.close(),
        dialog: () => datepicker.element.querySelector("dialog"),
      },
      "timepicker": {
        trigger: document.getElementById("trigger-timepicker"),
        open: () => timepicker.open(),
        close: () => timepicker.close(),
        dialog: () => timepicker.element.querySelector("dialog"),
      },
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

interface SurfaceHandle {
  trigger: HTMLButtonElement;
  open: () => void;
  close: () => void;
  dialog: () => HTMLElement | null;
}
interface SurfacesWindow {
  __surfaces: Record<string, SurfaceHandle>;
  __ready?: boolean;
}

async function runEngine(name: string, launch: () => Promise<Browser | BrowserContext>): Promise<{ results: SurfaceResult[]; failures: string[] }> {
  const results: SurfaceResult[] = [];
  const failures: string[] = [];
  const browser = await launch();
  try {
    const page = await browser.newPage();
    page.on("pageerror", err => failures.push(`${name} [pageerror]: ${err.message}`));
    await page.goto(baseUrl, { waitUntil: "networkidle" });
    await page.waitForFunction(() => (window as unknown as SurfacesWindow).__ready === true);

    for (const surface of ["navigation-rail", "datepicker", "timepicker"] as const) {
      // Focus trigger and open the modal surface.
      const stopCount = await page.evaluate((key) => {
        const s = (window as unknown as SurfacesWindow).__surfaces[key];
        s.trigger.focus();
        s.open();
        const dialog = s.dialog();
        if (!dialog) return 0;
        const stops = [...dialog.querySelectorAll<HTMLElement>("button, a[href], input, select, textarea, [tabindex]")]
          .filter(el => el.tabIndex >= 0 && !el.matches(':disabled, [aria-disabled="true"], [aria-hidden="true"]') && el.getClientRects().length > 0);
        return stops.length;
      }, surface);

      if (stopCount < 2) {
        failures.push(`${name} [${surface}]: expected >= 2 focusable stops, got ${stopCount}`);
      }

      // 1. Focus the LAST focusable stop inside the dialog, then press Tab.
      await page.evaluate((key) => {
        const dialog = (window as unknown as SurfacesWindow).__surfaces[key].dialog()!;
        const stops = [...dialog.querySelectorAll<HTMLElement>("button, a[href], input, select, textarea, [tabindex]")]
          .filter(el => el.tabIndex >= 0 && !el.matches(':disabled, [aria-disabled="true"], [aria-hidden="true"]') && el.getClientRects().length > 0);
        stops.at(-1)?.focus();
      }, surface);
      await page.keyboard.press("Tab");
      const tabFromLast = await page.evaluate((key) => {
        const dialog = (window as unknown as SurfacesWindow).__surfaces[key].dialog()!;
        const stops = [...dialog.querySelectorAll<HTMLElement>("button, a[href], input, select, textarea, [tabindex]")]
          .filter(el => el.tabIndex >= 0 && !el.matches(':disabled, [aria-disabled="true"], [aria-hidden="true"]') && el.getClientRects().length > 0);
        const ae = document.activeElement as HTMLElement | null;
        const desc = ae ? `${ae.tagName.toLowerCase()}${ae.id ? `#${ae.id}` : ""}${ae.className ? `.${String(ae.className).trim().split(/\s+/)[0]}` : ""}` : "null";
        return {
          inSurface: Boolean(ae && dialog.contains(ae)),
          wrapped: Boolean(ae && ae === stops[0]),
          active: desc,
        };
      }, surface);

      // 2. Focus the FIRST focusable stop inside the dialog, then press Shift+Tab.
      await page.evaluate((key) => {
        const dialog = (window as unknown as SurfacesWindow).__surfaces[key].dialog()!;
        const stops = [...dialog.querySelectorAll<HTMLElement>("button, a[href], input, select, textarea, [tabindex]")]
          .filter(el => el.tabIndex >= 0 && !el.matches(':disabled, [aria-disabled="true"], [aria-hidden="true"]') && el.getClientRects().length > 0);
        stops[0]?.focus();
      }, surface);
      await page.keyboard.press("Shift+Tab");
      const shiftTabFromFirst = await page.evaluate((key) => {
        const dialog = (window as unknown as SurfacesWindow).__surfaces[key].dialog()!;
        const stops = [...dialog.querySelectorAll<HTMLElement>("button, a[href], input, select, textarea, [tabindex]")]
          .filter(el => el.tabIndex >= 0 && !el.matches(':disabled, [aria-disabled="true"], [aria-hidden="true"]') && el.getClientRects().length > 0);
        const ae = document.activeElement as HTMLElement | null;
        const desc = ae ? `${ae.tagName.toLowerCase()}${ae.id ? `#${ae.id}` : ""}${ae.className ? `.${String(ae.className).trim().split(/\s+/)[0]}` : ""}` : "null";
        return {
          inSurface: Boolean(ae && dialog.contains(ae)),
          wrapped: Boolean(ae && ae === stops.at(-1)),
          active: desc,
        };
      }, surface);

      // 3. Escape closes and returns focus to trigger.
      await page.keyboard.press("Escape");
      const escapeReturned = await page.evaluate((key) => {
        const s = (window as unknown as SurfacesWindow).__surfaces[key];
        const returned = document.activeElement === s.trigger;
        // Ensure closed before next surface
        s.close();
        return returned;
      }, surface);

      results.push({ engine: name, surface, stopCount, tabFromLast, shiftTabFromFirst, escapeReturned });

      if (!tabFromLast.inSurface || !tabFromLast.wrapped) {
        failures.push(`${name} [${surface}] Tab from last: in=${tabFromLast.inSurface} wrapped=${tabFromLast.wrapped} active=${tabFromLast.active}`);
      }
      if (!shiftTabFromFirst.inSurface || !shiftTabFromFirst.wrapped) {
        failures.push(`${name} [${surface}] Shift+Tab from first: in=${shiftTabFromFirst.inSurface} wrapped=${shiftTabFromFirst.wrapped} active=${shiftTabFromFirst.active}`);
      }
      if (!escapeReturned) {
        failures.push(`${name} [${surface}] Escape did not return focus to trigger`);
      }
    }
  } finally {
    await browser.close();
  }
  return { results, failures };
}

const allResults: SurfaceResult[] = [];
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

console.log("| Engine | Surface | Stops | Tab from last | Shift+Tab from first | Escape return |");
console.log("| --- | --- | ---: | --- | --- | --- |");
for (const r of allResults) {
  const t = `${r.tabFromLast.inSurface ? "in" : "OUT"} (${r.tabFromLast.wrapped ? "wrapped" : "no-wrap"}: ${r.tabFromLast.active})`;
  const st = `${r.shiftTabFromFirst.inSurface ? "in" : "OUT"} (${r.shiftTabFromFirst.wrapped ? "wrapped" : "no-wrap"}: ${r.shiftTabFromFirst.active})`;
  console.log(`| ${r.engine} | ${r.surface} | ${r.stopCount} | ${t} | ${st} | ${r.escapeReturned ? "trigger" : "NO"} |`);
}

if (allFailures.length) {
  for (const line of allFailures) console.error(`FAIL ${line}`);
  process.exit(1);
}
console.log("Passed modal focus trap check for navigation-rail, datepicker and timepicker in Chromium, Firefox and WebKit.");
