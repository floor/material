import assert from "node:assert/strict";
import { resolve } from "node:path";
import { webkit, type Page } from "playwright";
import { launchChromium } from "./browser-profile";

const dist = resolve("dist");
const html = `<!doctype html><html data-theme="baseline">
<link rel="stylesheet" href="/dist/styles.css">
<style>main{min-height:100vh;padding:150px 80px}</style>
<button id="outside">Outside control</button><main id="stage"></main>
<script type="module">
  import { createFabMenu } from "/dist/components/fab-menu/index.js";
  import { defineFabMenu } from "/dist/elements/fab-menu.js";
  import "/dist/elements/css/fab-menu.js";
  defineFabMenu();
  window.mountFabList = form => {
    const stage = document.querySelector("#stage");
    const events = [];
    if (form === "factory") {
      const component = createFabMenu({ ariaLabel: "Actions", presentation: "list", placement: "none",
        items: [{ id: "one", text: "First action" }, { id: "two", text: "Second action" }] });
      component.on("open", () => events.push("open"));
      component.on("close", () => events.push("close"));
      stage.append(component.element);
      window.fabList = { component, events };
    } else {
      const host = document.createElement("m-fab-menu");
      host.setAttribute("presentation", "list");
      host.setAttribute("placement", "none");
      host.setAttribute("aria-label", "Actions");
      for (const label of ["First action", "Second action"]) {
        const item = document.createElement("m-fab-menu-item");
        item.textContent = label;
        host.append(item);
      }
      host.addEventListener("open", () => events.push("open"));
      host.addEventListener("close", () => events.push("close"));
      stage.append(host);
      window.fabList = { component: host.component, host, events };
    }
    const { component, host } = window.fabList;
    component.fab.id = "fab";
    document.querySelector("#outside").focus();
    window.fabList.read = () => ({
      focus: (host?.shadowRoot?.activeElement || document.activeElement)?.id || "",
      expanded: component.fab.getAttribute("aria-expanded"),
      open: component.isOpen(),
      reflected: host?.hasAttribute("open") ?? null,
      events: [...events],
    });
  };
</script></html>`;
const server = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch(request) {
  const path = new URL(request.url).pathname;
  if (path === "/") return new Response(html, { headers: { "Content-Type": "text/html" } });
  if (path.startsWith("/dist/")) {
    const file = resolve(dist, path.slice(6));
    if (file.startsWith(dist + "/")) return new Response(Bun.file(file));
  }
  return new Response(null, { status: 404 });
} });

interface FabListState {
  focus: string;
  expanded: string | null;
  open: boolean;
  reflected: boolean | null;
  events: string[];
}
declare global {
  interface Window {
    mountFabList: (form: "factory" | "element") => void;
    fabList: { component: { open: () => void }; read: () => FabListState };
  }
}
const read = (page: Page): Promise<FabListState> => page.evaluate(() => window.fabList.read());
const failures: string[] = [];
try {
  for (const engine of ["chromium", "webkit"] as const) {
    const browser = engine === "webkit" ? await webkit.launch() : undefined;
    const context = browser ? await browser.newContext({ reducedMotion: "reduce" }) :
      await launchChromium({ headless: true, reducedMotion: "reduce" });
    try {
      const page = await context.newPage();
      for (const form of ["factory", "element"] as const) {
        for (const opening of ["pointer", "keyboard", "programmatic", "focus moved outside"] as const) {
          await page.goto(server.url.href);
          await page.evaluate(form => window.mountFabList(form), form);
          const fab = page.locator("#fab");
          const flag = (open: boolean) => form === "element" ? open : null;
          if (opening === "pointer" || opening === "focus moved outside") await fab.click();
          else if (opening === "keyboard") await fab.press("Enter");
          else await page.evaluate(() => window.fabList.component.open());
          const opened = await read(page);
          assert.deepEqual({ ...opened, focus: "" }, {
            focus: "", expanded: "true", open: true, reflected: flag(true), events: ["open"],
          });
          if (opening === "focus moved outside") await page.locator("#outside").focus();
          await page.keyboard.press("Escape");
          const closed = await read(page);
          const label = `${engine} ${form} ${opening}`;
          if (opening === "programmatic" || opening === "focus moved outside") {
            assert.deepEqual(closed, { ...opened, focus: "outside" }, label + " leaves unrelated focus and Escape alone");
          } else {
            const expected = { focus: "fab", expanded: "false", open: false, reflected: flag(false), events: ["open", "close"] };
            if (opened.focus !== "fab" || JSON.stringify(closed) !== JSON.stringify(expected)) {
              failures.push(`${label}: before Escape ${JSON.stringify(opened)}, after ${JSON.stringify(closed)}`);
              continue;
            }
          }
          console.log(label + " passed");
        }
      }
    } finally {
      await context.close();
      await browser?.close();
    }
  }
} finally { server.stop(true); }

assert.deepEqual(failures, []);
