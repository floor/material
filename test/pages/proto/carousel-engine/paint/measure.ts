import { resolve } from "node:path";
import { mkdirSync } from "node:fs";
import { chromium, firefox, webkit, type Page, type CDPSession } from "playwright";
import { PNG } from "../../../../../node_modules/playwright-core/lib/utilsBundle.js";
import { makeServer } from "./server";

const server = makeServer();
const out = resolve(import.meta.dir, "output");
mkdirSync(out, { recursive: true });
const cpuSettings = [1, 4];
const levels = [36, 94, 152, 210];
const log = (entry: Record<string, unknown>) => console.log(JSON.stringify(entry));
const run = process.argv[2] ?? "all";
type Key = "native" | "engine";
type Paint = { healthy: number; blank: number; white: number; half: number; stale: number; unresolved: number; samples: number; tagless: number };
type SlideFlags = Record<"blank" | "white" | "half" | "stale" | "unresolved", number>;
type Bounds = { x: number; y: number; width: number; height: number };
const empty = (): Paint => ({ healthy: 0, blank: 0, white: 0, half: 0, stale: 0, unresolved: 0, samples: 0, tagless: 0 });

function decodeFrame(data: string, bounds: Bounds): Paint & { slideFlags: SlideFlags } {
  const png = PNG.sync.read(Buffer.from(data, "base64"));
  const sample = (x: number, y: number) => {
    const p = (Math.floor(y) * png.width + Math.floor(x)) * 4;
    return png.data.subarray(p, p + 3);
  };
  const readId = (rgb: Uint8Array) => {
    let id = 0;
    for (const channel of rgb) {
      const index = levels.findIndex(level => Math.abs(level - channel) <= 10);
      if (index === -1) return -1;
      id = id * 4 + index;
    }
    return id;
  };
  const isWhite = (rgb: Uint8Array) => rgb.length === 3 && rgb.every(channel => channel >= 247);
  const isPage = (rgb: Uint8Array) => rgb.length === 3 && rgb.every((channel, index) =>
    Math.abs(channel - [232, 222, 248][index]) <= 3);
  const total = empty();
  const slides = new Map<number, Paint>();
  const step = Math.max(3, Math.round(bounds.width / 110));
  for (let offset = bounds.width * 0.15; offset < bounds.width * 0.85; offset += step) {
    const x = bounds.x + offset;
    const top = sample(x, bounds.y + bounds.height * .135);
    const tag = readId(top);
    if (tag < 0) continue;
    const middle = sample(x, bounds.y + bounds.height * .355);
    const lower = sample(x, bounds.y + bounds.height * .63);
    const first = readId(middle);
    const second = readId(lower);
    let slide = slides.get(tag);
    if (!slide) slides.set(tag, slide = empty());
    total.samples++;
    slide.samples++;
    const flag = first === tag && second === tag ? "healthy"
      : isWhite(middle) && isWhite(lower) ? "white"
      : isPage(middle) && isPage(lower) ? "blank"
      : first === second && first >= 0 && first !== tag ? "stale"
      : first === tag || second === tag ? "half"
      : "unresolved";
    total[flag]++;
    slide[flag]++;
  }
  if (!total.samples) total.tagless = 1;
  const slideFlags = { blank: 0, white: 0, half: 0, stale: 0, unresolved: 0 };
  for (const slide of slides.values()) for (const flag of Object.keys(slideFlags) as Array<keyof SlideFlags>) {
    if (slide[flag] >= 8 && slide[flag] > slide.samples / 2) slideFlags[flag]++;
  }
  return { ...total, slideFlags };
}

const states = () => (window as any).probe.state();
const state = (page: Page) => page.evaluate(states);
const slim = ({ inputs, images, ...rest }: any) => rest;
const fresh = async (browser: any, query = "", format = "small", reduced = false, deferred = false) => {
  const page = await browser.newPage({
    viewport: { width: 960, height: 520 }, deviceScaleFactor: 1, hasTouch: true,
    reducedMotion: reduced ? "reduce" : "no-preference",
    extraHTTPHeaders: { "x-probe-size": format },
  });
  const errors: string[] = [];
  page.on("pageerror", error => errors.push(error.message));
  if (!deferred) {
    await page.goto(server.url.href + query);
    await page.waitForFunction(() => Boolean((window as any).probe));
  }
  return { page, errors };
};
const box = async (page: Page, selector: string) => {
  const bounds = await page.locator(selector).boundingBox();
  if (!bounds) throw new Error(`No bounds for ${selector}`);
  return bounds;
};

async function pointerFling(page: Page, key: Key, rtl = false, duration = 85) {
  const bounds = await box(page, `#${key}`);
  const y = bounds.y + bounds.height * .45;
  const start = bounds.x + bounds.width * (rtl ? .15 : .85);
  const end = bounds.x + bounds.width * (rtl ? .85 : .15);
  await page.mouse.move(start, y);
  await page.mouse.down();
  for (let step = 1; step <= 8; step++) {
    await Bun.sleep(duration / 8);
    await page.mouse.move(start + (end - start) * step / 8, y);
  }
  await page.mouse.up();
}

async function paintTrial(browser: any, key: Key, cpu: number, network: string, fault = "none", stall = false, format = "small") {
  const { page, errors } = await fresh(browser, "", format, false, true);
  const client = await page.context().newCDPSession(page);
  try {
    await client.send("Emulation.setCPUThrottlingRate", { rate: cpu });
    await client.send("Network.enable");
    if (network === "4g") await client.send("Network.emulateNetworkConditions", {
      offline: false, latency: 80, downloadThroughput: 500_000, uploadThroughput: 375_000, connectionType: "cellular4g",
    });
    const trace: Array<{ name: string; dur?: number; args?: unknown }> = [];
    client.on("Tracing.dataCollected", ({ value }) => trace.push(...value));
    const traceDone = new Promise<void>(resolve => client.once("Tracing.tracingComplete", () => resolve()));
    await client.send("Tracing.start", { categories: "devtools.timeline,disabled-by-default-devtools.timeline" });
    await page.goto(server.url.href, { waitUntil: "domcontentloaded", timeout: 60_000 });
    await page.waitForFunction(() => Boolean((window as any).probe));
    await page.evaluate(async ({ key, fault }) => {
      await (window as any).probe.visibleReady(key);
      if (fault === "stale") {
        const image = new Image();
        image.src = "/fault/23.jpg";
        await image.decode();
      }
    }, { key, fault });
    const bounds = await box(page, `#${key}`);
    const start = await state(page);
    let receiving = false;
    const frames: Array<{ data: string; time: number }> = [];
    client.on("Page.screencastFrame", event => {
      void client.send("Page.screencastFrameAck", { sessionId: event.sessionId }).catch(() => {});
      if (receiving) frames.push({ data: event.data, time: event.metadata.timestamp ?? 0 });
    });
    await client.send("Page.startScreencast", { format: "png", maxWidth: 960, maxHeight: 520, everyNthFrame: 1 });
    const restImage = await page.screenshot();
    const rest = decodeFrame(Buffer.from(restImage).toString("base64"), bounds);
    await Bun.sleep(60);
    const flings = [];
    for (let fling = 0; fling < (network === "4g" && fault === "none" ? 3 : 1); fling++) {
      const frameStart = frames.length;
      receiving = true;
      await pointerFling(page, key);
      if (fault !== "none") await page.evaluate(({ key, fault }) => (window as any).probe.fault(key, fault), { key, fault });
      if (stall) await page.evaluate(() => (window as any).probe.stall(80));
      await Bun.sleep(850);
      receiving = false;
      flings.push({ frameStart, frameEnd: frames.length, position: (await state(page))[key] });
    }
    await client.send("Page.stopScreencast");
    await client.send("Tracing.end");
    await traceDone;
    const end = await state(page);
    const decoded = frames.map(frame => decodeFrame(frame.data, bounds));
    const classified = decoded.map(({ white, blank, half, stale, unresolved, tagless }) => ({
      white: white >= 8, blank: blank >= 8, half: half >= 8, stale: stale >= 8,
      unresolved: unresolved >= 8, tagless: tagless > 0,
    }));
    const categories = Object.keys(classified[0] ?? {}) as Array<keyof typeof classified[number]>;
    const flags = (list: typeof classified) =>
      Object.fromEntries(categories.map(flag => [flag, list.filter(frame => frame[flag]).length]));
    const samples = Object.fromEntries(Object.keys(empty()).map(flag => [flag, decoded.reduce((n, frame) => n + frame[flag as keyof Paint], 0)]));
    const slideFrames = (list: typeof decoded) => {
      const count = { blank: 0, white: 0, half: 0, stale: 0, unresolved: 0 };
      for (const frame of list) for (const flag of Object.keys(count) as Array<keyof SlideFlags>) count[flag] += frame.slideFlags[flag];
      return count;
    };
    const prefix = [key, cpu, network, format, fault, stall ? "stall" : "no-stall"].join("-");
    for (const category of categories) {
      const example = classified.findIndex(frame => frame[category]);
      if (example >= 0) await Bun.write(resolve(out, `${prefix}-${category}.png`), Buffer.from(frames[example].data, "base64"));
    }
    if (run === "calibrate") await Bun.write(resolve(out, `${prefix}-rest.png`), restImage);
    const imageEvents = trace.filter(event => /decode.*image|image.*decode/i.test(event.name) && event.dur != null);
    const decodeMs = imageEvents.filter(event => event.name === "Decode Image").map(event => event.dur! / 1000).sort((a,b) => a-b);
    await Bun.write(resolve(out, `${prefix}.jsonl`), decoded.map((frame, i) => JSON.stringify({ time: frames[i].time, ...frame })).join("\n") + "\n");
    await Bun.write(resolve(out, `${prefix}-decode.json`), JSON.stringify(imageEvents));
    const resources = await page.evaluate(() => (performance.getEntriesByType("resource") as PerformanceResourceTiming[])
      .filter(entry => entry.name.includes("/img/")).map(entry => ({
        id: entry.name.match(/\/img\/(\d+)/)?.[1], bytes: entry.encodedBodySize, duration: Math.round(entry.duration),
      })));
    log({ type: "paint", key, cpu, network, format, fault, stall, frames: frames.length, rest, flags: flags(classified), slideFrames: slideFrames(decoded), samples, errors,
      flings: flings.map(({ frameStart, frameEnd, position }) => ({ frames: frameEnd-frameStart, position, flags: flags(classified.slice(frameStart, frameEnd)), slideFrames: slideFrames(decoded.slice(frameStart, frameEnd)) })),
      travel: end[key] - start[key], landing: end.index, release: end.release, mounted: end.mounted, nativeMounted: end.nativeMounted,
      decode: { n: decodeMs.length, min: decodeMs[0], median: decodeMs[Math.floor(decodeMs.length / 2)], max: decodeMs.at(-1),
        names: [...new Set(imageEvents.map(event => event.name))] }, resources });
  } finally {
    await page.close();
  }
}

async function touch(client: CDPSession, box: Bounds, axis: "x" | "y", positive = false, ms = 30) {
  const center = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  const span = (axis === "x" ? box.width : box.height) * (positive ? 0.62 : -0.62);
  const point = (fraction: number) => ({ ...center, [axis]: center[axis] + span * (fraction - .5), id: 1 });
  await client.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [point(0)] });
  for (let i = 1; i <= 8; i++) {
    await Bun.sleep(ms);
    await client.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [point(i / 8)] });
  }
  await client.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
}

async function reading(browser: any, engine: string, name: string, query: string, runCase: (page: Page) => Promise<unknown>, reduced = false) {
  const { page, errors } = await fresh(browser, query, "small", reduced);
  try {
    log({ type: "behavior", engine, name, result: await runCase(page), errors });
  } catch (error) {
    log({ type: "behavior", engine, name, error: String(error), errors });
  } finally { await page.close(); }
}

async function behavior(browser: any, engine: string) {
  for (const key of ["native", "engine"] as const) {
    await reading(browser, engine, `${key} wheel`, "", async page => {
      const bounds = await box(page, `#${key}`);
      await page.mouse.move(bounds.x + bounds.width * .52, bounds.y + bounds.height * .5);
      const before = slim(await state(page));
      await page.mouse.wheel(0, 120);
      await Bun.sleep(450);
      const vertical = slim(await state(page));
      await page.evaluate(() => scrollTo(0, 0));
      await Bun.sleep(100);
      await page.mouse.wheel(180, 0);
      await Bun.sleep(600);
      return { before, vertical, horizontal: slim(await state(page)) };
    });
    await reading(browser, engine, `${key} rtl zoom .55`, "?rtl&zoom=.55", async page => {
      await pointerFling(page, key, true);
      const released = slim(await state(page));
      await Bun.sleep(760);
      return { released, after: slim(await state(page)) };
    });
    await reading(browser, engine, `${key} reduced motion`, "", async page => {
      await pointerFling(page, key);
      const released = slim(await state(page));
      await Bun.sleep(520);
      return { released, after: slim(await state(page)) };
    }, true);
    if (engine === "chromium") {
      for (const axis of ["x", "y"] as const) await reading(browser, engine, `${key} CDP touch ${axis}`, "", async page => {
        const client = await page.context().newCDPSession(page);
        await touch(client, await box(page, `#${key}`), axis);
        await Bun.sleep(750);
        const after = await state(page);
        return { ...slim(after), inputs: after.inputs };
      });
    }
  }
  await reading(browser, engine, "10,000 and held gesture", "?count=10000", async page => {
    const bounds = await box(page, "#engine");
    const start = { x: bounds.x + bounds.width * .88, y: bounds.y + bounds.height / 2 };
    await page.mouse.move(start.x, start.y);
    await page.mouse.down();
    await page.mouse.move(start.x - 110, start.y, { steps: 8 });
    const early = slim(await state(page));
    await Bun.sleep(1600);
    const held = slim(await state(page));
    await page.mouse.move(start.x - 275, start.y, { steps: 15 });
    await page.mouse.up();
    await Bun.sleep(820);
    const rest = slim(await state(page));
    await page.evaluate(() => (window as any).probe.jump(9999));
    await Bun.sleep(80);
    return { early, held, rest, tail: slim(await state(page)) };
  });
  await reading(browser, engine, "loop seam paint", "?count=20&loop", async page => {
    const tag = [out, engine].join("/");
    const before = await page.locator("#engine").screenshot();
    await page.evaluate(() => { for (let i = 0; i < 20; i++) (window as any).probe.next(); });
    await Bun.sleep(1000);
    const after = await page.locator("#engine").screenshot();
    await Bun.write(tag + "-seam-before.png", before);
    await Bun.write(tag + "-seam-after.png", after);
    const firstPNG = PNG.sync.read(before), lastPNG = PNG.sync.read(after);
    let changed = 0;
    for (let i = 0; i < firstPNG.data.length; i += 4) {
      if (!firstPNG.data.subarray(i, i + 3).equals(lastPNG.data.subarray(i, i + 3))) changed++;
    }
    return { samePNG: before.equals(after), changed, pixels: firstPNG.width * firstPNG.height, ...slim(await state(page)) };
  });
  for (const modal of ["sheet", "dialog"] as const) await reading(browser, engine, `field in ${modal}`, "", async page => {
    await page.evaluate(modal => (window as any).probe.createModal(modal), modal);
    const selector = ".probe-modal-body";
    await page.locator(selector).waitFor();
    await Bun.sleep(480);
    const body = page.locator(selector);
    await body.evaluate(node => { node.scrollTop = 86; });
    const position = () => body.evaluate(node => ({ modal: node.scrollTop, page: scrollY, selections: (window as any).probe.selections() }));
    const start = await position();
    const bounds = await box(page, `${selector} .mtrl-time-picker__scroll-field`);
    await page.mouse.move(bounds.x + bounds.width / 2, bounds.y + bounds.height * .35);
    await page.mouse.wheel(0, 125);
    await Bun.sleep(620);
    const column = await position();
    if (engine === "chromium") {
      await body.evaluate(node => { node.scrollTop = 86; });
      await touch(await page.context().newCDPSession(page), bounds, "y");
      await Bun.sleep(620);
    }
    const finger = await position();
    await body.evaluate(node => { node.scrollTop = 0; });
    const header = await box(page, `${selector} header`);
    await page.mouse.move(header.x + header.width / 2, header.y + header.height / 2);
    await page.mouse.wheel(0, 120);
    await Bun.sleep(550);
    return { start, column, finger, surrounding: await position() };
  });
}

try {
  if (run === "calibrate" || run === "paint" || run === "all") {
    const browser = await chromium.launch({ args: ["--disable-background-timer-throttling"] });
    try {
      if (run === "calibrate") {
        for (const fault of ["white", "stale", "half", "none"]) await paintTrial(browser, "engine", 1, "fast", fault);
        await paintTrial(browser, "native", 1, "fast");
      } else {
        for (const key of ["native", "engine"] as const) for (const cpu of cpuSettings) {
          for (const [network, stall, format] of [
            ["fast", false, "small"], ["4g", false, "small"], ["4g", true, "large"],
          ] as const) {
            await paintTrial(browser, key, cpu, network, "white", stall, format);
            await paintTrial(browser, key, cpu, network, "none", stall, format);
          }
          for (const fault of ["stale", "half"]) await paintTrial(browser, key, cpu, "fast", fault);
        }
      }
    } finally { await browser.close(); }
  }
  if (run === "behavior" || run === "all") for (const type of [chromium, firefox, webkit]) {
    const browser = await type.launch();
    try { await behavior(browser, type.name()); } finally { await browser.close(); }
  }
} finally { server.stop(true); }
