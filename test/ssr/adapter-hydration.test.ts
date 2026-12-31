import { expect, test } from "bun:test";
import { fileURLToPath } from "node:url";

test("generated Vue wrappers select the range writer and text edit hook only where needed", async () => {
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
