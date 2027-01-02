import { mkdir } from "node:fs/promises";
import { join, resolve } from "node:path";
import { firefox, webkit, type Page } from "playwright";
import { launchChromium } from "./browser-profile";

// Compare the published 3.23.30 package with the 3.23.31 candidate.
const [published, release, output, ...options] = process.argv.slice(2);
const trial = options.includes("trial");
const [engineFilter, componentFilter] = options.filter(option => option !== "trial");
const engines = ["chromium", "firefox", "webkit"].filter(e => !engineFilter || e === engineFilter);
const components = ["fab", "extended-fab", "fab-menu"].filter(c => !componentFilter || c === componentFilter);
if (!published || !release || !output || !engines.length || !components.length) {
  throw new Error("Usage: bun scripts/compare-3.23.31.ts <published> <release> <output> [chromium|firefox|webkit] [component] [trial]");
}

type Row = {
  id: string;
  component: string;
  mode: string;
  size: string;
  label: string | null;
  named: boolean;
  open: boolean;
};
const cases: Row[] = [];
const names = new Map<string, string | null>([["absent", null], ["empty", ""], ["spaces", "   "], ["name", "Compose"]]);
for (const component of components) {
  const menu = component === "fab-menu";
  const sizes = menu ? ["list", "menu"] : [component === "fab" ? "default" : "baseline", "small", "medium", "large"];
  for (const mode of ["factory", "element", "upgrade"]) {
    for (const size of sizes) {
      for (const [name, label] of names) {
        for (const named of menu ? [false] : [false, true]) {
          for (const open of menu ? [false, true] : [false]) {
            if (trial && (menu
              ? name !== (open ? "empty" : "name")
              : size !== sizes[0] || name !== (named ? "empty" : "name"))) continue;
            const id = [component, mode, size, name, menu ? open ? "open" : "closed" : named ? "label" : "icon"].join("/");
            cases.push({ id, component, mode, size, label, named, open });
          }
        }
      }
    }
  }
}

function seedIds() {
  let seed = 123456789;
  Math.random = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

type Reading = { fields: Record<string, unknown>; errors: string[]; threw?: boolean };
async function bounded<T>(name: string, work: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([work, new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error(name + " timed out after 10 s")), 10_000);
    })]);
  } finally {
    clearTimeout(timer);
  }
}
declare global {
  interface Window { fabComparison: { original: Element; focus: Element | null } }
}

async function mount(row: Row) {
  const { component, mode, size, label, named, open } = row;
  const menu = component === "fab-menu";
  const extended = component === "extended-fab";
  // A plain FAB has no text slot. Give the icon a name in the labelled case.
  const icon = '<svg viewBox="0 0 24 24" ' + (named && !extended ? 'role="img"><title>Write</title>' : 'aria-hidden="true">') +
    '<path d="M3 11h18v2H3z"/></svg>';
  const text = extended && named ? "Write" : "";
  const mount = document.querySelector("#mount")!;
  if (mode === "factory") {
    const { default: create } = await import("/dist/components/" + component + "/index.js");
    const config = { icon, ...(label === null ? {} : { ariaLabel: label }) };
    const instance = create(menu ? { ...config, presentation: size, items: [{ id: "reply", text: "Reply" }] } :
      { ...config, size, ...(extended ? { text } : {}) });
    mount.append(instance.element);
    if (open) instance.open();
  } else {
    const define = async () => {
      await import("/dist/elements/css/" + component + ".js");
      const api = await import("/dist/elements/" + component + ".js");
      if (menu) api.defineFabMenu();
      else if (extended) api.defineExtendedFab();
      else api.defineFab();
    };
    if (mode === "element") await define();
    const host = document.createElement("m-" + component);
    host.setAttribute("icon", icon);
    if (label !== null) host.setAttribute("aria-label", label);
    if (menu) {
      host.setAttribute("presentation", size);
      host.innerHTML = "<m-fab-menu-item>Reply</m-fab-menu-item>";
      if (open) host.setAttribute("open", "");
    } else {
      host.setAttribute("size", size);
      host.textContent = text;
    }
    mount.append(host);
    if (mode === "upgrade") await define();
  }
}

async function measure(page: Page, url: string, row: Row): Promise<Reading> {
  const errors: string[] = [];
  const onError = (error: Error) => errors.push(error.message);
  page.on("pageerror", onError);
  try {
    await page.goto(url, { timeout: 10_000 });
    await bounded("mount " + row.mode, page.evaluate(mount, row));
    const menu = row.component === "fab-menu";
    const button = page.locator(menu ? ".mtrl-fab-menu__fab" : "button.mtrl-" + row.component);
    if (row.open && row.size === "menu") await page.locator(".mtrl-menu--visible").waitFor({ timeout: 10_000 });
    if (row.open) await page.waitForTimeout(400);
    await bounded("initial focus", button.evaluate((node, closed) => {
      if (closed) node.focus();
      const root = node.getRootNode() as Document | ShadowRoot;
      window.fabComparison = { original: node, focus: root.activeElement };
    }, !row.open));
    const fields: Record<string, unknown> = {};
    const sample = async (step: string) => {
      const state = await bounded(step + " button", button.evaluate((node, row) => {
        const { original, focus } = window.fabComparison;
        const active = (node.getRootNode() as Document | ShadowRoot).activeElement;
        const variant = row.component === "fab-menu"
          ? node.closest(".mtrl-fab-menu")?.classList.contains("mtrl-fab-menu--" + row.size)
          : node.classList.contains("mtrl-" + row.component + "--" + row.size);
        if (!variant) throw new Error("Missing " + row.component + " " + row.size);
        return {
          present: node.hasAttribute("aria-label"), attribute: node.getAttribute("aria-label"),
          sameButton: node === original, focused: active === node, focusStayed: active === focus,
          expanded: node.getAttribute("aria-expanded"),
        };
      }, row));
      const snapshot = await bounded(step + " accessibility snapshot", button.ariaSnapshot());
      const name = snapshot.match(/^- button(?: "([^"]*)")?/);
      if (!name) throw new Error("Missing button in accessibility snapshot: " + snapshot);
      for (const [key, value] of Object.entries({ ...state, name: name[1] ?? "" })) fields[step + "." + key] = value;
    };
    await sample("initial");
    if (menu && row.mode !== "factory") {
      for (const [step, value] of [["changed", "Reply"], ["empty", ""], ["removed", null], ["again", "Send"]] as const) {
        await bounded(step + " label", page.evaluate(label => {
          const host = document.querySelector("m-fab-menu")!;
          if (label === null) host.removeAttribute("aria-label");
          else host.setAttribute("aria-label", label);
        }, value));
        await sample(step);
      }
    }
    return { fields, errors };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    errors.push(message.split(/\r?\n/, 1)[0]);
    return { fields: {}, errors, threw: true };
  } finally {
    page.off("pageerror", onError);
  }
}

async function serve(folder: string) {
  const root = resolve(folder);
  const dist = await Bun.file(join(root, "dist/index.js")).exists() ? join(root, "dist") : root;
  if (!await Bun.file(join(dist, "index.js")).exists()) throw new Error("Missing package at " + dist);
  return Bun.serve({
    hostname: "127.0.0.1", port: 0,
    async fetch(request) {
      const path = new URL(request.url).pathname;
      if (path === "/") return new Response(`<!doctype html><link rel="stylesheet" href="/dist/styles.css">
        <style>html,body{margin:0}#mount{position:relative}</style>
        <main id="mount"></main><div id="following">Following content</div>`,
        { headers: { "content-type": "text/html" } });
      const file = resolve(dist, path.slice("/dist/".length));
      if (!path.startsWith("/dist/") || !file.startsWith(dist + "/") || !await Bun.file(file).exists()) {
        return new Response(null, { status: 404 });
      }
      return new Response(Bun.file(file), {
        headers: { "content-type": path.endsWith(".css") ? "text/css" : "text/javascript" },
      });
    },
  });
}

async function read(engine: string, folder: string) {
  const server = await serve(folder);
  const traces: Reading[] = [];
  let index = 0;
  try {
    const browser = engine === "chromium" ? null : await (engine === "firefox" ? firefox : webkit).launch();
    const shared = browser ? null : await launchChromium({ headless: true });
    try {
      // Separate contexts keep each lane's focus independent. A fresh document
      // per case also clears the component registry and any pending callbacks.
      const lanes = Array.from({ length: Math.min(10, cases.length) }, async () => {
        const context = browser ? await browser.newContext() : await shared!.browser()!.newContext();
        try {
          let page: Page | undefined;
          while (index < cases.length) {
            const i = index++;
            try {
              if (!page) {
                page = await bounded("new page", context.newPage());
                page.setDefaultTimeout(2500);
                await bounded("seed ids", page.addInitScript(seedIds));
              }
              traces[i] = await bounded("case " + cases[i].id, measure(page, server.url.href, cases[i]));
            } catch (error) {
              const message = error instanceof Error ? error.message : String(error);
              traces[i] = { fields: {}, errors: [message.split(/\r?\n/, 1)[0]], threw: true };
            }
            if (traces[i].threw && page) {
              await bounded("close failed page", page.close()).catch(() => undefined);
              page = undefined;
            }
          }
        } finally {
          await context.close();
        }
      });
      await Promise.all(lanes);
    } finally {
      await shared?.close();
      await browser?.close();
    }
  } finally {
    server.stop(true);
  }
  return traces;
}

const differences: string[] = [];
const noise: string[] = [];
let expected = 0;
let unexpected = 0;
let total = 0;
const thrown = { base: 0, repeat: 0, candidate: 0 };
let compared = 0;
const encode = (value: unknown) => JSON.stringify(value) ?? "missing";
const exceptions = new Map<string, { count: number; id: string }>();

function compare(engine: string, row: Row, old: Reading[], again: Reading[], next: Reading[], index: number) {
  const id = engine + "/" + row.id;
  const base = old[index], repeat = again[index], candidate = next[index];
  total++;
  if (base.threw) thrown.base++;
  if (repeat.threw) thrown.repeat++;
  if (candidate.threw) thrown.candidate++;
  const report = (field: string, a: unknown, b: unknown, c: unknown, allowed = false) => {
    const first = encode(a), second = encode(b), last = encode(c);
    if (first !== second) noise.push([id, field, first, second, last].join("\t"));
    else if (first !== last) {
      differences.push([allowed ? "expected" : "unexpected", id, field, first, last].join("\t"));
      if (allowed) expected++;
      else unexpected++;
    }
  };
  if (base.threw || repeat.threw || candidate.threw) {
    // Count each error once per case across the three readings.
    const messages = new Set([base, repeat, candidate].filter(reading => reading.threw).map(reading => reading.errors.at(-1)!));
    for (const message of messages) {
      const entry = exceptions.get(message) ?? { count: 0, id };
      entry.count++;
      exceptions.set(message, entry);
    }
    if (!(base.threw && repeat.threw && candidate.threw)) report("exception", base, repeat, candidate);
    if (base.threw && repeat.threw && candidate.threw) {
      differences.push(["unexpected", id, "all readings threw", ...messages].join("\t"));
      unexpected++;
    }
    if (candidate.threw && !base.threw && !repeat.threw && encode(base) !== encode(repeat)) {
      differences.push(["unexpected", id, "exception", "none", encode(candidate.errors)].join("\t"));
      unexpected++;
    }
    return;
  }
  compared++;
  report("errors", base.errors, repeat.errors, candidate.errors);
  const labels: Record<string, string | null> = { initial: row.label };
  if (row.component === "fab-menu" && row.mode !== "factory") {
    Object.assign(labels, { changed: "Reply", empty: "", removed: null, again: "Send" });
  }
  const omissions = new Set<string>();
  for (const [step, label] of Object.entries(labels)) {
    const omit = row.component !== "extended-fab" && (label === "" || step === "removed");
    const attribute = omit ? null : label;
    const required: Record<string, unknown> = {
      present: attribute !== null,
      attribute,
      sameButton: true,
      expanded: row.component === "fab-menu" ? String(row.open) : null,
    };
    if (label?.trim()) required.name = label;
    else if (row.component === "extended-fab" && row.named) required.name = "Write";
    for (const [field, wanted] of Object.entries(required)) {
      const key = step + "." + field;
      if (candidate.fields[key] !== wanted) {
        differences.push(["unexpected", id, key + " requirement", encode(wanted), encode(candidate.fields[key])].join("\t"));
        unexpected++;
      }
    }
    // Both factories used to write the empty string. The menu element also
    // wrote it on removal, even though absence at creation omitted the name.
    if (omit && base.fields[step + ".attribute"] === "" && base.fields[step + ".present"] === true &&
        candidate.fields[step + ".attribute"] === null && candidate.fields[step + ".present"] === false) {
      omissions.add(step + ".present");
      omissions.add(step + ".attribute");
    }
  }
  for (const [key, value] of Object.entries(candidate.fields)) {
    report(key, base.fields[key], repeat.fields[key], value, omissions.has(key));
  }
}

await mkdir(output, { recursive: true });
for (const engine of engines) {
  const base = await read(engine, published);
  const repeat = await read(engine, published);
  const candidate = await read(engine, release);
  cases.forEach((row, i) => compare(engine, row, base, repeat, candidate, i));
  await Bun.write(join(output, "differences.txt"), differences.map(line => line + "\n").join(""));
  await Bun.write(join(output, "noise.txt"), noise.map(line => line + "\n").join(""));
}
for (const [message, { count, id }] of exceptions) {
  console.log(`Threw in ${count} case(s), e.g. ${id}: ${message}`);
}
console.log(`${total} cases per reading, ${compared} compared without exceptions, ${expected} expected, ${unexpected} unexpected, ${noise.length} noise differences, threw: base ${thrown.base}, repeat ${thrown.repeat}, candidate ${thrown.candidate}.`);
if (unexpected) process.exitCode = 1;
