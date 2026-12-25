/** Browser check for the menu's M3 geometry defaults (#1778). Run after build. */
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { engines, test, type Page } from "./fixtures";

type Geometry = {
  paintedGap: number;
  groupPadding: number | null;
  itemHeight: number;
  gapHitItem: string | null;
  targetHeight: number | null;
  rootRadius: string;
};

let server: ReturnType<typeof Bun.serve> | undefined;
let base = "";

engines("chromium", "webkit");

test.beforeAll(async () => {
  const bundle = await Bun.build({
    entrypoints: [resolve("src/components/menu/index.ts")],
    target: "browser",
    minify: true,
    define: { "process.env.NODE_ENV": '"production"' },
  });
  assert(bundle.success, String(bundle.logs));
  const menuJs = await bundle.outputs[0].text();

  server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch(request) {
      const path = new URL(request.url).pathname;
      if (path === "/menu.js") return new Response(menuJs, { headers: { "Content-Type": "text/javascript" } });
      if (path === "/styles.css") return new Response(Bun.file("dist/styles.css"));
      if (path === "/geometry") {
        return new Response(
          `<!doctype html><html data-theme="baseline"><head><link rel="stylesheet" href="/styles.css"></head>
        <body>
          <button id="opener" type="button">Actions</button>
          <script type="module">
            import createMenu from "/menu.js";
            window.__menu = createMenu({
              opener: document.getElementById("opener"),
              variant: "vertical",
              color: "standard",
              items: [
                { id: "a", text: "First" },
                { id: "b", text: "Second" },
                { type: "gap" },
                { id: "c", text: "Third" },
                { id: "d", text: "Fourth", hasSubmenu: true, submenu: [{ id: "child", text: "Child" }] },
              ],
              openSubmenuOnHover: true,
            });
            window.__menu.open();
          </script>
        </body></html>`,
          { headers: { "Content-Type": "text/html" } },
        );
      }
      return new Response("Not found", { status: 404 });
    },
  });

  base = `http://127.0.0.1:${server.port}`;
});

test.afterAll(() => {
  server?.stop();
});

const read = (page: Page) =>
  page.evaluate<Geometry>(`(() => {
  const menu = document.querySelector(".mtrl-menu");
  const items = [...menu.querySelectorAll(".mtrl-menu__item")];
  const rect = (el) => el.getBoundingClientRect();
  // Neighbouring items inside one group: the third and the fourth sit
  // together after the gap separator
  const b = rect(items[2]);
  const c = rect(items[3]);
  const group = items[2].closest(".mtrl-menu__group");
  const groupList = group ? group.querySelector("ul") : null;
  const groupRect = group ? rect(group) : null;
  const listRect = groupList ? rect(groupList) : null;
  // The point in the painted gap between the two neighbours
  const gapPoint = { x: b.left + b.width / 2, y: b.bottom + (c.top - b.bottom) / 2 };
  const hit = document.elementFromPoint(gapPoint.x, gapPoint.y);
  const target = items[2].querySelector(".mtrl-menu__item-target");
  const targetBox = target && getComputedStyle(target).display !== "none" ? rect(target) : null;
  return {
    paintedGap: c.top - b.bottom,
    groupPadding: groupRect && listRect ? listRect.top - groupRect.top : null,
    itemHeight: b.height,
    gapHitItem: hit ? hit.closest(".mtrl-menu__item")?.getAttribute("data-id") : null,
    targetHeight: targetBox ? targetBox.height : null,
    rootRadius: getComputedStyle(menu).borderTopLeftRadius,
  };
})()`);

async function verify(page: Page, engine: string): Promise<void> {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(`${base}/geometry`, { waitUntil: "load" });
  // The menu scales in on a spring and the settle is not reachable from the
  // menu's own subtree alone: poll until two readings agree, as the avatar
  // check does, and read only the settled geometry
  await page.waitForFunction(
    () => {
      const item = document.querySelectorAll(".mtrl-menu__item")[1] as HTMLElement | undefined;
      if (!item) return false;
      const height = item.getBoundingClientRect().height;
      const settled = (window as unknown as { __lastItemHeight?: number }).__lastItemHeight;
      (window as unknown as { __lastItemHeight?: number }).__lastItemHeight = height;
      return settled !== undefined && Math.abs(settled - height) < 0.05 && height > 40;
    },
    undefined,
    { timeout: 5000, polling: 100 },
  );
  await page.waitForTimeout(100);

  // The M3 defaults this change ships: the group's own padding reads 2dp
  // (md.comp.menus.group.padding, measured at the list the group wraps) and
  // the item stays the 44dp row the token mandates. The painted gap between
  // items is reported, not asserted: its token (md.comp.menus.gap = 2dp)
  // sits against the 44dp item-height token and the 48x48dp touch-target
  // guideline -- 44 + 2 is a 46dp pitch, so adjacent centred 48dp targets
  // overlap by 2dp -- and the resolution is an owner decision (#1778).
  const geo = await read(page);
  console.log(
    `${engine}: painted gap ${geo.paintedGap}px, item ${geo.itemHeight}px, target ${geo.targetHeight}px, gap pointer -> ${geo.gapHitItem}`,
  );
  assert.ok(geo.groupPadding !== null, `${engine}: the group and its list exist`);
  assert.ok(
    Math.abs(geo.groupPadding - 2) < 0.6,
    `${engine}: the group padding is 2px at the list (got ${geo.groupPadding})`,
  );
  assert.ok(
    Math.abs(geo.itemHeight - 44) < 0.6,
    `${engine}: the painted item stays 44px (got ${geo.itemHeight})`,
  );

  // The accessible 48dp touch target: a pointer in the painted gap still
  // lands on one of the two items, and the hit area spans the 48dp target
  assert.ok(
    geo.gapHitItem === "c" || geo.gapHitItem === "d",
    `${engine}: a pointer in the gap hits an item (got ${geo.gapHitItem})`,
  );
  assert.ok(
    geo.targetHeight !== null && Math.abs(geo.targetHeight - 48) < 0.6,
    `${engine}: the hit area is 48px tall (got ${geo.targetHeight})`,
  );

  // The inactive parent menu takes the small corner while a submenu is open
  // (md.comp.menus.inactive.container.shape = CornerSmall); the active
  // submenu keeps its own large corner
  await page.hover('.mtrl-menu__item[data-id="d"]');
  await page.waitForTimeout(300);
  // The parent's corner eases to the inactive value: settle before reading
  await page.evaluate(async () => {
    const menus = [...document.querySelectorAll(".mtrl-menu")];
    await Promise.all(
      menus.flatMap((menu) => menu.getAnimations({ subtree: true })).map((animation) => animation.finished),
    );
  });
  await page.waitForTimeout(100);
  const corners = await page.evaluate<{ inactive: string; active: string | null }>(`(() => {
    const parent = document.querySelector(".mtrl-menu:not(.mtrl-menu--submenu)");
    const active = document.querySelector(".mtrl-menu--submenu");
    return {
      inactive: getComputedStyle(parent).borderTopLeftRadius,
      active: active ? getComputedStyle(active).borderTopLeftRadius : null,
    };
  })()`);
  assert.equal(
    corners.inactive,
    "8px",
    `${engine}: the inactive parent corner is CornerSmall 8px (got ${corners.inactive})`,
  );
  assert.equal(
    corners.active,
    "16px",
    `${engine}: the active submenu keeps its large corner (got ${corners.active})`,
  );

  assert.deepEqual(errors, [], `${engine}: no page errors`);
}

test("menu M3 geometry defaults", async ({ page, browserName }) => {
  const failures: unknown[] = [];
  try {
    await verify(page, browserName);
  } catch (error) {
    failures.push(error);
  }
  if (failures.length) {
    for (const err of failures) console.error(err);
    throw new Error(failures.map(String).join("\n"));
  }
  console.log("Menu M3 geometry check passed.");
});
