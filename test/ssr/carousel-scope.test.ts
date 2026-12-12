import { expect, test } from "bun:test";
import { fileURLToPath } from "node:url";

// Other suites install browser globals. Exercise the real server realm in isolation.
test("carousel rendering, server scope and slide adoption in an isolated process", async () => {
  const child = Bun.spawn([
    process.execPath, "test", "--timeout", "20000", fileURLToPath(new URL("./carousel-scope.fixture.ts", import.meta.url)),
  ], { stdout: "pipe", stderr: "pipe" });
  const [stdout, stderr, code] = await Promise.all([
    new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited,
  ]);
  expect(code, stdout + stderr).toBe(0);
}, 20000);

test("browser bundle of the carousel element excludes server preview and size helpers", async () => {
  const entry = fileURLToPath(new URL("../../src/elements/carousel.ts", import.meta.url));
  const result = await Bun.build({ entrypoints: [entry], format: "esm", target: "browser" });
  expect(result.success).toBe(true);
  const code = await result.outputs[0]!.text();
  expect(code).not.toContain("openingPreview");
  expect(code).not.toContain("serverCarouselSize");
  expect(code).not.toContain("left:auto");
  expect(code).not.toContain("left: auto");
  expect(code).toContain('Symbol.for("mtrl.ssr")');
});
