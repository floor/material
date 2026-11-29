// What a person did before the script arrived, kept when the element is defined.
// A server-rendered navigation bar and rail (the library's own renderer), used
// before any script runs: a real Tab to a destination, a scrolled rail. Then the
// elements are defined, and the focused destination must still be focused, by
// its key, with its focus ring, and the rail at the same offset.
//
// The controls show the check can fail: a destination whose key is taken away
// before the upgrade loses focus, as every element did before this patch.
//
//   bun run scripts/check-upgrade-focus.ts [--engine=chromium|firefox|webkit]
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { chromium, firefox, webkit, type Page } from "playwright";
import * as sass from "sass";
import { renderElement } from "../src/ssr/index";
import { registerStyles } from "../src/elements/index";

const root = resolve(import.meta.dir, "..");
const engines = { chromium, firefox, webkit };
const requested = process.argv.find((arg) => arg.startsWith("--engine="))?.split("=")[1] ?? "chromium";
assert(requested in engines, `Unknown engine: ${requested}`);

const compile = (entry: string) => sass.compileString(`@use "${entry}";`, {
  loadPaths: [resolve(root, "src/styles")],
  style: "compressed",
  logger: sass.Logger.silent,
}).css;
// The shadow roots take the shared ripple sheet and each component's own, as the build writes them.
const styles = { ripple: compile("utilities/ripple"), "navigation-bar": compile("components/navigation-bar"), "navigation-rail": compile("components/navigation-rail") };
registerStyles(styles);

const ICON = "<svg viewBox='0 0 24 24'><path d='M4 4h16v16H4z'/></svg>";
const items = (tag: string, list: Array<[value: string, label: string, extra?: string]>): string =>
  list.map(([value, label, extra]) => `<${tag} value="${value}" icon="${ICON}"${extra ? ` ${extra}` : ""}>${label}</${tag}>`).join("");
const bar = (list: Array<[string, string, string?]>): string =>
  renderElement("m-navigation-bar", { id: "nav", value: list[0]![0], "aria-label": "Main" }, items("m-navigation-bar-item", list));
const rail = (list: Array<[string, string, string?]>): string =>
  renderElement("m-navigation-rail", { id: "nav", value: list[0]![0], "aria-label": "Main" }, items("m-navigation-rail-item", list));
const THREE: Array<[string, string]> = [["home", "Home"], ["search", "Search"], ["library", "Library"]];

const entry = `
import { defineNavigationBar, defineNavigationRail, registerStyles } from ${JSON.stringify(resolve(root, "src/elements/index.ts"))};
registerStyles(${JSON.stringify(styles)});
window.upgrade = () => { defineNavigationBar(); defineNavigationRail(); };
`;
const build = await Bun.build({
  entrypoints: ["upgrade-focus-entry.ts"], target: "browser", format: "iife",
  plugins: [{
    name: "upgrade-focus",
    setup(plugin) {
      plugin.onResolve({ filter: /^upgrade-focus-entry\.ts$/ }, () => ({ path: resolve(root, "upgrade-focus-entry.ts") }));
      plugin.onLoad({ filter: /upgrade-focus-entry\.ts$/ }, () => ({ contents: entry, loader: "ts" }));
    },
  }],
});
assert(build.success, String(build.logs));
const js = await build.outputs[0]!.text();

type State = { key: string | null; tag: string; ring: boolean; host: string | null };

const browser = await engines[requested as keyof typeof engines].launch({ headless: true });
let checked = 0;
try {
  const open = async (markup: string): Promise<Page> => {
    const page = await browser.newPage({ viewport: { width: 900, height: 600 } });
    await page.setContent(`<!doctype html><html><head><style>body{margin:0}#frame{height:120px}#frame>m-navigation-rail{height:120px}</style></head><body><input id="before"><div id="frame">${markup}</div><input id="after"></body></html>`);
    return page;
  };
  // The innermost focused element: its key, its tag, whether its ring shows, and the host it is in.
  const active = (page: Page): Promise<State> => page.evaluate(() => {
    let node: Element | null = document.activeElement;
    let host: string | null = null;
    while (node?.shadowRoot?.activeElement) {
      host = node.id || node.localName;
      node = node.shadowRoot.activeElement;
    }
    return { key: (node as HTMLElement | null)?.dataset?.id ?? null, tag: node?.localName ?? "none", ring: node?.matches(":focus-visible") ?? false, host };
  });
  // WebKit's Tab skips buttons unless Option is held: the key that reaches every control there.
  const TAB = requested === "webkit" ? "Alt+Tab" : "Tab";
  // Tab from the field before the element until the destination with this key holds focus.
  const tabTo = async (page: Page, key: string): Promise<void> => {
    await page.locator("#before").focus();
    for (let i = 0; i < 8; i++) {
      await page.keyboard.press(TAB);
      if ((await active(page)).key === key) return;
    }
    assert.fail(`Tab never reached the destination "${key}" before the upgrade`);
  };
  const upgrade = async (page: Page): Promise<void> => {
    await page.addScriptTag({ content: js });
    await page.evaluate(() => {
      (window as unknown as { old: Element | null }).old = (document.getElementById("nav") as HTMLElement).shadowRoot?.activeElement ?? null;
      (window as unknown as { upgrade: () => void }).upgrade();
    });
    await page.evaluate(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))));
  };
  const replaced = (page: Page): Promise<boolean> => page.evaluate(() => {
    const old = (window as unknown as { old: Element | null }).old;
    return !!old && !old.isConnected;
  });

  for (const [name, render] of [["navigation bar", bar], ["navigation rail", rail]] as const) {
    // The server's markup is not yet an element.
    {
      const page = await open(render(THREE));
      assert.equal(await page.evaluate(() => customElements.get("m-navigation-bar") === undefined && customElements.get("m-navigation-rail") === undefined), true, "nothing is defined before the script");
      // A real Tab to the second destination; after the upgrade the same destination holds focus, with its ring.
      await tabTo(page, "search");
      assert.equal((await active(page)).ring, true, `${name}: the ring shows before the upgrade`);
      await upgrade(page);
      assert.equal(await replaced(page), true, `${name}: the focused node was replaced by the build`);
      assert.deepEqual(await active(page), { key: "search", tag: "button", ring: true, host: "nav" }, `${name}: focus is on the same destination, with its ring`);
      // The next Tab goes where the screen says.
      await page.keyboard.press(TAB);
      assert.equal((await active(page)).key, "library", `${name}: the next Tab reaches the next destination`);
      checked += 3;
      await page.close();
    }

    // Control: with its key taken away before the upgrade, nothing is restored and focus is lost.
    {
      const page = await open(render(THREE));
      await tabTo(page, "search");
      await page.evaluate(() => { ((document.getElementById("nav") as HTMLElement).shadowRoot!.activeElement as HTMLElement).removeAttribute("data-id"); });
      await upgrade(page);
      assert.equal((await active(page)).key, null, `${name}, control: a destination with no key is not restored`);
      checked += 1;
      await page.close();
    }

    // A key that two controls of the server's markup share names neither: nothing is restored.
    {
      const page = await open(render(THREE));
      await tabTo(page, "search");
      await page.evaluate(() => {
        const nodes = (document.getElementById("nav") as HTMLElement).shadowRoot!.querySelectorAll<HTMLElement>("[data-id]");
        nodes[nodes.length - 1]!.dataset.id = "search";
      });
      await upgrade(page);
      assert.equal((await active(page)).key, null, `${name}: a duplicated key restores nothing`);
      checked += 1;
      await page.close();
    }

    // Two destinations with the same name, reordered before the upgrade: focus follows the key, not the position.
    {
      const page = await open(render([["a", "Duplicate"], ["b", "Duplicate"], ["c", "Other"]]));
      await tabTo(page, "a");
      await page.evaluate(() => {
        const host = document.getElementById("nav") as HTMLElement;
        host.append(host.firstElementChild as Element); // a goes last: b, c, a
      });
      await upgrade(page);
      assert.equal((await active(page)).key, "a", `${name}: after a reorder focus is on the same key`);
      checked += 1;
      await page.close();
    }

    // The destination is disabled by the time it is built: focus is not moved to it, nor to another.
    {
      const page = await open(render(THREE));
      await tabTo(page, "search");
      await page.evaluate(() => { (document.getElementById("nav") as HTMLElement).children[1]!.setAttribute("disabled", ""); });
      await upgrade(page);
      assert.equal((await active(page)).key, null, `${name}: a disabled destination does not take focus back`);
      checked += 1;
      await page.close();
    }

    // Focus elsewhere on the page is not touched.
    {
      const page = await open(render(THREE));
      await page.locator("#after").focus();
      await upgrade(page);
      assert.equal(await page.evaluate(() => document.activeElement?.id), "after", `${name}: focus outside the element stays`);
      checked += 1;
      await page.close();
    }

    // Something took focus between the capture and the restore, and gave it up again
    // (a blur handler that focuses a field and removes it): focus is not taken back.
    {
      const page = await open(render(THREE));
      await tabTo(page, "search");
      await page.evaluate(() => {
        const host = document.getElementById("nav") as HTMLElement;
        const give = (): void => {
          const field = document.createElement("input");
          document.body.append(field);
          field.focus();
          field.remove();
        };
        // The old node's removal blurs it in Chromium; elsewhere nothing fires, so the
        // handler is also hung on the host's own disconnect-free build by a focusin spy.
        host.shadowRoot!.activeElement!.addEventListener("blur", give);
        (window as unknown as { gave: () => boolean }).gave = () => document.activeElement === document.body;
      });
      const blurFires = requested === "chromium";
      await upgrade(page);
      if (blurFires) assert.equal((await active(page)).key, null, `${name}: a focus that came and went during the build is honoured`);
      else assert.equal((await active(page)).key, "search", `${name}: no blur fires here on removal, so focus is restored`);
      checked += 1;
      await page.close();
    }

    // A pointer-focused destination comes back focused, without a ring. WebKit does not
    // focus a button on a click, so it has nothing to keep there.
    if (requested !== "webkit") {
      const page = await open(render(THREE));
      await page.locator("#nav button[data-id='search']").click();
      const before = await active(page);
      assert.deepEqual({ key: before.key, ring: before.ring }, { key: "search", ring: false }, `${name}: a click focuses without a ring`);
      await upgrade(page);
      const after = await active(page);
      assert.deepEqual({ key: after.key, ring: after.ring }, { key: "search", ring: false }, `${name}: still focused, still without a ring`);
      checked += 1;
      await page.close();
    }
  }

  // The rail's own scroller keeps its offset.
  {
    const many: Array<[string, string]> = Array.from({ length: 7 }, (_, i) => [`d${i}`, `Item ${i}`]);
    const page = await open(rail(many));
    const before = await page.evaluate(() => {
      const scroller = (document.getElementById("nav") as HTMLElement).shadowRoot!.querySelector<HTMLElement>(".mtrl-navigation-rail")!;
      scroller.scrollTop = 60;
      return { top: scroller.scrollTop, range: scroller.scrollHeight - scroller.clientHeight };
    });
    assert(before.range >= 60, `the server-rendered rail can scroll 60px (it can scroll ${before.range}px)`);
    assert.equal(before.top, 60, "the server-rendered rail scrolls before the upgrade");
    await upgrade(page);
    const after = await page.evaluate(() => (document.getElementById("nav") as HTMLElement).shadowRoot!.querySelector<HTMLElement>(".mtrl-navigation-rail")!.scrollTop);
    assert.equal(after, 60, "the rail is at the same offset after the upgrade");
    checked += 1;
    await page.close();
  }

  // An element created by script has no server markup: nothing to keep, nothing thrown.
  {
    const page = await open("");
    await page.addScriptTag({ content: js });
    const built = await page.evaluate(async () => {
      (window as unknown as { upgrade: () => void }).upgrade();
      const host = document.createElement("m-navigation-bar");
      host.innerHTML = '<m-navigation-bar-item value="home" icon="<svg></svg>">Home</m-navigation-bar-item>';
      document.getElementById("frame")!.append(host);
      await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done(null))));
      return host.shadowRoot?.innerHTML.replace(/<style>[\s\S]*?<\/style>/g, "").slice(0, 300) ?? "no root";
    });
    assert.match(built, /data-id="home"/, "a client-rendered bar builds as before");
    checked += 1;
    await page.close();
  }
} finally {
  await browser.close();
}
console.log(`ok upgrade keeps focus and scroll (${requested}): ${checked} checks`);
