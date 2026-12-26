import assert from "node:assert/strict";
import { engines, expect, test } from "./fixtures";
import { checkPath, checkToggle, installSampler, plan, togglePlans, type MotionWindow } from "./motion/sample";
import { emphasized } from "./motion/reference";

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
  window.events = [];
  for (const event of ["expand", "collapse"]) drawer.on(event, () => window.events.push(event));
  window.toggleFixture = open => open ? drawer.expandSection("section") : drawer.collapseSection("section");
`;

for (const reducedMotion of ["no-preference", "reduce"] as const) {
  test(`drawer rows stay aligned with the section height (${reducedMotion})`, async ({ page, browserName }) => {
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
      await page.evaluate(installSampler);
      const reduced = reducedMotion === "reduce";
      const until = 112;
      const plans = togglePlans(emphasized, reduced, until, [125]);
      const result = await page.evaluate(async plans => {
        const panel = document.querySelector(".mtrl-drawer__group-items")!;
        const inner = panel.firstElementChild!;
        const toggle = (open: boolean) => (window as unknown as { toggleFixture(open: boolean): void }).toggleFixture(open);
        const read = () => {
          const panelBox = panel.getBoundingClientRect();
          const rowsBox = inner.getBoundingClientRect();
          return {
            visible: getComputedStyle(panel).visibility === "visible",
            panel: panelBox.height,
            exposedRows: Math.max(0, Math.min(rowsBox.bottom, panelBox.bottom) - Math.max(rowsBox.top, panelBox.top)),
          };
        };
        const animations = () => panel.getAnimations({ subtree: true });
        const closed = read();
        // Measure the unclipped children even while the track is collapsed.
        const natural = inner.scrollHeight;
        const cycles = await (window as unknown as MotionWindow).sampleToggle({ read, toggle, transitions: animations }, plans);
        return { natural, closed, ...cycles };
      }, plans);
      const { natural, closed, open, close, halfway, reverse, live } = result;
      checkToggle(`${browserName} drawer emphasized`, result, row => row.panel,
        { from: 0, to: natural, curve: emphasized, reduced }, until);
      assert.equal(closed.panel, 0);
      assert.ok(open.final.panel > 100, "expanded section lays out all three rows");
      assert.equal(close.final.panel, 0);
      assert.equal(reverse.final.panel, 0);
      if (reducedMotion === "reduce") {
        assert.equal(open.sync.panel, open.final.panel);
        assert.equal(close.sync.panel, 0);
        assert.equal(open.animations + close.animations + halfway.animations + reverse.animations, 0);
      } else {
        const height = halfway.final.panel;
        assert.ok(height > 0 && height < open.final.panel, "reversal starts partway through opening");
        assert.ok(reverse.frames.some(({ value: frame }) => frame.panel > 0 && frame.panel < height), "reversal samples the collapsing section");
      }
      const phases = { open, close, halfway, reverse, ...(live && { liveOpen: live.open, liveClose: live.close }) };
      const gaps = Object.entries(phases).map(([phase, { sync, frames, final }]) =>
        [phase, Math.max(...[sync, ...frames.map(f => f.value), final].map(frame => Math.abs(frame.panel - frame.exposedRows)))] as const);
      console.log("Maximum panel-to-rows gap (px)", Object.fromEntries(gaps));
      assert.ok(gaps.every(([, gap]) => gap < 1), `maximum gap between the panel and its rows: ${JSON.stringify(gaps)} px`);
      assert.ok(open.sync.visible && open.final.visible && !close.final.visible && !reverse.final.visible);
      for (const run of [close, reverse]) {
        assert.ok(run.frames.every(({ value }) => value.panel < 1 || value.visible), "rows hidden before the panel closed");
      }

      const control = page.locator("main button[aria-expanded]");
      const panel = page.locator(".mtrl-drawer__group-items");
      const items = panel.locator(".mtrl-drawer__item--child");
      await expect(items).toHaveCount(3);
      for (const first of [true, false]) {
        if (first) await control.click();
        else await control.press("Enter");
        await expect(control).toHaveAttribute("aria-expanded", "true");
        await panel.evaluate(async el => { await Promise.all(el.getAnimations({ subtree: true }).map(a => a.finished)); });
        const child = first ? items.first() : items.last();
        await child.focus();
        await expect(child).toBeFocused();
        await page.evaluate(() => (window as unknown as { toggleFixture(open: boolean): void }).toggleFixture(false));
        await expect(control).toBeFocused();
        await expect(control).toHaveAttribute("aria-expanded", "false");
        await expect(panel).toBeHidden();
      }
      const events = await page.evaluate(() => (window as unknown as { events: string[] }).events);
      assert.deepEqual(events, Array(reduced ? 4 : 5).fill(["expand", "collapse"]).flat());
      if (reduced) return;

      // Explicit scaling is an opt-in. The default gap assertion above only
      // applies to unscaled rows.
      const linear = { duration: 180, at: (t: number) => t / 180 };
      const themed = await page.evaluate(async plan => {
        const panel = document.querySelector<HTMLElement>(".mtrl-drawer__group-items")!;
        const inner = panel.firstElementChild!;
        panel.style.setProperty("--mtrl-drawer-section-motion-duration", "180ms");
        panel.style.setProperty("--mtrl-drawer-section-motion-easing", "linear");
        panel.style.setProperty("--mtrl-drawer-section-reveal-scale", "0.8");
        for (const animation of panel.getAnimations({ subtree: true })) animation.finish();
        return (window as unknown as MotionWindow).sampleMotion({
          read: () => ({ panel: panel.getBoundingClientRect().height, rows: inner.getBoundingClientRect().height }),
          act: () => (window as unknown as { toggleFixture(open: boolean): void }).toggleFixture(true),
          transitions: () => panel.getAnimations({ subtree: true }),
        }, plan);
      }, plan(linear, { critical: [90] }));
      checkPath(browserName + " drawer override", themed, v => v.panel, { curve: linear, from: 0, to: natural });
      checkPath(browserName + " drawer scale", themed, v => v.rows, { curve: linear, from: 0.8 * natural, to: natural });

      // Switch preferences while the closing track is still halfway open.
      const mid = await panel.evaluate(el => {
        (window as unknown as { toggleFixture(open: boolean): void }).toggleFixture(false);
        for (const a of el.getAnimations({ subtree: true })) {
          if (a instanceof CSSTransition && /^(grid-template-rows|transform)$/.test(a.transitionProperty)) {
            a.pause();
            a.currentTime = 90;
          }
        }
        return el.getBoundingClientRect().height;
      });
      assert.ok(Math.abs(mid - natural / 2) < 1);
      await page.emulateMedia({ reducedMotion: "reduce" });
      assert.equal(await panel.evaluate(el => el.getBoundingClientRect().height), 0);
      await expect(panel).toBeHidden();
      await expect.poll(() => panel.evaluate(el => el.getAnimations({ subtree: true }).length)).toBe(0);
    } finally {
      server.stop(true);
    }
  });
}
