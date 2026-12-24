/**
 * A card's last region (header, content, media, actions) keeps the same
 * block-end spacing when the card is clickable, as a factory, an element and
 * server markup.
 *
 * Converted from scripts/check-card-last-region.ts: its loop over Chromium,
 * Firefox and WebKit is gone, and each project runs the body once. Its server
 * starts in `beforeAll` and stops in `afterAll`.
 */
import assert from "node:assert/strict";
import { resolve } from "node:path";
import type { renderElement as RenderElement } from "../src/ssr/render-element";
import { engines, test } from "./fixtures";

const dist = resolve(process.env.CARD_LAST_REGION_DIST ?? "dist");
let renderElement: typeof RenderElement;
const headline = '<span slot="headline">Title</span><span slot="subhead">Subtitle</span>';
const media = '<div slot="media" style="height:120px"></div>';
const actions = '<button slot="actions">First action</button><button slot="actions">Last action</button>';
const children = {
  header: headline,
  content: '<p>Body text of the card.</p>',
  media,
  actions: headline + actions,
};

type Region = keyof typeof children;
type Mode = "factory" | "element" | "server";
const fixture = (mode: Mode, region: Region, vertical: boolean, margin: boolean, dir: string): string => {
  const serverCards = mode === "server" ? [false, true].map(clickable =>
    renderElement("m-card", { variant: "filled", clickable }, children[region]),
  ).join("") : "";
  return `<!doctype html><html lang="en" dir="${dir}" data-theme="baseline">
<link rel="stylesheet" href="/dist/styles.css">
<style>
  main { width: 360px }
  ${margin ? '.mtrl-card__header { margin-bottom: 12px }' : ''}
</style>
<main>${serverCards}</main>
${mode === "server" ? "" : `<script type="module">
import { createCard, createCardActions, createCardMedia } from "/dist/components/card/index.js";
import "/dist/elements/css/card.js";
import { defineCard } from "/dist/elements/card.js";
const main = document.querySelector("main");
const region = ${JSON.stringify(region)};
if (${JSON.stringify(mode)} === "element") defineCard();
for (const clickable of [false, true]) {
  if (${JSON.stringify(mode)} === "element") {
    const host = document.createElement("m-card");
    host.setAttribute("variant", "filled");
    host.toggleAttribute("clickable", clickable);
    host.innerHTML = ${JSON.stringify(children[region])};
    main.append(host);
    continue;
  }
  const card = createCard({ variant: "filled", clickable,
    header: region === "header" || region === "actions" ? { title: "Title", subtitle: "Subtitle" } : undefined,
    content: region === "content" ? { text: "Body text of the card." } : undefined });
  if (region === "media") {
    const media = document.createElement("div");
    media.style.height = "120px";
    card.addMedia(createCardMedia({ element: media }));
  }
  if (region === "actions") {
    const actions = ["First action", "Last action"].map(text =>
      Object.assign(document.createElement("button"), { textContent: text }));
    card.setActions(createCardActions({ vertical: ${vertical}, actions }));
  }
  main.append(card.element);
}
</script>`}`;
};

let server: ReturnType<typeof Bun.serve>;

engines("chromium", "firefox", "webkit");

test.use({ plainChromium: true });

test.beforeAll(async () => {
  ({ renderElement } = await import(resolve(dist, "ssr/index.js")) as { renderElement: typeof RenderElement });
  server = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch(request) {
    const url = new URL(request.url);
    if (url.pathname.startsWith("/dist/")) {
      const file = resolve(dist, url.pathname.slice(6));
      if (file.startsWith(dist + "/")) return new Response(Bun.file(file));
    }
    const mode = url.searchParams.get("mode") as Mode;
    const region = url.searchParams.get("region") as Region;
    return new Response(fixture(mode, region, url.searchParams.has("vertical"),
      url.searchParams.has("margin"), url.searchParams.get("dir") ?? "ltr"),
    { headers: { "Content-Type": "text/html" } });
  } });
});

test.afterAll(() => {
  server.stop(true);
});

const cases = [
  ...(["factory", "element", "server"] as const).flatMap(mode =>
    (["header", "content", "media", "actions"] as const).map(region => ({ mode, region }))),
  { mode: "factory", region: "header", margin: true },
  { mode: "factory", region: "actions", vertical: true },
  { mode: "factory", region: "actions", dir: "rtl" },
  { mode: "factory", region: "actions", vertical: true, dir: "rtl" },
] as const;

test("card last region", async ({ page, browserName }) => {
  const failures: string[] = [];
  const failedBefore = failures.length;
  const errors: string[] = [];
  page.on("pageerror", error => errors.push(error.message));
  for (const test of cases) {
    const url = new URL(server.url);
    for (const [key, value] of Object.entries(test)) url.searchParams.set(key, String(value));
    const label = `${browserName} ${url.searchParams}`;
    try {
      errors.length = 0;
      await page.goto(url.href);
      await page.waitForFunction(() => document.querySelector("main")?.children.length === 2);
      const [plain, clickable] = await page.evaluate(region => [...document.querySelector("main")!.children].map(host => {
        const card = host.shadowRoot?.querySelector(".mtrl-card") ?? host;
        const regionNode = card.querySelector(`.mtrl-card__${region}`)!;
        const style = getComputedStyle(regionNode);
        const cardBox = card.getBoundingClientRect();
        const box = regionNode.getBoundingClientRect();
        return {
          height: cardBox.height, regionHeight: box.height, blockGap: cardBox.bottom - box.bottom,
          padding: style.paddingBottom, margin: style.marginBottom,
          childMargins: [...regionNode.children].map(child => {
            const childStyle = getComputedStyle(child);
            return [childStyle.marginInlineEnd, childStyle.marginBlockEnd];
          }),
          ripple: !!card.querySelector(":scope > .mtrl-ripple"),
        };
      }), test.region);
      assert.equal(plain.ripple, false);
      assert.equal(clickable.ripple, true);
      if ("margin" in test) assert.deepEqual([plain.margin, clickable.margin], ["12px", "12px"]);
      if (test.region === "header") assert.deepEqual([plain.padding, clickable.padding], ["16px", "16px"]);
      if (test.region === "media") assert.deepEqual([plain.regionHeight, clickable.regionHeight], [120, 120]);
      assert.deepEqual(clickable.childMargins, plain.childMargins, "child margins");
      for (const metric of ["height", "regionHeight", "blockGap"] as const) {
        assert.ok(Math.abs(plain[metric] - clickable[metric]) <= 0.5,
          `${metric}: clickable ${clickable[metric]}, plain ${plain[metric]}`);
      }
      assert.deepEqual(errors, []);
    } catch (error) {
      failures.push(`${label}: ${String(error)}`);
    }
  }
  console.log(`${browserName}: ${cases.length - (failures.length - failedBefore)}/${cases.length} passed`);
  if (failures.length) throw new Error(failures.join("\n"));
});
