// test/ssr/render-element.test.ts
import { expect, test } from "bun:test";
import { fileURLToPath } from "node:url";
test("public SSR rendering in an isolated realm", async () => {
  const child = Bun.spawn([process.execPath, "test", "--timeout", "20000", fileURLToPath(new URL("./render.fixture.ts", import.meta.url))], { stdout: "pipe", stderr: "pipe" });
  const [stdout, stderr, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
  expect(code, stdout + stderr).toBe(0);
}, 30000);

test("client entries cannot reach SSR", async () => {
  for (const entry of ["src/index.ts", "src/elements/index.ts", "src/react/index.ts", "src/vue/index.ts", "src/solid/index.ts", "src/svelte/runtime.ts"]) {
    const result = await Bun.build({ entrypoints: [entry], target: "browser", packages: "external", sourcemap: "external" });
    expect(result.success, String(result.logs)).toBe(true);
    const map = await result.outputs.find(output => output.kind === "sourcemap")!.json();
    expect(map.sources.some((source: string) => /\/ssr\//.test(source)), entry).toBe(false);
  }
});

test("SSR opt-out in an isolated realm", async () => {
  const child = Bun.spawn([process.execPath, "test", "--timeout", "20000", fileURLToPath(new URL("./opt-out.fixture.ts", import.meta.url))], { stdout: "pipe", stderr: "pipe" });
  const [stdout, stderr, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
  expect(code, stdout + stderr).toBe(0);
}, 30000);

test("the scaffold through renderElement in an isolated realm", async () => {
  const child = Bun.spawn([process.execPath, "test", "--timeout", "20000", fileURLToPath(new URL("./scaffold.fixture.ts", import.meta.url))], { stdout: "pipe", stderr: "pipe" });
  const [stdout, stderr, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
  expect(code, stdout + stderr).toBe(0);
}, 30000);

test("foreign elements through renderElement in an isolated realm", async () => {
  const child = Bun.spawn([process.execPath, "test", "--timeout", "20000", fileURLToPath(new URL("./foreign-elements.fixture.ts", import.meta.url))], { stdout: "pipe", stderr: "pipe" });
  const [stdout, stderr, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
  expect(code, stdout + stderr).toBe(0);
}, 30000);

test("foreign React wrappers through material/ssr/host in an isolated realm", async () => {
  const child = Bun.spawn([process.execPath, "test", "--timeout", "20000", fileURLToPath(new URL("./foreign-react.fixture.ts", import.meta.url))], { stdout: "pipe", stderr: "pipe" });
  const [stdout, stderr, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
  expect(code, stdout + stderr).toBe(0);
}, 30000);

test("foreign Svelte wrappers through material/ssr/host in an isolated realm", async () => {
  const child = Bun.spawn([process.execPath, "test", "--timeout", "20000", fileURLToPath(new URL("./foreign-svelte.fixture.ts", import.meta.url))], { stdout: "pipe", stderr: "pipe" });
  const [stdout, stderr, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
  expect(code, stdout + stderr).toBe(0);
}, 30000);

test("foreign Solid wrappers through material/ssr/host in an isolated realm", async () => {
  const child = Bun.spawn([process.execPath, "test", "--timeout", "20000", fileURLToPath(new URL("./foreign-solid.fixture.ts", import.meta.url))], { stdout: "pipe", stderr: "pipe" });
  const [stdout, stderr, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
  expect(code, stdout + stderr).toBe(0);
}, 30000);

test("foreign Vue wrappers through material/ssr/host in an isolated realm", async () => {
  const child = Bun.spawn([process.execPath, "test", "--timeout", "20000", fileURLToPath(new URL("./foreign-vue.fixture.ts", import.meta.url))], { stdout: "pipe", stderr: "pipe" });
  const [stdout, stderr, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
  expect(code, stdout + stderr).toBe(0);
}, 30000);
