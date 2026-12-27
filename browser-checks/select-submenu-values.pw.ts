import assert from "node:assert/strict";
import { resolve } from "node:path";

import { engines, test } from "./fixtures";

engines("chromium", "firefox", "webkit");

const dist = resolve(process.env.SELECT_TEST_DIST ?? "dist");

const OPTIONS = [
  { id: "blue", text: "Blue" },
  { id: "green", text: "Green" },
  {
    id: "more",
    text: "More colors",
    hasSubmenu: true,
    submenu: [
      { id: "rose", text: "Rose" },
      { id: "amber", text: "Amber" },
    ],
  },
];

const fixture = `
import createSelect from "./dist/components/select/index.js";
const options = ${JSON.stringify(OPTIONS)};
const changes = [];
const host = document.getElementById("mount");
const select = createSelect({ label: "Color", options });
select.on("change", (e) => changes.push({ value: e.value, text: e.text, id: e.option?.id }));
host.append(select.element);

const initialNested = createSelect({ label: "Initial", options, value: "amber" });
host.append(initialNested.element);

const input = select.element.querySelector("input");
const initialInput = initialNested.element.querySelector("input");

window.__t = {
  select,
  initialNested,
  changes,
  input,
  initialInput,
  options,
};
`;

let server: ReturnType<typeof Bun.serve>;
test.beforeAll(() => {
  server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    async fetch(request) {
      const { pathname } = new URL(request.url);
      if (pathname === "/index.html") {
        return new Response(`<!doctype html>
<html><head>
<link rel="stylesheet" href="/dist/styles.css">
<style>body { padding: 48px; }</style>
</head><body><div id="mount"></div><script type="module" src="/app.js"></script></body></html>`, {
          headers: { "Content-Type": "text/html" },
        });
      }
      if (pathname === "/app.js") {
        return new Response(fixture, { headers: { "Content-Type": "text/javascript" } });
      }
      if (!pathname.startsWith("/dist/")) return new Response(null, { status: 404 });
      const file = resolve(dist, pathname.slice(6));
      if (!file.startsWith(`${dist}/`)) return new Response(null, { status: 404 });
      const content = Bun.file(file);
      if (!(await content.exists())) return new Response(null, { status: 404 });
      return new Response(content);
    },
  });
});
test.afterAll(() => server.stop());

type SubmenuOption = { id: string; text: string; hasSubmenu?: boolean; submenu?: SubmenuOption[] };
type SelectHarness = {
  getValue(): string | null;
  getText(): string | null;
  setValue(v: string): void;
  open(): void;
  close(): void;
  isOpen(): boolean;
  getOptions(): SubmenuOption[];
  setOptions(opts: SubmenuOption[]): void;
};
type TestWindow = {
  __t: {
    initialNested: SelectHarness;
    initialInput: HTMLInputElement;
    select: SelectHarness;
    input: HTMLInputElement;
    changes: Array<{ value: string; text: string; id: string }>;
  };
};

test("select with submenu: setValue, initial value, pointer/keyboard pick, getOptions, setOptions, and top-level parity", async ({ page }) => {
  await page.goto(`${server.url}index.html`);
  await page.waitForFunction(() => Boolean((window as unknown as { __t?: unknown }).__t));

  // 1. Initial config.value targeting a nested submenu option
  const initialState = await page.evaluate(() => {
    const { initialNested, initialInput } = (window as unknown as TestWindow).__t;
    return {
      value: initialNested.getValue(),
      text: initialNested.getText(),
      inputValue: initialInput.value,
    };
  });
  assert.deepEqual(initialState, { value: "amber", text: "Amber", inputValue: "Amber" },
    "initial config.value should resolve a nested submenu option");

  // 2. setValue on a nested submenu option shows its text and marks it selected in the submenu
  const afterSetValue = await page.evaluate(() => {
    const { select, input } = (window as unknown as TestWindow).__t;
    select.setValue("rose");
    return {
      value: select.getValue(),
      text: select.getText(),
      inputValue: input.value,
    };
  });
  assert.deepEqual(afterSetValue, { value: "rose", text: "Rose", inputValue: "Rose" },
    "setValue('rose') should select the nested submenu option");

  // Open menu and submenu to verify the nested option is marked selected
  await page.evaluate(() => {
    (window as unknown as TestWindow).__t.select.open();
  });
  await page.locator('.mtrl-menu__item[data-id="more"]').waitFor({ state: "visible" });
  await page.locator('.mtrl-menu__item[data-id="more"]').click();
  await page.locator('.mtrl-menu--submenu .mtrl-menu__item[data-id="rose"]').waitFor({ state: "visible" });

  const submenuSelectedAfterSetValue = await page.evaluate(() => {
    const rose = document.querySelector('.mtrl-menu--submenu .mtrl-menu__item[data-id="rose"]');
    const amber = document.querySelector('.mtrl-menu--submenu .mtrl-menu__item[data-id="amber"]');
    return {
      roseSelected: rose?.classList.contains("mtrl-menu__item--selected") ?? false,
      roseRole: rose?.getAttribute("role"),
      roseChecked: rose?.getAttribute("aria-checked"),
      amberSelected: amber?.classList.contains("mtrl-menu__item--selected") ?? false,
      amberRole: amber?.getAttribute("role"),
      amberChecked: amber?.getAttribute("aria-checked"),
    };
  });
  assert.deepEqual(submenuSelectedAfterSetValue, {
    roseSelected: true,
    roseRole: "menuitemradio",
    roseChecked: "true",
    amberSelected: false,
    amberRole: "menuitemradio",
    amberChecked: "false",
  }, "submenu should mark the selected nested item as checked menuitemradio");

  // 3. Picking a nested item by pointer sets the value and fires change
  await page.locator('.mtrl-menu--submenu .mtrl-menu__item[data-id="amber"]').click();
  await page.waitForFunction(() => (window as unknown as TestWindow).__t.changes.length === 1);
  const afterPointerPick = await page.evaluate(() => {
    const { select, input, changes } = (window as unknown as TestWindow).__t;
    return {
      value: select.getValue(),
      inputValue: input.value,
      lastChange: changes[changes.length - 1],
    };
  });
  assert.deepEqual(afterPointerPick, {
    value: "amber",
    inputValue: "Amber",
    lastChange: { value: "amber", text: "Amber", id: "amber" },
  }, "pointer pick in submenu should set value and fire change");

  // Wait for the closed submenu's exit animation to remove it from the DOM
  await page.waitForFunction(() => document.querySelectorAll(".mtrl-menu--submenu").length === 0);

  // 4. Picking a nested item by keyboard sets the value and fires change
  await page.evaluate(() => {
    (window as unknown as TestWindow).__t.input.focus();
  });
  await page.keyboard.press("ArrowDown");
  await page.locator(".mtrl-select__menu.mtrl-menu--visible").waitFor({ state: "visible" });
  await page.waitForFunction(() => {
    const menu = document.querySelector(".mtrl-select__menu.mtrl-menu--visible");
    return Boolean(menu && menu.contains(document.activeElement));
  });
  // Step down until focus reaches "More colors"
  for (let i = 0; i < 4; i++) {
    const activeId = await page.evaluate(() => document.activeElement?.getAttribute("data-id"));
    if (activeId === "more") break;
    await page.keyboard.press("ArrowDown");
  }
  assert.equal(await page.evaluate(() => document.activeElement?.getAttribute("data-id")), "more",
    "ArrowDown should focus the submenu opener 'More colors'");
  await page.keyboard.press("ArrowRight");
  await page.locator('.mtrl-menu--submenu .mtrl-menu__item[data-id="rose"]').waitFor({ state: "visible" });
  await page.waitForFunction(() => document.activeElement?.getAttribute("data-id") === "rose");
  await page.keyboard.press("Enter");
  await page.waitForFunction(() => (window as unknown as TestWindow).__t.changes.length === 2);
  const afterKeyboardPick = await page.evaluate(() => {
    const { select, input, changes } = (window as unknown as TestWindow).__t;
    return {
      value: select.getValue(),
      inputValue: input.value,
      lastChange: changes[changes.length - 1],
    };
  });
  assert.deepEqual(afterKeyboardPick, {
    value: "rose",
    inputValue: "Rose",
    lastChange: { value: "rose", text: "Rose", id: "rose" },
  }, "keyboard pick in submenu should set value and fire change");

  // 5. getOptions clones nested submenus and setOptions preserves/clears nested selection
  const optionsCheck = await page.evaluate(() => {
    const { select } = (window as unknown as TestWindow).__t;
    const copy = select.getOptions();
    const more = copy.find((o) => o.id === "more")!;
    const nestedIdsBefore = more.submenu?.map((o) => o.id);
    more.submenu![0]!.text = "Mutated text";
    more.submenu!.push({ id: "mutated", text: "Mutated" });
    const afterCopy = select.getOptions().find((o) => o.id === "more");
    const nestedIdsAfter = afterCopy?.submenu?.map((o) => o.id);
    const roseTextAfterMutation = afterCopy?.submenu?.[0]?.text;
    select.setValue("rose");
    const selectedTextAfterMutation = select.getText();

    // setOptions keeping "rose" preserves selection
    select.setOptions([
      { id: "blue", text: "Blue" },
      { id: "more", text: "More colors", hasSubmenu: true, submenu: [{ id: "rose", text: "Rose" }] },
    ]);
    const keptValue = select.getValue();

    // setOptions removing "rose" clears selection
    select.setOptions([
      { id: "blue", text: "Blue" },
      { id: "more", text: "More colors", hasSubmenu: true, submenu: [{ id: "teal", text: "Teal" }] },
    ]);
    const clearedValue = select.getValue();

    return { nestedIdsBefore, nestedIdsAfter, roseTextAfterMutation, selectedTextAfterMutation, keptValue, clearedValue };
  });
  assert.deepEqual(optionsCheck, {
    nestedIdsBefore: ["rose", "amber"],
    nestedIdsAfter: ["rose", "amber"],
    roseTextAfterMutation: "Rose",
    selectedTextAfterMutation: "Rose",
    keptValue: "rose",
    clearedValue: null,
  }, "getOptions should clone nested submenus and option objects, and setOptions should preserve or clear nested selection");

  // 6. Top-level selection still works unchanged and leaves submenu items as menuitem
  await page.evaluate(() => {
    const { select } = (window as unknown as TestWindow).__t;
    select.setValue("blue");
    select.open();
  });
  await page.locator('.mtrl-menu__item[data-id="more"]').waitFor({ state: "visible" });
  await page.locator('.mtrl-menu__item[data-id="more"]').click();
  await page.locator('.mtrl-menu--submenu .mtrl-menu__item[data-id="teal"]').waitFor({ state: "visible" });
  const topLevelState = await page.evaluate(() => {
    const blue = document.querySelector('.mtrl-menu:not(.mtrl-menu--submenu) .mtrl-menu__item[data-id="blue"]');
    const teal = document.querySelector('.mtrl-menu--submenu .mtrl-menu__item[data-id="teal"]');
    return {
      blueSelected: blue?.classList.contains("mtrl-menu__item--selected") ?? false,
      blueRole: blue?.getAttribute("role"),
      blueChecked: blue?.getAttribute("aria-checked"),
      tealSelected: teal?.classList.contains("mtrl-menu__item--selected") ?? false,
      tealRole: teal?.getAttribute("role"),
      tealChecked: teal?.getAttribute("aria-checked"),
    };
  });
  assert.deepEqual(topLevelState, {
    blueSelected: true,
    blueRole: "menuitemradio",
    blueChecked: "true",
    tealSelected: false,
    tealRole: "menuitem",
    tealChecked: null,
  }, "top-level selection should mark top level as menuitemradio and leave submenu items as menuitem");
});

test("submenu select replays ArrowDown presses typed before the menu finishes opening (#2309)", async ({ page }) => {
  await page.goto(`${server.url}index.html`);
  await page.waitForFunction(() => Boolean((window as unknown as TestWindow).__t?.select));

  // Ensure the menu chunk is loaded, then hold open timers before pressing ArrowDown.
  await page.evaluate(async () => {
    const { select, input } = (window as unknown as TestWindow).__t;
    input.focus();
    await new Promise((r) => setTimeout(r, 50));
    const origSetTimeout = window.setTimeout.bind(window);
    const origClearTimeout = window.clearTimeout.bind(window);
    const held = new Map<number, () => void>();
    let nextId = 900_000;
    let holding = true;
    (window as unknown as Record<string, unknown>).__releaseOpenTimers = () => {
      holding = false;
      window.setTimeout = origSetTimeout;
      window.clearTimeout = origClearTimeout;
      const pending = [...held.values()];
      held.clear();
      for (const fn of pending) origSetTimeout(fn, 0);
    };
    window.setTimeout = ((fn: TimerHandler, delay?: number, ...args: unknown[]) => {
      if (holding && typeof fn === "function") {
        const id = ++nextId;
        held.set(id, () => fn(...args));
        return id;
      }
      return origSetTimeout(fn, delay, ...args);
    }) as typeof window.setTimeout;
    window.clearTimeout = ((id?: number) => {
      if (id !== undefined && held.delete(id)) return;
      origClearTimeout(id);
    }) as typeof window.clearTimeout;
    select.close();
  });

  // 1. Open via ArrowDown while showTimer/focusTimer are held open.
  await page.keyboard.press("ArrowDown");
  const openState = await page.evaluate(() => {
    const { select } = (window as unknown as TestWindow).__t;
    const menu = document.querySelector<HTMLElement>(".mtrl-select__menu");
    return {
      isOpen: select.isOpen(),
      hasVisibleClass: menu?.classList.contains("mtrl-menu--visible") ?? false,
    };
  });
  assert.equal(openState.isOpen, true, "ArrowDown should open the submenu select");
  assert.equal(openState.hasVisibleClass, false, "showTimer should still be held before visible class");

  // 2. Press two fast ArrowDown keys while the menu is open but not yet shown/focused.
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowDown");

  // 3. Release the held open timers so showTimer + focusTimer run and replay queued keys.
  await page.evaluate(() => {
    (window as unknown as { __releaseOpenTimers: () => void }).__releaseOpenTimers();
  });
  await page.locator(".mtrl-select__menu.mtrl-menu--visible").waitFor({ state: "visible" });
  await page.waitForFunction(() => {
    const menu = document.querySelector(".mtrl-select__menu.mtrl-menu--visible");
    return Boolean(menu && menu.contains(document.activeElement));
  });

  const activeId = await page.evaluate(() => document.activeElement?.getAttribute("data-id"));
  assert.equal(activeId, "more", "two queued ArrowDown presses after open should land on 'more' (blue -> green -> more)");

  // Verify the submenu can be opened and selected right after replay.
  await page.keyboard.press("ArrowRight");
  await page.locator('.mtrl-menu--submenu .mtrl-menu__item[data-id="rose"]').waitFor({ state: "visible" });
  await page.waitForFunction(() => document.activeElement?.getAttribute("data-id") === "rose");
  await page.keyboard.press("Enter");
  await page.waitForFunction(() => (window as unknown as TestWindow).__t.changes.length === 1);
  assert.equal(
    await page.evaluate(() => (window as unknown as TestWindow).__t.select.getValue()),
    "rose",
    "selecting 'rose' after replayed ArrowDown navigation should commit the value",
  );
});

void dist;
