#!/usr/bin/env bun
// scripts/check-svelte-hydration-focus.ts
// Reproduces and verifies #1444: Svelte 5 hydration keeps focus on the element
// that already had it (shadow controls and slotted children), and never gives
// focus to an unfocused page or steals it from an outside control.
//
//   bun run build && bun run scripts/check-svelte-hydration-focus.ts [--engine=chromium|firefox|webkit]

import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import type { BunPlugin } from "bun";
import { chromium, firefox, webkit, type Page } from "playwright";
import { compile, type Warning } from "svelte/compiler";

const root = resolve(import.meta.dir, "..");
const engines = { chromium, firefox, webkit } as const;
type EngineName = keyof typeof engines;
const requested = process.argv.find((arg) => arg.startsWith("--engine="))?.split("=")[1];
assert(!requested || requested in engines, `Unknown engine: ${requested}`);
const runEngines: EngineName[] = requested ? [requested as EngineName] : ["chromium", "firefox", "webkit"];

const ICON = "<svg viewBox='0 0 24 24'><path d='M4 4h16v16H4z'/></svg>";

const appSource = `<script lang="ts">
  import { Button, Switch, TextField, NavigationBar, NavigationBarItem, Card, Dialog } from "material/svelte";
  let checked = $state(true);
  let text = $state("Ada");
  let nav = $state("home");
</script>
<Button id="btn">Save</Button>
<Button id="btn-second">Cancel</Button>
<Switch id="sw" bind:checked aria-label="Wi-Fi" />
<TextField id="tf" label="Name" bind:value={text} />
<NavigationBar id="nav" bind:value={nav} aria-label="Main">
  <NavigationBarItem value="home" icon=${JSON.stringify(ICON)}>Home</NavigationBarItem>
  <NavigationBarItem value="search" icon=${JSON.stringify(ICON)}>Search</NavigationBarItem>
  <NavigationBarItem value="library" icon=${JSON.stringify(ICON)}>Library</NavigationBarItem>
</NavigationBar>
<Card id="card"><input id="slotted-input" value="hello" /><Button id="nested-btn">Nested</Button></Card>
<Dialog id="closed-dialog" headline="Closed"><button id="closed-btn">Inside closed</button></Dialog>
`;

const dir = await mkdtemp(join(tmpdir(), "mtrl-svelte-hydrate-focus-"));
try {
  const virtual: Record<string, { contents: string; loader: "js" | "ts" }> = {
    [resolve(root, "__svelte_hydrate_focus_app.svelte")]: { contents: appSource, loader: "js" },
    [resolve(root, "__svelte_hydrate_focus_server.ts")]: {
      contents: `import "material/ssr/svelte";
import { render } from "svelte/server";
import App from "./__svelte_hydrate_focus_app.svelte";
export const renderBody = (): string => render(App).body;
`,
      loader: "ts",
    },
    [resolve(root, "__svelte_hydrate_focus_client.ts")]: {
      contents: `import { hydrate } from "svelte";
import App from "./__svelte_hydrate_focus_app.svelte";
(window as unknown as { hydrateApp: () => void }).hydrateApp = () => {
  hydrate(App, { target: document.getElementById("root") as HTMLElement });
};
(window as unknown as { __clientLoaded: boolean }).__clientLoaded = true;
`,
      loader: "ts",
    },
  };

  const warnings: string[] = [];
  const sveltePlugin = (generate: "client" | "server"): BunPlugin => ({
    name: "svelte",
    setup(build) {
      build.onResolve({ filter: /__svelte_hydrate_focus_/ }, (args) => ({
        path: resolve(root, args.path.replace(/^\.\//, "")),
      }));
      build.onResolve({ filter: /^material(\/.*)?$/ }, (args) => {
        const sub = args.path === "material" ? "index.js" : args.path.slice("material/".length);
        const target = sub === "svelte" ? "svelte/index.js"
          : sub === "ssr/svelte" ? "ssr/svelte.js"
          : sub.endsWith(".js") || sub.endsWith(".svelte") ? sub
          : `${sub}.js`;
        return { path: resolve(root, "dist", target) };
      });
      build.onLoad({ filter: /__svelte_hydrate_focus_.*\.ts$/ }, ({ path }) => virtual[path]!);
      build.onLoad({ filter: /\.svelte$/ }, async ({ path }) => {
        const source = virtual[path]?.contents ?? await Bun.file(path).text();
        const compiled = compile(source, { filename: path, generate, dev: true });
        for (const warning of compiled.warnings as Warning[]) {
          warnings.push(`${generate} ${warning.filename}:${warning.start?.line ?? 0} [${warning.code}] ${warning.message.split("\n")[0]}`);
        }
        return { contents: compiled.js.code, loader: "js" };
      });
    },
  });

  const bundle = async (entry: string, target: "browser" | "bun"): Promise<string> => {
    const result = await Bun.build({
      entrypoints: [entry],
      target,
      conditions: ["development"],
      plugins: [sveltePlugin(target === "bun" ? "server" : "client")],
    });
    assert(result.success, result.logs.map(String).join("\n"));
    return result.outputs[0]!.text();
  };

  const serverCode = await bundle(resolve(root, "__svelte_hydrate_focus_server.ts"), "bun");
  const serverPath = join(dir, "server.bundle.mjs");
  await Bun.write(serverPath, serverCode);
  const { renderBody } = (await import(serverPath)) as { renderBody: () => string };
  const html = renderBody();
  const clientCode = await bundle(resolve(root, "__svelte_hydrate_focus_client.ts"), "browser");
  assert.deepEqual(warnings, [], `Svelte compile warnings:\n${warnings.join("\n")}`);

  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch(request) {
      if (new URL(request.url).pathname === "/client.js") {
        return new Response(clientCode, { headers: { "Content-Type": "text/javascript" } });
      }
      return new Response(
        `<!doctype html><meta charset="utf-8"><body><input id="before"><div id="root">${html}</div><input id="outside"><script type="module" src="/client.js"></script></body>`,
        { headers: { "Content-Type": "text/html" } },
      );
    },
  });

  type ActiveInfo = {
    docId: string | null;
    docTag: string | null;
    host: string | null;
    tag: string | null;
    role: string | null;
    key: string | null;
    ring: boolean;
  };

  const readActive = (page: Page): Promise<ActiveInfo> => page.evaluate(() => {
    const doc = document.activeElement;
    let node: Element | null = doc;
    let host: string | null = null;
    while (node?.shadowRoot?.activeElement) {
      host = node.id || node.localName;
      node = node.shadowRoot.activeElement;
    }
    return {
      docId: doc?.id || null,
      docTag: doc?.localName ?? null,
      host,
      tag: node?.localName ?? null,
      role: node?.getAttribute("role") ?? null,
      key: (node as HTMLElement | null)?.dataset?.id ?? null,
      ring: node?.matches(":focus-visible") ?? false,
    };
  });

  const settle = (page: Page) => page.evaluate(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))));

  const failures: string[] = [];
  const check = (engine: EngineName, name: string, condition: boolean, detail: string) => {
    if (condition) {
      console.log(`  ok [${engine}] ${name}`);
    } else {
      const msg = `FAIL [${engine}] ${name}: ${detail}`;
      console.log(`  ${msg}`);
      failures.push(msg);
    }
  };

  try {
    for (const engineName of runEngines) {
      const browser = await engines[engineName].launch({ headless: true });
      const TAB = engineName === "webkit" ? "Alt+Tab" : "Tab";
      try {
        const open = async (): Promise<{ page: Page; errors: string[] }> => {
          const page = await browser.newPage({ viewport: { width: 900, height: 600 } });
          const errors: string[] = [];
          page.on("pageerror", (error) => errors.push(error.message));
          page.on("console", (msg) => { if (msg.type() === "error") errors.push(msg.text()); });
          await page.goto(server.url.href);
          await page.waitForFunction(() => (window as unknown as { __clientLoaded?: boolean }).__clientLoaded === true);
          return { page, errors };
        };

        const hydrateAndSettle = async (page: Page) => {
          await page.evaluate(() => (window as unknown as { hydrateApp: () => void }).hydrateApp());
          await settle(page);
        };

        // 1. Button focus via keyboard Tab
        {
          const { page, errors } = await open();
          await page.locator("#before").focus();
          await page.keyboard.press(TAB);
          const before = await readActive(page);
          assert.equal(before.host, "btn", `${engineName}: Tab reached #btn before hydration (got ${JSON.stringify(before)})`);
          assert.equal(before.ring, true, `${engineName}: #btn shows focus ring before hydration`);
          await hydrateAndSettle(page);
          const after = await readActive(page);
          const upgraded = await page.evaluate(() => !!(document.getElementById("btn") as HTMLElement & { component?: unknown }).component);
          check(engineName, "button keeps focus and ring", upgraded && after.host === "btn" && after.tag === "button" && after.ring,
            `upgraded=${upgraded} after=${JSON.stringify(after)} errors=${JSON.stringify(errors)}`);
          await page.close();
        }

        // 1b. Second Button focus (sibling of same custom element tag upgrades first)
        {
          const { page, errors } = await open();
          await page.locator("#before").focus();
          for (let i = 0; i < 6; i++) {
            await page.keyboard.press(TAB);
            if ((await readActive(page)).host === "btn-second") break;
          }
          const before = await readActive(page);
          assert.equal(before.host, "btn-second", `${engineName}: Tab reached #btn-second before hydration (got ${JSON.stringify(before)})`);
          await hydrateAndSettle(page);
          const after = await readActive(page);
          check(engineName, "second button keeps focus and ring", after.host === "btn-second" && after.tag === "button" && after.ring,
            `after=${JSON.stringify(after)} errors=${JSON.stringify(errors)}`);
          await page.close();
        }

        // 2. Switch focus via keyboard Tab
        {
          const { page, errors } = await open();
          await page.locator("#before").focus();
          for (let i = 0; i < 6; i++) {
            await page.keyboard.press(TAB);
            if ((await readActive(page)).host === "sw") break;
          }
          const before = await readActive(page);
          assert.equal(before.host, "sw", `${engineName}: Tab reached #sw before hydration (got ${JSON.stringify(before)})`);
          await hydrateAndSettle(page);
          const after = await readActive(page);
          check(engineName, "switch keeps focus and ring", after.host === "sw" && after.role === "switch" && after.ring,
            `after=${JSON.stringify(after)} errors=${JSON.stringify(errors)}`);
          await page.close();
        }

        // 3. TextField focus, pre-hydration edit and selection
        {
          const { page, errors } = await open();
          await page.locator("#before").focus();
          for (let i = 0; i < 8; i++) {
            await page.keyboard.press(TAB);
            if ((await readActive(page)).host === "tf") break;
          }
          const before = await readActive(page);
          assert.equal(before.host, "tf", `${engineName}: Tab reached #tf before hydration (got ${JSON.stringify(before)})`);
          await page.keyboard.type("!!");
          await page.keyboard.press("ArrowLeft");
          const field = (): Promise<{ value: string | null; start: number | null; end: number | null; active: string | null }> =>
            page.evaluate(() => {
              const host = document.getElementById("tf");
              const input = host?.shadowRoot?.querySelector("input") as HTMLInputElement | null;
              return {
                value: input?.value ?? null,
                start: input?.selectionStart ?? null,
                end: input?.selectionEnd ?? null,
                active: host?.shadowRoot?.activeElement?.localName ?? null,
              };
            });
          const editedBefore = await field();
          assert.equal(editedBefore.value, "Ada!!", `${engineName}: text-field edit applied before hydration`);
          assert.equal(editedBefore.start, 4, `${engineName}: text-field selection before hydration`);
          assert.equal(editedBefore.end, 4, `${engineName}: text-field selection end before hydration`);
          await hydrateAndSettle(page);
          const after = await readActive(page);
          const editedAfter = await field();
          check(engineName, "text-field keeps focus, edit and selection",
            after.host === "tf" && after.tag === "input"
              && editedAfter.value === editedBefore.value
              && editedAfter.start === editedBefore.start && editedAfter.end === editedBefore.end
              && editedAfter.active === "input",
            `after=${JSON.stringify(after)} field=${JSON.stringify(editedAfter)} before=${JSON.stringify(editedBefore)} errors=${JSON.stringify(errors)}`);
          await page.close();
        }

        // 4. NavigationBar second destination ("search") focus
        {
          const { page, errors } = await open();
          await page.locator("#before").focus();
          for (let i = 0; i < 12; i++) {
            await page.keyboard.press(TAB);
            const cur = await readActive(page);
            if (cur.host === "nav" && cur.key === "search") break;
          }
          const before = await readActive(page);
          assert.equal(before.host, "nav", `${engineName}: Tab reached #nav before hydration (got ${JSON.stringify(before)})`);
          assert.equal(before.key, "search", `${engineName}: Tab reached search destination before hydration`);
          await hydrateAndSettle(page);
          const after = await readActive(page);
          check(engineName, "navigation-bar keeps destination focus and ring",
            after.host === "nav" && after.key === "search" && after.ring,
            `after=${JSON.stringify(after)} errors=${JSON.stringify(errors)}`);
          await page.close();
        }

        // 5. Slotted light-DOM child inside Card
        {
          const { page, errors } = await open();
          await page.locator("#slotted-input").focus();
          const before = await readActive(page);
          assert.equal(before.docId, "slotted-input", `${engineName}: #slotted-input focused before hydration`);
          await hydrateAndSettle(page);
          const after = await readActive(page);
          check(engineName, "slotted light-DOM input inside Card keeps focus",
            after.docId === "slotted-input",
            `after=${JSON.stringify(after)} errors=${JSON.stringify(errors)}`);
          await page.close();
        }

        // 5b. Nested Button inside Card keeps focus
        {
          const { page, errors } = await open();
          await page.locator("#slotted-input").focus();
          await page.keyboard.press(TAB);
          const before = await readActive(page);
          assert.equal(before.host, "nested-btn", `${engineName}: Tab reached #nested-btn before hydration (got ${JSON.stringify(before)})`);
          await hydrateAndSettle(page);
          const after = await readActive(page);
          check(engineName, "nested button inside Card keeps focus and ring",
            after.host === "nested-btn" && after.tag === "button" && after.ring,
            `after=${JSON.stringify(after)} errors=${JSON.stringify(errors)}`);
          await page.close();
        }

        // 6. Unfocused page stays unfocused
        {
          const { page, errors } = await open();
          const before = await readActive(page);
          assert.equal(before.docTag, "body", `${engineName}: page starts unfocused (got ${JSON.stringify(before)})`);
          await hydrateAndSettle(page);
          const after = await readActive(page);
          check(engineName, "unfocused page is not given focus",
            after.docTag === "body" && after.host === null,
            `after=${JSON.stringify(after)} errors=${JSON.stringify(errors)}`);
          await page.close();
        }

        // 7. Outside element keeps focus
        {
          const { page, errors } = await open();
          await page.locator("#outside").focus();
          await hydrateAndSettle(page);
          const after = await readActive(page);
          check(engineName, "outside element keeps focus",
            after.docId === "outside",
            `after=${JSON.stringify(after)} errors=${JSON.stringify(errors)}`);
          await page.close();
        }

        // 8. A component disabled after the capture is not refocused
        {
          const { page, errors } = await open();
          await page.locator("#before").focus();
          await page.keyboard.press(TAB);
          const before = await readActive(page);
          assert.equal(before.host, "btn", `${engineName}: Tab reached #btn before disable (got ${JSON.stringify(before)})`);
          await page.evaluate(() => document.getElementById("btn")?.setAttribute("aria-disabled", "true"));
          await hydrateAndSettle(page);
          const after = await readActive(page);
          check(engineName, "disabled button is not refocused",
            after.host !== "btn" && after.docId !== "btn" && after.docTag === "body",
            `after=${JSON.stringify(after)} errors=${JSON.stringify(errors)}`);
          await page.close();
        }

        // 9. Focus moving after the capture: the last focused component wins
        {
          const { page, errors } = await open();
          const focusedBefore = await page.evaluate(() => {
            const btn = document.getElementById("btn")!;
            let moved = false;
            // The hydration move of the first host blurs it; move focus to the
            // second component before its adapter captures.
            btn.addEventListener("blur", () => {
              if (moved) return;
              moved = true;
              document.getElementById("btn-second")?.focus();
            }, { once: true });
            btn.focus();
            return document.activeElement?.id ?? null;
          });
          assert.equal(focusedBefore, "btn", `${engineName}: #btn focused before hydration`);
          await hydrateAndSettle(page);
          const after = await readActive(page);
          check(engineName, "focus moved after capture keeps the last focused component",
            after.host === "btn-second" && after.tag === "button",
            `after=${JSON.stringify(after)} errors=${JSON.stringify(errors)}`);
          await page.close();
        }

        // 10. A closed component does not take focus during hydration
        {
          const { page, errors } = await open();
          const before = await page.evaluate(() => {
            const dialog = document.getElementById("closed-dialog");
            const button = document.getElementById("closed-btn") as HTMLElement | null;
            button?.focus();
            return {
              active: document.activeElement?.id ?? null,
              inside: !!dialog && !!document.activeElement && dialog.contains(document.activeElement),
            };
          });
          await hydrateAndSettle(page);
          const after = await readActive(page);
          check(engineName, "closed dialog is not given focus",
            after.host !== "closed-dialog" && after.docId !== "closed-btn",
            `before=${JSON.stringify(before)} after=${JSON.stringify(after)} errors=${JSON.stringify(errors)}`);
          await page.close();
        }
      } finally {
        await browser.close();
      }
    }
  } finally {
    server.stop(true);
  }

  assert.equal(failures.length, 0, `\n${failures.join("\n")}`);
  console.log(`Svelte hydration focus check passed (${runEngines.join(", ")}).`);
} finally {
  await rm(dir, { recursive: true, force: true });
}
