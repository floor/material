import assert from "node:assert/strict";
import { engines, test } from "./fixtures";

engines("chromium", "firefox", "webkit");

const factory = "createButtonGroup";
const module = "components/button-group";
const fixture = `
  const icon = '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8" /></svg>';
  const labels = ["Alpha", "A longer label that still fits"];
  const group = createButtonGroup({
    kind: "connected", selection: "single", labels: "selected",
    buttons: labels.map((text, index) => ({ icon, text, value: String(index) })),
  });
  document.querySelector("main").append(group.element);
  window.toggleFixture = open => open ? group.select(window.labelIndex) : group.deselect(window.labelIndex);
`;

for (const reducedMotion of ["no-preference", "reduce"] as const) {
  for (const index of [0, 1]) {
    test(`selected label ${index + 1} opens and closes at its own width (${reducedMotion})`, async ({ page }) => {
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
        const result = await page.evaluate(async index => {
          (window as unknown as { labelIndex: string }).labelIndex = String(index);
          const button = document.querySelectorAll<HTMLButtonElement>("main button")[index]!;
          const label = button.querySelector(".mtrl-button__text")!;
          const range = document.createRange();
          const text = document.createTreeWalker(label, NodeFilter.SHOW_TEXT).nextNode()!;
          range.selectNodeContents(text);
          const natural = range.getBoundingClientRect().width;
          const toggle = (open: boolean) => (window as unknown as { toggleFixture(open: boolean): void }).toggleFixture(open);
          const read = () => {
            const { columnGap, paddingInlineStart } = getComputedStyle(button);
            return { label: label.getBoundingClientRect().width, gap: parseFloat(columnGap), padding: parseFloat(paddingInlineStart) };
          };
          const animations = () => button.getAnimations({ subtree: true }).filter(animation =>
            animation instanceof CSSTransition && /width|inline-size|columns|gap|padding/.test(animation.transitionProperty));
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
          const halfway = await frames(true, 48);
          const reverse = await frames(false);
          return { natural, closed, open, close, halfway, reverse };
        }, index);
        const { natural, closed, open, close, halfway, reverse } = result;
        const expanded = open.trace.at(-1)!;
        assert.equal(closed.label, 0);
        assert.equal(close.trace.at(-1)!.label, 0);
        assert.equal(reverse.trace.at(-1)!.label, 0);
        assert.ok(Math.abs(expanded.label - natural) < 1, `expanded label ${expanded.label}px, text ${natural}px`);
        if (reducedMotion === "reduce") {
          assert.deepEqual(open.first, expanded);
          assert.deepEqual(close.first, closed);
          assert.equal(open.animations + close.animations + halfway.animations + reverse.animations, 0);
          return;
        }
        assert.ok(halfway.trace.at(-1)!.label > 0 && halfway.trace.at(-1)!.label < natural, "reversal starts partway through opening");
        const phases = { open, close, halfway, reverse };
        const differences = Object.entries(phases).map(([phase, { trace }]) => [phase, Math.max(...trace.map(frame => {
          const progress = frame.label / expanded.label;
          const gap = closed.gap + progress * (expanded.gap - closed.gap);
          const padding = closed.padding + progress * (expanded.padding - closed.padding);
          return Math.max(Math.abs(frame.gap - gap), Math.abs(frame.padding - padding));
        }))] as const);
        console.log("Maximum gap or padding drift (px)", Object.fromEntries(differences));
        assert.ok(differences.every(([, difference]) => difference < 1), `maximum gap or padding drift: ${JSON.stringify(differences)} px`);
      } finally {
        server.stop(true);
      }
    });
  }
}
