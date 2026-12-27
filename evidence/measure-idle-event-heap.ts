// Read-branch evidence. Build each input worktree at the pinned revision first.
// Run through the shared browser lock on the server:
// bun evidence/measure-idle-event-heap.ts <base-worktree> <candidate-worktree> <result.json>
// Output is median-ready paired live V8 heap readings in bytes per instance.
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';

const roots = process.argv.slice(2, 4);
const expected = ['a3d3e91d9', '62b519bbc'];
const shas = roots.map((root, index) => {
  const sha = execFileSync('git', ['-C', root, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
  if (!sha.startsWith(expected[index])) throw new Error('Unexpected worktree HEAD: ' + sha);
  return sha;
});
const { chromium } = await import(join(roots[0], 'node_modules/playwright/index.mjs'));

const specs = {
  button: 'M.createButton({ text: "Save" })',
  iconButton: 'M.createIconButton({ ariaLabel: "Favorite", icon: "<svg></svg>" })',
  assistChip: 'M.createAssistChip({ label: "Filter" })',
  listItem: '{ element: renderListRow({ headline: "First" }) }',
  textField: 'M.createTextField({ label: "Name" })',
  dialog: 'M.createDialog({ title: "Settings", animationDuration: 0 })',
};
const instances = 1000;
const trials = 5;
const bundles = await Promise.all(roots.map(async (root, index) => {
  const imports = [
    'import * as M from ' + JSON.stringify(join(root, 'dist/components/index.js')),
    'import { renderListRow } from ' + JSON.stringify(join(root, 'dist/components/list/index.js')),
  ].join('\n');
  const factories = Object.entries(specs).map(([name, expression]) => name + ': () => (' + expression + ')');
  const contents = imports + '\nconst makers = {' + factories.join(',') + '};\n' + `
    let mounted = [];
    const bench = document.getElementById('bench');
    async function settle() {
      await new Promise(resolve => setTimeout(resolve, 0));
      await new Promise(requestAnimationFrame);
      await new Promise(requestAnimationFrame);
    }
    window.heapBench = {
      async mount(name, count) {
        for (let i = 0; i < count; i++) {
          const component = makers[name]();
          const section = document.createElement('section');
          section.append(component.element);
          bench.append(section);
          mounted.push(component);
        }
        await settle();
        return mounted.length;
      },
      async teardown() {
        for (const component of mounted) component.destroy?.();
        bench.replaceChildren();
        mounted = [];
        await settle();
      },
    };
  `;
  const result = await Bun.build({
    entrypoints: ['heap-fixture'],
    target: 'browser',
    format: 'esm',
    define: { 'process.env.NODE_ENV': '"production"' },
    plugins: [{
      name: 'heap-fixture',
      setup(build) {
        build.onResolve({ filter: /^heap-fixture$/ }, () => ({ path: 'heap-' + index, namespace: 'heap' }));
        build.onLoad({ filter: /.*/, namespace: 'heap' }, () => ({ contents, loader: 'js', resolveDir: root }));
      },
    }],
  });
  if (!result.success) throw new Error(result.logs.join('\n'));
  return result.outputs[0].text();
}));
const server = Bun.serve({
  hostname: '127.0.0.1',
  port: 0,
  fetch(request) {
    const [, idx, resource] = new URL(request.url).pathname.split('/');
    const index = Number(idx);
    if (!roots[index]) return new Response(null, { status: 404 });
    if (resource === 'fixture.js') return new Response(bundles[index], { headers: { 'Content-Type': 'text/javascript' } });
    if (resource === 'styles.css') return new Response(Bun.file(join(roots[index], 'dist/styles.css')), { headers: { 'Content-Type': 'text/css' } });
    return new Response(
      '<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="styles.css">' +
      '<style>#bench{display:flex;flex-wrap:wrap}#bench>section{width:280px;min-height:48px}</style>' +
      '<div id="bench"></div><script type="module" src="fixture.js"></script>',
      { headers: { 'Content-Type': 'text/html' } },
    );
  },
});

let browser;
try {
  browser = await chromium.launch({ headless: true });
  const result = {
    shas,
    chromium: browser.version(),
    bun: Bun.version,
    instances,
    trials,
    measurement: 'factory live V8 usedSize after two forced GCs, minus warmed empty fixture; listItem is renderListRow',
    rows: {},
  };
  const measure = async (side: number, name: string) => {
    const context = await browser.newContext({ reducedMotion: 'reduce' });
    try {
      const page = await context.newPage();
      const errors = [];
      page.on('pageerror', error => errors.push(error.message));
      await page.goto(new URL(side + '/', server.url).href);
      await page.waitForFunction(() => Boolean(window.heapBench));
      const cdp = await context.newCDPSession(page);
      const heap = async () => {
        await cdp.send('HeapProfiler.collectGarbage');
        await cdp.send('HeapProfiler.collectGarbage');
        return (await cdp.send('Runtime.getHeapUsage')).usedSize;
      };
      await page.evaluate(name => window.heapBench.mount(name, 128), name);
      await page.evaluate(() => window.heapBench.teardown());
      const empty = await heap();
      const retained = await page.evaluate(([name, count]) => window.heapBench.mount(name, count), [name, instances]);
      if (retained !== instances || errors.length) throw new Error(name + ': ' + JSON.stringify({ retained, errors }));
      return ((await heap()) - empty) / instances;
    } finally {
      await context.close();
    }
  };
  for (const name of Object.keys(specs)) {
    const samples = { baseline: [], candidate: [], saved: [] };
    for (let trial = 0; trial < trials; trial++) {
      const pair = [];
      for (const side of trial % 2 === 0 ? [0, 1] : [1, 0]) pair[side] = await measure(side, name);
      samples.baseline.push(pair[0]);
      samples.candidate.push(pair[1]);
      samples.saved.push(pair[0] - pair[1]);
    }
    result.rows[name] = samples;
    console.log(JSON.stringify({ name, ...samples }));
  }
  await Bun.write(process.argv[4], JSON.stringify(result, null, 2) + '\n');
} finally {
  await browser?.close();
  server.stop(true);
}
