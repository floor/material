import assert from "node:assert/strict";
import { cp, mkdir, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import type { BunPlugin } from "bun";
import { createPackageFixture, run } from "../scripts/package-fixture";
import { test, type Page } from "./fixtures";

type Controls = {
  errors: string[];
  glyphRef: { current: SVGElement | null };
  setUpdated(value: boolean): void;
  setBroken(value: boolean): void;
};
declare global {
  interface Window {
    iconCase: Controls;
    originalGlyph: Element;
    originalProvider: Element;
    early: boolean;
    markup: string;
  }
}

const bundle = async (directory: string, version: number, entry: string, production = false) => {
  const react: BunPlugin = {
    name: "fixture-react",
    setup(build) {
      build.onResolve({ filter: /^react(-dom)?(\/.*)?$/ }, ({ path }) => {
        const peer = version === 18 ? path.replace(/^react(-dom)?/, "$&-18") : path;
        return { path: Bun.resolveSync(peer, process.cwd()) };
      });
    },
  };
  const target = entry === "client" ? "browser" : "bun";
  const result = await Bun.build({
    entrypoints: [join(directory, entry + ".jsx")], target, plugins: [react],
    define: { "process.env.NODE_ENV": JSON.stringify(production ? "production" : "development") },
    minify: production,
  });
  assert(result.success, String(result.logs));
  const code = await result.outputs[0]!.text();
  if (target === "browser") assert.doesNotMatch(code, /linkedom|SSR element nesting/);
  if (production) assert.doesNotMatch(code, /The glyph may enter the label/);
  return code;
};

// Firefox can report the same box a fraction of a CSS pixel apart.
const LIMIT = 0.01;
const geometry = async (page: Page) => page.evaluate(() => {
  const host = (id: string) => document.getElementById(id)!;
  const button = (id: string) => host(id).shadowRoot!.querySelector("button")!;
  const rect = (node: Element) => {
    const { width, height } = node.getBoundingClientRect();
    return [width, height];
  };
  const live = host("live").querySelector("svg")!;
  const slot = button("live").querySelector<HTMLSlotElement>('slot[name="icon"]')!;
  const label = button("live").querySelector<HTMLSlotElement>("slot:not([name])")!;
  return {
    glyph: rect(live), markup: rect(button("markup").querySelector("svg")!),
    plain: rect(button("plain")), live: rect(button("live")), control: rect(button("markup")),
    assigned: slot.assignedElements().length, copied: button("live").querySelectorAll("svg").length,
    text: label.assignedNodes().map(node => node.textContent).join(""),
    same: live === window.originalGlyph && host("provider").querySelector("svg") === window.originalProvider,
    placeholder: button("live").querySelector('[slot="icon"]') !== null,
    fallback: button("fallback").querySelector("slot:not([name])")?.textContent,
    only: button("only").classList.contains("mtrl-button--icon"),
  };
});

const check = async (page: Page, expected: string) => {
  const boxes = await geometry(page);
  const sameSize = (actual: number[], expectedBox: number[]) =>
    assert.ok(actual.every((value, i) => Math.abs(value - expectedBox[i]!) <= LIMIT),
      `${actual} against ${expectedBox}`);
  sameSize(boxes.glyph, boxes.markup);
  assert.ok(boxes.glyph.every(n => n > 0));
  sameSize(boxes.live, boxes.control);
  assert.ok(Math.abs(boxes.plain[1]! - boxes.live[1]!) <= LIMIT);
  assert.equal(boxes.assigned, 1);
  assert.equal(boxes.copied, 0);
  assert.equal(boxes.text, expected);
  assert.equal(boxes.same, true);
  assert.equal(boxes.placeholder, false);
  assert.equal(boxes.fallback, "Search");
  assert.equal(boxes.only, false);
  for (const id of ["live", "markup", "plain", "provider", "fallback", "only"]) {
    const name = ["live", "markup", "plain"].includes(id) ? expected : "Search";
    assert.equal(await page.locator("#" + id).getByRole("button", { name, exact: true }).count(), 1, id);
  }
};

test("packed React Button projects Lucide icons through SSR, hydration and updates", async ({ context }) => {
  const fixture = await createPackageFixture();
  try {
    const directory = join(fixture.directory, "consumer");
    await cp(resolve("scripts/fixtures/react-button-icon"), directory, { recursive: true });
    const BUN_TMPDIR = join(directory, "tmp");
    const BUN_INSTALL_CACHE_DIR = join(directory, "cache");
    await Promise.all([mkdir(BUN_TMPDIR), mkdir(BUN_INSTALL_CACHE_DIR)]);
    await run(["bun", "install", "--ignore-scripts", "--omit=peer", "--frozen-lockfile"], directory, {
      BUN_TMPDIR, BUN_INSTALL_CACHE_DIR,
    });
    await writeFile(join(directory, "bridge.jsx"), 'import "material/ssr/react"; export * from "./server.jsx";');
    const css = await Bun.file(join(fixture.installed, "dist/styles.css")).text();
    for (const version of [18, 19]) {
      const client = await bundle(directory, version, "client");
      await bundle(directory, version, "client", true);
      for (const bridge of [false, true]) {
        const path = join(directory, `render-${version}-${bridge}.js`);
        await writeFile(path, await bundle(directory, version, bridge ? "bridge" : "server"));
        const { render, markup } = await import(path);
        const html: string = render();
        assert.equal(html.includes("shadowrootmode"), bridge);
        assert.doesNotMatch(html, /\[object Object\]|<span slot="icon"/);
        const server = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch(request) {
          if (new URL(request.url).pathname === "/client.js") {
            return new Response(client, { headers: { "Content-Type": "text/javascript" } });
          }
          return new Response(`<!doctype html><html data-theme="baseline"><style>${css}</style><div id="root">${html}</div></html>`,
            { headers: { "Content-Type": "text/html" } });
        } });
        try {
          for (const early of [false, true]) {
            const page = await context.newPage();
            const warnings: string[] = [];
            const errors: string[] = [];
            page.on("pageerror", error => errors.push(error.message));
            page.on("console", message => {
              if (message.text().includes("[mtrl] Button icon:")) warnings.push(message.text());
              if (message.type() === "error") errors.push(message.text());
            });
            try {
              await page.goto(server.url.href);
              await page.evaluate(({ early, markup }) => {
                window.early = early;
                window.markup = markup;
                window.originalGlyph = document.querySelector("#live > svg")!;
                window.originalProvider = document.querySelector("#provider > svg")!;
              }, { early, markup });
              assert.equal(await page.locator("#live > svg[slot=icon]").count(), 1);
              if (bridge) await check(page, "Search");
              await page.addScriptTag({ url: "/client.js", type: "module" });
              await page.waitForFunction(() => !!window.iconCase?.setUpdated);
              await check(page, "Search");
              assert.ok(await page.evaluate(() => window.iconCase.glyphRef.current === window.originalProvider));
              await page.locator("#live button").focus();
              await page.evaluate(() => window.iconCase.setUpdated(true));
              await page.waitForFunction(() => document.getElementById("live")!.textContent === "Find");
              assert.equal(await page.locator("#live > svg").getAttribute("stroke-width"), "3");
              await check(page, "Find");
              assert.ok(await page.evaluate(() => document.getElementById("live")!.shadowRoot!.activeElement?.localName === "button"));
              assert.deepEqual(warnings, []);
              await page.evaluate(() => window.iconCase.setBroken(true));
              await page.waitForFunction(() => !!document.querySelector("#dropped > svg:not([slot])"));
              assert.equal(warnings.length, 1);
              assert.deepEqual(await page.evaluate(() => window.iconCase.errors), []);
              assert.deepEqual(errors, []);
              const late = await page.evaluate(async () => {
                const host = document.createElement("m-button");
                host.setAttribute("label", "Search");
                document.body.append(host);
                host.insertAdjacentHTML("beforeend", window.markup.replace("<svg", '<svg slot="icon"'));
                await Promise.resolve();
                const button = host.shadowRoot!.querySelector("button")!;
                const slot = button.querySelector<HTMLSlotElement>('slot[name="icon"]')!;
                return [slot.assignedElements().length, button.querySelector("slot:not([name])")?.textContent];
              });
              assert.deepEqual(late, [1, "Search"]);
              await page.emulateMedia({ forcedColors: "active" });
              const differences = await page.evaluate(async limit => {
                const errors: string[] = [];
                const live = document.getElementById("live")!;
                const markup = document.getElementById("markup")!;
                for (const dir of ["ltr", "rtl"]) {
                  for (const size of ["xs", "s", "m", "l", "xl"]) {
                    for (const variant of ["filled", "tonal", "outlined", "elevated", "text"]) {
                      for (const host of [live, markup]) {
                        host.dir = dir;
                        host.setAttribute("size", size);
                        host.setAttribute("variant", variant);
                      }
                      const a = window.originalGlyph.getBoundingClientRect();
                      const b = markup.shadowRoot!.querySelector("svg")!.getBoundingClientRect();
                      if (Math.abs(a.width - b.width) > limit || Math.abs(a.height - b.height) > limit || !a.width) {
                        errors.push(`${dir}/${size}/${variant}`);
                      }
                    }
                  }
                }
                live.setAttribute("loading", "");
                await Promise.resolve();
                if (live.querySelector("svg") !== window.originalGlyph) errors.push("loading remounted the glyph");
                live.removeAttribute("loading");
                await Promise.resolve();
                if (live.shadowRoot!.querySelector<HTMLSlotElement>('slot[name="icon"]')?.assignedElements()[0] !== window.originalGlyph) {
                  errors.push("loading lost the live slot");
                }
                return errors;
              }, LIMIT);
              assert.deepEqual(differences, []);
            } finally { await page.close(); }
          }
        } finally { server.stop(); }
      }
    }
  } finally { await fixture.cleanup(); }
  console.log("React 18 and 19 packed Button icon checks passed.");
});
