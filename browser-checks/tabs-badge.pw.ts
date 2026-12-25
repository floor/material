import assert from "node:assert/strict";
import type { Page } from "@playwright/test";
import { settle } from "../scripts/browser-settle";
import { engines, expect, test } from "./fixtures";

engines("chromium", "firefox", "webkit");
test.use({ contextOptions: { reducedMotion: "reduce" } });

let server: ReturnType<typeof Bun.serve>;

test.beforeAll(async () => {
  const bundle = await Bun.build({
    entrypoints: ["src/components/tabs/index.ts", "scripts/fixtures/tabs-element.ts"],
    target: "browser",
    naming: "[name].js",
  });
  assert(bundle.success, String(bundle.logs));
  const modules = new Map(bundle.outputs.map(file => [file.path.split("/").pop(), file]));
  server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch(request) {
      const path = new URL(request.url).pathname;
      const module = modules.get(path.slice(1));
      if (module) return new Response(module, { headers: { "Content-Type": "text/javascript" } });
      if (path === "/styles.css") return new Response(Bun.file("dist/styles.css"));
      return new Response(`<!doctype html><meta charset="utf-8">
<link rel="stylesheet" href="/styles.css"><style>body{margin:24px} main{width:360px}</style>
<main></main><script type="module">
import createTabs from "/index.js";
import "/tabs-element.js";
const root = document.querySelector("main");
const icon = '<svg viewBox="0 0 24 24"><path d="M3 3h18v18H3z"/></svg>';
let previous;
let target;
const node = (tag, attrs, text) => {
  const element = document.createElement(tag);
  for (const [name, value] of Object.entries(attrs)) if (value !== undefined) element.setAttribute(name, value);
  element.textContent = text ?? "";
  return element;
};
window.mount = ({ route, variant, scrollable, dir, badge, dot, width = 360,
  label = "Songs", selected = true, layout = "text" }) => {
  previous?.destroy();
  previous = undefined;
  root.replaceChildren();
  root.style.direction = dir;
  root.style.width = width + "px";
  if (route === "factory") {
    previous = createTabs({ variant, scrollable, tabs: [
      { text: layout === "icon" ? "" : label, value: "songs",
        ariaLabel: layout === "icon" ? label : undefined, icon: layout === "text" ? undefined : icon,
        badge, badgeConfig: dot ? { variant: "small" } : undefined,
        state: selected ? "active" : undefined },
      { text: "Albums", value: "albums", state: selected ? undefined : "active" },
    ] });
    root.append(previous.element);
    target = previous.getTabs()[0];
  } else {
    const row = node("m-tabs", { variant, scrollable, value: selected ? "songs" : "albums" });
    target = node("m-tab", { value: "songs", badge, icon: layout === "text" ? undefined : icon }, label);
    row.append(target, node("m-tab", { value: "albums" }, "Albums"));
    root.append(row);
  }
  window.changeBadge = (value) => {
    if (route === "factory") {
      if (value === null) target.hideBadge();
      else target.setBadge(value);
    } else if (value === null) target.removeAttribute("badge");
    else target.setAttribute("badge", value);
  };
};
</script>`, { headers: { "Content-Type": "text/html" } });
    },
  });
});

test.afterAll(() => server?.stop(true));

type Mount = {
  route: "factory" | "element";
  variant: "primary" | "secondary";
  scrollable: boolean;
  dir: "ltr" | "rtl";
  badge?: string;
  dot?: boolean;
  width?: number;
  label?: string;
  selected?: boolean;
  layout?: "text" | "icon" | "stacked";
};

async function mount(page: Page, options: Mount) {
  await page.evaluate(options => (window as unknown as { mount(options: Mount): void }).mount(options), options);
  await settle(page);
}

async function measure(page: Page) {
  return page.evaluate(() => {
    const root = document.querySelector("m-tabs")?.shadowRoot ?? document;
    const tab = root.querySelector(".mtrl-tab")!;
    const label = tab.querySelector(".mtrl-button__text")!;
    const badge = tab.querySelector(".mtrl-badge");
    const box = (el: Element) => {
      const { left, right, top, bottom, width, height } = el.getBoundingClientRect();
      return { left, right, top, bottom, width, height };
    };
    return {
      tab: box(tab), label: box(label),
      badge: badge && getComputedStyle(badge).display !== "none" ? box(badge) : null,
      indicator: box(root.querySelector(".mtrl-tabs__indicator")!),
      name: tab.getAttribute("aria-label"),
    };
  });
}

function near(actual: number, expected: number, message: string) {
  expect.soft(Math.abs(actual - expected), message + ` (actual ${actual.toFixed(2)}, expected ${expected.toFixed(2)})`).toBeLessThan(0.75);
}

async function inlineBadge(page: Page, variant: Mount["variant"], dir: Mount["dir"], key: string, dot = false) {
  const { tab, label, badge, indicator } = await measure(page);
  assert(badge, key);
  const left = Math.min(label.left, badge.left);
  const right = Math.max(label.right, badge.right);
  near((left + right) / 2 - (tab.left + tab.right) / 2, 0, key + " group centre");
  near(dir === "rtl" ? label.left - badge.right : badge.left - label.right, 4, key + " badge gap");
  expect.soft(badge.left - tab.left, key + " badge clearance at left edge").toBeGreaterThanOrEqual(-0.5);
  expect.soft(tab.right - badge.right, key + " badge clearance at right edge").toBeGreaterThanOrEqual(-0.5);
  near((badge.top + badge.bottom) / 2, (label.top + label.bottom) / 2, key + " line-box centre");
  near(badge.height, dot ? 6 : 16, key + " badge height");
  expect.soft(badge.width, key + " badge width").toBeGreaterThanOrEqual(dot ? 5.5 : 15.5);
  const width = variant === "primary" ? Math.max(24, right - left - 4) : tab.width;
  const centre = variant === "primary" ? (left + right) / 2 : (tab.left + tab.right) / 2;
  near(indicator.left, centre - width / 2, key + " indicator start");
  near(indicator.right, centre + width / 2, key + " indicator end");
  return badge.width;
}

for (const route of ["factory", "element"] as const) {
  for (const variant of ["primary", "secondary"] as const) {
    test(`${route} ${variant} inline badges`, async ({ page }) => {
      await page.goto(`http://127.0.0.1:${server.port}`);
      for (const scrollable of [true, false]) {
        for (const dir of ["ltr", "rtl"] as const) {
          const options = { route, variant, scrollable, dir };
          const key = `${route} ${variant} ${scrollable ? "scrollable" : "fixed"} ${dir}`;
          const widths = [];
          if (route === "factory") {
            await mount(page, { ...options, badge: "", dot: true });
            await inlineBadge(page, variant, dir, key + " dot", true);
          }
          for (const badge of ["3", "32", "999+"]) {
            await mount(page, { ...options, badge });
            widths.push(await inlineBadge(page, variant, dir, key + " " + badge));
            await expect(page.getByRole("tab", { name: `Songs, ${badge}`, exact: true })).toHaveCount(1);
          }
          expect.soft(widths[1]).toBeGreaterThan(widths[0]);
          expect.soft(widths[2]).toBeGreaterThan(widths[1]);
        }
      }
    });
  }

  test(`${route} active indicator tracks badge updates in a narrow fixed row`, async ({ page }) => {
    await page.goto(`http://127.0.0.1:${server.port}`);
    const options = { route, variant: "primary", scrollable: false, dir: "rtl",
      label: "Long songs and playlists", width: 184 } as const;
    await mount(page, options);
    const baseline = await measure(page);
    for (const badge of ["3", "999+", null, "32", ""] as const) {
      await page.evaluate(badge => (window as unknown as { changeBadge(value: string | null): void }).changeBadge(badge), badge);
      await settle(page);
      if (badge) await inlineBadge(page, "primary", "rtl", "updated " + badge);
      else {
        const measured = await measure(page);
        expect.soft(measured.badge).toBeNull();
        near(measured.label.left, baseline.label.left, "plain label start");
        near(measured.label.right, baseline.label.right, "plain label end");
        near(measured.indicator.left, baseline.indicator.left, "plain indicator start");
        near(measured.indicator.right, baseline.indicator.right, "plain indicator end");
      }
    }
  });
}

test("reference views", async ({ page, browserName }, info) => {
  test.skip(!process.env.TAB_BADGE_SCREENSHOTS || browserName !== "chromium");
  await page.goto(`http://127.0.0.1:${server.port}`);
  const common = { route: "factory", variant: "primary", dir: "ltr" } as const;
  for (const [name, options] of [
    ["songs-4", { scrollable: true, badge: "4" }],
    ["photos-12", { scrollable: false, label: "Photos", badge: "12", selected: false }],
  ] as const) {
    await mount(page, { ...common, ...options });
    await page.locator("main").screenshot({ path: info.outputPath(name + ".png") });
  }
});
