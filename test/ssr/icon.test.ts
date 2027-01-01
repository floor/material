// test/ssr/icon.test.ts
import { expect, test } from "bun:test";
import { fileURLToPath } from "node:url";

test("the icon registry loads and handles markup without DOM globals", async () => {
  const entry = fileURLToPath(new URL("../../src/core/icons/index.ts", import.meta.url));
  const child = Bun.spawn([process.execPath, "-e", `
    import { getIcon, setIcons } from ${JSON.stringify(entry)};
    if (typeof Element !== "undefined" || typeof document !== "undefined") throw Error("Unexpected DOM");
    const markup = "<svg></svg>";
    setIcons({ close: markup });
    if (getIcon("close", "") !== markup) throw Error("Missing markup");
    setIcons({ close: null });
    if (getIcon("close", "fallback") !== "fallback") throw Error("Missing fallback");
  `], { stderr: "pipe" });
  const [stderr, code] = await Promise.all([new Response(child.stderr).text(), child.exited]);
  expect(code, stderr).toBe(0);
});

// A fresh process. The public SSR scope does not install HTMLImageElement.
// test/ssr/construct.fixture.ts does, so it cannot see this crash.
test("public SSR renders a button icon without HTMLImageElement", async () => {
  const child = Bun.spawn([
    process.execPath, "test", "--timeout", "20000", fileURLToPath(new URL("./icon.fixture.ts", import.meta.url)),
  ], { stdout: "pipe", stderr: "pipe" });
  const [stdout, stderr, code] = await Promise.all([
    new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited,
  ]);
  expect(code, stdout + stderr).toBe(0);
}, 30000);
