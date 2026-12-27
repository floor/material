import assert from "node:assert/strict";
import { engines, test } from "./fixtures";
import { checkPath, checkToggle, installSampler, togglePlans, type MotionWindow } from "./motion/sample";
import { cssSpring } from "./motion/reference";

engines("chromium", "firefox", "webkit");

const factory = "createButtonGroup";
const module = "components/button-group";
const fixture = `
  const icon = '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8" /></svg>';
  const fragment = markup => {
    const template = document.createElement("template");
    template.innerHTML = markup;
    return template.content;
  };
  const initialRich = fragment('<svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="6" /></svg><span>Week</span>');
  const replacementRich = fragment('Bold <b>text</b>');
  const labels = ["Alpha", "A longer label that still fits", initialRich, "Bold text"];
  window.richLabelParts = { 2: [...initialRich.childNodes], 3: [...replacementRich.childNodes] };
  const group = createButtonGroup({
    kind: "connected", selection: "single", labels: "selected",
    buttons: labels.map((text, index) => ({ icon, text, value: String(index), iconPosition: index === 3 ? "end" : "start" })),
  });
  const updatedButton = group.getButton(3);
  const publicLabel = updatedButton.text.getElement();
  updatedButton.setText(replacementRich);
  window.rewriteFixture = () => {
    const single = fragment('<b>Single</b>');
    const child = single.firstChild;
    updatedButton.text.setText(single);
    const direct = publicLabel.firstChild === child && publicLabel.childNodes.length === 1;
    updatedButton.setText("Plain");
    return { direct, sameOuter: updatedButton.text.getElement() === publicLabel,
      plain: publicLabel.childNodes.length === 1 && publicLabel.firstChild.nodeType === Node.TEXT_NODE };
  };
  document.querySelector("main").append(group.element);
  window.toggleFixture = open => open ? group.select(window.labelIndex) : group.deselect(window.labelIndex);
`;

const elementFixture = `
  import "/dist/elements/css/button-group.js";
  import "/dist/elements/css/icon-button.js";
  import { defineButtonGroup } from "/dist/elements/button-group.js";
  defineButtonGroup();
  const host = document.createElement("m-button-group");
  host.setAttribute("kind", "connected");
  host.setAttribute("selection", "single");
  host.setAttribute("labels", "selected");
  for (const [value, text] of ["Alpha", "A longer label that still fits"].entries()) {
    const item = document.createElement("m-button-group-item");
    item.setAttribute("icon", '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8" /></svg>');
    item.setAttribute("value", String(value));
    item.textContent = text;
    host.append(item);
  }
  document.querySelector("main").append(host);
  host.shadowRoot.querySelector(".mtrl-button-group").style.setProperty("--mtrl-button-group-height", "48px");
  window.toggleFixture = open => { host.value = open ? window.labelIndex : null; };
`;

const cases = [
  [0, "ltr"], [1, "ltr"], [2, "ltr"], [2, "rtl"], [3, "ltr"], [3, "rtl"],
  [0, "ltr", true], [1, "rtl", true],
] as const;

for (const reducedMotion of ["no-preference", "reduce"] as const) {
  for (const [index, direction, shadow = false] of cases) {
    test(`selected label ${index + 1} opens and closes at its own width (${direction}, ${reducedMotion}${shadow ? ", shadow" : ""})`, async ({ page, browserName }) => {
      const server = Bun.serve({
        port: 0,
        fetch(request) {
          const file = new URL(request.url).pathname;
          if (file.startsWith("/dist/")) return new Response(Bun.file("." + file));
          return new Response(`<!doctype html><meta charset="utf-8"><html data-theme="baseline" dir="${direction}">
            <link rel="stylesheet" href="/dist/styles.css">
            <main style="position:relative;height:600px"></main>
            <script type="module">
              import { ${factory} } from "/dist/${module}/index.js";
              ${shadow ? elementFixture : fixture}
            </script>`, { headers: { "content-type": "text/html" } });
        },
      });
      try {
        await page.emulateMedia({ reducedMotion });
        await page.goto(server.url.toString());
        await page.waitForFunction(() => document.querySelector("main")?.children.length, null, { timeout: 5000 });
        await page.evaluate(() => document.fonts.ready.then(() => undefined));
        await page.evaluate(installSampler);
        const curve = cssSpring("fast-spatial");
        const reduced = reducedMotion === "reduce";
        const until = 48;
        const plans = togglePlans(curve, reduced, until, [84, 100, 142, 250, 283]);
        const result = await page.evaluate(async ({ index, plans }) => {
          (window as unknown as { labelIndex: string }).labelIndex = String(index);
          const root = document.querySelector("m-button-group")?.shadowRoot ?? document;
          const button = root.querySelectorAll<HTMLButtonElement>("button")[index]!;
          const label = button.querySelector<HTMLElement>(".mtrl-button__text")!;
          // Measure the natural, unwrapped content independently of the
          // animated track and of whether its children stack inside the label.
          const probe = label.cloneNode(true) as HTMLElement;
          Object.assign(probe.style, { position: "absolute", display: "block", inlineSize: "max-content", visibility: "hidden" });
          button.append(probe);
          const natural = probe.getBoundingClientRect().width;
          probe.remove();
          button.focus();
          const range = document.createRange();
          const parts = (window as unknown as { richLabelParts: Record<number, Node[]> }).richLabelParts?.[index] ?? [];
          const readParts = () => parts.map(node => {
            if (!label.contains(node)) throw new Error("label must retain the nodes the app supplied");
            range.selectNode(node);
            const { left, right, top, bottom } = range.getBoundingClientRect();
            return { left, right, top, bottom };
          });
          // Read the original nodes at full expansion before starting close.
          let expandedParts: ReturnType<typeof readParts> | undefined;
          const toggle = (open: boolean) => {
            if (!open) expandedParts ??= readParts();
            (window as unknown as { toggleFixture(open: boolean): void }).toggleFixture(open);
          };
          const read = () => {
            const { columnGap, paddingInlineStart } = getComputedStyle(button);
            return {
              label: label.getBoundingClientRect().width,
              gap: parseFloat(columnGap),
              padding: parseFloat(paddingInlineStart),
              opacity: parseFloat(getComputedStyle(label).opacity),
            };
          };
          const animations = () => button.getAnimations({ subtree: true }).filter(animation =>
            animation instanceof CSSTransition && (/width|inline-size|columns|gap|padding/.test(animation.transitionProperty)
              || (!plans.full.reduced && animation.transitionProperty === "opacity" && (animation.effect as KeyframeEffect).target === label)));
          const closed = read();
          const cycles = await (window as unknown as MotionWindow).sampleToggle({ read, toggle, transitions: animations }, plans);
          return { natural, parts: expandedParts, closed, focused: button === root.activeElement, ...cycles };
        }, { index, plans });
        const { natural, parts, closed, open, close, halfway, reverse, live } = result;
        checkToggle(`${browserName} label ${index} fast spatial`, result, row => row.label,
          { from: 0, to: natural, bounds: [0, natural], curve, reduced }, until);
        assert.ok(result.focused, "the selected button keeps focus");
        const expanded = open.final;
        // A trailing icon keeps its 16 px start padding. A leading icon
        // starts centered (20 px icon inside 40 px or 48 px).
        const startPadding = index === 3 ? 16 : shadow ? 14 : 10;
        assert.deepEqual([closed.gap, closed.padding, expanded.gap, expanded.padding], [0, startPadding, 8, 16]);
        assert.ok(parts);
        for (let part = 1; part < parts.length; part++) {
          const a = parts[part - 1]!, b = parts[part]!;
          const overlap = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
          assert.ok(overlap > 0, `label parts must share one line: ${JSON.stringify(parts)}`);
          const gap = Math.max(a.left - b.right, b.left - a.right);
          assert.ok(gap > -1, `label parts overlap: ${JSON.stringify(parts)}`);
        }
        assert.equal(closed.label, 0);
        assert.equal(close.final.label, 0);
        assert.equal(reverse.final.label, 0);
        assert.ok(Math.abs(expanded.label - natural) < 1, `expanded label ${expanded.label}px, text ${natural}px`);
        if (index === 3) {
          const markup = await page.evaluate(() => (window as unknown as { rewriteFixture(): Record<string, boolean> }).rewriteFixture());
          assert.deepEqual(markup, { direct: true, sameOuter: true, plain: true });
        }
        if (reducedMotion === "reduce") {
          // The global reduction rule still allows opacity, but never travel.
          const geometry = ({ label, gap, padding }: typeof closed) => ({ label, gap, padding });
          assert.deepEqual(geometry(open.sync), geometry(expanded));
          assert.deepEqual(geometry(close.sync), geometry(closed));
          assert.equal(open.animations + close.animations + halfway.animations + reverse.animations, 0);
          return;
        }
        const paint = cssSpring("default-effects");
        for (const [phase, run, from, to] of [["open", open, 0, 1], ["close", close, 1, 0]] as const) {
          // The critical 250 ms sample is the end of the shorter effects clock.
          const frames = run.frames.filter(f => f.time <= paint.duration);
          checkPath(`${browserName} label ${index} ${phase} opacity`, { ...run, frames }, row => row.opacity,
            { from, to, curve: paint, opacity: true, reduced });
        }
        assert.ok(halfway.final.label > 0 && halfway.final.label < natural, "reversal starts partway through opening");
        const phases = { open, close, halfway, reverse, liveOpen: live!.open, liveClose: live!.close };
        const differences = Object.entries(phases).map(([phase, { frames }]) => [phase, Math.max(...frames.map(({ value: frame }) => {
          const progress = frame.label / natural;
          const gap = 8 * progress;
          const padding = startPadding + (16 - startPadding) * progress;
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
