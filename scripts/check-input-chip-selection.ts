import assert from "node:assert/strict";
import { chromium, webkit } from "playwright";

const bundle = await Bun.build({
  entrypoints: ["src/components/chips/index.ts", "src/elements/chips.ts"],
  root: "src",
  naming: "[dir]/[name].js",
  target: "browser",
});
assert(bundle.success, String(bundle.logs));
const modules = new Map(bundle.outputs.map(output => [output.path.replace(/^\./, ""), output]));
const server = Bun.serve({
  hostname: "127.0.0.1",
  port: 0,
  fetch(request) {
    const output = modules.get(new URL(request.url).pathname);
    if (output) return new Response(output, { headers: { "Content-Type": "text/javascript" } });
    return new Response(`<!doctype html><html><body>
      <m-chips id="element">
        <m-chip variant="input" value="pinned" selected>Pinned</m-chip>
        <m-chip variant="input" value="attachment" selectable="false">Attachment</m-chip>
      </m-chips>
      <script type="module">
        import { createChips, createInputChip } from "/components/chips/index.js";
        import { defineChips } from "/elements/chips.js";
        defineChips();
        const standalone = createInputChip({ label: "Standalone", selectable: false, selected: true });
        standalone.element.id = "standalone";
        const defaultChip = createInputChip({ label: "Selectable" });
        defaultChip.element.id = "default";
        const group = createChips({
          multiSelect: false,
          chips: [
            { type: "input", label: "Read", value: "read", selected: true },
            { type: "input", label: "File", value: "file", selectable: false },
          ],
        });
        group.element.id = "factory-set";
        document.body.append(standalone.element, defaultChip.element, group.element);
        Object.assign(window, { standalone, group });
        document.body.dataset.ready = "true";
      </script></body></html>`, { headers: { "Content-Type": "text/html" } });
  },
});

const failures: string[] = [];
try {
  for (const engine of [chromium, webkit]) {
    const browser = await engine.launch();
    try {
      const page = await browser.newPage();
      await page.goto(server.url.href);
      await page.locator('[data-ready="true"]').waitFor();

      for (const [id, name] of [["standalone", "Standalone"], ["factory-set", "File"], ["element", "Attachment"]]) {
        const scope = page.locator(`#${id}`);
        const options = { name, exact: true };
        const roles = {
          button: await scope.getByRole("button", options).count(),
          checkbox: await scope.getByRole("checkbox", options).count(),
          remove: await scope.getByRole("button", { name: `Remove ${name}`, exact: true }).count(),
        };
        console.log(`${engine.name()} ${id}: ${JSON.stringify(roles)}`);
        if (roles.button !== 1 || roles.checkbox !== 0 || roles.remove !== 1) failures.push(`${engine.name()} ${id}`);
      }
      const state = await page.evaluate(() => {
        const standalone = Reflect.get(window, "standalone");
        const group = Reflect.get(window, "group");
        standalone.setSelected(true);
        group.getChips()[1].action.click();
        const element = document.querySelector("m-chips")!;
        element.component?.getChips()[1]!.action.click();
        return { standalone: standalone.isSelected(), group: group.getValue(), element: element.value };
      });
      if (JSON.stringify(state) !== JSON.stringify({ standalone: false, group: "read", element: ["pinned"] })) {
        failures.push(`${engine.name()} selection state: ${JSON.stringify(state)}`);
      }

      const mainAction = page.locator("#default").getByRole("checkbox", { name: "Selectable" });
      await mainAction.focus();
      await page.keyboard.press("Space");
      assert.equal(await mainAction.getAttribute("aria-checked"), "true");
      const declaration = page.locator('m-chip[value="attachment"]');
      await declaration.evaluate(el => el.removeAttribute("selectable"));
      assert.equal(await page.locator("#element").getByRole("checkbox", { name: "Attachment" }).count(), 1);
      await declaration.evaluate(el => el.setAttribute("selectable", "false"));
      const remove = page.locator("#element").getByRole("button", { name: "Remove Attachment" });
      await remove.evaluate(el => (el as HTMLButtonElement).click());
      assert.equal(await remove.count(), 0);
    } finally {
      await browser.close();
    }
  }
} finally {
  server.stop(true);
}
assert.deepEqual(failures, [], "Only selectable input chips expose checkbox semantics and change the selection");
