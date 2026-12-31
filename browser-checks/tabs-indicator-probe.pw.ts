// Diagnostic only: compare native and measured indicator motion on the same row.
import { resolve } from "node:path";
import { compile, Logger } from "sass";
import { engines, test } from "./fixtures";

const root = resolve(import.meta.dir, "..");
let script: string;
let css: string;

engines("chromium", "firefox", "webkit");

test.beforeAll(async () => {
  const bundle = await Bun.build({
    entrypoints: ["tabs-probe-entry.ts"],
    target: "browser",
    format: "iife",
    plugins: [{
      name: "tabs-probe",
      setup(build) {
        build.onResolve({ filter: /^tabs-probe-entry/ }, () => ({ path: resolve(root, "tabs-probe-entry.ts") }));
        build.onLoad({ filter: /tabs-probe-entry\.ts$/ }, () => ({
          loader: "ts",
          contents: `import createTabs from ${JSON.stringify(resolve(root, "src/components/tabs/index.ts"))}; Object.assign(window, { createTabs });`,
        }));
      },
    }],
  });
  if (!bundle.success) throw new Error(String(bundle.logs));
  script = await bundle.outputs[0]!.text();
  css = compile(resolve(root, "src/styles/main.scss"), { loadPaths: [resolve(root, "src/styles")], logger: Logger.silent }).css;
});

test("tabs indicator motion probe", async ({ launchBrowser, browserName }) => {
  test.setTimeout(30_000);
  const browser = await launchBrowser();
  console.log(`${browserName} ${browser.version()}`);
  try {
    for (const mode of ["auto", "measured"] as const) {
      for (const row of ["fixed-ltr", "scrollable-ltr", "scrollable-rtl"] as const) {
        for (const insert of [false, true]) {
          const page = await browser.newPage({ viewport: { width: 420, height: 300 }, reducedMotion: "no-preference" });
          try {
            const dir = row.endsWith("rtl") ? "rtl" : "ltr";
            await page.setContent(`<!doctype html><html data-theme="baseline" dir="${dir}"><body style="margin:0"></body></html>`);
            // Force both halves of the fallback, as in tabs-indicator-scroll.pw.ts.
            await page.addStyleTag({ content: mode === "measured" ? css.replaceAll("(anchor-name: --a)", "(anchor-name-missing: --a)") : css });
            await page.addScriptTag({ content: script });
            page.on("console", message => {
              if (message.text().startsWith("tabs: ")) console.log(message.text());
            });
            await page.evaluate(async ({ mode, row, insert, browserName }) => {
              const { createTabs } = window as unknown as { createTabs: typeof import("../src/components/tabs").default };
              if (mode === "measured") CSS.supports = () => false;
              const path = CSS.supports("anchor-name", "none") ? "anchor" : "measured";
              const tabs = createTabs({
                scrollable: row !== "fixed-ltr",
                tabs: Array.from({ length: 4 }, (_, i) => ({ text: `Tab ${i}`, value: `s${i}`, state: i === 0 ? "active" : "inactive" })),
              });
              document.body.append(tabs.element);
              const indicator = tabs.getIndicator!().element;
              const target = tabs.getTabs()[3]!.element;
              const label = target.querySelector(".mtrl-button__text")!;
              const scroller = tabs.element.querySelector<HTMLElement>(".mtrl-tabs__scroll") ?? tabs.element;
              scroller.style.scrollBehavior = "auto";
              const events: string[] = [];
              for (const type of ["transitionrun", "transitionend", "transitioncancel"]) {
                indicator.addEventListener(type, event => {
                  if (event.target === indicator) events.push(`${type}:${(event as TransitionEvent).propertyName}`);
                });
              }
              const center = (node: Element) => {
                const box = node.getBoundingClientRect();
                return box.left + box.width / 2;
              };
              const read = (phase: string) => {
                const style = getComputedStyle(indicator);
                const distance = center(indicator) - center(label);
                console.log(`tabs: ${browserName} ${mode}/${path} ${row} ${insert ? "insert" : "control"} ${phase} ` +
                  `indicator-label=${distance.toFixed(3)} scrollLeft=${scroller.scrollLeft} overflow=${scroller.scrollWidth - scroller.clientWidth} ` +
                  `left=${style.left} transform=${style.transform} transition=${style.transitionProperty}/${style.transitionDuration} ` +
                  `events=${events.splice(0).join("|") || "-"}`);
              };
              await new Promise<void>(resolve => setTimeout(resolve, 300));
              read("before");
              target.click();
              read("click");
              // Never wait for a particular gap or transition event. A jump or
              // missing frames must still leave a settled reading in the log.
              await new Promise<void>(resolve => {
                let count = 0;
                let frame = 0;
                const sample = () => {
                  count++;
                  if (count <= 3 || count === 10) read(`frame${count}`);
                  if (count === 1 && insert) {
                    const added = tabs.getTabs()[0]!.element.cloneNode(true) as HTMLElement;
                    added.removeAttribute("id");
                    target.before(added);
                    read("inserted");
                  }
                  if (count < 10) frame = requestAnimationFrame(sample);
                };
                frame = requestAnimationFrame(sample);
                setTimeout(() => {
                  cancelAnimationFrame(frame);
                  resolve();
                }, 1000);
              });
              read("settled");
              if (row === "scrollable-rtl") {
                scroller.scrollLeft = scroller.scrollLeft === 0 ? -20 : 0;
                await new Promise<void>(resolve => setTimeout(resolve, 100));
                read("scrolled");
              }
            }, { mode, row, insert, browserName });
          } finally {
            await page.close();
          }
        }
      }
    }
  } finally {
    await browser.close();
  }
});
