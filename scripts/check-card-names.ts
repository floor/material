import assert from "node:assert/strict";
import { chromium, webkit } from "playwright";

const bundle = await Bun.build({
  entrypoints: ["src/components/card/index.ts", "src/elements/card.ts"],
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
      <span id="external-label">External label</span>
      <m-card id="plain-element">Content</m-card>
      <m-card id="headline-element" headline="Element headline"></m-card>
      <m-card id="label-element" aria-label="Element label"></m-card>
      <m-card id="slot-element"><span slot="headline"></span>Content</m-card>
      <m-card id="clickable-element" clickable headline="Open item"></m-card>
      <script type="module">
        import { createCard, createCardHeader } from "/components/card/index.js";
        import { defineCard } from "/elements/card.js";
        defineCard();
        const mount = (id, options) => {
          const card = createCard(options);
          card.element.id = id;
          document.body.append(card.element);
          return card;
        };
        const plain = mount("plain-factory", { content: { text: "Content" } });
        mount("label-factory", { aria: { label: "Factory label" } });
        mount("reference-factory", { aria: { labelledby: "external-label" } });
        mount("headline-factory", { header: { title: "Factory headline" } });
        mount("blank-factory", { aria: { label: "  " }, header: { title: " " } });
        window.addHeadline = () => plain.setHeader(createCardHeader({ title: "New headline" }));
        window.removeHeadline = () => plain.setHeader(createCardHeader({ subtitle: "Subtitle" }));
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
      const check = async (id: string, name: string | null): Promise<void> => {
        const scope = page.locator(`#${id}`);
        const root = id.endsWith("-element") ? scope.locator(".mtrl-card") : scope;
        const role = await root.getAttribute("role");
        const count = await page.getByRole("article", { name: name ?? "", exact: true }).and(root).count();
        const expected = name ? "article" : null;
        console.log(`${engine.name()} ${id} ${JSON.stringify({ role, name, matches: count })}`);
        if (role !== expected || count !== Number(!!name)) failures.push(`${engine.name()} ${id} (${name ?? "unnamed"})`);
      };

      await check("plain-factory", null);
      await check("plain-element", null);
      await check("blank-factory", null);
      await check("slot-element", null);
      await check("headline-factory", "Factory headline");
      await check("headline-element", "Element headline");
      await check("label-factory", "Factory label");
      await check("reference-factory", "External label");
      await check("label-element", "Element label");
      assert.equal(await page.locator("#clickable-element").getByRole("button", { name: "Open item" }).count(), 1);

      await page.evaluate(() => Reflect.get(window, "addHeadline")());
      await check("plain-factory", "New headline");
      await page.evaluate(() => Reflect.get(window, "removeHeadline")());
      await check("plain-factory", null);

      await page.locator("#label-element").evaluate(el => el.removeAttribute("aria-label"));
      await check("label-element", null);
      await page.locator("#label-element").evaluate(el => el.setAttribute("aria-label", "New label"));
      await check("label-element", "New label");
      await page.locator("#headline-element").evaluate(el => el.setAttribute("aria-label", "Override"));
      await check("headline-element", "Override");
      await page.locator("#headline-element").evaluate(el => el.setAttribute("aria-label", " "));
      await check("headline-element", "Element headline");

      const slot = page.locator("#slot-element > span");
      await slot.evaluate(el => { el.textContent = "Slotted headline"; });
      await check("slot-element", "Slotted headline");
      await slot.evaluate(el => { el.textContent = " "; });
      await check("slot-element", null);
    } finally {
      await browser.close();
    }
  }
} finally {
  server.stop(true);
}
assert.deepEqual(failures, [], "Only named non-clickable cards expose the article role");
