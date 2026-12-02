// scripts/check-theme-documents.ts
import assert from "node:assert/strict";
import { chromium, firefox, webkit, type Page } from "playwright";

// Both factories are loaded in the opener. The other documents receive the
// original elements, with no copy of either module in the frame or window.
const fixture = `<!doctype html><meta charset="utf-8"><title>Canvas themes across documents</title>
<button id="open-window">Open same-origin window</button><iframe title="Same-origin frame"></iframe>
<section id="source" data-theme="changed"></section><section id="destination" data-theme="moved"></section>
<script type="module">
import createProgress from '/dist/components/progress/index.js';
import createLoadingIndicator from '/dist/components/loading-indicator/index.js';
const ids = ['main', 'iframe', 'popup'];
const docs = { main: document, iframe: document.querySelector('iframe').contentDocument };
const indicators = {};
const watched = new Map();
const NativeObserver = MutationObserver;
window.MutationObserver = class extends NativeObserver {
  observe(target, options) {
    if (options.attributeFilter?.includes('data-theme') && options.attributeFilter.includes('data-theme-mode')) {
      watched.set(this, target.ownerDocument);
    }
    super.observe(target, options);
  }
  disconnect() {
    watched.delete(this);
    super.disconnect();
  }
};

document.querySelector('#open-window').onclick = () => {
  docs.popup = window.open('about:blank', 'theme-document-check', 'popup,width=560,height=360').document;
};
const theme = (id, value) => docs[id].documentElement.setAttribute('data-theme', value);
const move = (id, to) => {
  for (const { element } of indicators[id]) docs[to].body.append(docs[to].adoptNode(element));
};
async function measureValueReads() {
  const progress = createProgress({ value: 60 });
  const loading = createLoadingIndicator({ value: 0.6 });
  const elements = [progress.element, loading.element];
  progress.element.classList.add('progress');
  for (const element of elements) {
    element.classList.add('indicator');
    document.body.append(element);
  }

  const contexts = elements.map(element => element.querySelector('canvas').getContext('2d'));
  const painted = ctx => ctx.getImageData(0, 0, ctx.canvas.width, ctx.canvas.height).data
    .some((value, index) => index % 4 === 3 && value > 0);
  const frame = () => new Promise(resolve => requestAnimationFrame(resolve));
  const deadline = performance.now() + 2000;
  while (!contexts.every(painted) && performance.now() < deadline) await frame();
  if (!contexts.every(painted)) throw new Error('Value fixtures did not paint');
  await frame();
  await frame();

  const nativeStyle = window.getComputedStyle;
  const reads = [0, 0];
  const draws = [0, 0];
  const paintedUpdates = [0, 0];
  const { port1, port2 } = new MessageChannel();
  const nextTask = () => new Promise(resolve => {
    port1.onmessage = resolve;
    port2.postMessage(null);
  });
  const clear = contexts.map((ctx, i) => {
    const nativeClear = ctx.clearRect;
    ctx.clearRect = function (...args) { draws[i]++; return nativeClear.apply(this, args); };
    return nativeClear;
  });
  window.getComputedStyle = function (...args) {
    const style = nativeStyle.apply(this, args);
    const i = elements.indexOf(args[0]);
    if (i < 0) return style;
    return new Proxy(style, {
      get(target, key) {
        if (key === 'color') reads[i]++;
        if (key === 'getPropertyValue') return name => {
          if (name.startsWith('--mtrl-sys-color-')) reads[i]++;
          return target.getPropertyValue(name);
        };
        return Reflect.get(target, key, target);
      },
    });
  };
  try {
    for (let i = 1; i <= 100; i++) {
      const before = draws.slice();
      progress.setValue(i * 0.9, false);
      loading.setValue(i * 0.009);
      // Deliver mutation records between calls so a read cannot be hidden
      // by the browser coalescing a hundred sets in one task.
      await nextTask();
      draws.forEach((value, index) => { if (value > before[index]) paintedUpdates[index]++; });
    }
    await frame();
    await frame();
    const updateReads = reads.slice();
    theme('main', 'moved');
    await nextTask();
    return { updateReads, paintedUpdates, themeReads: reads.map((value, index) => value - updateReads[index]) };
  } finally {
    window.getComputedStyle = nativeStyle;
    contexts.forEach((ctx, index) => { ctx.clearRect = clear[index]; });
    port1.close();
    port2.close();
    progress.destroy();
    loading.destroy();
  }
}

window.themeProbe = {
  measureValueReads,
  setup() {
    for (const id of ids) {
      const doc = docs[id];
      const style = doc.createElement('style');
      style.textContent = \`
        :root { --mtrl-sys-color-secondary-container: #ddeeff; }
        :root[data-theme="initial"] { --mtrl-sys-color-primary: #284567; }
        [data-theme="changed"] { --mtrl-sys-color-primary: #801234; }
        [data-theme="moved"] { --mtrl-sys-color-primary: #067152; }
        .indicator { color: var(--mtrl-sys-color-primary); display: block; }
        .progress { width: 240px; }
      \`;
      doc.head.append(style);
      theme(id, 'initial');
      const progress = createProgress({ value: 60, showStopIndicator: false });
      const loading = createLoadingIndicator();
      progress.element.classList.add('progress');
      indicators[id] = [progress, loading];
      for (const { element } of indicators[id]) {
        element.classList.add('indicator');
        document.body.append(element);
      }
    }
  },
  theme, move,
  async moveBetweenSections(wrapped) {
    const source = document.querySelector('#source');
    const destination = document.querySelector('#destination');
    const elements = indicators.main.map(({ element }) => element);
    const sizes = () => elements.map(element => {
      const { width, height } = element.getBoundingClientRect();
      return [width, height];
    });
    const wrapper = document.createElement('div');
    if (wrapped) source.append(wrapper);
    (wrapped ? wrapper : source).append(...elements);
    // Let the placement in the source settle before measuring the move.
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const before = sizes();
    const beforePaint = this.paint('main');
    destination.append(...(wrapped ? [wrapper] : elements));
    return { before, beforePaint, after: sizes(),
      colors: elements.map(element => getComputedStyle(element).color) };
  },
  paint(id) {
    return indicators[id].map(({ element }) => {
      const canvas = element.querySelector('canvas');
      const [r, g, b, a] = canvas.getContext('2d').getImageData(20, canvas.height >> 1, 1, 1).data;
      return a === 255 ? [r,g,b].map(n => n.toString(16).padStart(2, '0')).join('') : null;
    });
  },
  watched: () => [...watched.values()].map(doc => ids.find(id => docs[id] === doc)).sort(),
  destroy: () => Object.values(indicators).flat().forEach(indicator => indicator.destroy()),
};
</script>`;

interface ThemeProbe {
  setup(): void;
  measureValueReads(): Promise<{ updateReads: number[]; paintedUpdates: number[]; themeReads: number[] }>;
  theme(id: string, value: string): void;
  move(id: string, to: string): void;
  moveBetweenSections(wrapped: boolean): Promise<{
    before: number[][]; beforePaint: (string | null)[]; after: number[][]; colors: string[];
  }>;
  paint(id: string): (string | null)[];
  watched(): string[];
  destroy(): void;
}
declare global { interface Window { themeProbe: ThemeProbe } }

const server = Bun.serve({ hostname: "127.0.0.1", port: 0, async fetch(request) {
  const path = new URL(request.url).pathname;
  if (path === "/") return new Response(fixture, { headers: { "content-type": "text/html" } });
  const file = Bun.file(new URL(`..${path}`, import.meta.url));
  if (path.startsWith("/dist/") && await file.exists()) return new Response(file);
  return new Response("Not found", { status: 404 });
}});

const paint = (page: Page, id: string) => page.evaluate(id => window.themeProbe.paint(id), id);
async function waitForPaint(page: Page, id: string, color: string): Promise<void> {
  try {
    await page.waitForFunction(({ id, color }) => window.themeProbe.paint(id).every(pixel => pixel === color),
      { id, color }, { timeout: 2000 });
  } catch (error) {
    throw new Error(`${id} should paint ${color}: progress, loading = ${(await paint(page, id)).join(", ")}`, { cause: error });
  }
}

const failures: string[] = [];
try {
  for (const engine of [chromium, firefox, webkit]) {
    const browser = await engine.launch();
    const check = async (label: string, run: () => Promise<void>) => {
      try { await run(); console.log(`${engine.name()} ${label} passed`); }
      catch (error) { failures.push(`${engine.name()} ${label}: ${error}`); }
    };
    try {
      const page = await browser.newPage({ viewport: { width: 900, height: 700 }, reducedMotion: "reduce", deviceScaleFactor: 1 });
      await page.goto(server.url.href);
      await page.waitForFunction(() => !!window.themeProbe);
      await Promise.all([page.waitForEvent("popup"), page.locator("#open-window").click()]);
      await page.evaluate(() => window.themeProbe.setup());
      const ids = ["main", "iframe", "popup"];
      for (const id of ids) await waitForPaint(page, id, "284567");
      await check("one observer for the initial document", async () => {
        assert.deepEqual(await page.evaluate(() => window.themeProbe.watched()), ["main"]);
      });
      await page.evaluate(() => {
        window.themeProbe.move("iframe", "iframe");
        window.themeProbe.theme("iframe", "moved");
        window.themeProbe.move("popup", "popup");
        window.themeProbe.theme("popup", "moved");
      });
      await check("same-size adoption and theme change in one task", async () => {
        for (const id of ids.slice(1)) await waitForPaint(page, id, "067152");
      });
      for (const id of ids) {
        await check(`${id} theme repaints both canvases`, async () => {
          const neighbors = ids.filter(other => other !== id);
          const before = await Promise.all(neighbors.map(other => paint(page, other)));
          await page.evaluate(id => window.themeProbe.theme(id, "changed"), id);
          await waitForPaint(page, id, "801234");
          assert.deepEqual(await Promise.all(neighbors.map(other => paint(page, other))), before);
        });
      }
      await check("one observer per occupied document", async () => {
        assert.deepEqual(await page.evaluate(() => window.themeProbe.watched()), ["iframe", "main", "popup"]);
      });
      await check("moving again releases the previous observer", async () => {
        await page.evaluate(() => {
          window.themeProbe.move("iframe", "popup");
          window.themeProbe.theme("popup", "initial");
        });
        await waitForPaint(page, "iframe", "284567");
        await waitForPaint(page, "popup", "284567");
        assert.deepEqual(await page.evaluate(() => window.themeProbe.watched()), ["main", "popup"]);
        await page.evaluate(() => window.themeProbe.theme("popup", "moved"));
        await waitForPaint(page, "iframe", "067152");
        await waitForPaint(page, "popup", "067152");
        assert.deepEqual(await paint(page, "main"), ["801234", "801234"]);
      });
      for (const wrapped of [false, true]) {
        await check(`same-size move between themed sections (${wrapped ? "wrapper" : "direct"})`, async () => {
          const move = await page.evaluate(wrapped => window.themeProbe.moveBetweenSections(wrapped), wrapped);
          assert.deepEqual(move.beforePaint, ["801234", "801234"]);
          assert.deepEqual(move.after, move.before);
          assert.deepEqual(move.colors, ["rgb(6, 113, 82)", "rgb(6, 113, 82)"]);
          await waitForPaint(page, "main", "067152");
        });
      }
      await check("destroy releases all theme observers", async () => {
        await page.evaluate(() => window.themeProbe.destroy());
        assert.deepEqual(await page.evaluate(() => window.themeProbe.watched()), []);
      });
      await check("100 value updates paint both canvases without rereading theme colours", async () => {
        const counts = await page.evaluate(() => window.themeProbe.measureValueReads());
        assert.deepEqual(counts, { updateReads: [0, 0], paintedUpdates: [100, 100], themeReads: [4, 1] });
      });
    } finally { await browser.close(); }
  }
} finally { await server.stop(true); }
assert.deepEqual(failures, [], failures.join("\n"));
