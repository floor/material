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
import * as sass from "sass";
import { renderElement } from "../src/ssr/index";
import { registerStyles } from "../src/elements/index";
import { engines, test, type Page } from "./fixtures";

const root = resolve(import.meta.dir, "..");
// removed: assert(requested in engines, `Unknown engine: ${requested}`);

const compile = (entry: string) => sass.compileString(`@use "${entry}";`, {
  loadPaths: [resolve(root, "src/styles")],
  style: "compressed",
  logger: sass.Logger.silent,
}).css;

const ICON = "<svg viewBox='0 0 24 24'><path d='M4 4h16v16H4z'/></svg>";
const items = (tag: string, list: Array<[value: string, label: string, extra?: string]>): string =>
  list.map(([value, label, extra]) => `<${tag} value="${value}" icon="${ICON}"${extra ? ` ${extra}` : ""}>${label}</${tag}>`).join("");
const bar = (list: Array<[string, string, string?]>): string =>
  renderElement("m-navigation-bar", { id: "nav", value: list[0]![0], "aria-label": "Main" }, items("m-navigation-bar-item", list));
const rail = (list: Array<[string, string, string?]>): string =>
  renderElement("m-navigation-rail", { id: "nav", value: list[0]![0], "aria-label": "Main" }, items("m-navigation-rail-item", list));
const THREE: Array<[string, string]> = [["home", "Home"], ["search", "Search"], ["library", "Library"]];

type State = { key: string | null; tag: string; ring: boolean; host: string | null };

let js: string;

// The script ran in all three engines: package.json runs it bare, with
// --engine=firefox and with --engine=webkit.
engines("chromium", "firefox", "webkit");

test.beforeAll(async () => {
  // The shadow roots take the shared ripple sheet and each component's own, as the build writes them.
  const styles = { ripple: compile("utilities/ripple"), "navigation-bar": compile("components/navigation-bar"), "navigation-rail": compile("components/navigation-rail") };
  registerStyles(styles);

  const entry = `
import { defineNavigationBar, defineNavigationRail, registerStyles } from ${JSON.stringify(resolve(root, "src/elements/index.ts"))};
registerStyles(${JSON.stringify(styles)});
window.upgrade = () => { defineNavigationBar(); defineNavigationRail(); };
`;
  const build = await Bun.build({
    entrypoints: ["upgrade-focus-entry.ts"], target: "browser", format: "iife",
    define: { "process.env.NODE_ENV": "process.env.NODE_ENV" },
    plugins: [{
      name: "upgrade-focus",
      setup(plugin) {
        plugin.onResolve({ filter: /^upgrade-focus-entry\.ts$/ }, () => ({ path: resolve(root, "upgrade-focus-entry.ts") }));
        plugin.onLoad({ filter: /upgrade-focus-entry\.ts$/ }, () => ({ contents: entry, loader: "ts" }));
      },
    }],
  });
  assert(build.success, String(build.logs));
  js = await build.outputs[0]!.text();
});

test("upgrade keeps focus and scroll", async ({ launchBrowser, browserName }) => {
  const browser = await launchBrowser();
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
    const TAB = browserName === "webkit" ? "Alt+Tab" : "Tab";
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

      // The destination is disabled by the time it is built. A link destination: disabled, it is
      // built with no href and the role of a link, still an element focus() can reach (tabindex
      // -1); a disabled button could not be focused at all and would prove nothing. Two checks
      // refuse it here, the role and the disabled state; the next case leaves only the second.
      {
        const page = await open(render([["home", "Home"], ["search", "Search", 'href="#search"'], ["library", "Library"]]));
        await tabTo(page, "search");
        assert.equal((await active(page)).tag, "a", `${name}: the destination is a link`);
        await page.evaluate(() => { (document.getElementById("nav") as HTMLElement).children[1]!.setAttribute("disabled", ""); });
        await upgrade(page);
        assert.equal(await page.evaluate(() => (document.getElementById("nav") as HTMLElement).shadowRoot!.querySelector("[data-id='search']")?.getAttribute("aria-disabled")), "true", `${name}: it is built disabled`);
        assert.equal((await active(page)).key, null, `${name}: a disabled destination does not take focus back`);
        checked += 1;
        await page.close();
      }

      // The same, when the server link already carried the role of a link: the tag and the role
      // match the disabled link the build makes, and focus() would accept it (tabindex -1), so
      // only the refusal of a target disabled for assistive technology keeps focus off it.
      {
        const page = await open(render([["home", "Home"], ["search", "Search", 'href="#search"'], ["library", "Library"]]));
        await tabTo(page, "search");
        await page.evaluate(() => {
          const host = document.getElementById("nav") as HTMLElement;
          host.shadowRoot!.querySelector("[data-id='search']")!.setAttribute("role", "link");
          host.children[1]!.setAttribute("disabled", "");
        });
        await upgrade(page);
        const built = await page.evaluate(() => {
          const node = (document.getElementById("nav") as HTMLElement).shadowRoot!.querySelector("[data-id='search']") as HTMLElement;
          return { tag: node.localName, role: node.getAttribute("role"), disabled: node.getAttribute("aria-disabled") };
        });
        assert.deepEqual(built, { tag: "a", role: "link", disabled: "true" }, `${name}: built as a disabled link with the same tag and role`);
        assert.equal((await active(page)).key, null, `${name}: a link disabled for assistive technology does not take focus back`);
        checked += 1;
        await page.close();
      }

      // The key stays and the control under it is another one. A link whose declaration lost
      // its address before the upgrade is built as a button: another tag.
      {
        const page = await open(render([["home", "Home"], ["search", "Search", 'href="#search"'], ["library", "Library"]]));
        await tabTo(page, "search");
        await page.evaluate(() => { (document.getElementById("nav") as HTMLElement).children[1]!.removeAttribute("href"); });
        await upgrade(page);
        assert.equal(await page.evaluate(() => (document.getElementById("nav") as HTMLElement).shadowRoot!.querySelector("[data-id='search']")?.localName), "button", `${name}: it is built as a button`);
        assert.equal((await active(page)).key, null, `${name}: a control with another tag does not take focus back`);
        checked += 1;
        await page.close();
      }

      // And server markup that gave the destination a role the build does not give it (markup
      // from another version of the renderer): the same tag, another role.
      {
        const page = await open(render(THREE));
        await tabTo(page, "search");
        await page.evaluate(() => {
          (document.getElementById("nav") as HTMLElement).shadowRoot!.querySelector("[data-id='search']")!.setAttribute("role", "tab");
        });
        await upgrade(page);
        assert.notEqual(await page.evaluate(() => (document.getElementById("nav") as HTMLElement).shadowRoot!.querySelector("[data-id='search']")?.getAttribute("role")), "tab", `${name}: the build gives it another role`);
        assert.equal((await active(page)).key, null, `${name}: a control with another role does not take focus back`);
        checked += 1;
        await page.close();
      }

      // A control that is not a destination but carries the id of one that the build will
      // create (declared after the server rendered): its key is unique in both trees, so only
      // the component's own class tells it apart. It is not noted, and focus is not moved to
      // the real destination.
      {
        const page = await open(render([["home", "Home"], ["library", "Library"]]));
        await page.evaluate(() => {
          const host = document.getElementById("nav") as HTMLElement;
          const stray = document.createElement("button");
          stray.dataset.id = "search";
          stray.textContent = "Not a destination";
          host.shadowRoot!.append(stray);
          stray.focus();
          const declared = host.firstElementChild!.cloneNode(true) as HTMLElement;
          declared.setAttribute("value", "search");
          declared.textContent = "Search";
          host.append(declared);
        });
        assert.equal((await active(page)).key, "search", `${name}: the stray control holds focus before the upgrade`);
        await upgrade(page);
        assert.equal(await page.evaluate(() => !!(document.getElementById("nav") as HTMLElement).shadowRoot!.querySelector("[data-id='search']")), true, `${name}: the build has a real Search`);
        assert.equal((await active(page)).key, null, `${name}: a control that is not a destination is not restored`);
        checked += 1;
        await page.close();
      }

      // Between the capture and the restore, inside the build. The page hangs a hook on the
      // moment the build appends the new tree to the root: it runs in the same task in every
      // engine, where a blur handler would run in Chromium only.
      const duringBuild = (page: Page, what: "takes focus and gives it up" | "takes focus and gives it up, hidden from the document" | "takes focus and keeps it, hidden from the window" | "fires a made-up focusin"): Promise<void> =>
        page.evaluate((what: string) => {
          const root = (document.getElementById("nav") as HTMLElement).shadowRoot as ShadowRoot;
          const append = root.append.bind(root);
          if (what.includes("hidden from the window")) {
            // The stated bound of the listener: one added to the window first, in capture, hides the event.
            window.addEventListener("focusin", (event) => event.stopImmediatePropagation(), true);
          }
          if (what.includes("hidden from the document")) {
            // A listener added before the library's, on the document in capture, that stops the event there.
            document.addEventListener("focusin", (event) => event.stopImmediatePropagation(), true);
          }
          root.append = (...nodes: Array<Node | string>): void => {
            append(...nodes);
            if (what.startsWith("fires")) {
              window.dispatchEvent(new FocusEvent("focusin"));
              document.dispatchEvent(new FocusEvent("focusin", { bubbles: true }));
              return;
            }
            const field = document.createElement("input");
            field.id = "taken";
            document.body.append(field);
            field.focus();
            if (!what.includes("keeps it")) field.remove();
          };
        }, what);

      // Something took focus and gave it up again: the page is active at the restore, and focus is not taken back.
      {
        const page = await open(render(THREE));
        await tabTo(page, "search");
        await duringBuild(page, "takes focus and gives it up");
        await upgrade(page);
        assert.equal((await active(page)).key, null, `${name}: a focus that came and went during the build is honoured`);
        checked += 1;
        await page.close();
      }

      // The same, with a listener on the document that stops the event before any later listener there.
      {
        const page = await open(render(THREE));
        await tabTo(page, "search");
        await duringBuild(page, "takes focus and gives it up, hidden from the document");
        await upgrade(page);
        assert.equal((await active(page)).key, null, `${name}: seen from the window, before the document`);
        checked += 1;
        await page.close();
      }

      // Past the listener's bound (the event hidden by an earlier listener on the window), a focus
      // that is still held is still not taken: the restore looks at what is active.
      {
        const page = await open(render(THREE));
        await page.evaluate(() => undefined);
        await tabTo(page, "search");
        await duringBuild(page, "takes focus and keeps it, hidden from the window");
        await upgrade(page);
        assert.equal(await page.evaluate(() => document.activeElement?.id), "taken", `${name}: focus held elsewhere is not taken, even unheard`);
        checked += 1;
        await page.close();
      }

      // A focusin a script made up is not a focus: the handoff goes through.
      {
        const page = await open(render(THREE));
        await tabTo(page, "search");
        await duringBuild(page, "fires a made-up focusin");
        await upgrade(page);
        assert.equal((await active(page)).key, "search", `${name}: a made-up focusin does not drop the handoff`);
        checked += 1;
        await page.close();
      }

      // A pointer-focused destination comes back focused, without a ring. WebKit does not
      // focus a button on a click, so it has nothing to keep there.
      if (browserName !== "webkit") {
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

    // An icon-less <m-navigation-bar-item> or <m-navigation-rail-item> is omitted and warns once per host in development only, naming the item by value or position.
    {
      for (const entryFile of ["src/elements/navigation-bar.ts", "src/elements/navigation-rail.ts"]) {
        const prodBuild = await Bun.build({
          entrypoints: [resolve(root, entryFile)], target: "browser", minify: true,
          define: { "process.env.NODE_ENV": '"production"' },
        });
        assert(prodBuild.success, String(prodBuild.logs));
        const prodCode = await prodBuild.outputs[0]!.text();
        assert(!prodCode.includes("has no icon"), `${entryFile}: production bundle must strip the missing-icon diagnostic`);
      }
      const previousEnv = process.env.NODE_ENV;
      const originalServerWarn = console.warn;
      const ssrWarnings: string[] = [];
      console.warn = (...args: unknown[]) => { ssrWarnings.push(args.map(String).join(" ")); };
      try {
        for (const mode of ["development", undefined, "production"] as const) {
          if (mode === undefined) delete process.env.NODE_ENV;
          else process.env.NODE_ENV = mode;
          const ssrBar = renderElement(
            "m-navigation-bar",
            { value: "home" },
            `<m-navigation-bar-item value="home">Home</m-navigation-bar-item><m-navigation-bar-item value="saved" icon="${ICON}">Saved</m-navigation-bar-item>`,
          );
          const ssrRail = renderElement(
            "m-navigation-rail",
            { value: "inbox" },
            `<m-navigation-rail-item value="inbox">Inbox</m-navigation-rail-item><m-navigation-rail-item value="saved" icon="${ICON}">Saved</m-navigation-rail-item>`,
          );
          assert.match(ssrBar, /data-id="saved"/);
          assert.doesNotMatch(ssrBar, /data-id="home"/);
          assert.match(ssrRail, /data-id="saved"/);
          assert.doesNotMatch(ssrRail, /data-id="inbox"/);
        }
      } finally {
        console.warn = originalServerWarn;
        if (previousEnv === undefined) delete process.env.NODE_ENV;
        else process.env.NODE_ENV = previousEnv;
      }
      assert.deepEqual(ssrWarnings, [], "material/ssr stays silent for icon-less items in every NODE_ENV mode");
      const page = await open("");
      await page.addScriptTag({ content: js });
      const probe = await page.evaluate(async (icon) => {
        const w = window as unknown as { process?: { env: { NODE_ENV: string } }; upgrade: () => void };
        delete w.process;
        w.upgrade();
        const seen: string[] = [];
        const originalWarn = console.warn;
        console.warn = (...args: unknown[]) => { seen.push(args.map(String).join(" ")); };
        try {
          const frame = document.getElementById("frame")!;
          // Native ESM with no process global omits icon-less items and stays silent.
          const rawBar = document.createElement("m-navigation-bar");
          rawBar.innerHTML = `<m-navigation-bar-item value="raw">Raw</m-navigation-bar-item>`;
          const rawRail = document.createElement("m-navigation-rail");
          rawRail.innerHTML = `<m-navigation-rail-item value="raw">Raw</m-navigation-rail-item>`;
          frame.append(rawBar, rawRail);
          await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done(null))));
          const rawCount = seen.length;
          rawBar.remove();
          rawRail.remove();

          w.process = { env: { NODE_ENV: "development" } };
          // Icon supplied in the same task, supplied in a microtask, or host removed before the frame: no warning.
          const sameTaskBar = document.createElement("m-navigation-bar");
          sameTaskBar.innerHTML = `<m-navigation-bar-item value="same-task">Same task</m-navigation-bar-item>`;
          frame.append(sameTaskBar);
          sameTaskBar.querySelector("m-navigation-bar-item")!.setAttribute("icon", icon);

          const microtaskRail = document.createElement("m-navigation-rail");
          microtaskRail.innerHTML = `<m-navigation-rail-item value="microtask">Microtask</m-navigation-rail-item>`;
          frame.append(microtaskRail);
          queueMicrotask(() => {
            microtaskRail.querySelector("m-navigation-rail-item")!.setAttribute("icon", icon);
          });

          const removedBar = document.createElement("m-navigation-bar");
          removedBar.innerHTML = `<m-navigation-bar-item value="removed">Removed</m-navigation-bar-item>`;
          frame.append(removedBar);
          removedBar.remove();

          await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done(null))));
          const transientCount = seen.length;
          sameTaskBar.remove();
          microtaskRail.remove();

          frame.innerHTML = `
          <m-navigation-bar id="bar-val" value="home">
            <m-navigation-bar-item value="home">Home</m-navigation-bar-item>
            <m-navigation-bar-item value="search">Search</m-navigation-bar-item>
            <m-navigation-bar-item value="library" icon="${icon}">Library</m-navigation-bar-item>
          </m-navigation-bar>
          <m-navigation-bar id="bar-pos">
            <m-navigation-bar-item value="home" icon="${icon}">Home</m-navigation-bar-item>
            <m-navigation-bar-item>Search</m-navigation-bar-item>
          </m-navigation-bar>
          <m-navigation-rail id="rail-val" value="inbox">
            <m-navigation-rail-item value="inbox">Inbox</m-navigation-rail-item>
            <m-navigation-rail-item value="sent" icon="${icon}">Sent</m-navigation-rail-item>
          </m-navigation-rail>
          <m-navigation-rail id="rail-pos">
            <m-navigation-rail-item>Inbox</m-navigation-rail-item>
          </m-navigation-rail>
        `;
          await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done(null))));
          // Mutating the same host does not warn a second time.
          const extra = document.createElement("m-navigation-bar-item");
          extra.setAttribute("value", "more");
          extra.textContent = "More";
          document.getElementById("bar-val")!.append(extra);
          await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done(null))));
          const devCount = seen.length;
          w.process = { env: { NODE_ENV: "production" } };
          const prodBar = document.createElement("m-navigation-bar");
          prodBar.innerHTML = `<m-navigation-bar-item value="quiet">Quiet</m-navigation-bar-item>`;
          const prodRail = document.createElement("m-navigation-rail");
          prodRail.innerHTML = `<m-navigation-rail-item>Quiet</m-navigation-rail-item>`;
          frame.append(prodBar, prodRail);
          await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done(null))));
          const ids = (id: string) =>
            [...(document.getElementById(id)?.shadowRoot?.querySelectorAll<HTMLElement>("[data-id]") ?? [])].map((el) => el.dataset.id);
          return {
            rawCount,
            transientCount,
            devCount,
            prodCount: seen.length - devCount,
            seen,
            rendered: {
              barVal: ids("bar-val"),
              barPos: ids("bar-pos"),
              railVal: ids("rail-val"),
              railPos: ids("rail-pos"),
            },
          };
        } finally {
          console.warn = originalWarn;
        }
      }, ICON);
      assert.equal(probe.rawCount, 0, "native ESM without process stays silent");
      assert.equal(probe.transientCount, 0, "same-task icon, microtask icon, and removed host stay silent");
      assert.equal(probe.devCount, 4, `expected 4 development warnings (one per host), got ${probe.devCount}: ${JSON.stringify(probe.seen)}`);
      assert.equal(probe.prodCount, 0, "production mode stays silent");
      assert.match(probe.seen[0] ?? "", /m-navigation-bar.*m-navigation-bar-item.*"home"/);
      assert.match(probe.seen[1] ?? "", /m-navigation-bar.*m-navigation-bar-item.*position 2/);
      assert.match(probe.seen[2] ?? "", /m-navigation-rail.*m-navigation-rail-item.*"inbox"/);
      assert.match(probe.seen[3] ?? "", /m-navigation-rail.*m-navigation-rail-item.*position 1/);
      assert.deepEqual(probe.rendered, { barVal: ["library"], barPos: ["home"], railVal: ["sent"], railPos: [] });
      checked += 1;
      await page.close();
    }
  } finally {
    await browser.close();
  }
  console.log(`ok upgrade keeps focus and scroll (${browserName}): ${checked} checks`);
});
