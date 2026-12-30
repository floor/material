import { expect, test } from "bun:test";
import { fileURLToPath } from "node:url";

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
