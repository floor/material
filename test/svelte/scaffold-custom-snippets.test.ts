import { expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { compile } from "svelte/compiler";
import { render } from "svelte/server";

const root = resolve(import.meta.dir, "../..");
const packageName = (JSON.parse(readFileSync(join(root, "package.json"), "utf8")) as { name: string }).name;
const scaffoldCssFilter = new RegExp(`^${packageName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}/elements/css/scaffold$`);

async function renderSvelteApp(appSource: string): Promise<string> {
  const dir = mkdtempSync(join(tmpdir(), "mtrl-svelte-custom-snippets-"));
  try {
    const entry = join(dir, "entry.ts");
    const appPath = join(dir, "App.svelte");
    writeFileSync(appPath, appSource);
    writeFileSync(entry, `export { default } from "./App.svelte";`);
    const result = await Bun.build({
      entrypoints: [entry],
      outdir: join(dir, "out"),
      target: "bun",
      format: "esm",
      plugins: [
        {
          name: "svelte-ssr",
          setup(build) {
            build.onResolve({ filter: /^svelte(\/|$)/ }, ({ path }) => ({
              path: Bun.resolveSync(path, root),
            }));
            build.onResolve({ filter: scaffoldCssFilter }, () => ({
              path: "scaffold-css-noop",
              namespace: "noop",
            }));
            build.onLoad({ filter: /.*/, namespace: "noop" }, () => ({
              contents: "",
              loader: "js",
            }));
            build.onLoad({ filter: /\.svelte$/ }, async ({ path }) => {
              const source = await Bun.file(path).text();
              const compiled = compile(source, { filename: path, generate: "server" });
              return { contents: compiled.js.code, loader: "js" };
            });
          },
        },
      ],
    });
    if (!result.success) {
      throw new Error(result.logs.map((l) => l.message).join("\n"));
    }
    const mod = await import(result.outputs[0]!.path);
    return render(mod.default).body;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test("Scaffold.svelte renders custom pane and pane-bar snippets into slotted spans without leaking attributes", async () => {
  const scaffoldPath = JSON.stringify(join(root, "src/svelte/Scaffold.svelte"));
  const layoutsPath = JSON.stringify(join(root, "src/core/layout/scaffold/layouts.ts"));
  const html = await renderSvelteApp(`
    <script>
      import Scaffold from ${scaffoldPath};
      import { defineLayout } from ${layoutsPath};
      const layout = defineLayout({
        panes: [
          { name: "inbox", width: 248, label: "Inbox", adapt: "hide" },
          { name: "message", width: "flex", label: "Message" },
        ],
        home: "inbox",
        shows: { two: "medium" },
      });
    </script>
    <Scaffold {layout}>
      {#snippet inbox()}<p>Inbox body</p>{/snippet}
      {#snippet message()}<p>Message body</p>{/snippet}
      {#snippet inboxTop()}<header>Inbox top</header>{/snippet}
    </Scaffold>
  `);

  expect(html).toContain('slot="inbox"');
  expect(html).toContain("Inbox body");
  expect(html).toContain('slot="message"');
  expect(html).toContain("Message body");
  expect(html).toContain('slot="inbox-top"');
  expect(html).toContain("Inbox top");
  expect(html).not.toMatch(/<m-scaffold[^>]*\sinbox=/);
  expect(html).not.toMatch(/<m-scaffold[^>]*\smessage=/);
  expect(html).not.toMatch(/<m-scaffold[^>]*\sinboxTop=/);
});
