import { expect, test } from "bun:test";
import { fileURLToPath } from "node:url";
import { elements } from "../../src/elements";
import { elementModules, kebab, optInElements } from "../../scripts/element-modules";

test("generated Vue wrappers select the range writer and text edit hook only where needed", async () => {
  for (const { name } of elementModules) {
    const spec = elements[name as keyof typeof elements].spec;
    const plain = !spec.model && !Object.keys(spec.properties ?? {}).length;
    const source = await Bun.file(`src/vue/${kebab(name)}.ts`).text();
    expect(source, name).toContain(`/*#__PURE__*/ ${plain ? "createPlainComponent" : "createComponent"}(`);
  }
  for (const { name, generated, live } of optInElements) {
    if (!generated) continue;
    const source = await Bun.file(`src/vue/${name}.ts`).text();
    expect(source, name).toContain(`/*#__PURE__*/ ${live.length ? "createComponent" : "createPlainComponent"}(`);
  }
  const slider = await Bun.file("src/vue/slider.ts").text();
  const field = await Bun.file("src/vue/text-field.ts").text();
  expect(slider).toContain('createComponent(sliderElement.spec, defineSlider, "MSlider", false, writeLive)');
  expect(field).toContain('createComponent(textFieldElement.spec, defineTextField, "MTextField", false, undefined, adoptTextEdit)');
  for await (const name of new Bun.Glob("*.ts").scan("src/vue")) {
    if (name === "create.ts") continue;
    const source = await Bun.file(`src/vue/${name}`).text();
    if (name !== "slider.ts") expect(source).not.toMatch(/\bwriteLive\b/);
    if (name !== "text-field.ts") expect(source).not.toMatch(/\badoptTextEdit\b/);
  }
});

// The client builds of the frameworks and their element registry need a fresh DOM.
test("adapter hydration preserves visitor edits until the application writes", async () => {
  const child = Bun.spawn([
    process.execPath, "test", "--conditions=browser", "--timeout", "20000",
    fileURLToPath(new URL("./adapter-hydration.fixture.ts", import.meta.url)),
  ], { stdout: "pipe", stderr: "pipe" });
  const [stdout, stderr, code] = await Promise.all([
    new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited,
  ]);
  expect(code, stdout + stderr).toBe(0);
}, 60000);
