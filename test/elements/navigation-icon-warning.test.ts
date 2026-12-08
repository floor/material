// test/elements/navigation-icon-warning.test.ts
import { installGlobals } from "../dom-globals";
import { afterEach, beforeEach, describe, expect, test, afterAll } from "bun:test";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { JSDOM } from "jsdom";

const dom = new JSDOM("<!DOCTYPE html><html><body></body></html>", { url: "http://localhost/", pretendToBeVisual: true });
const globals = {
  window: dom.window,
  document: dom.window.document,
  HTMLElement: dom.window.HTMLElement,
  Element: dom.window.Element,
  Node: dom.window.Node,
  Event: dom.window.Event,
  CustomEvent: dom.window.CustomEvent,
  MutationObserver: dom.window.MutationObserver,
  customElements: dom.window.customElements,
  getComputedStyle: dom.window.getComputedStyle.bind(dom.window),
  requestAnimationFrame: dom.window.requestAnimationFrame.bind(dom.window),
  cancelAnimationFrame: dom.window.cancelAnimationFrame.bind(dom.window),
};

import { defineNavigationBar } from "../../src/elements/navigation-bar";
import { declaredItems, defineNavigationRail } from "../../src/elements/navigation-rail";
import { registerStyles } from "../../src/elements/styles";
import { renderElement } from "../../src/ssr";

const ICON = '<svg viewBox="0 0 24 24"><path d="M4 4h16v16H4z"/></svg>';
const nextFrame = (): Promise<void> => new Promise((done) => requestAnimationFrame(() => done()));

let messages: string[];
let previousMode: string | undefined;
let originalWarn: typeof console.warn;

let restoreDOM: (() => void) | undefined;
afterAll(() => dom.window.close());
beforeEach(() => {
  restoreDOM = installGlobals(globals);
  registerStyles({ ripple: "", "navigation-bar": "", "navigation-rail": "" });
  defineNavigationBar();
  defineNavigationRail();

  previousMode = process.env.NODE_ENV;
  process.env.NODE_ENV = "development";
  originalWarn = console.warn;
  messages = [];
  console.warn = (...args: unknown[]) => {
    messages.push(args.map(String).join(" "));
  };
});

afterEach(async () => {
  try {
    console.warn = originalWarn;
    if (previousMode === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = previousMode;
    document.body.replaceChildren();
    // Disconnected elements finish teardown in a microtask.
    await Promise.resolve();
  } finally {
    restoreDOM?.();
  }
});

describe("icon-less navigation items", () => {
  test("warns once per host on the animation frame, naming the omitted item by value or position", async () => {
    const barByValue = document.createElement("m-navigation-bar");
    barByValue.innerHTML = `
      <m-navigation-bar-item value="home">Home</m-navigation-bar-item>
      <m-navigation-bar-item value="search">Search</m-navigation-bar-item>
      <m-navigation-bar-item value="library" icon='${ICON}'>Library</m-navigation-bar-item>
    `;
    document.body.append(barByValue);
    expect(declaredItems(barByValue, "home").map((item) => item.id)).toEqual(["library"]);
    await nextFrame();
    // A subsequent read after the frame does not repeat the warning.
    expect(declaredItems(barByValue, "home").map((item) => item.id)).toEqual(["library"]);
    await nextFrame();
    expect(messages).toHaveLength(1);
    expect(messages[0]).toContain("m-navigation-bar");
    expect(messages[0]).toContain("m-navigation-bar-item");
    expect(messages[0]).toContain('"home"');

    const barByPosition = document.createElement("m-navigation-bar");
    barByPosition.innerHTML = `
      <m-navigation-bar-item value="home" icon='${ICON}'>Home</m-navigation-bar-item>
      <m-navigation-bar-item>Search</m-navigation-bar-item>
    `;
    document.body.append(barByPosition);
    await nextFrame();
    expect(messages).toHaveLength(2);
    expect(messages[1]).toContain("m-navigation-bar");
    expect(messages[1]).toContain("position 2");

    const railByValue = document.createElement("m-navigation-rail");
    railByValue.innerHTML = `
      <m-navigation-rail-item value="inbox">Inbox</m-navigation-rail-item>
      <m-navigation-rail-item value="sent" icon='${ICON}'>Sent</m-navigation-rail-item>
    `;
    document.body.append(railByValue);
    expect(declaredItems(railByValue, "inbox").map((item) => item.id)).toEqual(["sent"]);
    await nextFrame();
    expect(messages).toHaveLength(3);
    expect(messages[2]).toContain("m-navigation-rail");
    expect(messages[2]).toContain("m-navigation-rail-item");
    expect(messages[2]).toContain('"inbox"');

    const railByPosition = document.createElement("m-navigation-rail");
    railByPosition.innerHTML = `<m-navigation-rail-item>Inbox</m-navigation-rail-item>`;
    document.body.append(railByPosition);
    await nextFrame();
    expect(messages).toHaveLength(4);
    expect(messages[3]).toContain("m-navigation-rail");
    expect(messages[3]).toContain("position 1");
  });

  test("setting the icon in the same task or a microtask, or removing the host, stays silent", async () => {
    // Same task: icon added synchronously after initial upgrade/connect.
    const sameTaskBar = document.createElement("m-navigation-bar");
    sameTaskBar.innerHTML = `<m-navigation-bar-item value="home">Home</m-navigation-bar-item>`;
    document.body.append(sameTaskBar);
    sameTaskBar.querySelector("m-navigation-bar-item")!.setAttribute("icon", ICON);

    // Microtask: icon added in queueMicrotask before the animation frame fires.
    const microtaskRail = document.createElement("m-navigation-rail");
    microtaskRail.innerHTML = `<m-navigation-rail-item value="inbox">Inbox</m-navigation-rail-item>`;
    document.body.append(microtaskRail);
    queueMicrotask(() => {
      microtaskRail.querySelector("m-navigation-rail-item")!.setAttribute("icon", ICON);
    });

    // Removed host: detached before the animation frame fires.
    const removedBar = document.createElement("m-navigation-bar");
    removedBar.innerHTML = `<m-navigation-bar-item value="gone">Gone</m-navigation-bar-item>`;
    document.body.append(removedBar);
    removedBar.remove();

    await nextFrame();
    await nextFrame();
    expect(messages).toEqual([]);
  });

  test("complete items, production mode, native ESM without process, and material/ssr stay silent without dangling timers", async () => {
    const completeBar = document.createElement("m-navigation-bar");
    completeBar.innerHTML = `<m-navigation-bar-item value="home" icon='${ICON}'>Home</m-navigation-bar-item>`;
    document.body.append(completeBar);
    await nextFrame();
    expect(messages).toEqual([]);

    for (const mode of ["development", undefined, "production"] as const) {
      if (mode === undefined) delete process.env.NODE_ENV;
      else process.env.NODE_ENV = mode;
      const ssrBar = renderElement(
        "m-navigation-bar",
        { value: "home" },
        `<m-navigation-bar-item value="home">Home</m-navigation-bar-item><m-navigation-bar-item value="saved" icon='${ICON}'>Saved</m-navigation-bar-item>`,
      );
      const ssrRail = renderElement(
        "m-navigation-rail",
        { value: "inbox" },
        `<m-navigation-rail-item value="inbox">Inbox</m-navigation-rail-item><m-navigation-rail-item value="saved" icon='${ICON}'>Saved</m-navigation-rail-item>`,
      );
      expect(ssrBar).toContain('data-id="saved"');
      expect(ssrBar).not.toContain('data-id="home"');
      expect(ssrRail).toContain('data-id="saved"');
      expect(ssrRail).not.toContain('data-id="inbox"');
    }
    await nextFrame();
    expect(messages).toEqual([]);

    // Prove in a child process across all three NODE_ENV modes that material/ssr drops
    // its scheduled frame when the render ends and no timer keeps the process alive.
    const root = resolve(import.meta.dir, "../..");
    const distSsr = resolve(root, "dist/ssr/index.js");
    const useDist = existsSync(distSsr);
    const ssrEntry = useDist ? distSsr : resolve(root, "src/ssr/index.ts");
    const cssSetup = useDist
      ? ""
      : `import { registerStyles } from ${JSON.stringify(resolve(root, "src/elements/styles.ts"))}; registerStyles({ ripple: "", "navigation-bar": "", "navigation-rail": "" });`;
    for (const mode of ["development", undefined, "production"] as const) {
      const env = { ...process.env };
      if (mode === undefined) delete env.NODE_ENV;
      else env.NODE_ENV = mode;
      const child = Bun.spawn(
        [
          process.execPath,
          "-e",
          `${cssSetup}
           import { renderElement } from ${JSON.stringify(ssrEntry)};
           const icon = '<svg viewBox="0 0 24 24"><path d="M4 4h16v16H4z"/></svg>';
           const bar = renderElement("m-navigation-bar", { value: "home" }, \`<m-navigation-bar-item value="home">Home</m-navigation-bar-item><m-navigation-bar-item value="saved" icon='\${icon}'>Saved</m-navigation-bar-item>\`);
           const rail = renderElement("m-navigation-rail", { value: "inbox" }, \`<m-navigation-rail-item value="inbox">Inbox</m-navigation-rail-item><m-navigation-rail-item value="saved" icon='\${icon}'>Saved</m-navigation-rail-item>\`);
           if (!bar.includes('data-id="saved"') || bar.includes('data-id="home"') || !rail.includes('data-id="saved"') || rail.includes('data-id="inbox"')) throw new Error("unexpected SSR markup");`,
        ],
        { cwd: root, env, stdout: "pipe", stderr: "pipe" },
      );
      const [stdout, stderr, exitCode] = await Promise.all([
        new Response(child.stdout).text(),
        new Response(child.stderr).text(),
        child.exited,
      ]);
      expect(exitCode, stderr).toBe(0);
      expect(stdout.trim()).toBe("");
      expect(stderr.trim()).toBe("");
    }

    process.env.NODE_ENV = "production";
    const prodBar = document.createElement("m-navigation-bar");
    prodBar.innerHTML = `<m-navigation-bar-item value="home">Home</m-navigation-bar-item>`;
    const prodRail = document.createElement("m-navigation-rail");
    prodRail.innerHTML = `<m-navigation-rail-item>Inbox</m-navigation-rail-item>`;
    document.body.append(prodBar, prodRail);
    expect(declaredItems(prodBar, "home")).toEqual([]);
    expect(declaredItems(prodRail, null)).toEqual([]);
    await nextFrame();
    expect(messages).toEqual([]);

    const processDescriptor = Object.getOwnPropertyDescriptor(globalThis, "process")!;
    try {
      Object.defineProperty(globalThis, "process", { configurable: true, value: undefined });
      const rawEsmBar = document.createElement("m-navigation-bar");
      rawEsmBar.innerHTML = `<m-navigation-bar-item value="home">Home</m-navigation-bar-item>`;
      const rawEsmRail = document.createElement("m-navigation-rail");
      rawEsmRail.innerHTML = `<m-navigation-rail-item value="inbox">Inbox</m-navigation-rail-item>`;
      document.body.append(rawEsmBar, rawEsmRail);
      expect(declaredItems(rawEsmBar, "home")).toEqual([]);
      expect(declaredItems(rawEsmRail, "inbox")).toEqual([]);
      await nextFrame();
      expect(messages).toEqual([]);
    } finally {
      Object.defineProperty(globalThis, "process", processDescriptor);
    }
  });

  test("production application bundle erases the diagnostic with zero added bytes", async () => {
    const root = resolve(import.meta.dir, "../..");
    const railPath = resolve(root, "src/elements/navigation-rail.ts");
    const railSource = await Bun.file(railPath).text();
    const strippedRailSource = railSource
      .replace(/^const warnedMissingIcon = [\s\S]*?;\n\n/m, "")
      .replace(/\s*if \(\/\*#__PURE__\*\/[\s\S]*?\n\s*\}\);\n\s*\}/m, "");
    expect(strippedRailSource).not.toBe(railSource);
    for (const entry of ["src/elements/navigation-bar.ts", "src/elements/navigation-rail.ts"]) {
      const dev = await Bun.build({
        entrypoints: [resolve(root, entry)],
        target: "browser",
        minify: true,
        define: { "process.env.NODE_ENV": '"development"' },
      });
      const prod = await Bun.build({
        entrypoints: [resolve(root, entry)],
        target: "browser",
        minify: true,
        define: { "process.env.NODE_ENV": '"production"' },
      });
      const baseline = await Bun.build({
        entrypoints: [resolve(root, entry)],
        target: "browser",
        minify: true,
        define: { "process.env.NODE_ENV": '"production"' },
        plugins: [{
          name: "strip-rail-warning",
          setup(build) {
            build.onLoad({ filter: /src\/elements\/navigation-rail\.ts$/ }, () => ({
              contents: strippedRailSource,
              loader: "ts",
            }));
          },
        }],
      });
      expect(dev.success).toBe(true);
      expect(prod.success).toBe(true);
      expect(baseline.success).toBe(true);
      const devCode = await dev.outputs[0]!.text();
      const prodCode = await prod.outputs[0]!.text();
      const baselineCode = await baseline.outputs[0]!.text();
      expect(devCode).toContain("has no icon");
      expect(prodCode).not.toContain("has no icon");
      expect(Buffer.byteLength(prodCode)).toBe(Buffer.byteLength(baselineCode));
    }
    const reference = await Bun.file(resolve(root, "test/fixtures/readme-contracts.md")).text();
    expect(reference).toContain("Each `<m-navigation-bar-item>` and `<m-navigation-rail-item>` requires an icon.");
    expect(reference).toContain("Server rendering and native browser ESM without a `process` global stay silent.");
    expect(reference).toContain('Production application bundles that replace `process.env.NODE_ENV` with `"production"` strip the diagnostic.');
  });
});
