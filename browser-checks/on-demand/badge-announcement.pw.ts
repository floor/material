// Run the focused badge check without a library build. Supply CSS from CI dist.
// bun scripts/check-badge-announcement.ts /path/to/ci-dist/styles/badge.css
import assert from "node:assert/strict";

import { checkBadgeAnnouncement } from "../../scripts/check-badge-announcement-browser";
import { engines, test } from "../fixtures";

engines("chromium");

let css: string;
let js: string;
let server: ReturnType<typeof Bun.serve>;

test.beforeAll(async () => {
  css = await Bun.file("dist/styles/badge.css").text();
  const build = await Bun.build({ entrypoints: ["scripts/fixtures/badge-announcement.ts"], target: "browser" });
  assert(build.success, String(build.logs));
  js = await build.outputs[0].text();
  server = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch(request) {
    return new URL(request.url).pathname === "/fixture.js"
      ? new Response(js, { headers: { "Content-Type": "text/javascript" } })
      : new Response('<!doctype html><html><head></head><body><script type="module" src="/fixture.js"></script></body></html>', { headers: { "Content-Type": "text/html" } });
  } });
});

test.afterAll(() => { server.stop(true); });

test("badge announcement", async ({ page, context }) => {
  await page.goto(`http://127.0.0.1:${server.port}`);
  await page.waitForFunction(() => !!(window as unknown as { registerBadgeStyles?: unknown }).registerBadgeStyles);
  await page.addStyleTag({ content: css });
  await page.evaluate(css => (window as unknown as { registerBadgeStyles(css: string): void }).registerBadgeStyles(css), css);
  console.log(`Chromium ${context.browser()!.version()}`);
  await checkBadgeAnnouncement(page, name => console.log(`PASS ${name}`));
});
