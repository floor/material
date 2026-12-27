/**
 * Navigation bar horizontal item width across Chromium, Firefox and WebKit.
 *
 * Issue #1422: in horizontal layout (both explicit `itemLayout: "horizontal"`
 * and `itemLayout: "auto"` at >= 600px), items share the full width of the
 * growing bar equally (Compose Material 3 1.5.0 ShortNavigationBar.kt:383
 * default ShortNavigationBarArrangement.EqualWeight: 132dp at 660dp and 168dp
 * at 840dp for 5 items), while a bar under 600px stays vertical.
 *
 * Note on M3 specs vs Compose (read 2026-12-27):
 * - https://m3.material.io/components/navigation-bar/specs ("Measurements")
 *   describes fixed-width horizontal items with extra end space, without a
 *   numeric dp width token.
 * - Compose ShortNavigationBar.kt:383 defaults to equal-width division across
 *   the full bar (132dp / 168dp for 5 items at 660dp / 840dp), which issue
 *   #1422 follows.
 *
 * bun run scripts/check-navigation-bar-horizontal-width.ts
 */
import assert from "node:assert/strict";
import * as sass from "sass";
import { firefox, webkit, type Browser, type BrowserContext } from "playwright";
import { launchChromium } from "./browser-profile";

const css = sass.compileString(`@use 'components/navigation-bar';`, {
  loadPaths: ["src/styles"],
}).css;

const bundle = await Bun.build({
  entrypoints: ["src/components/navigation-bar/index.ts", "src/elements/navigation-bar.ts"],
  naming: "[dir]/[name].[ext]",
  target: "browser",
});
assert(bundle.success, String(bundle.logs));

const toDataUri = async (suffix: string): Promise<string> => {
  const output = bundle.outputs.find((file) => file.path.endsWith(suffix));
  assert(output, `Missing browser bundle: ${suffix}`);
  return `data:text/javascript;base64,${Buffer.from(await output.text()).toString("base64")}`;
};

const factoryUri = await toDataUri("/components/navigation-bar/index.js");
const elementUri = await toDataUri("/elements/navigation-bar.js");

const checkEngine = async (engine: "chromium" | "firefox" | "webkit") => {
  let browser: Browser | undefined;
  let context: BrowserContext;
  if (engine === "chromium") {
    context = await launchChromium({ headless: true, viewport: { width: 1000, height: 600 } });
  } else {
    browser = await (engine === "firefox" ? firefox : webkit).launch({ headless: true });
    context = await browser.newContext({ viewport: { width: 1000, height: 600 } });
  }

  try {
    const page = await context.newPage();
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));

    await page.setContent("<!doctype html><html><body style='margin:0'><div id='host'></div></body></html>");
    await page.addStyleTag({ content: css });
    await page.evaluate(async ({ factoryUri, elementUri, css }) => {
      const factoryMod = await import(factoryUri) as typeof import("../src/components/navigation-bar");
      const elementMod = await import(elementUri) as typeof import("../src/elements/navigation-bar");
      elementMod.defineNavigationBar();
      const w = window as unknown as Record<string, unknown>;
      w.__createNavigationBar = factoryMod.default;
      w.__navCss = css;
    }, { factoryUri, elementUri, css });

    const measure = async (opts: {
      api: "factory" | "element";
      itemLayout: "auto" | "horizontal";
      width: number;
      count: number;
    }) => {
      return await page.evaluate(async ({ api, itemLayout, width, count }) => {
        const w = window as unknown as {
          __createNavigationBar: typeof import("../src/components/navigation-bar").default;
          __navCss: string;
          __cleanup?: () => void;
        };
        w.__cleanup?.();
        const host = document.getElementById("host")!;
        host.replaceChildren();
        host.style.width = `${width}px`;

        const icon = '<svg viewBox="0 0 24 24"><path d="M4 4h16v16H4z"/></svg>';
        const labels = ["Home", "Trips", "Saved", "Profile", "Settings"].slice(0, count);

        let root: HTMLElement;
        if (api === "factory") {
          const bar = w.__createNavigationBar({
            itemLayout,
            ripple: false,
            items: labels.map((label, i) => ({ id: `d${i}`, label, icon, active: i === 0 })),
          });
          host.append(bar.element);
          root = bar.element;
          w.__cleanup = () => bar.destroy();
        } else {
          const el = document.createElement("m-navigation-bar");
          el.setAttribute("item-layout", itemLayout);
          el.setAttribute("value", "d0");
          el.innerHTML = labels
            .map((label, i) => `<m-navigation-bar-item value="d${i}" icon='${icon}'>${label}</m-navigation-bar-item>`)
            .join("");
          host.append(el);
          const style = document.createElement("style");
          style.textContent = w.__navCss;
          el.shadowRoot!.append(style);
          root = el.shadowRoot!.querySelector(".mtrl-navigation-bar") as HTMLElement;
          w.__cleanup = () => el.remove();
        }

        await new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())));

        const barRect = root.getBoundingClientRect();
        const items = [...root.querySelectorAll<HTMLElement>(".mtrl-navigation-bar__item")];
        const first = items[0]!;
        const last = items[items.length - 1]!;
        const content = first.querySelector<HTMLElement>(".mtrl-navigation-bar__content")!;
        const indicator = first.querySelector<HTMLElement>(".mtrl-navigation-bar__indicator")!;
        return {
          barWidth: Math.round(barRect.width * 100) / 100,
          leadingGap: Math.round((first.getBoundingClientRect().left - barRect.left) * 100) / 100,
          trailingGap: Math.round((barRect.right - last.getBoundingClientRect().right) * 100) / 100,
          itemWidths: items.map((item) => Math.round(item.getBoundingClientRect().width * 100) / 100),
          flexDirection: getComputedStyle(content).flexDirection,
          indicatorHeight: Math.round(indicator.getBoundingClientRect().height * 100) / 100,
        };
      }, opts);
    };

    const failures: string[] = [];
    const check = (cond: boolean, msg: string) => {
      if (!cond) failures.push(msg);
    };

    for (const api of ["factory", "element"] as const) {
      // Bar under 600px stays vertical
      const narrow = await measure({ api, itemLayout: "auto", width: 599, count: 5 });
      check(narrow.flexDirection === "column", `${engine} ${api} auto 599px: expected column, got ${narrow.flexDirection}`);
      check(Math.abs(narrow.indicatorHeight - 32) <= 0.5, `${engine} ${api} auto 599px: expected 32px indicator, got ${narrow.indicatorHeight}`);

      // Horizontal layout at 600px, 660px (5 items -> 132px), 840px (5 items -> 168px)
      for (const itemLayout of ["auto", "horizontal"] as const) {
        for (const [width, count] of [[600, 4], [660, 5], [840, 5]] as const) {
          const expected = width / count;
          const m = await measure({ api, itemLayout, width, count });
          const label = `${engine} ${api} ${itemLayout} ${width}px (${count} items)`;
          check(m.flexDirection === "row", `${label}: expected row, got ${m.flexDirection}`);
          check(Math.abs(m.indicatorHeight - 40) <= 0.5, `${label}: expected 40px indicator, got ${m.indicatorHeight}`);
          check(Math.abs(m.leadingGap) <= 0.5, `${label}: expected 0px leading gap, got ${m.leadingGap}px`);
          check(Math.abs(m.trailingGap) <= 0.5, `${label}: expected 0px trailing gap, got ${m.trailingGap}px`);
          for (let i = 0; i < m.itemWidths.length; i += 1) {
            check(
              Math.abs(m.itemWidths[i]! - expected) <= 0.5,
              `${label} item[${i}]: expected ${expected}px, got ${m.itemWidths[i]}px`,
            );
          }
        }
      }
    }

    assert.equal(errors.length, 0, `${engine} pageerror: ${errors.join("\n")}`);
    if (failures.length > 0) {
      console.error(`${engine}: ${failures.length} failure(s):\n  ${failures.slice(0, 6).join("\n  ")}`);
      return failures;
    }
    console.log(`${engine}: <600px vertical, horizontal 600/660/840px fills growing bar equally (150/132/168px) ok`);
    return [];
  } finally {
    await context.close();
    await browser?.close();
  }
};

const allFailures: string[] = [];
for (const engine of ["chromium", "firefox", "webkit"] as const) {
  allFailures.push(...(await checkEngine(engine)));
}

assert.equal(allFailures.length, 0, `Navigation bar horizontal width failed (${allFailures.length} total)`);
console.log("Navigation bar horizontal width check passed.");
