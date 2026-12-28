// scripts/check-menu-browser.ts
/** Synchronous content keeps menu opening, positioning and focus intact. */
import assert from "node:assert/strict";
import { join } from "node:path";
import type { Page } from "playwright";
import type createMenu from "../src/components/menu";

/**
 * Chromium prints a plain colour as rgb() and a color-mix result as
 * color(srgb r g b / a); one parser for both, in channels the assertions read.
 */
export function parseColour(text: string): [number, number, number, number] {
  const rgb = /^rgba?\(\s*([\d.]+),\s*([\d.]+),\s*([\d.]+)(?:,\s*([\d.]+))?\)$/.exec(text);
  if (rgb) return [Number(rgb[1]), Number(rgb[2]), Number(rgb[3]), rgb[4] === undefined ? 1 : Number(rgb[4])];
  const srgb = /^color\(srgb ([\d.e+-]+) ([\d.e+-]+) ([\d.e+-]+)(?: \/ ([\d.]+))?\)$/.exec(text);
  assert.ok(srgb, `unrecognised colour ${text}`);
  return [Number(srgb[1]) * 255, Number(srgb[2]) * 255, Number(srgb[3]) * 255, srgb[4] === undefined ? 1 : Number(srgb[4])];
}

type MenuWindow = Window & { createMenu: typeof createMenu; menu: ReturnType<typeof createMenu> };

export async function checkMenu(page: Page): Promise<void> {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  const initial = await page.evaluate(() => {
    document.body.replaceChildren();
    const state = window as unknown as MenuWindow;
    const opener = document.createElement("button");
    opener.id = "menu-opener";
    opener.textContent = "Edit";
    document.body.append(opener);
    opener.focus();
    state.menu = state.createMenu({ opener, items: [
      { id: "disabled", text: "Unavailable", disabled: true },
      { id: "copy", text: "Copy" },
      { id: "paste", text: "Paste" },
    ] });
    const items = Array.from(state.menu.element.querySelectorAll<HTMLElement>('[role="menuitem"]'));
    const detached = !state.menu.element.isConnected;
    state.menu.open(new KeyboardEvent("keydown", { key: "ArrowDown" }));
    return {
      detached,
      items: items.map(item => [item.textContent, item.tabIndex]),
      opening: [state.menu.element.style.opacity, state.menu.element.getAttribute("aria-hidden"), document.activeElement === opener],
      duration: getComputedStyle(state.menu.element).transitionDuration,
    };
  });
  assert.deepEqual(initial.items, [["Unavailable", -1], ["Copy", 0], ["Paste", -1]], "items and tab stops exist before opening");
  assert.equal(initial.detached, true, "construction does not attach the menu");
  assert.deepEqual(initial.opening, ["0", "true", true], "opening retains its hidden first frame and deferred focus");
  assert.notEqual(initial.duration, "0s", "opening still has a CSS transition");
  await page.waitForFunction(() => document.activeElement?.getAttribute("data-id") === "disabled");
  await page.keyboard.press("ArrowDown");
  assert.equal(await page.evaluate(() => document.activeElement?.getAttribute("data-id")), "copy", "disabled items remain reachable for reading, followed by enabled items");
  await page.keyboard.press("ArrowDown");
  assert.equal(await page.evaluate(() => document.activeElement?.getAttribute("data-id")), "paste", "keyboard navigation after opening");
  await page.keyboard.press("Escape");
  await page.waitForFunction(() => document.activeElement?.id === "menu-opener");
  await page.evaluate(() => (window as unknown as MenuWindow).menu.destroy());

  // A caller can attach an initially visible menu and its opener after creation.
  // The old initialization timer protected this measurement boundary.
  const before = await page.evaluate(() => {
    document.body.replaceChildren();
    const state = window as unknown as MenuWindow;
    const opener = document.createElement("button");
    opener.style.cssText = "position:absolute;left:140px;top:80px;width:100px;height:40px";
    let reads = 0;
    const rect = opener.getBoundingClientRect.bind(opener);
    opener.getBoundingClientRect = () => { reads++; return rect(); };
    state.menu = state.createMenu({ opener, visible: true, items: [{ id: "one", text: "One" }] });
    const initialReads = reads;
    document.body.append(opener, state.menu.element);
    return initialReads;
  });
  assert.equal(before, 0, "initially visible positioning waits for attachment");
  await page.waitForFunction(() => (window as unknown as MenuWindow).menu.element.style.top !== "");
  const placed = await page.evaluate(() => {
    const menu = (window as unknown as MenuWindow).menu.element;
    return [parseFloat(menu.style.left), parseFloat(menu.style.top), menu.classList.contains("mtrl-menu--visible")];
  });
  assert.deepEqual(placed, [140, 120, true], "initially visible menu measures the attached opener");
  await page.evaluate(() => { (window as unknown as MenuWindow).menu.destroy(); document.body.replaceChildren(); });
  console.log("Passed packed menu: synchronous items and tab stops; deferred opening, keyboard focus, navigation, Escape restoration and initially visible positioning.");
}

/**
 * Disabled colours on every menu variant. Disabled dims the whole item, not
 * only its label: the icon, supporting text and shortcut share the label's
 * colour at 0.38, and a selected item that is also disabled dims its selection
 * colours the same way rather than staying opaque, with no hover layer for an
 * item that cannot be chosen (m3.material.io/components/menus/specs, disabled
 * state: md.comp.menu.list-item.*.disabled.*, md.comp.menus.standard.menu-item
 * .disabled.* and .selected.disabled.*, md.comp.menus.vibrant.menu-item.disabled.*.
 * The vibrant selected disabled state dims content only: its spec carries no
 * container colour, so the container keeps the enabled selection's).
 */
export async function checkMenuDisabledColors(page: Page): Promise<void> {
  const icon = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><circle cx="12" cy="12" r="8"/></svg>';
  const layouts = [
    { name: "baseline", vertical: false, vibrant: false, roles: {
      enabledLabel: "on-surface", enabledSupport: "on-surface-variant", disabled: "on-surface",
      selectedContainer: "secondary-container", selectedContent: "on-secondary-container",
    } },
    { name: "vertical-standard", vertical: true, vibrant: false, roles: {
      enabledLabel: "on-surface", enabledSupport: "on-surface-variant", disabled: "on-surface",
      selectedContainer: "tertiary-container", selectedContent: "on-tertiary-container",
    } },
    { name: "vertical-vibrant", vertical: true, vibrant: true, roles: {
      enabledLabel: "on-tertiary-container", enabledSupport: "on-tertiary-container", disabled: "on-tertiary-container",
      selectedContainer: "tertiary", selectedContent: "on-tertiary",
    } },
  ] as const;
  const against = (label: string, painted: string, reference: string, opacity: number) => {
    const [pr, pg, pb, pa] = parseColour(painted), referenceChannels = parseColour(reference);
    assert.ok(Math.abs(pr - referenceChannels[0]) <= 1 && Math.abs(pg - referenceChannels[1]) <= 1 && Math.abs(pb - referenceChannels[2]) <= 1,
      `${label}: ${painted}, not ${reference}${opacity < 1 ? " at 0.38" : ""}`);
    assert.ok(Math.abs(pa - opacity) <= 0.01, `${label}: opacity ${pa}, not ${opacity} (${painted})`);
  };
  await page.setViewportSize({ width: 800, height: 600 });
  try {
    for (const layout of layouts) {
      await page.evaluate(({ layout, icon }) => {
        const state = window as unknown as MenuWindow;
        document.body.replaceChildren();
        const opener = document.createElement("button");
        opener.id = "menu-opener";
        opener.textContent = layout.name;
        opener.style.cssText = "position:absolute;left:40px;top:40px;width:120px;height:40px";
        document.body.append(opener);
        const content = (text: string) => ({
          text, icon, shortcut: "Ctrl+C",
          ...(layout.vertical ? { supportingText: "Currently unavailable" } : {}),
        });
        state.menu = state.createMenu({
          opener, visible: true,
          ...(layout.vertical ? {} : { variant: "baseline" as const }),
          ...(layout.vibrant ? { color: "vibrant" as const } : {}),
          items: [
            { id: "disabled", disabled: true, ...content("Unavailable") },
            { id: "selected-disabled", disabled: true, ...content("Pinned") },
            { id: "enabled", ...content("Copy") },
          ],
        });
        state.menu.setSelected("selected-disabled");
        document.body.append(state.menu.element);
      }, { layout, icon });
      await page.waitForFunction(() => (window as unknown as MenuWindow).menu.element.style.top !== "");
      await page.waitForFunction(() => document.getAnimations().length === 0);
      const painted = await page.evaluate((roles) => {
        const menu = (window as unknown as MenuWindow).menu.element;
        const item = (id: string) => menu.querySelector<HTMLElement>(`[data-id="${id}"]`)!;
        const probe = (role: string) => {
          const span = document.createElement("span");
          span.style.color = `var(--mtrl-sys-color-${role})`;
          document.body.append(span);
          const colour = getComputedStyle(span).color;
          span.remove();
          return colour;
        };
        const read = (id: string, part?: string) => {
          const element = part ? item(id).querySelector<HTMLElement>(`.mtrl-menu__item-${part}`) : item(id);
          // A part the layout does not render (supporting text on the baseline
          // menu) has nothing to assert; the guards below skip it.
          if (!element) return { colour: "(absent)", background: "(absent)" };
          return { colour: getComputedStyle(element).color, background: getComputedStyle(element).backgroundColor };
        };
        return {
          references: Object.fromEntries(Object.entries(roles).map(([key, role]) => [key, probe(role)])),
          disabled: { item: read("disabled"), icon: read("disabled", "icon"), supporting: read("disabled", "supporting"), shortcut: read("disabled", "shortcut") },
          selected: { item: read("selected-disabled"), icon: read("selected-disabled", "icon"), supporting: read("selected-disabled", "supporting"), shortcut: read("selected-disabled", "shortcut"), mark: getComputedStyle(item("selected-disabled"), "::after").backgroundColor },
          enabled: { item: read("enabled"), icon: read("enabled", "icon"), supporting: read("enabled", "supporting"), shortcut: read("enabled", "shortcut") },
        };
      }, layout.roles);
      const { name } = layout;
      const { references: ref } = painted;
      // Disabled content: label, icon, supporting text and shortcut all dim with the label.
      against(`${name} disabled label`, painted.disabled.item.colour, ref.disabled, 0.38);
      against(`${name} disabled icon`, painted.disabled.icon.colour, ref.disabled, 0.38);
      if (layout.vertical) against(`${name} disabled supporting text`, painted.disabled.supporting.colour, ref.disabled, 0.38);
      against(`${name} disabled shortcut`, painted.disabled.shortcut.colour, ref.disabled, 0.38);
      // Selected and disabled: the selection's colours at the disabled opacity, throughout the item.
      against(`${name} selected disabled container`, painted.selected.item.background, ref.selectedContainer, name === "vertical-vibrant" ? 1 : 0.38);
      against(`${name} selected disabled label`, painted.selected.item.colour, ref.selectedContent, 0.38);
      against(`${name} selected disabled icon`, painted.selected.icon.colour, ref.selectedContent, 0.38);
      if (layout.vertical) against(`${name} selected disabled supporting text`, painted.selected.supporting.colour, ref.selectedContent, 0.38);
      against(`${name} selected disabled shortcut`, painted.selected.shortcut.colour, ref.selectedContent, 0.38);
      if (name === "baseline") against(`${name} selected disabled mark`, painted.selected.mark, ref.selectedContent, 0.38);
      // Enabled items keep their own colours: the fix dims only the disabled.
      against(`${name} enabled label`, painted.enabled.item.colour, ref.enabledLabel, 1);
      against(`${name} enabled icon`, painted.enabled.icon.colour, ref.enabledSupport, 1);
      if (layout.vertical) against(`${name} enabled supporting text`, painted.enabled.supporting.colour, ref.enabledSupport, 1);
      against(`${name} enabled shortcut`, painted.enabled.shortcut.colour, ref.enabledSupport, 1);
      // Hover: an item that cannot be chosen shows no state layer, selected or not.
      for (const id of layout.vertical ? ["selected-disabled"] : ["disabled", "selected-disabled"]) {
        const box = (await page.locator(`[data-id="${id}"]`).boundingBox())!;
        await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
        await page.waitForFunction(() => document.getAnimations().length === 0);
        const hovered = await page.evaluate((id) => {
          const element = document.querySelector(`[data-id="${id}"]`)!;
          const before = getComputedStyle(element, "::before");
          return { hover: element.matches(":hover"), layer: before.content === "none" ? "0" : before.opacity };
        }, id);
        assert.ok(hovered.hover, `${name} ${id}: the pointer is not over the item`);
        assert.equal(hovered.layer, "0", `${name} ${id}: the hover state layer is ${hovered.layer}, not 0`);
      }
      await page.evaluate(() => { (window as unknown as MenuWindow).menu.destroy(); document.body.replaceChildren(); });
    }
  } finally {
    await page.setViewportSize({ width: 600, height: 300 });
  }
  console.log("Passed packed menu disabled colours: icon, supporting text and shortcut share the label's 0.38 on baseline, vertical standard and vertical vibrant; selected disabled dims the selection colours; no hover layer on a disabled item.");
}

/**
 * An item that is not rendered cannot take focus, so it is not a keyboard
 * stop: the arrows, Home, End, typeahead and Enter move through and choose the
 * items that are shown. Material asks for exactly those moves — "Initial
 * focus: When a menu opens, focus should be placed on the first menu item",
 * "Up and Down arrows — For open menus: Moves focus to the next item",
 * "Home … Moves focus to the first item", "End … Moves focus to the last
 * item", "Letters — Focus moves to the next menu item starting with letter"
 * and "Space or Enter … Selects a menu item"
 * (m3.material.io/components/menus/accessibility). A `display: none` item is
 * not one of the items shown, and a browser will not focus it.
 *
 * The first, middle and last item of One–Two–Three–Four are hidden in turn.
 * Each case opens the menu with a real ArrowDown, presses real keys, reads the
 * focused item after each press and the item Enter chooses. Where the hidden
 * item is still a stop, focus sticks on the item before it, or never enters the
 * menu at all when the first item is hidden, and Enter chooses that item.
 */
export async function checkMenuHiddenItems(page: Page): Promise<void> {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  type Case = {
    name: string;
    hidden: string;
    opened: string;
    keys: Array<[string, string]>;
    chosen: string;
  };
  const cases: Case[] = [
    {
      name: "middle",
      hidden: "two",
      opened: "one",
      keys: [["End", "four"], ["Home", "one"], ["ArrowDown", "three"], ["ArrowDown", "four"], ["ArrowDown", "one"], ["t", "three"]],
      chosen: "three",
    },
    {
      name: "first",
      hidden: "one",
      opened: "two",
      keys: [["ArrowUp", "four"], ["Home", "two"], ["End", "four"], ["ArrowDown", "two"], ["f", "four"]],
      chosen: "four",
    },
    {
      name: "last",
      hidden: "four",
      opened: "one",
      keys: [["End", "three"], ["ArrowDown", "one"], ["Home", "one"], ["ArrowDown", "two"], ["t", "two"]],
      chosen: "two",
    },
  ];
  for (const { name, hidden, opened, keys, chosen } of cases) {
    const hiddenDisplay = await page.evaluate((hidden) => {
      document.body.replaceChildren();
      const state = window as unknown as MenuWindow & { chosen: string | null };
      state.chosen = null;
      const opener = document.createElement("button");
      opener.id = "menu-opener";
      opener.textContent = "Edit";
      document.body.append(opener);
      opener.focus();
      state.menu = state.createMenu({ opener, items: [
        { id: "one", text: "One" },
        { id: "two", text: "Two" },
        { id: "three", text: "Three" },
        { id: "four", text: "Four" },
      ] });
      const item = state.menu.element.querySelector<HTMLElement>(`[data-id="${hidden}"]`);
      if (item) item.style.display = "none";
      state.menu.on("select", (payload) => { state.chosen = payload.itemId; });
      state.menu.open(new KeyboardEvent("keydown", { key: "ArrowDown" }));
      return item ? getComputedStyle(item).display : "missing";
    }, hidden);
    assert.equal(hiddenDisplay, "none", `menu, ${name} item hidden: the item is display: none, so it cannot be a stop`);
    await page.waitForFunction(() => (window as unknown as MenuWindow).menu.element.classList.contains("mtrl-menu--visible"));
    // Focus is placed after the opening frame; when the first item shown is
    // not the first item declared, a tree that treated the hidden item as a
    // stop leaves focus outside the menu, so wait on the event's own budget
    // rather than on that focus.
    await page.waitForTimeout(250); // stays: the menu places focus and runs typeahead on its own timers
    const focused = (): Promise<string | null> => page.evaluate(() => document.activeElement?.getAttribute("data-id") ?? document.activeElement?.id ?? null);
    const at = await focused();
    assert.equal(at, opened, `menu, ${name} item hidden: opening puts focus on ${opened}, the first item shown (${at})`);
    for (const [key, expected] of keys) {
      await page.keyboard.press(key);
      await page.waitForTimeout(120); // stays: the menu places focus and runs typeahead on its own timers
      const active = await focused();
      assert.equal(active, expected, `menu, ${name} item hidden: after ${key === "t" ? "typing t" : key} focus is on ${expected} (${active})`);
    }
    await page.keyboard.press("Enter");
    await page.waitForTimeout(150); // stays: the menu places focus and runs typeahead on its own timers
    const selected = await page.evaluate(() => (window as unknown as MenuWindow & { chosen: string | null }).chosen);
    assert.equal(selected, chosen, `menu, ${name} item hidden: Enter chooses ${chosen}, the focused item (${selected})`);
    await page.evaluate(() => (window as unknown as MenuWindow).menu.destroy());
  }
  await page.evaluate(() => document.body.replaceChildren());
  console.log("Passed packed menu hidden items: with the first, middle or last item display: none, ArrowDown opens on the first item shown, the arrows, Home, End and typeahead move through the items shown and wrap past the hidden one, and Enter chooses the focused item.");
}

/**
 * A submenu opened after `setItems` serves the replacement, not the list the
 * menu was created with. Material asks the right arrow to open the focused
 * item's submenu — "Left and Right arrows — Opens or closes a submenu"
 * (m3.material.io/components/menus/accessibility) — so the second level it
 * opens belongs to the item on screen, replacement included.
 *
 * Two cases: the replacement keeps the top-level id and changes its children,
 * and it renames the top-level id. On a tree whose second-level handler finds
 * the parent item in the creation-time list, the first opens the old second
 * level and focuses its old child, and the second opens nothing at all.
 */
export async function checkMenuSubmenuSetItems(page: Page): Promise<void> {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  const original = [
    { id: "one", text: "One" },
    { id: "two", text: "Two", hasSubmenu: true, submenu: [
      { id: "two-a", text: "Two A" },
      { id: "two-b", text: "Two B", hasSubmenu: true, submenu: [
        { id: "old-child", text: "Old child" },
      ] },
    ] },
    { id: "three", text: "Three" },
  ];
  const replacement = (rootId: string) => [
    { id: "one", text: "One" },
    { id: rootId, text: "Two", hasSubmenu: true, submenu: [
      { id: "new-a", text: "New A" },
      { id: "new-b", text: "New B", hasSubmenu: true, submenu: [
        { id: "new-child", text: "New child" },
      ] },
    ] },
    { id: "three", text: "Three" },
  ];
  const focused = (): Promise<string | null> =>
    page.evaluate(() => document.activeElement?.getAttribute("data-id") ?? null);
  const level = (depth: string) =>
    page.evaluate((depth) => {
      const menus = Array.from(
        document.querySelectorAll<HTMLElement>(".mtrl-menu--submenu"),
      ).filter((menu) =>
        menu.getAttribute("data-level") === depth &&
        menu.classList.contains("mtrl-menu--visible"),
      );
      const shown = menus[0];
      return {
        count: menus.length,
        parent: shown?.getAttribute("data-parent-item") ?? null,
        items: shown
          ? Array.from(shown.querySelectorAll<HTMLElement>(".mtrl-menu__item"))
            .map((item) => item.getAttribute("data-id"))
          : [],
      };
    }, depth);
  // Focus enters a submenu once its opening frame has run, which on a loaded
  // CI runner can be after any fixed sleep. Wait for the state the assertion
  // is about, then assert it: a failure still names what is on screen.
  const waitForFocus = (id: string): Promise<unknown> =>
    page.waitForFunction(
      (id) => document.activeElement?.getAttribute("data-id") === id,
      id, { timeout: 10000 },
    ).catch(() => undefined);
  const waitForLevel = (depth: string, parent?: string): Promise<unknown> =>
    page.waitForFunction(({ depth, parent }: { depth: string; parent?: string }) => {
      const active = document.activeElement as HTMLElement | null;
      const menu = active?.closest?.(".mtrl-menu--submenu");
      return !!menu &&
        menu.getAttribute("data-level") === depth &&
        menu.classList.contains("mtrl-menu--visible") &&
        (!parent || menu.getAttribute("data-parent-item") === parent);
    }, { depth, parent }, { timeout: 10000 }).catch(() => undefined);
  for (const { name, rootId } of [
    { name: "changed child", rootId: "two" },
    { name: "renamed root", rootId: "deux" },
  ]) {
    await page.evaluate(({ original, replacement }) => {
      document.body.replaceChildren();
      const state = window as unknown as MenuWindow;
      const opener = document.createElement("button");
      opener.id = "menu-opener";
      opener.textContent = "Edit";
      document.body.append(opener);
      opener.focus();
      state.menu = state.createMenu({ opener, items: original });
      state.menu.setItems(replacement);
      state.menu.open(new KeyboardEvent("keydown", { key: "ArrowDown" }));
    }, { original, replacement: replacement(rootId) });
    await page.waitForFunction(() =>
      (window as unknown as MenuWindow).menu.element.classList.contains("mtrl-menu--visible"));
    await waitForFocus("one");
    let at = await focused();
    assert.equal(at, "one",
      `menu setItems, ${name}: opening focuses the replacement's first item (${at})`);
    await page.keyboard.press("ArrowDown");
    await waitForFocus(rootId);
    at = await focused();
    assert.equal(at, rootId,
      `menu setItems, ${name}: ArrowDown reaches ${rootId} (${at})`);
    await page.keyboard.press("ArrowRight");
    await waitForLevel("1", rootId);
    const first = await level("1");
    assert.deepEqual([first.count, first.parent, first.items], [1, rootId, ["new-a", "new-b"]],
      `menu setItems, ${name}: ArrowRight opens the replacement's first level (parent ${first.parent}, items ${first.items?.join(", ")})`);
    at = await focused();
    assert.equal(at, "new-a",
      `menu setItems, ${name}: focus enters the first level it opened (${at})`);
    await page.keyboard.press("ArrowDown");
    await waitForFocus("new-b");
    at = await focused();
    assert.equal(at, "new-b",
      `menu setItems, ${name}: ArrowDown reaches the replaced second-level item (${at})`);
    await page.keyboard.press("ArrowRight");
    await waitForLevel("2");
    const second = await level("2");
    assert.deepEqual([second.count, second.parent, second.items], [1, "new-b", ["new-child"]],
      `menu setItems, ${name}: ArrowRight on new-b opens its new child (parent ${second.parent}, items ${second.items?.join(", ") || "none"})`);
    at = await focused();
    assert.equal(at, "new-child",
      `menu setItems, ${name}: focus enters the second level it opened (${at})`);
    await page.evaluate(() => (window as unknown as MenuWindow).menu.destroy());
  }
  await page.evaluate(() => document.body.replaceChildren());
  console.log("Passed packed menu setItems submenus: after setItems changes a top-level item's children or renames the item, ArrowRight opens the replacement's levels and focuses its items.");
}

/**
 * A vertical menu's selected item paints no trailing check. M3 puts the
 * selected check before the label, and the vertical selected-state figure
 * shows colour and shape alone (m3.material.io/components/menus/specs and
 * /guidelines). The vertical item's 16px end padding leaves no room for the
 * horizontal variant's 18px trailing mark, which would otherwise cover the
 * last 14px of the label in either direction. The horizontal menu keeps its
 * mark: 18px wide, 12px from the end, clear of the label.
 */
export async function checkMenuVerticalSelectedCheck(page: Page): Promise<void> {
  const longText = "Vegetarian and gluten-free, no nuts";
  const measure = () => page.evaluate(() => {
    const menu = (window as unknown as MenuWindow).menu.element;
    const item = menu.querySelector<HTMLElement>('[data-id="long"]')!;
    const text = item.querySelector<HTMLElement>(".mtrl-menu__item-text")!;
    const itemRect = item.getBoundingClientRect();
    const textRect = text.getBoundingClientRect();
    const pseudo = getComputedStyle(item, "::after");
    const painted = pseudo.content !== "none" && pseudo.content !== "normal";
    const width = parseFloat(pseudo.width);
    // Both physical insets are set and the inline-start margin takes the
    // space between, so the mark ends 12px from the item's physical end in
    // either direction.
    const left = document.documentElement.dir === "rtl"
      ? itemRect.left + parseFloat(pseudo.left)
      : itemRect.right - parseFloat(pseudo.right) - width;
    const right = left + width;
    return {
      painted,
      content: pseudo.content,
      width,
      height: parseFloat(pseudo.height),
      trailingEdge: document.documentElement.dir === "rtl" ? left - itemRect.left : itemRect.right - right,
      gap: document.documentElement.dir === "rtl" ? textRect.left - right : left - textRect.right,
      overlap: painted ? Math.max(0, Math.min(right, textRect.right) - Math.max(left, textRect.left)) : 0,
      selected: item.getAttribute("aria-checked"),
    };
  });
  try {
    for (const dir of ["ltr", "rtl"] as const) {
      await page.evaluate(({ dir, longText }) => {
        const state = window as unknown as MenuWindow;
        document.body.replaceChildren();
        document.documentElement.dir = dir;
        const opener = document.createElement("button");
        opener.id = "menu-opener";
        opener.textContent = "Diet";
        opener.style.cssText = "position:absolute;left:40px;top:40px;width:120px;height:40px";
        document.body.append(opener);
        state.menu = state.createMenu({ opener, visible: true, items: [
          { id: "vegan", text: "Vegan" },
          { id: "long", text: longText },
          { id: "offline", text: "Offline mode" },
        ] });
        state.menu.setSelected("long");
        document.body.append(state.menu.element);
      }, { dir, longText });
      await page.waitForFunction(() => (window as unknown as MenuWindow).menu.element.style.top !== "");
      await page.waitForFunction(() => document.getAnimations().length === 0);
      const vertical = await measure();
      assert.equal(vertical.selected, "true", `${dir}: the selected item is not announced as checked`);
      assert.equal(vertical.overlap, 0, `${dir}: the selected item's trailing check (${JSON.stringify(vertical.content)}, ${vertical.width}px wide, ${vertical.trailingEdge}px from the end) overlaps its label by ${vertical.overlap}px`);
      assert.equal(vertical.painted, false, `${dir}: a vertical menu's selected item still paints a trailing check`);

      // The horizontal (baseline) menu keeps its own mark, and its 40px end padding keeps it clear.
      await page.evaluate(({ dir, longText }) => {
        const state = window as unknown as MenuWindow;
        state.menu.destroy();
        document.body.replaceChildren();
        document.documentElement.dir = dir;
        const opener = document.createElement("button");
        opener.id = "menu-opener";
        opener.textContent = "Diet";
        opener.style.cssText = "position:absolute;left:40px;top:40px;width:120px;height:40px";
        document.body.append(opener);
        state.menu = state.createMenu({ opener, visible: true, variant: "baseline", width: "220px", items: [
          { id: "vegan", text: "Vegan" },
          { id: "long", text: longText },
          { id: "offline", text: "Offline mode" },
        ] });
        state.menu.setSelected("long");
        document.body.append(state.menu.element);
      }, { dir, longText });
      await page.waitForFunction(() => (window as unknown as MenuWindow).menu.element.style.top !== "");
      await page.waitForFunction(() => document.getAnimations().length === 0);
      const horizontal = await measure();
      assert.equal(horizontal.selected, "true", `${dir} horizontal: the selected item is not announced as checked`);
      assert.equal(horizontal.painted, true, `${dir} horizontal: the trailing check is gone`);
      assert.ok(Math.abs(horizontal.trailingEdge - 12) <= 0.5, `${dir} horizontal: the check ends ${horizontal.trailingEdge}px from the item, not 12px`);
      assert.ok(Math.abs(horizontal.width - 18) <= 0.5 && Math.abs(horizontal.height - 18) <= 0.5, `${dir} horizontal: the check is ${horizontal.width} by ${horizontal.height}, not 18 by 18`);
      assert.equal(horizontal.overlap, 0, `${dir} horizontal: the check overlaps the label by ${horizontal.overlap}px`);
      // The 12dp between elements the baseline measurements give (m3.material.io/
      // components/menus/specs): the label's content ends 12px before the mark.
      assert.ok(Math.abs(horizontal.gap - 12) <= 0.5, `${dir} horizontal: the label ends ${horizontal.gap}px before the check, not 12px`);
    }

    // Forced-colors mode on the default vertical menu: the high-contrast rule
    // sits after the vertical selected rule, so the selected item keeps Highlight.
    await page.emulateMedia({ forcedColors: "active" });
    try {
      await page.evaluate(() => {
        const state = window as unknown as MenuWindow;
        state.menu?.destroy();
        document.body.replaceChildren();
        document.documentElement.dir = "ltr";
        const opener = document.createElement("button");
        opener.id = "menu-opener";
        opener.textContent = "Diet";
        opener.style.cssText = "position:absolute;left:40px;top:40px;width:120px;height:40px";
        document.body.append(opener);
        state.menu = state.createMenu({ opener, visible: true, items: [
          { id: "vegan", text: "Vegan" },
          { id: "share", text: "Share", hasSubmenu: true, submenu: [{ id: "link", text: "Copy link" }] },
        ] });
        state.menu.setSelected("vegan");
        document.body.append(state.menu.element);
      });
      await page.waitForFunction(() => (window as unknown as MenuWindow).menu.element.style.top !== "");
      const forced = await page.evaluate(() => {
        const menu = (window as unknown as MenuWindow).menu.element;
        const selected = menu.querySelector<HTMLElement>('[data-id="vegan"]')!;
        const submenuItem = menu.querySelector<HTMLElement>('[data-id="share"]')!;
        const probe = document.createElement("span");
        probe.style.backgroundColor = "Highlight";
        probe.style.color = "HighlightText";
        document.body.append(probe);
        const expectedBg = getComputedStyle(probe).backgroundColor;
        const expectedColor = getComputedStyle(probe).color;
        probe.remove();
        const chevron = getComputedStyle(submenuItem, "::after");
        return {
          bg: getComputedStyle(selected).backgroundColor,
          color: getComputedStyle(selected).color,
          expectedBg,
          expectedColor,
          chevronPainted: chevron.content !== "none" && chevron.content !== "normal",
        };
      });
      assert.equal(forced.bg, forced.expectedBg, `forced-colors: vertical selected item background is ${forced.bg}, not Highlight (${forced.expectedBg})`);
      assert.equal(forced.color, forced.expectedColor, `forced-colors: vertical selected item color is ${forced.color}, not HighlightText (${forced.expectedColor})`);
      assert.equal(forced.chevronPainted, true, "vertical submenu item keeps its trailing chevron");
    } finally {
      await page.emulateMedia({ forcedColors: "none" });
    }
  } finally {
    await page.evaluate(() => {
      (window as unknown as MenuWindow).menu?.destroy();
      document.body.replaceChildren();
      document.documentElement.dir = "";
    });
  }
  console.log("Passed packed menu selected check: a vertical menu's selected item paints no trailing check and never overlaps its label (LTR and RTL, long label), while the horizontal menu keeps its 18px check 12px from the end with the spec's 12px gap; the selected item keeps its checked state.");
}

/**
 * Capture before (`variant: "baseline"`) and after (default `variant: "vertical"`)
 * comparison screenshots for `menu`, `select`, and `split-button` in light and
 * dark mode so the CI artifact records the visual transition side by side.
 */
export async function captureMenuDefaultComparisons(page: Page, artifacts: string): Promise<void> {
  const waitForSettledMenu = async (label: string): Promise<void> => {
    await page.waitForFunction(() => {
      const menu = document.querySelector<HTMLElement>(".mtrl-menu.mtrl-menu--visible");
      if (!menu || menu.style.top === "") return false;
      const style = getComputedStyle(menu);
      const rect = menu.getBoundingClientRect();
      const focusSettled = menu.getAttribute("role") !== "menu" || document.activeElement === menu;
      return (
        focusSettled &&
        style.visibility === "visible" &&
        Number(style.opacity) === 1 &&
        (style.transform === "none" || style.transform === "matrix(1, 0, 0, 1, 0, 0)") &&
        rect.width > 80 &&
        rect.height > 60 &&
        menu.getAnimations({ subtree: true }).length === 0
      );
    });
    const settled = await page.evaluate(() => {
      const menu = document.querySelector<HTMLElement>(".mtrl-menu.mtrl-menu--visible")!;
      if (document.activeElement === menu) menu.blur();
      const rect = menu.getBoundingClientRect();
      return { width: rect.width, height: rect.height, opacity: getComputedStyle(menu).opacity };
    });
    assert.ok(
      settled.width > 80 && settled.height > 60 && settled.opacity === "1",
      `${label}: menu surface not settled (${JSON.stringify(settled)})`,
    );
  };
  try {
    for (const mode of ["light", "dark"] as const) {
      for (const stage of ["before", "after"] as const) {
        const baseline = stage === "before";
        // 1. Standalone menu
        await page.evaluate(({ mode, baseline }) => {
          const state = window as unknown as MenuWindow & {
            setComponentDefaults: (name: string, cfg: Record<string, unknown>) => void;
          };
          state.menu?.destroy?.();
          document.body.replaceChildren();
          document.documentElement.setAttribute("data-theme-mode", mode);
          document.body.style.cssText = "margin:0;padding:24px;background:var(--mtrl-sys-color-surface);min-height:260px";
          state.setComponentDefaults("menu", baseline ? { variant: "baseline" } : {});
          const opener = document.createElement("button");
          opener.id = "cmp-menu-opener";
          opener.textContent = "Edit";
          opener.style.cssText = "position:absolute;left:24px;top:24px;width:96px;height:36px";
          document.body.append(opener);
          state.menu = state.createMenu({
            opener,
            items: [
              { id: "cut", text: "Cut", shortcut: "⌘X" },
              { id: "copy", text: "Copy", shortcut: "⌘C" },
              { id: "paste", text: "Paste", shortcut: "⌘V", disabled: true },
              { type: "divider" },
              { id: "share", text: "Share", hasSubmenu: true, submenu: [{ id: "link", text: "Copy link" }] },
            ],
          });
          state.menu.setSelected("copy");
        }, { mode, baseline });
        await page.click("#cmp-menu-opener");
        await page.mouse.move(0, 0);
        await waitForSettledMenu(`menu-${stage}-${mode}`);
        await page.screenshot({ path: join(artifacts, `menu-${stage}-${mode}.png`) });

        // 2. Select menu
        await page.evaluate(({ mode, baseline }) => {
          const state = window as unknown as MenuWindow & {
            createSelect: (cfg: Record<string, unknown>) => { element: HTMLElement; open: () => void; destroy: () => void };
            selectCmp?: { destroy: () => void };
            setComponentDefaults: (name: string, cfg: Record<string, unknown>) => void;
          };
          state.menu?.destroy?.();
          state.selectCmp?.destroy?.();
          document.body.replaceChildren();
          document.documentElement.setAttribute("data-theme-mode", mode);
          document.body.style.cssText = "margin:0;padding:24px;background:var(--mtrl-sys-color-surface);min-height:260px";
          state.setComponentDefaults("menu", baseline ? { variant: "baseline" } : {});
          const select = state.createSelect({
            label: "Size",
            value: "m",
            options: [
              { id: "s", text: "Small" },
              { id: "m", text: "Medium" },
              { id: "l", text: "Large" },
            ],
          });
          state.selectCmp = select;
          document.body.append(select.element);
        }, { mode, baseline });
        await page.click(".mtrl-select");
        await page.mouse.move(0, 0);
        await waitForSettledMenu(`select-${stage}-${mode}`);
        await page.screenshot({ path: join(artifacts, `select-${stage}-${mode}.png`) });

        // 3. Split button menu
        await page.evaluate(({ mode, baseline }) => {
          const state = window as unknown as MenuWindow & {
            selectCmp?: { destroy: () => void };
            splitCmp?: { destroy: () => void };
            openers: { createSplitButton: (cfg: Record<string, unknown>) => { element: HTMLElement; expand: () => void; destroy: () => void } };
            setComponentDefaults: (name: string, cfg: Record<string, unknown>) => void;
          };
          state.selectCmp?.destroy?.();
          state.splitCmp?.destroy?.();
          document.body.replaceChildren();
          document.documentElement.setAttribute("data-theme-mode", mode);
          document.body.style.cssText = "margin:0;padding:24px;background:var(--mtrl-sys-color-surface);min-height:260px";
          state.setComponentDefaults("menu", baseline ? { variant: "baseline" } : {});
          const split = state.openers.createSplitButton({
            text: "Send",
            items: [
              { id: "schedule", text: "Schedule send" },
              { id: "draft", text: "Save draft" },
            ],
          });
          state.splitCmp = split;
          document.body.append(split.element);
        }, { mode, baseline });
        await page.click(".mtrl-split-button__trailing");
        await page.mouse.move(0, 0);
        await waitForSettledMenu(`split-button-${stage}-${mode}`);
        await page.screenshot({ path: join(artifacts, `split-button-${stage}-${mode}.png`) });
      }
    }
  } finally {
    await page.evaluate(() => {
      const state = window as unknown as MenuWindow & {
        selectCmp?: { destroy: () => void };
        splitCmp?: { destroy: () => void };
        setComponentDefaults: (name: string, cfg: Record<string, unknown>) => void;
      };
      state.menu?.destroy?.();
      state.selectCmp?.destroy?.();
      state.splitCmp?.destroy?.();
      state.setComponentDefaults("menu", {});
      document.documentElement.removeAttribute("data-theme-mode");
      document.body.style.cssText = "";
      document.body.replaceChildren();
    });
  }
}

/**
 * Keyboard-focused menu items and an empty menu surface opened by keyboard
 * draw the M3 3dp inward secondary focus indicator
 * (`outline: 3px solid var(--mtrl-sys-color-secondary); outline-offset: -3px`)
 * on both baseline and vertical menus across light, dark and forced-colors
 * modes, while pointer opening leaves both the menu surface and its items
 * without an outline.
 */
export async function checkMenuItemFocusRing(page: Page): Promise<void> {
  const variants = ["baseline", "vertical"] as const;
  const modes = [
    { name: "light", themeMode: "light", forcedColors: "none" as const },
    { name: "dark", themeMode: "dark", forcedColors: "none" as const },
    { name: "forced-colors", themeMode: "light", forcedColors: "active" as const },
  ] as const;

  const secondaryByMode: Record<string, string> = {};

  try {
    for (const mode of modes) {
      await page.emulateMedia({ reducedMotion: "reduce", forcedColors: mode.forcedColors });
      for (const variant of variants) {
        const label = `${variant} (${mode.name})`;
        await page.evaluate(({ variant, themeMode }) => {
          const state = window as unknown as MenuWindow;
          state.menu?.destroy();
          document.body.replaceChildren();
          document.documentElement.setAttribute("data-theme-mode", themeMode);
          const opener = document.createElement("button");
          opener.id = "menu-opener";
          opener.textContent = "Actions";
          opener.style.cssText = "position:absolute;left:40px;top:40px;width:120px;height:40px";
          document.body.append(opener);
          state.menu = state.createMenu({
            opener,
            variant,
            items: [
              { id: "one", text: "Cut" },
              { id: "two", text: "Copy" },
              { id: "three", text: "Paste" },
            ],
          });
          state.menu.setSelected("two");
          opener.focus();
        }, { variant, themeMode: mode.themeMode });

        await page.keyboard.press("ArrowDown");
        await page.waitForFunction(() =>
          (window as unknown as MenuWindow).menu.element.classList.contains("mtrl-menu--visible") &&
          document.activeElement?.getAttribute("data-id") === "one",
        );

        const firstStep = await page.evaluate(() => {
          document.getAnimations().forEach((animation) => animation.finish());
          const menu = (window as unknown as MenuWindow).menu.element;
          const first = menu.querySelector<HTMLElement>('[data-id="one"]')!;
          const second = menu.querySelector<HTMLElement>('[data-id="two"]')!;
          const firstStyle = getComputedStyle(first);
          const secondStyle = getComputedStyle(second);
          const probe = document.createElement("span");
          probe.style.color = "var(--mtrl-sys-color-secondary)";
          document.body.append(probe);
          const secondary = getComputedStyle(probe).color;
          probe.remove();
          return {
            secondary,
            first: {
              focusVisible: first.matches(":focus-visible"),
              outlineStyle: firstStyle.outlineStyle,
              outlineWidth: firstStyle.outlineWidth,
              outlineOffset: firstStyle.outlineOffset,
              outlineColor: firstStyle.outlineColor,
            },
            second: {
              focusVisible: second.matches(":focus-visible"),
              outlineStyle: secondStyle.outlineStyle,
            },
          };
        });

        assert.equal(firstStep.first.focusVisible, true, `${label}: first item must match :focus-visible on keyboard open`);
        assert.equal(firstStep.first.outlineStyle, "solid", `${label}: first item outline-style must be solid`);
        assert.equal(firstStep.first.outlineWidth, "3px", `${label}: first item outline-width must be 3px`);
        assert.equal(firstStep.first.outlineOffset, "-3px", `${label}: first item outline-offset must be -3px`);
        assert.equal(firstStep.second.focusVisible, false, `${label}: unfocused second item must not match :focus-visible`);
        assert.equal(firstStep.second.outlineStyle, "none", `${label}: unfocused second item must have outline-style none`);

        if (mode.forcedColors === "none") {
          assert.equal(firstStep.first.outlineColor, firstStep.secondary, `${label}: outline-color must equal resolved --mtrl-sys-color-secondary`);
          secondaryByMode[mode.name] = firstStep.first.outlineColor;
        } else {
          const [, , , alpha] = parseColour(firstStep.first.outlineColor);
          assert.ok(alpha > 0, `${label}: forced-colors outline-color must be non-transparent (${firstStep.first.outlineColor})`);
        }

        await page.keyboard.press("ArrowDown");
        await page.waitForFunction(() => document.activeElement?.getAttribute("data-id") === "two");

        const secondStep = await page.evaluate(() => {
          document.getAnimations().forEach((animation) => animation.finish());
          const menu = (window as unknown as MenuWindow).menu.element;
          const first = menu.querySelector<HTMLElement>('[data-id="one"]')!;
          const second = menu.querySelector<HTMLElement>('[data-id="two"]')!;
          const firstStyle = getComputedStyle(first);
          const secondStyle = getComputedStyle(second);
          return {
            first: {
              focusVisible: first.matches(":focus-visible"),
              outlineStyle: firstStyle.outlineStyle,
            },
            second: {
              focusVisible: second.matches(":focus-visible"),
              outlineStyle: secondStyle.outlineStyle,
              outlineWidth: secondStyle.outlineWidth,
              outlineOffset: secondStyle.outlineOffset,
            },
          };
        });

        assert.equal(secondStep.first.focusVisible, false, `${label}: previous item must leave :focus-visible after ArrowDown`);
        assert.equal(secondStep.first.outlineStyle, "none", `${label}: previous item must return to outline-style none`);
        assert.equal(secondStep.second.focusVisible, true, `${label}: selected item must match :focus-visible after ArrowDown`);
        assert.equal(secondStep.second.outlineStyle, "solid", `${label}: selected item outline-style must be solid`);
        assert.equal(secondStep.second.outlineWidth, "3px", `${label}: selected item outline-width must be 3px`);
        assert.equal(secondStep.second.outlineOffset, "-3px", `${label}: selected item outline-offset must be -3px`);

        await page.keyboard.press("Escape");
        await page.waitForFunction(() =>
          !(window as unknown as MenuWindow).menu.element.classList.contains("mtrl-menu--visible"),
        );

        // Pointer open: clear keyboard :focus-visible left on the opener by Escape,
        // then click so focus lands on the menu surface with :focus-visible false
        // and no outline on the surface or any item.
        await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
        await page.click("#menu-opener");
        await page.waitForFunction(() => {
          const menu = (window as unknown as MenuWindow).menu.element;
          return menu.classList.contains("mtrl-menu--visible") && document.activeElement === menu;
        });

        const pointerOpened = await page.evaluate(() => {
          document.getAnimations().forEach((animation) => animation.finish());
          const menu = (window as unknown as MenuWindow).menu.element;
          const items = Array.from(menu.querySelectorAll<HTMLElement>(".mtrl-menu__item"));
          return {
            menuFocusVisible: menu.matches(":focus-visible"),
            menuOutlineStyle: getComputedStyle(menu).outlineStyle,
            anyItemFocusVisible: items.some((item) => item.matches(":focus-visible")),
            itemOutlines: items.map((item) => getComputedStyle(item).outlineStyle),
          };
        });

        assert.equal(pointerOpened.menuFocusVisible, false, `${label}: pointer-focused menu surface must not match :focus-visible`);
        assert.equal(pointerOpened.menuOutlineStyle, "none", `${label}: pointer-focused menu surface must have outline-style none`);
        assert.equal(pointerOpened.anyItemFocusVisible, false, `${label}: pointer open must not leave any item matching :focus-visible`);
        assert.deepEqual(pointerOpened.itemOutlines, ["none", "none", "none"], `${label}: pointer open must leave all items at outline-style none`);

        // Empty menu opened by keyboard: focus falls through to the menu surface
        // itself, which matches :focus-visible and draws the 3dp inward ring.
        await page.evaluate(({ variant }) => {
          const state = window as unknown as MenuWindow;
          state.menu?.destroy();
          document.body.replaceChildren();
          const opener = document.createElement("button");
          opener.id = "menu-opener";
          opener.textContent = "Empty";
          opener.style.cssText = "position:absolute;left:40px;top:40px;width:120px;height:40px";
          document.body.append(opener);
          state.menu = state.createMenu({ opener, variant, items: [] });
          opener.focus();
        }, { variant });

        await page.keyboard.press("ArrowDown");
        await page.waitForFunction(() => {
          const menu = (window as unknown as MenuWindow).menu.element;
          return menu.classList.contains("mtrl-menu--visible") && document.activeElement === menu;
        });

        const emptyKeyboardOpened = await page.evaluate(() => {
          document.getAnimations().forEach((animation) => animation.finish());
          const menu = (window as unknown as MenuWindow).menu.element;
          const style = getComputedStyle(menu);
          return {
            focusVisible: menu.matches(":focus-visible"),
            outlineStyle: style.outlineStyle,
            outlineWidth: style.outlineWidth,
            outlineOffset: style.outlineOffset,
            outlineColor: style.outlineColor,
          };
        });

        assert.equal(emptyKeyboardOpened.focusVisible, true, `${label} empty menu: keyboard-focused surface must match :focus-visible`);
        assert.equal(emptyKeyboardOpened.outlineStyle, "solid", `${label} empty menu: surface outline-style must be solid`);
        assert.equal(emptyKeyboardOpened.outlineWidth, "3px", `${label} empty menu: surface outline-width must be 3px`);
        assert.equal(emptyKeyboardOpened.outlineOffset, "-3px", `${label} empty menu: surface outline-offset must be -3px`);
        if (mode.forcedColors === "none") {
          assert.equal(emptyKeyboardOpened.outlineColor, firstStep.secondary, `${label} empty menu: surface outline-color must equal resolved --mtrl-sys-color-secondary`);
        } else {
          const [, , , alpha] = parseColour(emptyKeyboardOpened.outlineColor);
          assert.ok(alpha > 0, `${label} empty menu: forced-colors surface outline-color must be non-transparent (${emptyKeyboardOpened.outlineColor})`);
        }
      }

      // Split button keyboard open (Enter on trailing button) across LTR and RTL:
      // focus lands on the first item with :focus-visible true and draws the
      // 3dp inward ring; pointer open stays ringless.
      for (const dir of ["ltr", "rtl"] as const) {
        const splitLabel = `split-button (${mode.name}, ${dir})`;
        await page.evaluate(({ dir }) => {
          type SplitInstance = { element: HTMLElement; trailingElement: HTMLElement; destroy: () => void };
          type SplitWindow = MenuWindow & {
            openers: { createSplitButton: (config: Record<string, unknown>) => SplitInstance };
            split?: SplitInstance;
          };
          const state = window as unknown as SplitWindow;
          state.menu?.destroy();
          state.split?.destroy();
          document.body.replaceChildren();
          document.documentElement.dir = dir;
          const host = document.createElement("div");
          host.style.cssText = "position:absolute;left:40px;top:40px";
          document.body.append(host);
          state.split = state.openers.createSplitButton({
            text: "Save",
            items: [
              { id: "a", text: "Save draft" },
              { id: "b", text: "Save template" },
            ],
          });
          host.append(state.split.element);
          state.split.trailingElement.id = "split-trailing";
          state.split.trailingElement.focus();
        }, { dir });

        await page.keyboard.press("Enter");
        await page.waitForFunction(() => {
          const menu = document.querySelector<HTMLElement>(".mtrl-menu");
          const first = menu?.querySelector<HTMLElement>('[data-id="a"]');
          return !!menu && menu.classList.contains("mtrl-menu--visible") && !!first && document.activeElement === first;
        });

        const splitKeyboard = await page.evaluate(() => {
          document.getAnimations().forEach((animation) => animation.finish());
          const menu = document.querySelector<HTMLElement>(".mtrl-menu")!;
          const first = menu.querySelector<HTMLElement>('[data-id="a"]')!;
          const style = getComputedStyle(first);
          const probe = document.createElement("span");
          probe.style.color = "var(--mtrl-sys-color-secondary)";
          document.body.append(probe);
          const secondary = getComputedStyle(probe).color;
          probe.remove();
          return {
            secondary,
            firstFocused: document.activeElement === first,
            focusVisible: first.matches(":focus-visible"),
            outlineStyle: style.outlineStyle,
            outlineWidth: style.outlineWidth,
            outlineOffset: style.outlineOffset,
            outlineColor: style.outlineColor,
            menuFocusVisible: menu.matches(":focus-visible"),
            menuOutlineStyle: getComputedStyle(menu).outlineStyle,
          };
        });

        assert.equal(splitKeyboard.firstFocused, true, `${splitLabel}: Enter must focus the first menu item`);
        assert.equal(splitKeyboard.focusVisible, true, `${splitLabel}: keyboard-opened first item must match :focus-visible`);
        assert.equal(splitKeyboard.outlineStyle, "solid", `${splitLabel}: first item outline-style must be solid`);
        assert.equal(splitKeyboard.outlineWidth, "3px", `${splitLabel}: first item outline-width must be 3px`);
        assert.equal(splitKeyboard.outlineOffset, "-3px", `${splitLabel}: first item outline-offset must be -3px`);
        assert.equal(splitKeyboard.menuFocusVisible, false, `${splitLabel}: menu surface must not match :focus-visible when the first item is focused`);
        assert.equal(splitKeyboard.menuOutlineStyle, "none", `${splitLabel}: menu surface must not show a focus outline when the first item is focused`);
        if (mode.forcedColors === "none") {
          assert.equal(splitKeyboard.outlineColor, splitKeyboard.secondary, `${splitLabel}: first item outline-color must equal resolved --mtrl-sys-color-secondary`);
        } else {
          const [, , , alpha] = parseColour(splitKeyboard.outlineColor);
          assert.ok(alpha > 0, `${splitLabel}: forced-colors first item outline-color must be non-transparent (${splitKeyboard.outlineColor})`);
        }

        await page.keyboard.press("Escape");
        await page.waitForFunction(() => {
          const menu = document.querySelector<HTMLElement>(".mtrl-menu");
          return !menu || !menu.classList.contains("mtrl-menu--visible");
        });

        await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
        await page.click("#split-trailing");
        await page.waitForFunction(() => {
          const menu = document.querySelector<HTMLElement>(".mtrl-menu");
          return !!menu && menu.classList.contains("mtrl-menu--visible") && document.activeElement === menu;
        });

        const splitPointer = await page.evaluate(() => {
          document.getAnimations().forEach((animation) => animation.finish());
          const menu = document.querySelector<HTMLElement>(".mtrl-menu")!;
          const items = Array.from(menu.querySelectorAll<HTMLElement>(".mtrl-menu__item"));
          return {
            menuFocusVisible: menu.matches(":focus-visible"),
            menuOutlineStyle: getComputedStyle(menu).outlineStyle,
            anyItemFocusVisible: items.some((item) => item.matches(":focus-visible")),
            itemOutlines: items.map((item) => getComputedStyle(item).outlineStyle),
          };
        });

        assert.equal(splitPointer.menuFocusVisible, false, `${splitLabel}: pointer-opened split menu surface must not match :focus-visible`);
        assert.equal(splitPointer.menuOutlineStyle, "none", `${splitLabel}: pointer-opened split menu surface must have outline-style none`);
        assert.equal(splitPointer.anyItemFocusVisible, false, `${splitLabel}: pointer open must not leave any item matching :focus-visible`);
        assert.deepEqual(splitPointer.itemOutlines, ["none", "none"], `${splitLabel}: pointer open must leave all items at outline-style none`);

        await page.evaluate(() => {
          (window as unknown as { split?: { destroy: () => void } }).split?.destroy();
          document.documentElement.dir = "";
        });
      }
    }

    assert.notEqual(
      secondaryByMode.light,
      secondaryByMode.dark,
      "light and dark modes must resolve distinct --mtrl-sys-color-secondary focus ring colours",
    );
  } finally {
    await page.emulateMedia({ reducedMotion: "no-preference", forcedColors: "none" });
    await page.evaluate(() => {
      (window as unknown as MenuWindow).menu?.destroy();
      (window as unknown as { split?: { destroy: () => void } }).split?.destroy();
      document.body.replaceChildren();
      document.documentElement.dir = "";
      document.documentElement.removeAttribute("data-theme-mode");
    });
  }
  console.log("Passed packed menu item and surface focus ring: 3dp inward secondary focus ring on keyboard-focused baseline and vertical items, empty menu surfaces, and split-button first items (LTR and RTL) across light, dark and forced-colors modes; no outline on pointer open.");
}

/**
 * A top-layer menu is a popover, and the popover reset that clears its border
 * outranks the forced-colours edge by one class-and-attribute selector. Under
 * forced colours the popover keeps the same 1px edge a menu without the layer
 * draws.
 */
export async function checkMenuForcedColorsBorder(page: Page): Promise<void> {
  await page.emulateMedia({ forcedColors: "active" });
  try {
    const borders = await page.evaluate(async () => {
      document.body.replaceChildren();
      const state = window as unknown as MenuWindow;
      const border = async (layer: "top" | undefined): Promise<[string, string] | null> => {
        const opener = document.createElement("button");
        opener.textContent = "Open";
        document.body.append(opener);
        const menu = state.createMenu({ opener, items: [{ id: "a", text: "Alpha" }], ...(layer ? { layer } : {}) });
        menu.open();
        await new Promise((resolve) => setTimeout(resolve, 300));
        const style = getComputedStyle(menu.element);
        const value: [string, string] = [style.borderTopWidth, style.borderTopStyle];
        menu.destroy();
        opener.remove();
        return value;
      };
      return { flat: await border(undefined), top: await border("top") };
    });
    assert.deepEqual(borders.flat, ["1px", "solid"], "a menu without the layer keeps its forced-colours edge");
    assert.deepEqual(borders.top, ["1px", "solid"], "a top-layer menu keeps its forced-colours edge");
  } finally {
    await page.emulateMedia({ forcedColors: "none" });
    await page.evaluate(() => document.body.replaceChildren());
  }
  console.log("Passed forced-colours border on a top-layer menu popover.");
}
