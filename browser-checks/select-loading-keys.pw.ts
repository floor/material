/**
 * Keys arriving on a select while its on-demand menu chunk is still loading
 * must not be swallowed. Once the menu has loaded, Enter and the arrow keys
 * work as they do now.
 */
import assert from "node:assert/strict";
import { mkdirSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { join, resolve } from "node:path";
import { engines, test, type Page } from "./fixtures";

const root = resolve(import.meta.dir, "..");
const scratch = join(root, "tmp", "select-loading-keys");

engines("chromium", "firefox", "webkit");

interface MetaOutput {
  readonly entryPoint?: string;
  readonly inputs: Record<string, { readonly bytesInOutput: number }>;
}

let menuChunk = "";
let server: ReturnType<typeof Bun.serve>;
let gate: { ready: Promise<void>; release: () => void; requests: number } | undefined;

test.beforeAll(async () => {
  rmSync(scratch, { recursive: true, force: true });
  mkdirSync(scratch, { recursive: true });
  const build = (await Bun.build({
    entrypoints: [join(root, "src/components/select/index.ts")],
    outdir: scratch,
    minify: true,
    splitting: true,
    target: "browser",
    format: "esm",
    define: { "process.env.NODE_ENV": '"production"' },
    metafile: true,
  } as unknown as Parameters<typeof Bun.build>[0])) as unknown as {
    success: boolean;
    logs: unknown[];
    metafile: { outputs: Record<string, MetaOutput> };
  };
  assert(build.success, String(build.logs));
  const outputs = build.metafile.outputs;
  const entry = Object.keys(outputs).find((key) => outputs[key]!.entryPoint !== undefined);
  assert(entry, "the select build has no entry");
  menuChunk = Object.keys(outputs).find((key) =>
    Object.keys(outputs[key]!.inputs).some((input) => /components\/menu\/index\.ts$/.test(input)),
  ) ?? "";
  assert(menuChunk, "the select build has no menu chunk");
  const entryFile = entry.replace(/^\.\//, "");
  const files = new Map<string, string>();
  for (const name of readdirSync(scratch)) {
    if (name.endsWith(".js")) files.set(name, readFileSync(join(scratch, name), "utf8"));
  }
  const menuPath = menuChunk.replace(/^\.\//, "");
  server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    async fetch(request) {
      const path = new URL(request.url).pathname;
      if (path === "/") {
        return new Response(`<!doctype html><html><head><meta charset="utf-8"></head><body>
          <script type="module">
            import { createSelect } from "/${entryFile}";
            window.createSelect = createSelect;
            window.ready = true;
          </script></body></html>`, { headers: { "Content-Type": "text/html", "Cache-Control": "no-store" } });
      }
      const name = path.slice(1);
      if (name === menuPath && gate) {
        gate.requests++;
        const current = gate;
        await current.ready;
      }
      const file = files.get(name);
      if (file !== undefined) return new Response(file, { headers: { "Content-Type": "text/javascript", "Cache-Control": "no-store" } });
      return new Response("not found", { status: 404 });
    },
  });
});

test.afterAll(() => {
  server.stop(true);
  rmSync(scratch, { recursive: true, force: true });
});

const armGate = () => {
  let release!: () => void;
  const ready = new Promise<void>((done) => { release = done; });
  gate = { ready, release, requests: 0 };
  return gate;
};

const waitForRequest = async (current: { requests: number }) => {
  for (let i = 0; i < 200 && current.requests === 0; i++) await Bun.sleep(10);
  assert(current.requests > 0, "the menu chunk was not requested");
};

const open = async (page: Page, mode: "listbox" | "submenu") => {
  await page.goto(`${server.url.href}`);
  await page.waitForFunction(() => Reflect.get(window, "ready") === true);
  await page.evaluate((mode) => {
    const createSelect = Reflect.get(window, "createSelect") as (config: Record<string, unknown>) => {
      element: HTMLElement;
      getValue: () => string | null;
      isOpen: () => boolean;
    };
    const options = [
      { id: "apple", text: "Apple" },
      { id: "banana", text: "Banana" },
      { id: "cherry", text: "Cherry" },
      ...(mode === "submenu" ? [{ id: "more", text: "More", hasSubmenu: true, submenu: [{ id: "child", text: "Child" }] }] : []),
    ];
    const select = createSelect({ label: "Fruit", options });
    document.body.replaceChildren(select.element);
    Reflect.set(window, "select", select);
    const input = select.element.querySelector("input")!;
    input.focus();
  }, mode);
};

const fire = (page: Page, keys: readonly string[]) => page.evaluate((keys) => {
  const select = Reflect.get(window, "select") as { element: HTMLElement };
  const input = select.element.querySelector("input")!;
  return keys.map((key) => {
    let reachedDocument = false;
    const onDocument = (event: KeyboardEvent) => {
      if (event.target === input) reachedDocument = true;
    };
    document.addEventListener("keydown", onDocument);
    const event = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true });
    const accepted = input.dispatchEvent(event);
    document.removeEventListener("keydown", onDocument);
    return { key, defaultPrevented: event.defaultPrevented, accepted, reachedDocument };
  });
}, keys);

const read = (page: Page) => page.evaluate(() => {
  const select = Reflect.get(window, "select") as { getValue: () => string | null; isOpen: () => boolean; element: HTMLElement };
  const input = select.element.querySelector("input")!;
  return { value: select.getValue(), open: select.isOpen(), expanded: input.getAttribute("aria-expanded") };
});

test("select keys while the menu chunk loads", async ({ page, browserName }) => {
  const failures: string[] = [];
  for (const mode of ["listbox", "submenu"] as const) {
    const current = armGate();
    try {
      await open(page, mode);
      await waitForRequest(current);
      const openingKey = mode === "listbox" ? "ArrowDown" : "Enter";
      const opening = await fire(page, [openingKey]);
      const during = await fire(page, ["ArrowDown", "ArrowDown", "Enter"]);
      const beforeRelease = await read(page);
      console.log(`${browserName} ${mode} during ${JSON.stringify({ opening, during, beforeRelease })}`);
      for (const event of [...opening, ...during]) {
        if (event.defaultPrevented || !event.accepted) failures.push(`${browserName} ${mode}: ${event.key} arriving before the menu chunk was swallowed (${JSON.stringify(event)})`);
        if (!event.reachedDocument) failures.push(`${browserName} ${mode}: ${event.key} stopped before reaching document (${JSON.stringify(event)})`);
      }
      current.release();
      await page.waitForFunction(() => {
        const select = Reflect.get(window, "select") as { getValue: () => string | null; isOpen: () => boolean };
        return select.getValue() === "cherry" && !select.isOpen();
      }, undefined, { timeout: 5_000 });
      const after = await read(page);
      console.log(`${browserName} ${mode} after ${JSON.stringify(after)}`);
      assert.deepEqual(after.value, "cherry", `${mode}: keys arriving before the menu loaded were not applied once it loaded`);

      // With the real menu loaded, the loaded keyboard map is unchanged.
      await page.evaluate(() => {
        const select = Reflect.get(window, "select") as { element: HTMLElement };
        select.element.querySelector("input")!.focus();
      });
      const loaded = await fire(page, ["ArrowDown"]);
      if (!loaded[0]!.defaultPrevented) failures.push(`${browserName} ${mode}: loaded ArrowDown was not claimed by the select (${JSON.stringify(loaded[0])})`);
    } finally {
      current.release();
      gate = undefined;
    }
  }
  assert.deepEqual(failures, [], `${browserName}: ${failures.length} swallowed-key failure(s)`);
});
