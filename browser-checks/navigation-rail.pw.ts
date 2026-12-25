import { settle } from "../scripts/browser-settle";
import assert from 'node:assert/strict';
import { checkRailHeaderFab } from '../scripts/check-rail-header-fab';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import type { NavigationRailComponent, NavigationRailConfig } from '../src/components/navigation-rail/types';
import type { BrowserContext, Page } from "./fixtures";
import { engines, test } from "./fixtures";
declare global {
    interface Window {
        rail: NavigationRailComponent;
        mountRail: (config: NavigationRailConfig) => void;
        startupRail: HTMLElementTagNameMap["m-navigation-rail"];
        railStateEvents: string[];
    }
}

// The script ran in Chromium and WebKit.
engines("chromium", "webkit");

const artifacts = resolve('analysis/navigation-rail');
// Text antialiasing is not deterministic to the byte, even for the same page
// twice, so two screenshots count as the same when only a handful of pixels
// differ by a little; a wrong colour, a moved box or a missing rule differs by
// hundreds of pixels and by whole channels.
async function comparePngs(page: import('playwright').Page, a: Buffer, b: Buffer): Promise<{ differing: number; maxDelta: number }> {
    return page.evaluate(async ([a, b]) => {
        const load = (src: string) => new Promise<HTMLImageElement>(resolve => { const image = new Image(); image.onload = () => resolve(image); image.src = 'data:image/png;base64,' + src; });
        const [ia, ib] = await Promise.all([load(a), load(b)]);
        const canvas = document.createElement('canvas'); canvas.width = ia.width; canvas.height = ia.height;
        const context = canvas.getContext('2d')!;
        context.drawImage(ia, 0, 0); const da = context.getImageData(0, 0, canvas.width, canvas.height).data;
        context.clearRect(0, 0, canvas.width, canvas.height); context.drawImage(ib, 0, 0); const db = context.getImageData(0, 0, canvas.width, canvas.height).data;
        if (ia.width !== ib.width || ia.height !== ib.height) return { differing: Infinity, maxDelta: 255 };
        let differing = 0, maxDelta = 0;
        for (let i = 0; i < da.length; i += 4) {
            const delta = Math.max(Math.abs(da[i] - db[i]), Math.abs(da[i + 1] - db[i + 1]), Math.abs(da[i + 2] - db[i + 2]));
            if (delta) { differing++; if (delta > maxDelta) maxDelta = delta; }
        }
        return { differing, maxDelta };
    }, [a.toString('base64'), b.toString('base64')]);
}

let js: string;
let elementJs: string;
let server: ReturnType<typeof Bun.serve>;
const itemIcon = '<svg viewBox="0 0 24 24"><path d="M4 4h16v16H4z"/></svg>';

test.beforeAll(async () => {
    await mkdir(artifacts, { recursive: true });
    const build = await Bun.build({ entrypoints: [resolve('dist/components/navigation-rail/index.js')], target: 'browser', minify: true });
    assert(build.success, String(build.logs));
    js = await build.outputs[0].text();
    // The element route. The items live in the host's shadow root, whose sheets
    // register into the build's own registry, so the fixture imports the element
    // and its styles from dist.
    const elementBundle = await Bun.build({ entrypoints: [resolve('scripts/fixtures/navigation-elements.ts')], target: 'browser', minify: true });
    assert(elementBundle.success, String(elementBundle.logs));
    elementJs = await elementBundle.outputs[0].text();
    server = Bun.serve({ hostname: '127.0.0.1', port: 0, fetch(request) {
            const url = new URL(request.url);
            if (url.pathname === '/rail.js')
                return new Response(js, { headers: { 'Content-Type': 'text/javascript' } });
            if (url.pathname === '/nav-elements.js')
                return new Response(elementJs, { headers: { 'Content-Type': 'text/javascript' } });
            if (url.pathname === '/element-startup') return new Response(`<!doctype html><html data-theme="baseline"><head><link rel="stylesheet" href="/full.css"></head>
<body><button id="outside">Outside navigation</button>
<m-navigation-rail layout="modal" expanded aria-label="Startup navigation">
<m-navigation-rail-item value="inbox" icon='${itemIcon}'>Inbox</m-navigation-rail-item>
</m-navigation-rail><script>
window.startupRail = document.querySelector("m-navigation-rail");
window.railStateEvents = [];
for (const name of ["expand", "collapse"]) window.startupRail.addEventListener(name, () => window.railStateEvents.push(name));
document.querySelector("#outside").focus();
</script><script type="module" src="/nav-elements.js"></script></body></html>`, { headers: { 'Content-Type': 'text/html' } });
            if (url.pathname === '/element') return new Response(`<!doctype html><html data-theme="baseline"><head><link rel="stylesheet" href="/full.css"><style>body{margin:0;display:flex;height:100vh}</style></head>
<body><div id="host"><m-navigation-rail value="inbox" no-toggle>
<m-navigation-rail-item value="inbox" icon='${itemIcon}'>Inbox</m-navigation-rail-item>
<m-navigation-rail-item value="trips" icon='${itemIcon}' badge="8">Trips</m-navigation-rail-item>
<m-navigation-rail-item value="saved" icon='${itemIcon}' badge="">Saved</m-navigation-rail-item>
<m-navigation-rail-item value="alerts" icon='${itemIcon}' badge="0">Alerts</m-navigation-rail-item>
<m-navigation-rail-item value="spam" icon='${itemIcon}' badge="1000">Spam</m-navigation-rail-item>
</m-navigation-rail></div><script type="module" src="/nav-elements.js"></script></body></html>`, { headers: { 'Content-Type': 'text/html' } });
            if (url.pathname === '/variants-element') return new Response(`<!doctype html><html data-theme="baseline"><head><link rel="stylesheet" href="/full.css"><style>body{margin:0;display:flex;height:100vh}</style></head>
<body><m-navigation-rail id="narrow" collapsed-width="80" no-toggle>
<m-navigation-rail-item value="short" icon='${itemIcon}'>In</m-navigation-rail-item>
<m-navigation-rail-item value="long" icon='${itemIcon}'>Destinations</m-navigation-rail-item>
</m-navigation-rail><m-navigation-rail id="content" expanded indicator-width="content-width" no-toggle>
<m-navigation-rail-item value="short" icon='${itemIcon}'>In</m-navigation-rail-item>
<m-navigation-rail-item value="long" icon='${itemIcon}'>Destinations</m-navigation-rail-item>
</m-navigation-rail><script type="module" src="/nav-elements.js"></script></body></html>`, { headers: { 'Content-Type': 'text/html' } });
            if (url.pathname === '/full.css')
                return new Response(Bun.file('dist/styles.css'));
            if (url.pathname === '/base.css')
                return new Response(Bun.file('dist/styles/base.css'));
            if (url.pathname === '/rail.css')
                return new Response(Bun.file('dist/styles/navigation-rail.css'));
            const styles = url.searchParams.has('selective') ? '<link rel="stylesheet" href="/base.css"><link rel="stylesheet" href="/rail.css">' : '<link rel="stylesheet" href="/full.css">';
            return new Response(`<!doctype html><html><head>${styles}<style>body{margin:0;display:flex;height:100vh}main{padding:24px;flex:1}</style></head><body><main><button id="outside">Open navigation</button></main><script type="module">
  import createNavigationRail from '/rail.js';
  const icon='<svg viewBox="0 0 24 24"><path d="M3 5h18v14H3zm2 2v1l7 4 7-4V7l-7 4z"/></svg>';
  window.mountRail=config=>{window.rail?.destroy();window.rail=createNavigationRail({items:[{id:'inbox',label:'Inbox',icon,active:true,badge:24},{id:'sent',label:'Sent',icon,href:'/sent'},{id:'disabled',label:'Disabled',icon,disabled:true},{id:'family',label:'Family',icon,badge:true,badgeLabel:'New messages'}],onSelect:event=>event.originalEvent.preventDefault(),...config});document.body.prepend(window.rail.element)};
  document.querySelector('#outside').onclick=()=>window.rail.expand();
  </script></body></html>`, { headers: { 'Content-Type': 'text/html' } });
        } });
});

test.afterAll(() => {
    server.stop(true);
});

async function checkModalElementStartup(page: Page, engine: string): Promise<string[]> {
    const failures: string[] = [];
    const read = () => page.evaluate(async () => {
        await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
        const rail = window.startupRail;
        const shadow = rail.shadowRoot!;
        const dialog = shadow.querySelector('dialog')!;
        const outside = document.querySelector<HTMLElement>('#outside')!;
        const insideFocus = dialog.contains(shadow.activeElement);
        outside.focus();
        return {
            expanded: rail.expanded,
            nativeOpen: dialog.open,
            topLayer: dialog.matches(':modal'),
            visible: dialog.getBoundingClientRect().width > 0 && getComputedStyle(dialog).display !== 'none',
            insideFocus,
            outsideBlocked: document.activeElement !== outside,
            toggle: dialog.querySelector('[aria-expanded]')?.getAttribute('aria-expanded'),
            events: [...window.railStateEvents],
        };
    });
    const expected = {
        expanded: true, nativeOpen: true, topLayer: true, visible: true,
        insideFocus: true, outsideBlocked: true, toggle: 'true', events: [],
    };
    for (const mode of ['markup upgrade', 'insertion in shadow', 'cancelled insertion'] as const) {
        await page.goto(new URL('element-startup', server.url).href);
        await page.waitForFunction(() => Reflect.get(window, 'navigationElementsReady') === true);
        if (mode !== 'markup upgrade') {
            await page.evaluate(({ icon, cancel }) => {
                window.startupRail.remove();
                const mount = document.createElement('div');
                document.body.append(mount);
                const root = mount.attachShadow({ mode: 'open' });
                const rail = document.createElement('m-navigation-rail');
                rail.setAttribute('layout', 'modal');
                rail.expanded = true;
                const item = document.createElement('m-navigation-rail-item');
                item.setAttribute('icon', icon);
                item.textContent = 'Inbox';
                rail.append(item);
                window.railStateEvents = [];
                for (const name of ['expand', 'collapse']) rail.addEventListener(name, () => window.railStateEvents.push(name));
                window.startupRail = rail;
                document.querySelector<HTMLButtonElement>('#outside')!.focus();
                root.append(rail);
                if (cancel) rail.expanded = false;
            }, { icon: itemIcon, cancel: mode === 'cancelled insertion' });
        }
        const actual = await read();
        if (mode === 'cancelled insertion') {
            assert.deepEqual(actual, {
                expanded: false, nativeOpen: false, topLayer: false, visible: false,
                insideFocus: false, outsideBlocked: false, toggle: 'false', events: [],
            }, `${engine}: a quiet collapse cancels modal startup`);
            continue;
        }
        if (JSON.stringify(actual) !== JSON.stringify(expected)) {
            failures.push(`${engine} ${mode}: expected visible native modal with focus inside and no startup event, measured ${JSON.stringify(actual)}`);
        }
        // On the old build, the same rail still opens on a later explicit call.
        if (!actual.topLayer) {
            await page.evaluate(() => { window.startupRail.collapse(); window.startupRail.expand(); });
            assert.equal((await read()).topLayer, true, `${engine}: explicit expand control`);
        }
        await page.keyboard.press('Escape');
        const closed = await read();
        assert.equal(closed.expanded, false, `${engine}: Escape reflects collapse`);
        assert.equal(closed.topLayer, false, `${engine}: Escape leaves the top layer`);
        assert.deepEqual(closed.events, actual.topLayer ? ['collapse'] : ['collapse', 'expand', 'collapse']);
    }
    if (!failures.length) console.log(`${engine}: modal rail startup, local focus, quiet cancellation and Escape passed`);
    return failures;
}

async function checkModalGeometry(page: Page, url: string, engine: string): Promise<string[]> {
    const failures: string[] = [];
    await page.goto(url);
    await page.waitForFunction(() => !!window.mountRail);
    for (const viewport of [900, 300]) {
        await page.setViewportSize({ width: viewport, height: 720 });
        for (const dir of ['ltr', 'rtl']) {
            await page.evaluate(direction => {
                document.documentElement.dir = direction;
                window.mountRail({ layout: 'modal', expanded: true });
            }, dir);
            const dialog = page.locator('dialog[open]');
            await dialog.waitFor();
            await settle(page, { target: 'dialog[open]' });
            const rail = await dialog.boundingBox();
            const inbox = await dialog.locator('[data-id="inbox"]').boundingBox();
            const sent = await dialog.locator('[data-id="sent"]').boundingBox();
            const indicator = await dialog.locator('[data-id="inbox"] .mtrl-navigation-rail__indicator').boundingBox();
            assert(rail && inbox && sent && indicator);

            const expectedWidth = Math.min(280, viewport - 56);
            const { padding, corners } = await dialog.evaluate(el => {
                const style = getComputedStyle(el);
                return {
                    padding: [style.paddingLeft, style.paddingRight].join('/'),
                    corners: [style.borderTopLeftRadius, style.borderTopRightRadius, style.borderBottomRightRadius, style.borderBottomLeftRadius],
                };
            });
            const geometry = `${rail.width}/${inbox.width}/${sent.width}, padding ${padding}`;
            const expected = `${expectedWidth}/${expectedWidth}/${expectedWidth}, padding 0px/0px`;
            const label = `${engine} ${viewport}px ${dir}`;
            if (corners.some(radius => radius !== '16px'))
                failures.push(`${label}: expected four 16px corners, measured ${corners.join('/')}`);
            if (geometry !== expected || inbox.x !== rail.x || sent.x !== rail.x)
                failures.push(`${label}: expected full-width items (${expected}), measured ${geometry}`);
            // The pill hugs its label (the default): 34px from the start edge, never wider than the gutters allow.
            const inset = dir === 'rtl' ? rail.x + rail.width - (indicator.x + indicator.width) : indicator.x - rail.x;
            if (inset !== 34 || indicator.width > expectedWidth - 68 || indicator.height !== 56)
                failures.push(`${label}: indicator should keep its 34px inset and 56px height`);

            await page.mouse.click(rail.x + 8, sent.y + sent.height / 2);
            const leftSelects = await page.evaluate(() => window.rail.getActive() === 'sent');
            await page.mouse.click(rail.x + rail.width - 8, inbox.y + inbox.height / 2);
            const rightSelects = await page.evaluate(() => window.rail.getActive() === 'inbox');
            if (!leftSelects || !rightSelects)
                failures.push(`${label}: clicks at both rail edges should select their destination`);
        }
    }
    if (failures.length === 0) console.log(`${engine}: modal rail destinations span 280px and 244px in LTR and RTL with 16px corners and 34px indicator insets`);
    return failures;
}

type RailBox = { x: number; y: number; w: number; h: number; r: number; b: number };
type RailMeasure = {
    rail: RailBox; item: RailBox; indicator: RailBox; icon: RailBox; label: RailBox;
    badge: RailBox | null; toggle: RailBox | null; padLeft: string; padRight: string; dir: string;
};

const railMeasure = (page: Page, id: string, selector?: string): Promise<RailMeasure> => page.evaluate(({ id, selector }) => {
    const host = selector ? document.querySelector(selector) : document.querySelector('.mtrl-navigation-rail');
    const nav = (selector ? host?.shadowRoot?.querySelector('.mtrl-navigation-rail') : host) as HTMLElement;
    const box = (element: Element | null | undefined) => {
        if (!element) return null;
        const rect = element.getBoundingClientRect();
        return { x: rect.x, y: rect.y, w: rect.width, h: rect.height, r: rect.right, b: rect.bottom };
    };
    const item = nav.querySelector(`[data-id="${id}"]`)!;
    const header = nav.querySelector('.mtrl-navigation-rail__header');
    return {
        rail: box(nav)!, item: box(item)!, indicator: box(item.querySelector('.mtrl-navigation-rail__indicator'))!,
        icon: box(item.querySelector('.mtrl-navigation-rail__icon'))!, label: box(item.querySelector('.mtrl-navigation-rail__label'))!,
        badge: box(item.querySelector('.mtrl-navigation-rail__badge')), toggle: box(nav.querySelector('.mtrl-navigation-rail__toggle')),
        padLeft: header ? getComputedStyle(header).paddingLeft : '', padRight: header ? getComputedStyle(header).paddingRight : '',
        dir: getComputedStyle(nav).direction,
    };
}, { id, selector });

async function checkRailVariants(page: Page, engine: string, url: string): Promise<string[]> {
    const failures: string[] = [];
    const fail = (message: string) => failures.push(`${engine} variants: ${message}`);
    const near = (a: number, b: number, message: string) => {
        if (!(Math.abs(a - b) <= 0.51)) fail(`${message}: expected ${b}, measured ${a.toFixed(2)}`);
    };
    const icon = '<svg viewBox="0 0 24 24"><path d="M4 4h16v16H4z"/></svg>';
    const items = [
        { id: 'short', label: 'In', icon, active: true, badge: 3 },
        { id: 'long', label: 'Destinations', icon, badge: true },
    ];
    const plainItems = [
        { id: 'short', label: 'In', icon, active: true },
        { id: 'long', label: 'Destinations', icon },
    ];
    const mount = async (config: Record<string, unknown>, direction = 'ltr') => {
        await page.evaluate(({ config, direction }) => {
            document.documentElement.dir = direction;
            window.mountRail(config as never);
        }, { config, direction });
        await settle(page);
    };
    await page.goto(url);
    await page.waitForFunction(() => !!window.mountRail);
    await page.setViewportSize({ width: 900, height: 720 });

    // #1162 narrow collapsed width: 80dp with the collapsed content centred.
    await mount({ showToggle: true, items }, 'ltr');
    const standard = await railMeasure(page, 'short');
    near(standard.rail.w, 96, 'default collapsed width');
    near(standard.indicator.x - standard.rail.x, 20, 'default indicator inset');
    near(standard.toggle!.x - standard.rail.x, 24, 'default toggle inset');
    // 20dp centres the 56dp FAB; the menu button takes the other 4dp as its margin.
    near(parseFloat(standard.padLeft), 20, 'default header padding');

    await mount({ showToggle: true, items, collapsedWidth: 80 }, 'ltr');
    const narrow = await railMeasure(page, 'short');
    near(narrow.rail.w, 80, 'narrow collapsed width');
    near(narrow.indicator.x - narrow.rail.x, 12, 'narrow indicator inset');
    near(narrow.indicator.w, 56, 'narrow indicator width');
    near(narrow.icon.x - narrow.rail.x, 28, 'narrow icon inset');
    near(narrow.label.x - narrow.rail.x, 8, 'narrow label inset');
    near(narrow.badge!.x - narrow.rail.x, 40, 'narrow badge inset');
    near(narrow.toggle!.x - narrow.rail.x, 16, 'narrow toggle inset');
    near(parseFloat(narrow.padLeft), 12, 'narrow header padding');
    const narrowDot = await railMeasure(page, 'long');
    near(narrowDot.badge!.x - narrowDot.rail.x, 46, 'narrow dot inset');

    await mount({ showToggle: true, items, collapsedWidth: 80 }, 'rtl');
    const narrowRtl = await railMeasure(page, 'short');
    if (narrowRtl.dir !== 'rtl') fail(`narrow RTL direction should be rtl, measured ${narrowRtl.dir}`);
    near(narrowRtl.rail.w, 80, 'narrow RTL width');
    near(narrowRtl.indicator.x - narrowRtl.rail.x, 12, 'narrow RTL indicator inset');
    near(narrowRtl.icon.x - narrowRtl.rail.x, 28, 'narrow RTL icon inset');
    near(narrowRtl.label.x - narrowRtl.rail.x, 8, 'narrow RTL label inset');
    near(narrowRtl.toggle!.x - narrowRtl.rail.x, 16, 'narrow RTL toggle inset');
    near(parseFloat(narrowRtl.padRight), 12, 'narrow RTL header padding');

    await mount({ showToggle: false, items, collapsedWidth: 10 }, 'ltr');
    near((await railMeasure(page, 'short')).rail.w, 80, 'collapsed width lower clamp');
    await mount({ showToggle: false, items, collapsedWidth: 500 }, 'ltr');
    near((await railMeasure(page, 'short')).rail.w, 96, 'collapsed width upper clamp');
    await mount({ showToggle: false, items, collapsedWidth: 80, expanded: true, indicatorWidth: 'full-width' }, 'ltr');
    const wide = await railMeasure(page, 'short');
    near(wide.rail.w, 280, 'expanded width after narrow collapsed');
    near(wide.indicator.x - wide.rail.x, 20, 'expanded indicator inset');
    near(wide.indicator.w, 240, 'expanded full-width indicator');
    near(wide.icon.x - wide.rail.x, 36, 'expanded icon inset');
    near(wide.label.x - wide.rail.x, 68, 'expanded label inset');

    // #1163 content-width indicator: the pill hugs the icon and label with 16dp
    // trailing space, so differently sized labels give differently sized pills.
    // Hugging is the default; full-width is the opt-in.
    await mount({ showToggle: false, expanded: true, items: plainItems, indicatorWidth: 'full-width' }, 'ltr');
    const fullShort = await railMeasure(page, 'short');
    near(fullShort.indicator.w, 240, 'full-width indicator width');
    near(fullShort.indicator.r - fullShort.label.r, 16, 'full-width indicator trailing gap');

    await mount({ showToggle: false, expanded: true, items: plainItems, indicatorWidth: 'content-width' }, 'ltr');
    const contentShort = await railMeasure(page, 'short');
    const contentLong = await railMeasure(page, 'long');
    near(contentShort.indicator.x - contentShort.rail.x, 20, 'content-width indicator start');
    near(contentShort.indicator.h, 56, 'content-width indicator height');
    near(contentShort.icon.x - contentShort.rail.x, 36, 'content-width icon start');
    near(contentShort.label.x - contentShort.rail.x, 68, 'content-width label start');
    near(contentShort.indicator.r - contentShort.label.r, 16, 'content-width short trailing gap');
    near(contentLong.indicator.r - contentLong.label.r, 16, 'content-width long trailing gap');
    if (!(contentLong.indicator.w > contentShort.indicator.w + 40))
        fail(`content-width indicator should grow with the label: short ${contentShort.indicator.w.toFixed(1)}, long ${contentLong.indicator.w.toFixed(1)}`);
    if (!(contentShort.indicator.w < 200))
        fail(`content-width indicator should hug a short label: measured ${contentShort.indicator.w.toFixed(1)}`);
    near(contentShort.item.w, 280, 'content-width item hit target');

    await mount({ showToggle: false, expanded: true, items: plainItems, indicatorWidth: 'content-width' }, 'rtl');
    const rtlShort = await railMeasure(page, 'short');
    const rtlLong = await railMeasure(page, 'long');
    near(rtlShort.rail.r - rtlShort.indicator.r, 20, 'content-width RTL indicator start');
    near(rtlShort.label.x - rtlShort.indicator.x, 16, 'content-width RTL short trailing gap');
    near(rtlLong.label.x - rtlLong.indicator.x, 16, 'content-width RTL long trailing gap');
    if (!(rtlLong.indicator.w > rtlShort.indicator.w + 40))
        fail(`content-width RTL indicator should grow with the label: short ${rtlShort.indicator.w.toFixed(1)}, long ${rtlLong.indicator.w.toFixed(1)}`);

    // Modal + content-width at rest: the modal gutters must not collapse the badged label.
    const modalItems = [
        { id: 'short', label: 'Inbox', icon, active: true, badge: 3 },
        { id: 'long', label: 'Destinations', icon },
    ];
    await page.evaluate((items) => {
        document.documentElement.dir = 'ltr';
        window.mountRail({ layout: 'modal', expanded: true, showToggle: false, indicatorWidth: 'content-width', items } as never);
    }, modalItems);
    await page.locator('dialog[open]').waitFor();
    await settle(page);
    const modalRest = await page.evaluate(() => {
        const nav = document.querySelector('.mtrl-navigation-rail')!;
        const box = (element: Element | null | undefined) => {
            if (!element) return null;
            const rect = element.getBoundingClientRect();
            return { x: rect.x, y: rect.y, w: rect.width, h: rect.height, r: rect.right, b: rect.bottom };
        };
        const read = (id: string) => {
            const item = nav.querySelector(`[data-id="${id}"]`)!;
            return {
                item: box(item)!, label: box(item.querySelector('.mtrl-navigation-rail__label'))!,
                badge: box(item.querySelector('.mtrl-navigation-rail__badge')), indicator: box(item.querySelector('.mtrl-navigation-rail__indicator'))!,
            };
        };
        return { rail: box(nav)!, short: read('short'), long: read('long') };
    });
    if (!(modalRest.short.label.w > 20))
        fail(`modal content-width badged label should not collapse: measured width ${modalRest.short.label.w.toFixed(1)}`);
    // The badge stays on the icon's top trailing corner, before the label.
    if (modalRest.short.badge && modalRest.short.badge.r > modalRest.short.label.x + 0.51)
        fail(`modal content-width badge overlaps its label: badge right ${modalRest.short.badge.r.toFixed(1)}, label left ${modalRest.short.label.x.toFixed(1)}`);
    near(modalRest.short.badge!.x - modalRest.short.item.x, 62, 'modal badge on the icon (14dp gutter + 36dp icon + 12dp)');
    near(modalRest.short.indicator.r - modalRest.short.label.r, 16, 'modal content-width badged trailing gap');
    near(modalRest.long.indicator.r - modalRest.long.label.r, 16, 'modal content-width unbadged trailing gap');
    near(modalRest.long.indicator.x - modalRest.long.item.x, 34, 'modal content-width indicator gutter');
    near(modalRest.short.indicator.x - modalRest.long.item.x, 34, 'modal content-width badged indicator gutter');

    // The element path: collapsed-width and indicator-width attributes.
    await page.goto(new URL('variants-element', server.url).href);
    await page.waitForFunction(() => Reflect.get(window, 'navigationElementsReady') === true);
    await settle(page);
    const elementNarrow = await railMeasure(page, 'short', '#narrow');
    near(elementNarrow.rail.w, 80, 'element narrow collapsed width');
    near(elementNarrow.indicator.x - elementNarrow.rail.x, 12, 'element narrow indicator inset');
    near(elementNarrow.icon.x - elementNarrow.rail.x, 28, 'element narrow icon inset');
    near(elementNarrow.label.x - elementNarrow.rail.x, 8, 'element narrow label inset');
    const elementShort = await railMeasure(page, 'short', '#content');
    const elementLong = await railMeasure(page, 'long', '#content');
    near(elementShort.indicator.r - elementShort.label.r, 16, 'element content-width trailing gap');
    if (!(elementLong.indicator.w > elementShort.indicator.w + 40))
        fail(`element content-width indicator should grow with the label: short ${elementShort.indicator.w.toFixed(1)}, long ${elementLong.indicator.w.toFixed(1)}`);
    return failures;
}

async function checkRailMotion(page: Page, engine: string, url: string): Promise<string[]> {
    const failures: string[] = [];
    const fail = (message: string) => failures.push(`${engine} motion: ${message}`);
    const icon = '<svg viewBox="0 0 24 24"><path d="M4 4h16v16H4z"/></svg>';
    const items = [
        { id: 'short', label: 'Inbox', icon, active: true, badge: 3 },
        { id: 'long', label: 'Destinations', icon },
    ];
    await page.goto(url);
    await page.waitForFunction(() => !!window.mountRail);
    await page.setViewportSize({ width: 900, height: 720 });
    await page.evaluate(() => { document.documentElement.dir = 'ltr'; });

    const sample = (config: Record<string, unknown>, actions: string[], read: string) => page.evaluate(async ({ config, actions, read }) => {
        window.mountRail(config as never);
        await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
        const frames: Record<string, number>[] = [];
        const readFrame = () => {
            const nav = document.querySelector('.mtrl-navigation-rail')!;
            const item = nav.querySelector('[data-id="short"]')!;
            const navRect = nav.getBoundingClientRect();
            const box = (element: Element | null) => {
                if (!element) return { x: 0, y: 0, w: 0, h: 0, r: 0, b: 0 };
                const rect = element.getBoundingClientRect();
                return { x: rect.x, y: rect.y, w: rect.width, h: rect.height, r: rect.right, b: rect.bottom };
            };
            const iconBox = box(item.querySelector('.mtrl-navigation-rail__icon'));
            const indicatorBox = box(item.querySelector('.mtrl-navigation-rail__indicator'));
            const labelBox = box(item.querySelector('.mtrl-navigation-rail__label'));
            const badgeBox = box(item.querySelector('.mtrl-navigation-rail__badge'));
            const row: Record<string, number> = {
                railW: navRect.width, railR: navRect.right,
                iconX: iconBox.x - navRect.x, indicatorX: indicatorBox.x - navRect.x,
                indicatorR: indicatorBox.r - navRect.x,
                labelX: labelBox.x - navRect.x, labelR: labelBox.r - navRect.x, labelW: labelBox.w,
                labelT: labelBox.y, labelB: labelBox.b,
                badgeX: badgeBox.x - navRect.x, badgeR: badgeBox.r - navRect.x, badgeW: badgeBox.w,
                badgeT: badgeBox.y, badgeB: badgeBox.b,
            };
            frames.push(row);
        };
        readFrame();
        for (const action of actions) {
            if (action === 'expand') window.rail.expand();
            else window.rail.collapse();
            const start = performance.now();
            await new Promise<void>(resolve => {
                const tick = () => {
                    readFrame();
                    if (performance.now() - start > 700) resolve();
                    else requestAnimationFrame(tick);
                };
                requestAnimationFrame(tick);
            });
            readFrame();
        }
        return { frames, read: read === 'content' ? 'content' : 'default' };
    }, { config, actions, read });

    // Default rail: next's motion keeps the icon at 36 and the pill at 20 for
    // the whole expand/collapse spring, with the pill inside the rail.
    const normal = await sample({ showToggle: false, items }, ['expand', 'collapse'], 'default');
    const iconXs = normal.frames.map(f => f.iconX);
    const indicatorXs = normal.frames.map(f => f.indicatorX);
    if (Math.max(...iconXs) - Math.min(...iconXs) > 1 || Math.min(...iconXs) < 30 || Math.max(...iconXs) > 42)
        fail(`default rail icon must stay at 36px through motion, measured ${Math.min(...iconXs).toFixed(1)}..${Math.max(...iconXs).toFixed(1)}`);
    if (Math.max(...indicatorXs) - Math.min(...indicatorXs) > 1 || Math.min(...indicatorXs) < 14 || Math.max(...indicatorXs) > 26)
        fail(`default rail indicator must stay at 20px through motion, measured ${Math.min(...indicatorXs).toFixed(1)}..${Math.max(...indicatorXs).toFixed(1)}`);
    const clipped = normal.frames.filter(f => f.indicatorR > f.railW + 0.51);
    if (clipped.length)
        fail(`default rail indicator leaves the rail during motion: ${clipped[0]!.indicatorR.toFixed(1)} right of ${clipped[0]!.railW.toFixed(1)} (${clipped.length} frames)`);

    // Narrow collapsed rail: the same smooth spring between 36px expanded and 28px collapsed.
    const narrow = await sample({ showToggle: false, collapsedWidth: 80, items }, ['expand', 'collapse'], 'default');
    const narrowIconXs = narrow.frames.map(f => f.iconX);
    if (Math.max(...narrowIconXs) > 43 || Math.min(...narrowIconXs) < 25)
        fail(`narrow rail icon jumps during motion, measured ${Math.min(...narrowIconXs).toFixed(1)}..${Math.max(...narrowIconXs).toFixed(1)}`);

    // Content-width: the label and its badge must never overlap while the row
    // moves between the collapsed and expanded layouts.
    const content = await sample({ showToggle: false, expanded: true, indicatorWidth: 'content-width', items }, ['collapse', 'expand'], 'content');
    let worst = 0;
    let worstPhase = '';
    for (const frame of content.frames) {
        const overlapX = Math.min(frame.labelR, frame.badgeR) - Math.max(frame.labelX, frame.badgeX);
        const overlapY = Math.min(frame.labelB, frame.badgeB) - Math.max(frame.labelT, frame.badgeT);
        if (overlapX > 0.51 && overlapY > 0.51 && overlapX > worst) {
            worst = overlapX;
            worstPhase = `label ${frame.labelX.toFixed(1)}..${frame.labelR.toFixed(1)}, badge ${frame.badgeX.toFixed(1)}..${frame.badgeR.toFixed(1)}, rail ${frame.railW.toFixed(1)}`;
        }
    }
    if (worst > 0.51)
        fail(`content-width label overlaps its badge during motion by ${worst.toFixed(1)}px (${worstPhase})`);
    // The badge stays on the icon's top trailing corner through the motion.
    const drift = content.frames.map(f => f.badgeX - f.iconX);
    if (Math.max(...drift) - Math.min(...drift) > 1 || Math.abs(drift[0]! - 12) > 1)
        fail(`badge leaves the icon's corner during motion: offset ${Math.min(...drift).toFixed(1)}..${Math.max(...drift).toFixed(1)} (expected 12)`);
    // An expand in the mounting task, or right after new items, measures the
    // labels it animates to at once instead of waiting for the next frame.
    const early = await page.evaluate(async () => {
        const name = '--mtrl-navigation-rail-label-size';
        const unset = () => [...window.rail.element.querySelectorAll<HTMLElement>('.mtrl-navigation-rail__item')]
            .filter(item => !item.style.getPropertyValue(name)).map(item => item.dataset.id);
        window.mountRail({});
        window.rail.expand();
        const afterMount = unset();
        window.rail.collapse();
        await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
        const icon = '<svg viewBox="0 0 24 24"><path d="M4 4h16v16H4z"/></svg>';
        window.rail.setItems([{ id: 'inbox', label: 'Inbox', icon, active: true }, { id: 'drafts', label: 'Drafts', icon }]);
        window.rail.expand();
        const afterItems = unset();
        await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
        // Already expanded: new items hug from the frame they appear in.
        window.rail.setItems([{ id: 'inbox', label: 'Inbox', icon, active: true }, { id: 'archive', label: 'Archive', icon }]);
        const whileExpanded = unset();
        window.rail.collapse();
        return { afterMount, afterItems, whileExpanded };
    });
    if (early.afterMount.length || early.afterItems.length || early.whileExpanded.length)
        fail(`an early expand animates without measured labels: unmeasured after mount ${early.afterMount.join(',') || 'none'}, after setItems ${early.afterItems.join(',') || 'none'}, setItems while expanded ${early.whileExpanded.join(',') || 'none'}`);
    return failures;
}

test("navigation rail", async ({ launch, launchBrowser, browserName }) => {
    const modalFailures: string[] = [];
    const variantFailures: string[] = [];
    if (browserName === "chromium") {
        const browser = await launch() as BrowserContext;
        // One page for both stylesheets: two pages rasterise text differently on
        // the same machine, so the comparison must swap the stylesheet in place.
        const page = await browser.browser()!.newPage({ reducedMotion: 'reduce' });
        const errors: string[] = [];
        page.on('pageerror', error => errors.push(error.message));
        const urls = [`http://127.0.0.1:${server.port}/`, `http://127.0.0.1:${server.port}/?selective`];
        modalFailures.push(...await checkModalElementStartup(page, 'chromium'));
        for (const url of urls) {
            modalFailures.push(...await checkModalGeometry(page, url, 'chromium'));
            variantFailures.push(...await checkRailVariants(page, 'chromium', url));
        }
        const motionPage = await browser.browser()!.newPage();
        try {
            variantFailures.push(...await checkRailMotion(motionPage, 'chromium', urls[0]));
        } finally {
            await motionPage.close();
        }
        assert.deepEqual(modalFailures, []);
        assert.deepEqual(variantFailures, []);
        let count = 0;
        for (const expanded of [false, true])
            for (const direction of ['ltr', 'rtl'])
                for (const mode of ['light', 'dark'])
                    for (const height of [360, 720]) {
                        const shots: Buffer[] = [];
                        for (const [i, url] of urls.entries()) {
                            await page.goto(url);
                            await page.waitForFunction(() => !!window.mountRail);
                            // The comparison is of static styling, and reduced motion keeps fades, so
                            // transitions are switched off on both pages before anything is captured
                            await page.addStyleTag({ content: '*, *::before, *::after { transition: none !important; }' });
                            await page.setViewportSize({ width: 900, height });
                            await page.evaluate(({ expanded, direction, mode }) => {
                                document.documentElement.dir = direction;
                                document.documentElement.dataset.theme = 'baseline';
                                document.documentElement.dataset.themeMode = mode;
                                window.mountRail({ expanded });
                            }, { expanded, direction, mode });
                            const geometry = await page.locator('.mtrl-navigation-rail').boundingBox();
                            assert(geometry);
                            assert.equal(geometry.width, expanded ? 280 : 96);
                            const item = page.locator('[data-id="inbox"]');
                            assert.equal((await item.boundingBox())!.width, geometry.width, 'Destination hit target must span the rail');
                            const indicator = await item.locator('.mtrl-navigation-rail__indicator').boundingBox();
                            assert(indicator);
                            assert.equal(indicator.height, expanded ? 56 : 32);
                            if (!expanded)
                                assert.equal(indicator.width, 56);
                            await item.focus();
                            await page.keyboard.press('ArrowDown');
                            await page.keyboard.press('ArrowDown');
                            assert.equal(await page.locator('[data-id="family"]').evaluate(el => el === document.activeElement), true);
                            assert.equal(await page.evaluate(() => window.rail.getActive()), 'inbox');
                            await page.keyboard.press('Enter');
                            assert.equal(await page.evaluate(() => window.rail.getActive()), 'family');
                            await page.evaluate(() => { window.rail.element.scrollTop = 0; return new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))); });
                            shots.push(await page.screenshot({ path: `${artifacts}/${expanded ? 'expanded' : 'collapsed'}-${direction}-${mode}-${height}${i ? '-selective' : ''}.png` }));
                        }
                        const diff = await comparePngs(page, shots[0], shots[1]);
                        assert(diff.differing <= 32 && diff.maxDelta <= 24, `Full and selective rail CSS differ: ${expanded ? 'expanded' : 'collapsed'}-${direction}-${mode}-${height}: ${diff.differing} pixels, max channel delta ${diff.maxDelta}`);
                        count++;
                    }
        await page.goto(urls[0]);
        await page.waitForFunction(() => !!window.mountRail);
        await page.evaluate(() => { window.mountRail({ expanded: false }); window.rail.element.querySelector<HTMLElement>('[data-id="inbox"]')!.focus(); window.rail.expand(); });
        assert.equal(await page.locator('[data-id="inbox"]').evaluate(el => el === document.activeElement), true);
        await page.emulateMedia({ reducedMotion: 'no-preference' });
        await page.locator('[data-id="sent"]').click();
        await page.waitForFunction(() => document.querySelectorAll('.mtrl-navigation-rail__ripple').length === 0, undefined, { timeout: 2000 });
        await page.emulateMedia({ reducedMotion: 'reduce' });
        await page.evaluate(() => window.mountRail({ layout: 'modal' }));
        await page.click('#outside');
        assert.equal(await page.getByRole('dialog').count(), 1);
        for (let i = 0; i < 8; i++) {
            await page.keyboard.press('Tab');
            assert.equal(await page.evaluate(() => window.rail.element.contains(document.activeElement)), true);
        }
        await page.keyboard.press('Escape');
        assert.equal(await page.getByRole('dialog').count(), 0);
        assert.equal(await page.locator('#outside').evaluate(el => el === document.activeElement), true);
        await page.evaluate(() => { window.mountRail({ layout: 'modal', expanded: true }); });
        await page.waitForFunction(() => document.querySelector('dialog')?.open);
        const modalBox = await page.getByRole("dialog").boundingBox();
        assert(modalBox);
        await page.mouse.click(modalBox.x > 0 ? 20 : 880, 700);
        assert.equal(await page.evaluate(() => window.rail.isExpanded()), false);

        // Badges that say what they show: the name carries the badge's displayed
        // label — "The accessibility label for a badge item will be read after its
        // navigation destination. Any numerical badges will have their number read,
        // while non-counting badges will simply announce New notification"
        // (m3.material.io/components/badges/accessibility, Labeling elements) — a
        // label too long for the badge is capped as the badge caps it (four
        // characters, "including a + to indicate more", the guidelines' Label
        // text), and an empty or zero count clears the badge (the badge
        // component's own rule, PR 146), collapsed and expanded alike.
        type AxNode = { role?: { value?: string }; name?: { value?: string } };
        const namesOf = async (p: import('playwright').Page): Promise<string[]> => {
            const cdp = await p.context().newCDPSession(p);
            const tree = (await cdp.send('Accessibility.getFullAXTree')) as { nodes: AxNode[] };
            await cdp.detach();
            return tree.nodes.filter((n) => n.role?.value === 'button' || n.role?.value === 'link').map((n) => n.name?.value ?? '');
        };
        await page.evaluate((icon: string) => window.mountRail({ showToggle: false, items: [
            { id: 'count', label: 'Count', icon, badge: 8 },
            { id: 'thousand', label: 'Thousand', icon, badge: 1000 },
            { id: 'tenthousand', label: 'Tenthousand', icon, badge: 10000 },
            { id: 'dot', label: 'Dot', icon, badge: true },
            { id: 'dotlabel', label: 'Dotlabel', icon, badge: true, badgeLabel: 'New messages' },
            { id: 'link', label: 'Link', icon, badge: 5, href: '/x' },
        ] }), itemIcon);
        await settle(page);const expected = ['Count, 8', 'Thousand, 1000', 'Tenthousand, 999+', 'Dot, New notification', 'Dotlabel, New messages', 'Link, 5', 'Open navigation'];
        assert.deepEqual(await namesOf(page), expected, 'the badge\'s displayed label is in the name, capped as the badge caps it, the dot announcing New notification');
        // Placement, collapsed: the badges spec states the distance "from top
        // trailing icon corner to bottom leading badge corner" — 14x12dp for the
        // large badge, 6x6dp for the small one (m3.material.io/components/badges/
        // specs, Measurements). The expanded rail moves the badge to the end of
        // the pill, which is this library's own documented layout.
        const placementOf = (id: string) => page.evaluate((target: string) => {
            const box = (element: Element) => { const rect = element.getBoundingClientRect(); return { l: rect.left, r: rect.right, t: rect.top, b: rect.bottom }; };
            const item = document.querySelector(`.mtrl-navigation-rail__item[data-id="${target}"]`)!;
            return { icon: box(item.querySelector('.mtrl-navigation-rail__icon')!), badge: box(item.querySelector('.mtrl-navigation-rail__badge')!) };
        }, id);
        for (const [id, inset, under] of [['count', 12, 14], ['dot', 6, 6]] as const) {
            const { icon, badge } = await placementOf(id);
            const insetMeasured = icon.r - badge.l, underMeasured = badge.b - icon.t;
            assert.ok(Math.abs(insetMeasured - inset) <= 0.5 && Math.abs(underMeasured - under) <= 0.5,
                `${id === 'count' ? 'the large badge' : 'the small dot'} sits ${inset}x${under}dp from the icon's top trailing corner (spec), measured ${insetMeasured.toFixed(1)}x${underMeasured.toFixed(1)}`);
        }
        await page.evaluate(() => window.rail.expand());
        await settle(page);assert.deepEqual(await namesOf(page), expected, 'expansion keeps the badged names');
        const badgeState = () => page.evaluate(() => {
            const item = document.querySelector('.mtrl-navigation-rail__item[data-id="count"]')!;
            const badge = item.querySelector('.mtrl-navigation-rail__badge');
            return { gone: badge === null, name: item.getAttribute('aria-label'), text: badge?.textContent ?? null };
        });
        await page.evaluate(() => window.rail.setBadge('count', 0));
        assert.deepEqual(await badgeState(), { gone: true, name: 'Count', text: null }, 'a zero count clears the badge');
        await page.evaluate(() => window.rail.setBadge('count', ''));
        assert.deepEqual(await badgeState(), { gone: true, name: 'Count', text: null }, 'an empty count clears the badge');
        await page.evaluate(() => window.rail.setBadge('count', 12));
        assert.deepEqual(await badgeState(), { gone: false, name: 'Count, 12', text: '12' }, 'a count after the empty values shows again');

        // The element, through its shadow root
        const elementPage = await browser.browser()!.newPage({ viewport: { width: 900, height: 720 } });
        const elementErrors: string[] = [];
        elementPage.on('pageerror', (error) => elementErrors.push(error.message));
        await elementPage.goto(`${server.url.href}element`);
        await elementPage.waitForFunction(() => (window as unknown as { navigationElementsReady?: boolean }).navigationElementsReady === true);
        await settle(elementPage);assert.deepEqual(await namesOf(elementPage), ['Inbox', 'Trips, 8', 'Saved, New notification', 'Alerts', 'Spam, 1000'], 'a declared badge names its item through the shadow root; the dot announces New notification; a zero clears');
        await elementPage.evaluate(() => document.querySelector('m-navigation-rail-item[value="spam"]')!.setAttribute('badge', '10000'));
        await settle(elementPage);assert.deepEqual(await namesOf(elementPage), ['Inbox', 'Trips, 8', 'Saved, New notification', 'Alerts', 'Spam, 999+'], 'an attribute change updates the capped name in place');
        assert.deepEqual(elementErrors, []);
        await elementPage.close();

        for (let i = 0; i < 40; i++) {
            await page.evaluate(() => window.mountRail({ layout: 'modal', expanded: true }));
            await page.waitForFunction(() => document.querySelector('dialog')?.open);
            await page.evaluate(() => window.rail.destroy());
        }
        assert.equal(await page.locator('.mtrl-navigation-rail').count(), 0);
        assert.deepEqual(errors, []);
        console.log(`Passed ${count} full/selective Expressive rail scenes, keyboard selection, ripple, expansion, badges that say what they show (name, 999+ cap, empty and zero cleared, New notification dot, spec placement, collapsed, expanded and shadow root), native modal focus/Escape/scrim, and 40 teardown cycles.`);
        await checkRailHeaderFab();
    }
    if (browserName === "webkit") {
        const webkitBrowser = await launchBrowser({ headless: true });
        const webkitPage = await webkitBrowser.newPage({ reducedMotion: 'reduce' });
        const urls = [`http://127.0.0.1:${server.port}/`, `http://127.0.0.1:${server.port}/?selective`];
        modalFailures.push(...await checkModalElementStartup(webkitPage, 'webkit'));
        for (const url of urls) {
            modalFailures.push(...await checkModalGeometry(webkitPage, url, 'webkit'));
            variantFailures.push(...await checkRailVariants(webkitPage, 'webkit', url));
        }
        const motionWebkitPage = await webkitBrowser.newPage();
        try {
            variantFailures.push(...await checkRailMotion(motionWebkitPage, 'webkit', urls[0]));
        } finally {
            await motionWebkitPage.close();
        }
        assert.deepEqual(modalFailures, []);
        assert.deepEqual(variantFailures, []);
    }
});
