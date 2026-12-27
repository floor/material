import { expect, test } from "bun:test";
import { fileURLToPath } from "node:url";
import { compileString } from "sass";

// Isolate DOM globals and observers from unrelated component test fixtures.
test("real drawer accessibility regressions", async () => {
  const child = Bun.spawn([process.execPath, "test", "--timeout", "20000", fileURLToPath(new URL("./accessibility.fixture.ts", import.meta.url))], { stdout: "pipe", stderr: "pipe" });
  const [stdout, stderr, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
  expect(code, stdout + stderr).toBe(0);
});

test("drawer sections expose focus immediately and delay hiding only while closing", () => {
  const { css } = compileString('@use "config" with ($prefix: "demo"); @use "components/drawer";', {
    loadPaths: ["src/styles"],
  });
  const duration = "var(--demo-drawer-section-motion-duration, 250ms)";
  const timing = `${duration} var(--demo-drawer-section-motion-easing, cubic-bezier(0.3, 0, 0, 1))`;
  const rule = (selector: string) => css.split("\n" + selector + " {").slice(1).map(block => block.split("}")[0]).join("\n");
  const panel = ".demo-drawer__group-items";
  expect(rule(panel)).toContain(`grid-template-rows ${timing}, visibility 0s linear ${duration};`);
  expect(rule(".demo-drawer__group--expanded > " + panel)).toContain(`grid-template-rows ${timing}, visibility 0s;`);
  expect(rule(panel + "-inner")).toContain(`transform ${timing}, opacity ${timing};`);
});
