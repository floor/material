// The pre-upgrade score unions the bar's box, not the light-DOM actions.
// Titles and slotted actions must hold their boxes through upgrade. Chromium
// and WebKit, in LTR, dir=rtl, and inherited direction: rtl. A recorded release
// run also checks that any known differences are no worse than the release.
//
// Converted from scripts/check-app-bar-actions.ts.

import assert from "node:assert/strict";
import { test, type Page } from "./fixtures";

const ICON = "<svg viewBox='0 0 24 24'><path d='M4 4h16v16H4z'/></svg>";
const TITLE = "Quarterly material shipment and the coastal warehouse inventory that wraps past the actions";
const LIMIT = 0.5;
// package.json runs the script bare only, so there is one test and no
// `--grid-only` variant (CONVERTING.md, Flags).
const gridOnly = false;

const bars = ["m-app-bar", "m-top-app-bar"].flatMap(tag =>
  ["", "small", "center", "medium", "large"].map(type => ({ name: `${tag} ${type || "default"}`, tag, type })));

const directions = [
  { name: "ltr", dir: "", css: "" },
  { name: "dir=rtl", dir: "rtl", css: "" },
  { name: "direction:rtl", dir: "", css: "html { direction: rtl }" },
] as const;

// `plain` is a short title given as plain text, which no selector can place.
// `headline` is the attribute, with a subtitle.
type Title = "single" | "wrapped" | "text" | "plain" | "headline" | "subtitle" | "two-line" | "long-slot" | "long-headline" | "long-plain";
// A plain button after the actions: a text one, 24px high, or one that holds an
// svg, which the upgrade makes 48px high unless it has the library's classes.
// `hidden` is an icon button nobody sees; `link` and `count` are no buttons.
type Plain = "" | "text" | "svg" | "library" | "hidden" | "link" | "count";
const markup = (tag: string, type: string, titleKind: Title, leading: boolean, trailing: number, xs = 0, plain: Plain = ""): string => {
  const typeAttr = (type ? ` type="${type}"` : "") + (titleKind === "headline" ? ' headline="Inbox"' : "")
    + (titleKind === "long-headline" ? ` headline="${TITLE}"` : "")
    + (titleKind === "headline" || titleKind === "subtitle" || titleKind === "two-line" ? ' subtitle="Latest"' : "");
  const button = (slot: string, label: string, size = "") =>
    `<m-icon-button slot="${slot}"${size} aria-label="${label}" icon="${ICON}"></m-icon-button>`;
  const title = titleKind === "long-headline" ? "" : titleKind === "long-slot" ? `<span id="title">${TITLE}</span>`
    : titleKind === "wrapped" ? `<span id="title" style="white-space:normal">${TITLE}</span>`
    : titleKind === "two-line" ? '<span id="title">Inbox<br>Archive</span>'
    : titleKind === "single" || titleKind === "subtitle" ? '<span id="title">Inbox</span>' : titleKind === "plain" ? "Inbox" : titleKind === "headline" ? "" : TITLE;
  const classes = plain === "library" ? ' class="mtrl-icon-button mtrl-icon-button--xs"' : "";
  const actions = Array.from({ length: trailing }, (_, index) => button("trailing", `Action ${index + 1}`, index < xs ? ' size="xs"' : "")).join("")
    + (plain === "text" ? '<button slot="trailing" style="height:24px">Edit</button>' : "")
    + (plain === "svg" || plain === "library" ? `<button slot="trailing"${classes} aria-label="Edit"><svg width="24" height="24" viewBox="0 0 24 24"></svg></button>` : "")
    + (plain === "hidden" ? `<m-icon-button slot="trailing" hidden aria-label="Hidden" icon="${ICON}"></m-icon-button>` : "")
    + (plain === "link" ? '<a slot="trailing" href="#">Edit</a>' : "")
    + (plain === "count" ? '<span slot="trailing">3</span>' : "");
  return `<${tag}${typeAttr}>${leading ? button("leading", "Menu") : ""}${title}${actions}</${tag}>`;
};

const pageHtml = (body: string, dir: string, css: string, width: number, iconStyles = false): string => `<!doctype html>
<html data-theme="baseline"${dir ? ` dir="${dir}"` : ""}><head>
<link rel="stylesheet" href="/base.css">
${iconStyles ? '<link rel="stylesheet" href="/icon-button.css">' : ""}
<link rel="stylesheet" href="/preupgrade.css">
<style>html, body { margin: 0 } body { width: ${width}px } ${css}</style>
</head><body>${body}<div id="following">Following content</div></body></html>`;

// direction: rtl on an unpositioned ancestor, with no dir attribute. The
// bottom bar's action has to stay put when the bar upgrades. dir=rtl on the
// document is the control: that direction reaches the viewport.
const bottomMarkup = `<div id="frame" style="width:360px"><m-bottom-app-bar><m-icon-button icon="${ICON}" aria-label="Search"></m-icon-button></m-bottom-app-bar></div>`;
const bottoms = [
  { name: "ltr", dir: "", css: "" },
  { name: "direction:rtl", dir: "", css: "#frame { direction: rtl }" },
  { name: "dir=rtl", dir: "rtl", css: "" },
] as const;

interface Box { x: number; y: number; w: number; h: number }

const measure = (page: Page) => page.evaluate(() => {
  const box = (element: Element) => {
    const rect = element.getBoundingClientRect();
    return { x: rect.x, y: rect.y, w: rect.width, h: rect.height };
  };
  const host = document.querySelector("m-app-bar, m-top-app-bar")!;
  const surface = host.shadowRoot?.querySelector(".mtrl-top-app-bar") ?? host;
  const leading = host.querySelector("[slot=leading]");
  const text = document.createRange();
  const node = [...host.childNodes].find((child) => child.nodeType === Node.TEXT_NODE && child.nodeValue!.trim());
  text.selectNodeContents(node ?? host);
  const words = text.getBoundingClientRect();
  // Before the upgrade the headline is generated content, which has no box to
  // read: it starts at the host's padding.
  const headline = () => {
    const upgraded = host.shadowRoot?.querySelector(".mtrl-top-app-bar__headline");
    if (upgraded) {
      text.selectNodeContents(upgraded);
      const [words, line] = [text.getBoundingClientRect(), upgraded.getBoundingClientRect()];
      return { x: words.x, y: line.y, w: words.width, h: line.height };
    }
    const [style, line, bar] = [getComputedStyle(host), getComputedStyle(host, "::after"), host.getBoundingClientRect()];
    const w = parseFloat(line.width), h = parseFloat(line.height), start = parseFloat(style.paddingInlineStart);
    return { x: style.direction === "rtl" ? bar.right - start - w : bar.left + start, y: bar.top + parseFloat(style.paddingBlockStart), w, h };
  };
  return {
    host: box(host),
    surface: box(surface),
    following: box(document.querySelector("#following")!),
    title: host.querySelector("#title") ? box(host.querySelector("#title")!) : undefined,
    plain: { x: words.x, y: words.y, w: words.width, h: words.height },
    headline: host.hasAttribute("headline") ? headline() : undefined,
    leading: leading ? box(leading) : undefined,
    trailing: [...host.querySelectorAll("[slot='trailing']")].map(box),
  };
});

const measureBottom = (page: Page) => page.evaluate(() => {
  const button = document.querySelector("m-bottom-app-bar m-icon-button")!;
  const rect = button.getBoundingClientRect();
  return { x: rect.x, y: rect.y, w: rect.width, h: rect.height };
});

// Generated headlines have no DOM Range. Isolate the ink without changing
// layout and read the painted pixels for all three ways of supplying a title.
const paintedTitle = async (page: Page, phase: "before" | "after") => {
  const details = await page.evaluate(async () => {
    const host = document.querySelector("m-app-bar, m-top-app-bar")!;
    const surface = host.shadowRoot?.querySelector(".mtrl-top-app-bar") ?? host;
    if (host.shadowRoot) {
      const style = document.createElement("style");
      style.textContent = `
        *, *::before, *::after { transition:none!important; animation:none!important }
        .mtrl-top-app-bar { background:white!important }
        .mtrl-top-app-bar__headline { color:red!important }
        .mtrl-top-app-bar__subtitle, [slot] { color:transparent!important; visibility:hidden!important }
      `;
      host.shadowRoot.append(style);
    }
    await document.fonts.ready;
    const title = host.shadowRoot?.querySelector(".mtrl-top-app-bar__headline") ?? host.querySelector("#title") ?? host;
    const read = (element: Element, pseudo?: string) => {
      const style = getComputedStyle(element, pseudo);
      // Pseudo-elements have no DOM rect. Report computed dimensions and offsets.
      const box = pseudo
        ? { width: style.width, height: style.height, top: style.top, left: style.left,
            right: style.right, bottom: style.bottom }
        : element.getBoundingClientRect().toJSON();
      return { color: style.color, display: style.display, content: style.content, box,
        width: parseFloat(style.width), height: parseFloat(style.height) };
    };
    return {
      height: surface.getBoundingClientRect().height,
      scrollWidth: document.documentElement.scrollWidth,
      clientWidth: document.documentElement.clientWidth,
      actions: [...host.querySelectorAll("m-icon-button")].map(button => {
        const { x, y, width, height } = button.getBoundingClientRect();
        return { x, y, width, height };
      }),
      title: read(title), before: read(host, "::before"), after: read(host, "::after"),
    };
  });
  const png = await page.screenshot({ animations: "disabled", clip: { x: 0, y: 0, width: page.viewportSize()!.width, height: 240 } });
  const ink = await page.evaluate(async data => {
    const image = new Image();
    image.src = "data:image/png;base64," + data;
    await image.decode();
    const canvas = document.createElement("canvas");
    const { width, height } = image;
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d")!;
    ctx.drawImage(image, 0, 0);
    const pixels = ctx.getImageData(0, 0, width, height).data;
    let left = width, top = height, right = -1, bottom = -1;
    for (let i = 0; i < pixels.length; i += 4) {
      if (pixels[i]! - pixels[i + 1]! < 64 || pixels[i]! - pixels[i + 2]! < 64) continue;
      const x = i / 4 % width, y = Math.floor(i / 4 / width);
      left = Math.min(left, x);
      top = Math.min(top, y);
      right = Math.max(right, x);
      bottom = Math.max(bottom, y);
    }
    return { left, top, right, bottom };
  }, png.toString("base64"));
  const box = { ...ink, height: details.height };
  const error = ink.right < ink.left || ink.bottom < ink.top ? `${phase}: missing painted title`
    : !Object.values(box).every(Number.isFinite) ? `${phase}: non-finite geometry` : undefined;
  return { box, png, details, error };
};

// A 72 × 32 landscape, with no network request or inline SVG line box.
const landscape = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAEgAAAAgCAIAAAA+KKknAAAAv0lEQVR42u3Wyw3CMBCE4SmGUrjRBKIaTpypKmeaoAaIZCmynMSxo501MSP9DXyHfeD5encZBBNMsD+FfYZLXCewRLXDhqOoam2CrXS63jqEjapQV7BJZW5rCUtUPjb6VlxUsW30O5ZRMebN6fPYVP2ODeaqWtv5cW8Jq1KV20ZVqA1sh6rENqkYNvBUeVuiMreBqlqzLapsbWCr5raMytAGB1Vs21RZ2eCjChWqTGxwUznbQGU0TDDBBBNMsLgvOiSKI+BQw/kAAAAASUVORK5CYII=";

const expandedBars = [
  ["medium-flexible", "standard"], ["large-flexible", "standard"],
  ["medium-flexible", "wide"], ["large-flexible", "wide"], ["medium", "wide"], ["large", "wide"],
] as const;
const expandedTitles = ["plain", "single", "headline", "two-line"] as const;
const expandedActions = ["none", "leading", "trailing", "three", "two"] as const;

test("expanded app bars keep their painted title and height through upgrade", async ({ page, browserName }, testInfo) => {
  const errors: string[] = [];
  const failed = { title: 0, buttons: 0, image: 0, longSlot: 0, longHeadline: 0, longPlain: 0 };
  let count = 0;
  let omittedEnds = 0;
  // Cross every layout, title and action. Rotate the other axes through
  // each group so each pair occurs without taking the full product.
  for (const [i, [type, inset]] of expandedBars.entries()) {
    const flexible = type.endsWith("-flexible");
    const titles = flexible ? [...expandedTitles, "headline", "plain", "long-slot", "long-headline"] as const
      : [...expandedTitles, "long-slot", "long-headline", "long-plain"] as const;
    for (const [j, title] of titles.entries()) {
      const bare = title === "long-plain";
      const long = bare || title === "long-slot" || title === "long-headline";
      const image = !long && j >= expandedTitles.length;
      const kind = image ? "image" : bare ? "longPlain" : title === "long-slot" ? "longSlot" : title === "long-headline" ? "longHeadline" : "title";
      for (const [k, action] of expandedActions.entries()) {
        // Two image cases per flexible layout, each in both directions.
        if (image && k > 1) continue;
        // Long titles cross both widths and directions, with and without actions.
        if (long && k > 3) continue;
        const tag = (j + k) % 2 ? "m-top-app-bar" : "m-app-bar";
        const dir = (image || long ? k : j + Math.floor(k / 2)) % 2 ? "rtl" : "ltr";
        const subtitle = long ? false : image ? title === "plain" : (Math.floor(j / 2) + k) % 2 !== 0;
        const width = long ? (k < 2 ? 360 : 880) : [599, 600, 880][(i + j + k) % 3]!;
        const center = !long && flexible && (image ? k === 1 : (i + Math.floor(j / 2) + Math.floor(k / 2)) % 2 !== 0);
        const row = [tag, type, inset, width, dir, title, action, subtitle, center, image].join("/");
        const html = markup(tag, type, title, action === "leading", action === "three" ? 3 : action === "two" ? 2 : Number(action === "trailing"))
          .replace(">", image ? `><img slot="image" width="72" height="32" alt="" src="${landscape}">` : ">")
          .replace(' subtitle="Latest"', "")
          .replace(` type="${type}"`, ` type="${type}" inset-layout="${inset}" no-scroll${subtitle ? ' subtitle="Latest"' : ""}${center ? ' headline-align="center"' : ""}`);
        await page.setViewportSize({ width, height: 800 });
        await page.goto(`${server.url.href}?expanded=${encodeURIComponent(html)}&direction=${dir}`);
        try {
          if (image) await page.locator('img[slot="image"]').evaluate(img => (img as HTMLImageElement).decode());
          const before = await paintedTitle(page, "before");
          await page.addScriptTag({ url: "/elements.js", type: "module" });
          await page.waitForFunction(() => document.querySelector("m-app-bar, m-top-app-bar")?.shadowRoot?.querySelector(".mtrl-top-app-bar__headline"));
          const after = await paintedTitle(page, "after");
          // Bare text has no selector for an ellipsis before upgrade. Only
          // compare page width and action positions for that case.
          const failures = bare ? [] : [before.error, after.error].filter(Boolean);
          if (!bare && !failures.length) {
            // Chromium can place the second-line ellipsis differently when the
            // clamp moves from the slotted title to its upgraded wrapper.
            const omitEnd = browserName === "chromium" && flexible && title === "long-slot";
            for (const axis of ["left", "top", "right", "bottom", "height"] as const) {
              if (omitEnd && axis === (dir === "rtl" ? "left" : "right")) {
                omittedEnds++;
                continue;
              }
              const a = before.box[axis], b = after.box[axis];
              if (Math.abs(a - b) > LIMIT) failures.push(`${axis} ${a} → ${b}`);
            }
          }
          if (long && !bare) {
            const prior = title === "long-headline" ? before.details.after : before.details.title;
            for (const axis of ["width", "height"] as const) {
              const a = prior[axis], b = after.details.title[axis];
              if (!Number.isFinite(a) || !Number.isFinite(b) || Math.abs(a - b) > LIMIT) {
                failures.push(`title ${axis} ${a} → ${b}`);
              }
            }
          }
          if (long) {
            for (const [phase, { details }] of [["before", before], ["after", after]] as const) {
              if (details.scrollWidth > details.clientWidth) {
                failures.push(`${phase} page width ${details.scrollWidth} > ${details.clientWidth}`);
              }
            }
          }
          if (failures.length && !image) failed[kind]++;
          const titleErrors = failures.length;
          assert.equal(before.details.actions.length, after.details.actions.length, row);
          before.details.actions.forEach((prior, index) => {
            const now = after.details.actions[index]!;
            for (const axis of ["x", "y", "width", "height"] as const) {
              if (Math.abs(prior[axis] - now[axis]) > LIMIT) {
                failures.push(`action ${index + 1} ${axis} ${prior[axis]} → ${now[axis]}`);
              }
            }
          });
          if (failures.length > titleErrors) failed.buttons++;
          if (image && failures.length) failed.image++;
          if (failures.length && !errors.length) {
            for (const [phase, result] of [["before", before], ["after", after]] as const) {
              console.log(browserName, row, phase, JSON.stringify({ ...result.details, ink: result.box }));
              await testInfo.attach(`${browserName}-${phase}.png`, { body: result.png, contentType: "image/png" });
            }
          }
          errors.push(...failures.map(failure => `${row}: ${failure}`));
        } catch (error) {
          failed[kind]++;
          errors.push(`${row}: ${String(error)}`);
        }
        count++;
      }
    }
  }
  console.log(`${browserName}: omitted the ink end edge in ${omittedEnds} of ${count} rows.`);
  const counts = `Failed rows: title ${failed.title}, buttons ${failed.buttons}, image ${failed.image}, long slot ${failed.longSlot}, long headline ${failed.longHeadline}, long plain ${failed.longPlain}`;
  assert.equal(errors.length, 0, [counts, ...errors.slice(0, 20)].join("\n"));
  console.log(`${browserName}: ${count} expanded app bars held their painted title and height.`);
});

const releasePath = process.env.APP_BAR_BASELINE;
const recordPath = process.env.APP_BAR_RECORD;
const round = (value: number) => value.toFixed(2);
const coordinates = ["x", "y", "w", "h"] as const;

let elementsJs: string;
let server: ReturnType<typeof Bun.serve>;
let release: Record<string, Box> | undefined;

let failures: string[] = [];
let readings: Record<string, Box> = {};
let comparisons = 0;

const compare = (engine: string, direction: string, bar: string, action: string, before: Box, after: Box) => {
  const key = `${engine} ${direction} ${bar} ${action}`;
  const delta = { x: after.x - before.x, y: after.y - before.y, w: after.w - before.w, h: after.h - before.h };
  readings[key] = delta;
  comparisons++;
  const stable = coordinates.every(axis => Math.abs(delta[axis]) <= LIMIT);
  const reference = release?.[key];
  if (release) assert(reference, `Missing release reading for ${key}`);
  const noWorse = !reference || coordinates.every(axis => Math.abs(delta[axis]) <= Math.abs(reference[axis]) + LIMIT);
  if (!stable || !noWorse) {
    failures.push(`${key}: before ${round(before.x)},${round(before.y)} ${round(before.w)}x${round(before.h)} after ${round(after.x)},${round(after.y)} ${round(after.w)}x${round(after.h)}${noWorse ? "" : " (worse than the release)"}`);
  }
};

const checkActions = async (page: Page, engine: string) => {
  // `xs` is how many of the trailing actions have that size.
  const cases: { title: Title; leading: boolean; trailing: number; xs?: number; plain?: Plain; only?: string }[] = [
    { title: "text", leading: true, trailing: 2 },
    ...[false, true].flatMap(leading => [0, 1].flatMap(trailing => (["plain", "headline"] as const).map(title => ({ title, leading, trailing })))),
    { title: "headline", leading: false, trailing: 1, xs: 1 },
    { title: "headline", leading: false, trailing: 2, xs: 1 },
    { title: "headline", leading: false, trailing: 1, xs: 1, plain: "text" },
    { title: "headline", leading: false, trailing: 0, plain: "text" },
    { title: "headline", leading: false, trailing: 1, xs: 1, plain: "svg" },
    { title: "headline", leading: false, trailing: 0, plain: "svg" },
    { title: "headline", leading: false, trailing: 1, xs: 1, plain: "library" },
    { title: "subtitle", leading: false, trailing: 0, only: "medium" },
    { title: "subtitle", leading: false, trailing: 0, only: "large" },
    { title: "subtitle", leading: false, trailing: 1, only: "medium" },
    { title: "subtitle", leading: false, trailing: 1, xs: 1, only: "medium" },
    { title: "subtitle", leading: false, trailing: 0, plain: "text", only: "medium" },
    { title: "subtitle", leading: true, trailing: 0, only: "large" },
    { title: "subtitle", leading: false, trailing: 1, only: "large" },
    { title: "subtitle", leading: false, trailing: 0, plain: "hidden", only: "medium" },
    { title: "two-line", leading: false, trailing: 1, only: "medium" },
    { title: "two-line", leading: false, trailing: 1, xs: 1, only: "medium" },
    { title: "two-line", leading: false, trailing: 0, only: "medium" },
    { title: "two-line", leading: false, trailing: 0, plain: "hidden", only: "medium" },
    { title: "two-line", leading: false, trailing: 1, only: "large" },
    { title: "two-line", leading: false, trailing: 0, only: "large" },
    { title: "headline", leading: false, trailing: 0, plain: "library", only: "medium" },
    { title: "headline", leading: false, trailing: 0, plain: "hidden", only: "medium" },
    { title: "headline", leading: false, trailing: 1, xs: 1, plain: "hidden", only: "medium" },
    { title: "headline", leading: false, trailing: 0, plain: "link", only: "medium" },
    { title: "headline", leading: false, trailing: 0, plain: "count", only: "medium" },
    ...(["single", "wrapped"] as const).flatMap(title =>
      [false, true].flatMap(leading => [1, 2, 3].map(trailing => ({ title, leading, trailing })))),
  ];
  for (const [barIndex, bar] of bars.entries()) {
    for (const [dirIndex, direction] of directions.entries()) {
      for (const { title, leading, trailing, xs = 0, plain = "", only } of cases) {
        if (only && bar.type !== only) continue;
        if (title === "headline" && bar.type !== "medium" && bar.type !== "large") continue;
        await page.setViewportSize({ width: title === "wrapped" ? 280 : 400, height: 800 });
        const url = `${server.url.href}?bar=${barIndex}&dir=${dirIndex}&title=${title}&leading=${Number(leading)}&trailing=${trailing}&xs=${xs}&plain=${plain}`;
        const iconStyles = plain === "library" && trailing === 0;
        await page.goto(iconStyles ? `${url}&iconStyles` : url, { waitUntil: "load" });
        const before = await measure(page);
        await page.addScriptTag({ url: "/elements.js", type: "module" });
        await page.waitForFunction(() => (window as unknown as { ready?: boolean }).ready === true);
        await page.evaluate(() => new Promise<void>((resolve) => {
          requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
        }));
        const row = `${bar.name} ${title}, ${leading ? "with" : "no"} leading, ${trailing} trailing${xs ? `, ${xs} of them xs` : ""}${plain ? `, beside: ${plain}` : ""}`;
        const after = await measure(page);
        if (title === "two-line") {
          // The second line can grow the upgraded bar. Only the title's start must hold.
          assert(before.title && after.title, `${row} title`);
          compare(engine, direction.name, row, "title start", { ...after.title, y: before.title.y }, after.title);
          continue;
        }
        if (leading) {
          assert(before.leading && after.leading, `${row} leading action`);
          compare(engine, direction.name, row, "leading", before.leading, after.leading);
        }
        compare(engine, direction.name, row, "surface", before.surface, after.surface);
        compare(engine, direction.name, row, "following content", before.following, after.following);
        if (title === "plain") compare(engine, direction.name, row, "plain text", before.plain, after.plain);
        else if (title === "headline") {
          assert(before.headline && after.headline, `${row} headline`);
          compare(engine, direction.name, row, "headline", before.headline, after.headline);
        } else if (title !== "text") {
          assert(before.title && after.title, `${row} title`);
          compare(engine, direction.name, row, "title", before.title, after.title);
        }
        assert.equal(before.trailing.length, after.trailing.length, `${row} trailing count`);
        before.trailing.forEach((prior, index) => {
          const now = after.trailing[index]!;
          // The places along the bar are those of 48px actions, so beside a
          // plain button only the xs action's height in the bar is compared.
          if (!plain) compare(engine, direction.name, row, `trailing ${index + 1}`, prior, now);
          else if (index < xs) compare(engine, direction.name, row, `trailing ${index + 1}`, { ...prior, x: now.x }, now);
        });
      }
    }
  }
  await page.setViewportSize({ width: 800, height: 800 });
  for (const [index, bottom] of bottoms.entries()) {
    await page.goto(`http://127.0.0.1:${server.port}/?bottom=${index}`, { waitUntil: "load" });
    const before = await measureBottom(page);
    await page.addScriptTag({ url: "/elements.js", type: "module" });
    await page.waitForFunction(() => (window as unknown as { ready?: boolean }).ready === true);
    await page.evaluate(() => new Promise<void>((resolve) => {
      requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
    }));
    compare(engine, bottom.name, "bottom-app-bar", "action", before, await measureBottom(page));
  }
};

const checkGrid = async (page: Page, engine: string) => {
  await page.setViewportSize({ width: 400, height: 800 });
  for (const grid of ["in-flow", "in-flow boxed host", "overlay", "overlay auto-placement"]) {
    const inFlow = grid.startsWith("in-flow");
    const placement = grid === "overlay auto-placement" ? "&auto=1" : "";
    const boxed = grid === "in-flow boxed host" ? "&boxed=1" : "";
    for (const type of ["", "center", "medium", "large"]) {
      for (const [dirIndex, direction] of directions.entries()) {
        const url = `${server.url.href}?grid=1&inflow=${Number(inFlow)}&type=${type}&dir=${dirIndex}${placement}${boxed}`;
        await page.goto(url, { waitUntil: "load" });
        const before = await measure(page);
        await page.addScriptTag({ url: "/elements.js", type: "module" });
        await page.waitForFunction(() => (window as unknown as { ready?: boolean }).ready === true);
        await page.evaluate(() => new Promise<void>((resolve) => {
          requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
        }));
        const after = await measure(page);
        const row = `grid ${grid} m-app-bar ${type || "default"}`;
        if (boxed) compare(engine, direction.name, row, "host", before.host, after.host);
        compare(engine, direction.name, row, "surface", before.surface, after.surface);
        compare(engine, direction.name, row, "following content", before.following, after.following);
        assert(before.leading && after.leading && before.title && after.title && before.trailing[0] && after.trailing[0], `${row} children`);
        compare(engine, direction.name, row, "leading", before.leading, after.leading);
        compare(engine, direction.name, row, "title", before.title, after.title);
        compare(engine, direction.name, row, "trailing 1", before.trailing[0], after.trailing[0]);
      }
    }
  }
};

test.use({
  contextOptions: {
    viewport: { width: 400, height: 800 },
    deviceScaleFactor: 1,
    reducedMotion: "reduce",
  },
});

test.beforeAll(async () => {
  const elements = await Bun.build({
    entrypoints: ["scripts/fixtures/preupgrade.ts"],
    target: "browser",
    define: { "process.env.NODE_ENV": '"production"' },
  });
  assert(elements.success, String(elements.logs));
  elementsJs = await elements.outputs[0].text();

  release = releasePath ? await Bun.file(releasePath).json() as Record<string, Box> : undefined;

  server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch(request) {
      const url = new URL(request.url);
      if (url.pathname === "/base.css") return new Response(Bun.file("dist/styles/base.css"));
      if (url.pathname === "/icon-button.css") return new Response(Bun.file("dist/styles/icon-button.css"));
      if (url.pathname === "/preupgrade.css") return new Response(Bun.file("dist/elements/preupgrade.css"));
      if (url.pathname === "/elements.js") return new Response(elementsJs, { headers: { "Content-Type": "text/javascript" } });
      if (url.searchParams.has("expanded")) {
        const css = `body { width:auto; background:white }
          *, *::before, *::after { transition:none!important; animation:none!important }
          :is(m-app-bar, m-top-app-bar) { background:white!important }
          :is(m-app-bar, m-top-app-bar):not(:defined), #title,
          :is(m-app-bar, m-top-app-bar):not(:defined)::after { color:red!important }
          [slot], #following, :is(m-app-bar, m-top-app-bar)::before {
            color:transparent!important; visibility:hidden!important
          }`;
        return new Response(pageHtml(url.searchParams.get("expanded")!, url.searchParams.get("direction")!, css, 100), {
          headers: { "Content-Type": "text/html" },
        });
      }
      if (url.searchParams.get("bottom") !== null) {
        const bottom = bottoms[Number(url.searchParams.get("bottom"))];
        return new Response(pageHtml(bottomMarkup, bottom.dir, bottom.css, 800), { headers: { "Content-Type": "text/html" } });
      }
      if (url.searchParams.get("grid") !== null) {
        const type = url.searchParams.get("type") ?? "";
        const direction = directions[Number(url.searchParams.get("dir"))];
        const inFlow = url.searchParams.get("inflow") === "1";
        const gridRule = inFlow
          ? "m-app-bar::part(top-app-bar), m-app-bar:not(:defined) { position: static; }"
          : "";
        const hostRule = url.searchParams.has("boxed") ? "m-app-bar { display: block; }" : "";
        const followingPlacement = url.searchParams.has("auto") ? "" : ' style="grid-row:2"';
        const body = `<div id="grid" style="position:relative;display:grid;grid-template-rows:auto 1fr;width:400px;height:300px;margin-top:24px">${markup("m-app-bar", type, "single", true, 1)}<div id="following"${followingPlacement}>Next row</div></div>`;
        return new Response(pageHtml(body, direction.dir, `${direction.css} ${gridRule} ${hostRule}`, 400), { headers: { "Content-Type": "text/html" } });
      }
      const bar = bars[Number(url.searchParams.get("bar"))];
      const direction = directions[Number(url.searchParams.get("dir"))];
      const title = url.searchParams.get("title") as Title;
      const leading = url.searchParams.get("leading") === "1";
      const trailing = Number(url.searchParams.get("trailing"));
      const body = markup(bar.tag, bar.type, title, leading, trailing, Number(url.searchParams.get("xs")), url.searchParams.get("plain") as Plain);
      return new Response(pageHtml(body, direction.dir, direction.css, title === "wrapped" ? 280 : 400, url.searchParams.has("iconStyles")), {
        headers: { "Content-Type": "text/html" },
      });
    },
  });
});

test.afterAll(() => {
  server?.stop(true);
});

test("app bar actions", async ({ page, browserName }) => {
  failures = [];
  readings = {};
  comparisons = 0;

  if (!gridOnly && browserName !== "firefox") await checkActions(page, browserName);
  await checkGrid(page, browserName);

  if (recordPath) {
    await Bun.write(recordPath, JSON.stringify(readings));
    console.log(`Recorded ${comparisons} app bar box comparisons`);
  } else if (failures.length) {
    for (const failure of failures.slice(0, 24)) console.error(failure);
    throw new Error(`${failures.length} of ${comparisons} app bar boxes moved`);
  }
  if (!recordPath) console.log(`App bar actions and titles hold across ${comparisons} box comparisons.`);
});
