import assert from "node:assert/strict";
import { engines, test } from "./fixtures";

engines("chromium", "firefox", "webkit");

const factory = "createNavigationDrawer";
const module = "components/drawer";
const fixture = `
  const drawer = createNavigationDrawer({ open: true, ripple: false, items: [
    { id: "section", label: "Section", items: [
      { id: "one", label: "One" }, { id: "two", label: "Two" }, { id: "three", label: "Three" }
    ] },
    { id: "next", label: "Next row" },
  ] });
  document.querySelector("main").append(drawer.element);
  window.toggleFixture = open => open ? drawer.expandSection("section") : drawer.collapseSection("section");
`;

for (const reducedMotion of ["no-preference", "reduce"] as const) {
  test(`drawer rows stay aligned with the section height (${reducedMotion})`, async ({ page }) => {
    const server = Bun.serve({
      port: 0,
      fetch(request) {
        const file = new URL(request.url).pathname;
        if (file.startsWith("/dist/")) return new Response(Bun.file("." + file));
        return new Response(`<!doctype html><meta charset="utf-8"><html data-theme="baseline">
          <link rel="stylesheet" href="/dist/styles.css">
          <main style="position:relative;height:600px"></main>
          <script type="module">
            import { ${factory} } from "/dist/${module}/index.js";
            ${fixture}
          </script>`, { headers: { "content-type": "text/html" } });
      },
    });
    try {
      await page.emulateMedia({ reducedMotion });
      await page.goto(server.url.toString());
      await page.waitForFunction(() => document.querySelector("main")?.children.length, null, { timeout: 5000 });
      await page.evaluate(() => document.fonts.ready.then(() => undefined));
      const result = await page.evaluate(async () => {
        const panel = document.querySelector(".mtrl-drawer__group-items")!;
        const inner = panel.firstElementChild!;
        const toggle = (open: boolean) => (window as unknown as { toggleFixture(open: boolean): void }).toggleFixture(open);
        const read = () => {
          const panelBox = panel.getBoundingClientRect();
          const rowsBox = inner.getBoundingClientRect();
          return {
            panel: panelBox.height,
            exposedRows: Math.max(0, Math.min(rowsBox.bottom, panelBox.bottom) - Math.max(rowsBox.top, panelBox.top)),
          };
        };
        const animations = () => panel.getAnimations({ subtree: true });
        const frames = async (target: boolean, until = Infinity) => {
          toggle(target);
          // Flush the new style, then sample the actual CSS transitions at
          // frame intervals, independent of how fast the runner schedules rAF.
          const first = read();
          const active = animations();
          for (const animation of active) {
            animation.pause();
            animation.currentTime = 0;
          }
          await Promise.all(active.map(animation => animation.ready));
          const end = Math.min(until, Math.max(0, ...active.map(animation => Number(animation.effect?.getComputedTiming().endTime ?? 0))));
          const trace = [read()];
          for (let time = 16; time < end; time += 16) {
            for (const animation of active) animation.currentTime = time;
            trace.push(read());
          }
          for (const animation of active) animation.currentTime = end;
          trace.push(read());
          if (end < until) {
            for (const animation of active) animation.finish();
            await new Promise(requestAnimationFrame);
          }
          return { first, trace, animations: active.length };
        };
        const closed = read();
        const open = await frames(true);
        const close = await frames(false);
        const halfway = await frames(true, 112);
        const reverse = await frames(false);
        return { closed, open, close, halfway, reverse };
      });
      const { closed, open, close, halfway, reverse } = result;
      assert.equal(closed.panel, 0);
      assert.ok(open.trace.at(-1)!.panel > 100, "expanded section lays out all three rows");
      assert.equal(close.trace.at(-1)!.panel, 0);
      assert.equal(reverse.trace.at(-1)!.panel, 0);
      if (reducedMotion === "reduce") {
        assert.equal(open.first.panel, open.trace.at(-1)!.panel);
        assert.equal(close.first.panel, 0);
        assert.equal(open.animations + close.animations + halfway.animations + reverse.animations, 0);
      } else {
        const height = halfway.trace.at(-1)!.panel;
        assert.ok(height > 0 && height < open.trace.at(-1)!.panel, "reversal starts partway through opening");
        assert.ok(reverse.trace.some(frame => frame.panel > 0 && frame.panel < height), "reversal samples the collapsing section");
      }
      const gaps = Object.entries({ open, close, halfway, reverse }).map(([phase, { trace }]) =>
        [phase, Math.max(...trace.map(frame => Math.abs(frame.panel - frame.exposedRows)))] as const);
      console.log("Maximum panel-to-rows gap (px)", Object.fromEntries(gaps));
      assert.ok(gaps.every(([, gap]) => gap < 1), `maximum gap between the panel and its rows: ${JSON.stringify(gaps)} px`);
    } finally {
      server.stop(true);
    }
  });
}
