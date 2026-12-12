// test/ssr/carousel-engine.test.ts
import { expect, test } from "bun:test";
import { fileURLToPath } from "node:url";

// A fresh process: the server entry installs its own DOM scope, so the server
// is measured without a browser's globals.
test("carousel server previews render without using the compatibility engine registry", async () => {
  const child = Bun.spawn([
    process.execPath, "test", "--timeout", "20000", fileURLToPath(new URL("./carousel-engine.fixture.ts", import.meta.url)),
  ], { stdout: "pipe", stderr: "pipe" });
  const [stdout, stderr, code] = await Promise.all([
    new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited,
  ]);
  expect(code, stdout + stderr).toBe(0);
}, 30000);
