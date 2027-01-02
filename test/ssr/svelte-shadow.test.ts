// test/ssr/svelte-shadow.test.ts
import { expect, test } from "bun:test";
import { fileURLToPath } from "node:url";
import { elements } from "../../src/elements";
import { declarationModules, elementModules, optInElements } from "../../scripts/element-modules";
import { describe, writeLive, writeOrdinaryLive, type ComponentSpec } from "../../src/elements/adapter";
import { adapter, generatedDescription } from "../../src/svelte/runtime";
import { componentSource, declarationSource } from "../../scripts/svelte-package";

const branch = "{#if shadow}{@html shadow}{/if}";

test("every generated Svelte plan matches the element description, including opt-ins", () => {
  const check = (name: string, source: string, spec: ComponentSpec) => {
    const json = source.match(/generatedDescription\(spec, (\{.*?\})\)/)?.[1];
    if (!json) throw new Error(`${name}: missing generated plan`);
    const plan = JSON.parse(json);
    const expected = describe(spec);
    const actual = generatedDescription(spec, plan);
    expect(plan.defaults, name).toEqual(Object.fromEntries(
      [...expected.shadowedBy].map(([key, attribute]) => [attribute.name, key]),
    ));
    expect(actual.properties, name).toEqual(expected.properties);
    expect(actual.writeOrder, name).toEqual(expected.writeOrder);
    expect(actual.events, name).toEqual(expected.events);
    expect(actual.form, name).toBe(expected.form);
    // Each instance owns its WeakMaps. Compare which attributes get one.
    const attributes = (description: typeof actual) => [...description.attributes].map(
      ([key, attribute]) => [key, { ...attribute, written: attribute.written instanceof WeakMap }],
    );
    expect(attributes(actual), name).toEqual(attributes(expected));
    expect([...actual.shadowedBy], name).toEqual([...expected.shadowedBy]);
  };
  for (const { name, module, styles } of elementModules) {
    const spec = elements[name as keyof typeof elements].spec;
    check(name, componentSource(name, module, styles, spec), spec);
  }
  for (const { name, generated, styles, spec } of optInElements) {
    if (!generated) continue;
    if (!spec) throw new Error(name);
    check(name, componentSource(name, `components/${name}/element`, styles, spec), spec);
  }
});

test("every generated Svelte element emits the server shadow branch, and declarations do not", () => {
  for (const { name, module, styles } of elementModules) {
    const spec = elements[name as keyof typeof elements].spec;
    const live = Object.keys(spec.properties ?? {});
    const source = componentSource(name, module, styles, spec);
    const writer = name === "slider" ? "writeLive" : "writeOrdinaryLive";
    if (live.length) {
      expect(source, name).toContain("const runtime = createAdapter(");
      expect(source, name).toContain(`import { ${writer} } from "../elements/adapter.js"`);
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
    if (!spec) throw new Error(name);
    const source = componentSource(name, `components/${name}/element`, styles, spec);
    if (Object.keys(spec.properties ?? {}).length) expect(source, name).toContain('import { writeOrdinaryLive } from "../elements/adapter.js"');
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
