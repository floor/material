// test/ssr/svelte-shadow.test.ts
import { expect, test } from "bun:test";
import { fileURLToPath } from "node:url";
import { elements } from "../../src/elements";
import { declarationModules, elementModules, optInElements } from "../../scripts/element-modules";
import { describe, writeLive, writeOrdinaryLive } from "../../src/elements/adapter";
import { adapter } from "../../src/svelte/runtime";
import { namedSlot } from "../../src/svelte/slots";
import { componentSource, declarationSource } from "../../scripts/svelte-package";

const branch = "{#if shadow}{@html shadow}{/if}";

test("every generated Svelte element emits the server shadow branch, and declarations do not", () => {
  for (const { name, module, styles } of elementModules) {
    const spec = elements[name as keyof typeof elements].spec;
    const live = Object.keys(spec.properties ?? {});
    const source = componentSource(name, module, styles, spec);
    expect(source, name).toContain("generatedDescription(spec, ");
    const writer = name === "list" ? "writeListLive" : name === "slider" ? "writeLive" : "writeOrdinaryLive";
    const writerModule = name === "list" ? "./adapter.js" : "../elements/adapter.js";
    if (live.length) {
      expect(source, name).toContain("const runtime = createAdapter(");
      expect(source, name).toContain(`import { ${writer} } from "${writerModule}"`);
    } else {
      expect(spec.model, name).toBeUndefined();
      expect(spec.defaults, name).toBeUndefined();
      expect(source, name).toContain("const runtime = createPlainAdapter(");
      expect(source, name).not.toContain('from "../elements/adapter.js"');
      expect(source, name).not.toContain("get live()");
      expect(source, name).not.toContain("set: {}");
    }
    expect(source.includes('from "./slots.js"'), name).toBe(!!spec.slots?.length);
    if (!spec.slots?.length) expect(source, name).not.toContain("{#each");
    if (spec.slots?.length === 1) {
      expect(source, name).not.toContain("{#each");
      expect(source, name).toContain("namedSlot(");
    }
    expect(source, name).toContain(branch);
    expect(source, name).toContain("shadowMarkup");
    expect(source, name).toContain(", shadow)}");
  }
  for (const { name, module } of declarationModules) {
    const source = declarationSource(name, module);
    expect(source, name).not.toContain("shadowMarkup");
    expect(source, name).not.toContain("{@html");
  }
});

test("direct Svelte adapters distinguish named snippets, text and symbol attachments", () => {
  const dialog = adapter(elements.dialog.spec, () => "m-dialog");
  const headline = (): void => {};
  const symbol = Symbol("attachment");
  const props = { headline, [symbol]: headline };
  const snippets = dialog.snippets(props);
  expect(snippets.map(([slot]) => slot)).toEqual(["headline"]);
  expect(snippets[0][1] === headline).toBe(true);
  const attrs = dialog.attributes(props, {});
  expect(attrs.headline).toBeUndefined();
  expect(Reflect.get(attrs, symbol)).toBe(headline);
  expect(dialog.attributes({ headline: "Title" }, {}).headline).toBe("Title");
  expect(dialog.snippets({ headline: "Title" })).toEqual([]);
  expect(adapter(elements.switch.spec, () => "m-switch").snippets(props)).toEqual([]);
});

test("the single-slot server reader sends only a function to the declared slot", () => {
  const slot = namedSlot("header", "header");
  const header = () => undefined;
  expect(slot.snippets({ header, other: header })).toEqual([["header", header]]);
  expect(slot.snippets({ header: "Title" })).toEqual([]);
  expect(slot.isSnippet("header", "Title")).toBe(false);
});

test("the Svelte writers preserve dependent values and ordinary list order", () => {
  const writes: string[] = [];
  const host = new Proxy({ secondValue: 25 }, {
    set(target, key, value) {
      writes.push(String(key));
      return Reflect.set(target, key, value);
    },
  }) as unknown as HTMLElement;
  const live: Record<string, unknown> = { value: 40, secondValue: 80, values: [40, 80] };
  writeLive(host, describe(elements.slider.spec), key => live[key]);
  expect(writes.splice(0)).toEqual(["secondValue", "value"]);
  live.value = 80;
  writeOrdinaryLive(host, describe(elements.scrollField.spec), key => live[key]);
  expect(writes.splice(0)).toEqual(["values", "value"]);
  live.value = "a";
  live.values = ["a", "b"];
  writeOrdinaryLive(host, describe(elements.list.spec), key => live[key]);
  expect(writes).toEqual(["value", "values"]);
});

test("generated opt-ins use the ordinary writer when no live property depends on another", () => {
  for (const entry of optInElements.filter(entry => entry.generated)) {
    const { name, styles, spec } = entry;
    const source = componentSource(name, `components/${name}/element`, styles, spec!);
    if (Object.keys(spec!.properties ?? {}).length) expect(source, name).toContain('import { writeOrdinaryLive } from "../elements/adapter.js"');
    else expect(source, name).toContain("const runtime = createPlainAdapter(");
  }
});

// The fixture imports the Svelte runtime before any DOM shim, so `isBrowser`
// stays false, and the SSR bridge it installs stays in that process.
test("Svelte shadow markup is server-only, uses the shared SSR bridge, and skips opt-outs", async () => {
  const child = Bun.spawn([
    process.execPath, "test", "--timeout", "20000", fileURLToPath(new URL("./svelte-shadow.fixture.ts", import.meta.url)),
  ], { stdout: "pipe", stderr: "pipe" });
  const [stdout, stderr, code] = await Promise.all([
    new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited,
  ]);
  expect(code, stdout + stderr).toBe(0);
}, 60000);
