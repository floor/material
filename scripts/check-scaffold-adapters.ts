import assert from "node:assert/strict";
import { chromium, firefox, webkit, type Page } from "playwright";
import { scaffoldPageRules, type ScaffoldElement } from "../src/components/scaffold/element";
import { buildAdapterFixture, frameworks, type FixtureMode, type Framework } from "./fixtures/scaffold-adapters";

const baseline = process.argv.includes("--baseline");
type Fixture = Awaited<ReturnType<typeof buildAdapterFixture>>;
type Served = Awaited<ReturnType<Fixture["render"]>>;
const shippedFrameworks: readonly Framework[] = ["react", "vue", "solid", "svelte"];
const enabled = baseline ? frameworks : shippedFrameworks;
const only = process.argv.find(arg => arg.startsWith("--framework="))?.split("=")[1];
const active = only ? enabled.filter(framework => framework === only) : enabled;
assert(active.length, "Choose a shipped scaffold framework");
if (!baseline && active.length > 1) {
  // Each framework's bundled server entry installs its own bridge.
  const failed = active.filter(framework => Bun.spawnSync([
    "bun", "run", import.meta.path, ...process.argv.slice(2), `--framework=${framework}`,
  ], { stdio: ["ignore", "inherit", "inherit"] }).exitCode !== 0);
  assert.deepEqual(failed, [], "Scaffold adapters with failures");
  process.exit(0);
}
const fixtures = new Map<Framework, Fixture>();
const noWriter = new Map<Framework, Served>();
const standalone = new Map<Framework, Served>();
for (const framework of active) {
  const fixture = await buildAdapterFixture(framework, baseline);
  fixtures.set(framework, fixture);
  noWriter.set(framework, await fixture.render("route", "script-only"));
}
for (const [framework, fixture] of fixtures) standalone.set(framework, await fixture.render("route", "standalone"));
if (!baseline) {
  const globals = globalThis as unknown as Record<symbol, unknown>;
  const key = Symbol.for("mtrl.scaffold.ssr");
  const writer = globals[key];
  delete globals[key];
  try {
    for (const fixture of fixtures.values()) {
      await assert.rejects(fixture.render("route", "bridge-only"), {
        message: "Import material/components/scaffold/server to render Scaffold.",
      });
    }
  } finally {
    globals[key] = writer;
  }
}
for (const [framework, fixture] of fixtures) {
  if (baseline || !fixture.otherTags) continue;
  const before = await fixture.otherTags();
  assert(before.every(output => typeof output === "string" && output.length > 0), "the framework bridge rendered its original tags");
  const withBridge = await fixture.render("route", "normal");
  assert(withBridge.body.includes('<template shadowrootmode="open">'), "the scaffold used its writer with the bridge installed");
  assert.deepEqual(await fixture.otherTags(), before, `${framework} keeps the bytes of other tags with either prefix`);
}
const pageRule = scaffoldPageRules("m");

const preupgrade = await Bun.file("dist/elements/preupgrade.css").text();
const lateStyles = await Bun.file("dist/styles.css").text();
const server = Bun.serve({
  hostname: "127.0.0.1",
  port: 0,
  async fetch(request) {
    const url = new URL(request.url);
    const framework = url.pathname.slice(1).replace(/\.js$/, "") as Framework;
    const fixture = fixtures.get(framework);
    if (!fixture) return new Response(null, { status: 404 });
    if (url.pathname.endsWith(".js")) return new Response(fixture.client, { headers: { "Content-Type": "text/javascript" } });
    const mode = url.searchParams.get("mode") ?? "default";
    const served = url.searchParams.has("no-writer") ? noWriter.get(framework)!
      : url.searchParams.has("no-default") ? standalone.get(framework)!
        : await fixture.render(mode as FixtureMode, "normal");
    const { head } = served;
    let { body } = served;
    if (url.searchParams.has("client")) body = "";
    if (url.searchParams.has("no-rule")) body = body.replace(/<style(?:\s[^>]*)?>[\s\S]*?<\/style>/g, style =>
      style.slice(style.indexOf(">") + 1, -8) === pageRule ? "" : style);
    if (url.searchParams.has("delegated")) body = body.replace('<template shadowrootmode="open">', '<template shadowrootmode="open" shadowrootdelegatesfocus>');
    const frame = mode === "supporting-position" || mode === "custom-layout"
      ? "width:560px;--mtrl-scaffold-margin-leading:0px;--mtrl-scaffold-margin-trailing:0px" : "width:500px";
    const app = `<div id="root" style="${frame};height:400px">${body}</div>`;
    const shell = url.searchParams.has("scope")
      ? `<fixture-shell><template shadowrootmode="open"><style>${preupgrade}</style>${app}</template></fixture-shell>`
      : app;
    const headers: Record<string, string> = { "Content-Type": "text/html" };
    if (url.searchParams.has("tt")) headers["Content-Security-Policy"] = "require-trusted-types-for 'script'";
    const entry = url.searchParams.has("early") ? `<script type="module" src="/${framework}.js"></script>` : "";
    return new Response(`<!doctype html><head><style>body{margin:0}${preupgrade}</style>${head}</head>
      <body>${shell}<script>window.fixtureEvents=[]; window.fixtureErrors=[]; window.fixtureMode=${JSON.stringify(mode)};</script>${entry}</body>`,
      { headers });
  },
});

declare global {
  interface Window {
    fixtureEvents: { type: string; pane: string; cancelable: boolean }[];
    fixtureErrors: string[];
    hydrateFixture(): void;
    mountFixture(): void;
    updateFixture(key: "label", value: string): void;
    updateFixture(key: "default", value: string | undefined): void;
    fixtureBefore: {
      cell: Element | null;
      style: Element | null;
      typed: HTMLInputElement | null;
      frames: number[][];
      recording: boolean;
    };
  }
}

const host = (page: Page) => page.locator("m-scaffold").first();
const cells = (page: Page) => host(page).evaluate(element => {
  const tree = element.shadowRoot;
  const box = (selector: string) => tree?.querySelector(selector)?.getBoundingClientRect();
  return [box(".mtrl-scaffold__top")?.height ?? -1, box(".mtrl-scaffold__pane--detail")?.width ?? -1];
});
const margin = (page: Page) => host(page).evaluate(element => {
  const box = element.getBoundingClientRect();
  return { x: box.left + 5, y: box.top + 74 };
});
const noFocus = (page: Page) => host(page).evaluate(element => {
  const scope = element.getRootNode() as Document | ShadowRoot;
  return scope.activeElement !== element && element.shadowRoot?.activeElement == null;
});
const trial = (page: Page, framework: string, mode: FixtureMode, query = "") =>
  page.goto(`http://127.0.0.1:${server.port}/${framework}?mode=${mode}${query}`);
async function hydrate(page: Page, framework: string) {
  await page.addScriptTag({ type: "module", url: `http://127.0.0.1:${server.port}/${framework}.js` });
  await page.waitForFunction(() => typeof window.hydrateFixture === "function");
  await page.evaluate(() => window.hydrateFixture());
  await page.waitForFunction(() => {
    const scope = document.querySelector("fixture-shell")?.shadowRoot ?? document;
    const node = scope.querySelector("m-scaffold") as ScaffoldElement | null;
    return typeof node?.show === "function" && !!node.getAttribute("size");
  });
}
const check = async (name: string, run: () => Promise<void>) => {
  try { await run(); console.log(`PASS ${name}`); }
  catch (error) { failures.push(`${name}: ${String(error)}`); }
};
const failures: string[] = [];
const engines = { chromium, firefox, webkit };
const chosen = process.argv.find(arg => arg.startsWith("--engine="))?.split("=")[1] as keyof typeof engines | undefined;
if (chosen) assert(chosen in engines, "Choose Chromium, Firefox or WebKit");
try {
  for (const engine of chosen ? [engines[chosen]] : Object.values(engines)) {
    const browser = await engine.launch();
    try {
      for (const framework of active) {
        const name = `${engine.name()} ${framework}`;
        for (const scoped of [false, true]) {
          await check(`${name} 46/50 ${scoped ? "app shadow root" : "document"}`, async () => {
            const page = await browser.newPage({ reducedMotion: "reduce" });
            page.setDefaultTimeout(4000);
            const errors: string[] = [];
            page.on("pageerror", error => errors.push(error.message));
            page.on("console", message => {
              if (["warning", "error"].includes(message.type())) errors.push(message.text());
            });
            const releaseStyles = Promise.withResolvers<void>();
            await page.route("**/late-scaffold-styles.css", async route => {
              await releaseStyles.promise;
              await route.fulfill({ contentType: "text/css", body: lateStyles });
            });
            try {
              await trial(page, framework, "route", scoped ? "&scope" : "");
              assert.deepEqual(await cells(page), [64, 468], "first paint shows the compact detail below the app bar");
              const point = await margin(page);
              await page.mouse.click(point.x, point.y);
              assert(await noFocus(page), "a press in the served margin leaves focus alone");
              const typed = scoped ? page.locator("fixture-shell").locator("#list-input") : page.locator("#list-input");
              await typed.evaluate(node => { (node as HTMLInputElement).value = "typed before hydration"; });
              await host(page).evaluate(element => {
                const before = window.fixtureBefore = {
                  cell: element.shadowRoot!.querySelector(".mtrl-scaffold__pane--detail"),
                  style: element.firstElementChild,
                  typed: element.querySelector<HTMLInputElement>("#list-input"),
                  frames: [] as number[][],
                  recording: true,
                };
                const sample = () => {
                  const tree = element.shadowRoot!;
                  before.frames.push([
                    tree.querySelector(".mtrl-scaffold__top")!.getBoundingClientRect().height,
                    tree.querySelector(".mtrl-scaffold__pane--detail")!.getBoundingClientRect().width,
                  ]);
                  if (before.recording) requestAnimationFrame(sample);
                };
                sample();
              });
              const requested = page.waitForRequest("**/late-scaffold-styles.css");
              await page.evaluate(() => {
                const scope = document.querySelector("fixture-shell")?.shadowRoot ?? document.head;
                const link = document.createElement("link");
                link.id = "late-sheet";
                link.rel = "stylesheet";
                link.href = "/late-scaffold-styles.css";
                scope.append(link);
              });
              await requested;
              await hydrate(page, framework);
              releaseStyles.resolve();
              await page.locator("#late-sheet").evaluate(async node => {
                const link = node as HTMLLinkElement;
                if (!link.sheet) await new Promise(resolve => link.addEventListener("load", resolve, { once: true }));
              });
              const hydrated = await host(page).evaluate(async element => {
                for (let i = 0; i < 3; i++) await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
                const before = window.fixtureBefore;
                before.recording = false;
                const scope = element.getRootNode() as Document | ShadowRoot;
                return {
                  frames: before.frames,
                  cell: before.cell === element.shadowRoot?.querySelector(".mtrl-scaffold__pane--detail"),
                  style: before.style === element.firstElementChild && before.style?.localName === "style",
                  adopted: scope.adoptedStyleSheets.filter(sheet =>
                    [...sheet.cssRules].some(rule => rule.cssText.includes("app-bar") && rule.cssText.includes("position: static"))).length,
                  typed: before.typed === element.querySelector("#list-input") && before.typed?.value,
                  events: window.fixtureEvents,
                  errors: window.fixtureErrors,
                };
              });
              assert(hydrated.frames.length > 1 && hydrated.frames.every(frame => frame[0] === 64 && frame[1] === 468), "each frame keeps the first-paint geometry");
              assert(hydrated.cell && hydrated.style, "hydration kept the pane and page-style nodes");
              assert.equal(hydrated.adopted, 1, "upgrade added the second page-rule copy");
              assert.equal(hydrated.typed, "typed before hydration");
              assert.deepEqual(hydrated.events, [], "route rehydration is silent");
              assert.deepEqual([...errors, ...hydrated.errors], [], "hydration has no error or warning");
              await page.mouse.click(point.x, point.y);
              assert(await noFocus(page), "pressing the margin after upgrade leaves focus alone");
            } finally {
              releaseStyles.resolve();
              await page.close();
            }
          });
        }
        await check(`${name} script-only upgrade`, async () => {
          const page = await browser.newPage();
          page.setDefaultTimeout(4000);
          try {
            await trial(page, framework, "route", "&no-writer");
            assert.equal(await host(page).evaluate(node => node.shadowRoot), null, "no server writer leaves a light host");
            await hydrate(page, framework);
            assert.deepEqual(await cells(page), [64, 468]);
          } finally { await page.close(); }
        });
        await check(`${name} writer without the default bridge and nested scaffold`, async () => {
          const page = await browser.newPage();
          page.setDefaultTimeout(4000);
          try {
            await trial(page, framework, "route", "&no-default");
            assert.deepEqual(await cells(page), [64, 468]);
            assert.equal(await host(page).evaluate(node => node.firstElementChild?.textContent), pageRule);
            await trial(page, framework, "route", "&no-rule");
            assert.deepEqual(await cells(page), [0, 468], "the pre-upgrade bar rules alone give the control row no height");
            await trial(page, framework, "route", "&delegated");
            const point = await margin(page);
            await page.mouse.click(point.x, point.y);
            assert.equal(await noFocus(page), false, "the delegated-focus mutation takes focus on a margin press");
            await trial(page, framework, "nested");
            assert.deepEqual(await cells(page), [64, 0], "an inner scaffold does not move the outer bar");
            assert.equal(await page.locator("#inner").evaluate(node =>
              node.shadowRoot?.querySelector("[data-pane]")?.getAttribute("data-pane")), "feed");
          } finally { await page.close(); }
        });
        for (const [mode, attribute, selected] of [
          ["default-only", "detail", "detail"], ["live-only", "detail", "detail"],
          ["both", "list", "list"], ["neither", null, "list"], ["invalid", "feed", "list"],
          ...(framework === "solid" ? [["solid-null", null, "list"] as const] : []),
          ...(framework === "vue" ? [["vue-model", "detail", "detail"] as const] : []),
        ] as const) {
          await check(`${name} served pane ${mode}`, async () => {
            const page = await browser.newPage({ javaScriptEnabled: false });
            page.setDefaultTimeout(4000);
            try {
              await trial(page, framework, mode);
              assert.equal(await host(page).getAttribute("pane"), attribute);
              assert.equal(await host(page).evaluate(node => node.shadowRoot?.querySelector("[data-pane]")?.getAttribute("data-pane")), selected);
            } finally { await page.close(); }
          });
        }
        if (!baseline && framework === "react" && engine === chromium) {
          for (const enforce of [false, true]) for (const mount of [false, true]) {
            await check(`${name} style text ${mount ? "client mount" : "hydration"}${enforce ? " with Trusted Types" : ""}`, async () => {
              const page = await browser.newPage();
              const errors: string[] = [];
              page.setDefaultTimeout(4000);
              page.on("pageerror", error => errors.push(error.message));
              page.on("console", message => {
                if (["warning", "error"].includes(message.type())) errors.push(message.text());
              });
              try {
                await trial(page, framework, "style-only", `&early${mount ? "&client" : ""}${enforce ? "&tt" : ""}`);
                await page.waitForFunction(() => typeof window.mountFixture === "function");
                const before = mount ? null : await host(page).locator("style").first().elementHandle();
                if (before) assert.equal(await before.textContent(), pageRule);
                await page.evaluate(mount => mount ? window.mountFixture() : window.hydrateFixture(), mount);
                await host(page).locator("style").first().waitFor({ state: "attached" });
                await page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
                assert.equal(await host(page).evaluate(node => node.firstElementChild?.textContent), pageRule);
                if (before) assert(await before.evaluate(node => node.isConnected), "hydration keeps the stylesheet node");
                assert.deepEqual(errors, []);
                assert.deepEqual(await page.evaluate(() => window.fixtureErrors), []);
              } finally { await page.close(); }
            });
          }
        }
        if (!baseline) await check(`${name} supporting position, slot and widths through hydration`, async () => {
          const page = await browser.newPage();
          page.setDefaultTimeout(4000);
          const errors: string[] = [];
          page.on("pageerror", error => errors.push(error.message));
          page.on("console", message => {
            if (["warning", "error"].includes(message.type())) errors.push(message.text());
          });
          try {
            await trial(page, framework, "supporting-position");
            const content = await page.locator("#supporting-content").elementHandle();
            assert(content);
            const read = () => host(page).evaluate(node => ({
              attribute: node.getAttribute("supporting-position"),
              legacy: node.getAttribute("supporting"),
              side: node.shadowRoot?.querySelector("[data-supporting]")?.getAttribute("data-supporting"),
              text: node.querySelector('[slot="supporting"]')?.textContent,
              widths: [node.getAttribute("two-pane-min-width"), node.getAttribute("fixed-pane-width")],
              panes: [...node.shadowRoot!.querySelectorAll(".mtrl-scaffold__pane")].map(pane => pane.clientWidth),
            }));
            const expected = {
              attribute: "leading", legacy: null, side: "leading", text: "Supporting content",
              widths: ["560", "216"], panes: [216, 320],
            };
            assert.deepEqual(await read(), expected);
            await hydrate(page, framework);
            assert.deepEqual(await read(), expected);
            assert(await content.evaluate(node => node.isConnected));
            assert.deepEqual([...errors, ...await page.evaluate(() => window.fixtureErrors)], []);
          } finally { await page.close(); }
        });
        if (!baseline) await check(`${name} custom layout through hydration`, async () => {
          const page = await browser.newPage();
          page.setDefaultTimeout(4000);
          const errors: string[] = [];
          page.on("pageerror", error => errors.push(error.message));
          page.on("console", message => {
            if (["warning", "error"].includes(message.type())) errors.push(message.text());
          });
          try {
            await trial(page, framework, "custom-layout");
            const element = host(page);
            const message = element.locator('[data-scaffold-pane="message"]');
            const servedCell = await message.elementHandle();
            const attribute = await element.getAttribute("layout");
            assert.deepEqual(JSON.parse(attribute!), {
              panes: [{ name: "inbox", width: 216, label: "Inbox & folders" }, { name: "message", width: "flex" }],
              home: "message",
              shows: { two: 560 },
            });
            const widths = () => element.locator(".mtrl-scaffold__pane").evaluateAll(cells => cells.map(cell => cell.clientWidth));
            assert.deepEqual(await widths(), [216, 320]);
            await hydrate(page, framework);
            assert.equal(await element.getAttribute("layout"), attribute);
            assert.equal(await message.evaluate((node, previous) => node === previous, servedCell), true);
            assert.deepEqual(await widths(), [216, 320]);
            assert.equal(await element.evaluate((node: ScaffoldElement) => node.pane), "message");
            assert.deepEqual([...errors, ...await page.evaluate(() => window.fixtureErrors)], []);
          } finally { await page.close(); }
        });
        await check(`${name} defaultPane applies once`, async () => {
          const page = await browser.newPage();
          page.setDefaultTimeout(4000);
          try {
            await trial(page, framework, "default");
            await hydrate(page, framework);
            await page.waitForFunction(() => typeof window.updateFixture === "function");
            const states = await host(page).evaluate(async (element: ScaffoldElement) => {
              const frame = () => new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
              element.show("detail");
              await frame();
              let writes = 0;
              const observer = new MutationObserver(records => { writes += records.length; });
              observer.observe(element, { attributes: true, attributeFilter: ["pane"] });
              const sample = () => [element.pane, element.getAttribute("pane"), writes, window.fixtureEvents.length];
              window.fixtureEvents.length = 0;
              window.updateFixture("label", "Updated list");
              await frame();
              const label = element.getAttribute("title");
              const afterLabel = sample();
              window.updateFixture("default", undefined);
              await frame();
              const afterRemoval = sample();
              window.updateFixture("default", "list");
              await frame();
              const afterSameDefault = sample();
              window.updateFixture("default", "feed");
              await frame();
              const afterDifferentDefault = sample();
              observer.disconnect();
              return { label, afterLabel, afterRemoval, afterSameDefault, afterDifferentDefault };
            });
            assert.deepEqual(states, {
              label: "Updated list",
              afterLabel: ["detail", "detail", 0, 0],
              afterRemoval: ["detail", "detail", 0, 0],
              afterSameDefault: ["detail", "detail", 0, 0],
              afterDifferentDefault: ["detail", "detail", 0, 0],
            });
          } finally { await page.close(); }
        });
        const cases = [
          [43, "default", ["list", "detail"], ["panerequest", "panechange"], "detail"],
          [44, "accept", ["list", "detail"], ["panerequest"], "detail"],
          [45, "refuse", ["list"], ["panerequest"], "list"],
          ...(framework === "react" ? [[47, "wrong", ["list", "detail", "list", "detail"], ["panerequest", "panechange"], "detail"]] : []),
        ] as const;
        for (const [spec, mode, panes, events, focused] of cases) {
          await check(`${name} ${spec}`, async () => {
            const page = await browser.newPage({ reducedMotion: "reduce" });
            page.setDefaultTimeout(4000);
            try {
              await trial(page, framework, mode as FixtureMode);
              await hydrate(page, framework);
              await page.locator("#list-input").focus();
              const read = await host(page).evaluate(async (element: ScaffoldElement) => {
                const trace: (string | null)[] = [element.pane];
                const keep = (records: MutationRecord[]) => records.forEach((_, index) => {
                  const next = index === records.length - 1 ? element.getAttribute("pane") : records[index + 1]!.oldValue;
                  if (trace.at(-1) !== next) trace.push(next);
                });
                const observer = new MutationObserver(keep);
                observer.observe(element, { attributes: true, attributeFilter: ["pane"], attributeOldValue: true });
                element.show("detail");
                // The intentionally wrong React control defers writing the pane by one task.
                await new Promise(resolve => setTimeout(resolve, 100));
                keep(observer.takeRecords());
                observer.disconnect();
                return {
                  trace,
                  events: window.fixtureEvents.filter(event => event.type !== "sizechange"),
                  focus: document.activeElement?.id === "list-input" ? "list"
                    : element.shadowRoot?.activeElement?.classList.contains("mtrl-scaffold__pane--detail") ? "detail" : "",
                  slots: ["list", "detail", "top"].every(name => element.querySelector(`[slot="${name}"]`)),
                  nested: !!element.querySelector("#nested"),
                };
              });
              assert.deepEqual(read.trace, panes);
              assert.deepEqual(read.events.map(event => event.type), events);
              assert(read.events[0]?.cancelable, "the adapter received the native cancelable request");
              assert.equal(read.focus, focused);
              assert(read.slots && read.nested, "the adapter rendered the named slots and nested element");
              await page.locator("#root").evaluate(root => { root.style.width = "900px"; });
              await page.waitForFunction(() => window.fixtureEvents.some(event => event.type === "sizechange"));
            } finally { await page.close(); }
          });
        }
      }
    } finally { await browser.close(); }
  }
} finally { server.stop(true); }
for (const failure of failures) console.error(failure);

if (!baseline && active.includes("react") && !process.argv.includes("--react-18")) {
  const args = ["run", "scripts/check-scaffold-adapters.ts", "--framework=react", "--react-18"];
  if (chosen) args.push(`--engine=${chosen}`);
  const react18 = Bun.spawnSync(["bun", ...args], { stdio: ["ignore", "inherit", "inherit"] });
  if (react18.exitCode !== 0) failures.push("React 18 scaffold fixtures failed");
}
assert.equal(failures.length, 0, `${failures.length} scaffold adapter fixture failures`);
