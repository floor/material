import assert from "node:assert/strict";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { settle } from "../scripts/browser-settle";
import { engines, test } from "./fixtures";
import type * as Material from "../src";
import type { renderElement as render } from "../src/ssr";

const dist = resolve(import.meta.dir, "../dist");
const compatCss = "/dist/compat/3.16.css";

type CompatWindow = Window & {
  compatMaterial: typeof Material;
  defineCompatElements: () => Promise<void>;
};

engines("chromium", "webkit");

for (const includeCompat of [false, true]) {
  test(includeCompat ? "material compat" : "material compat @core", async ({ context, browserName: engine }) => {
    if (!includeCompat) {
      for (const path of ["styles.css", "styles/base.css", "elements/css/top-app-bar.css", "elements/css/tabs.css", "elements/css/chips.css"]) {
        assert(!(await Bun.file(resolve(dist, path)).text()).includes("data-material-compat"), `${path} excludes the migration rules`);
      }
    }
    if (includeCompat) await import(pathToFileURL(resolve(dist, "compat/3.16-elements.js")).href);
    const { renderElement } = await import(pathToFileURL(resolve(dist, "ssr/index.js")).href) as { renderElement: typeof render };
    const server = Bun.serve({
      hostname: "127.0.0.1",
      port: 0,
      fetch(request) {
        const path = new URL(request.url).pathname;
        if (path === "/") {
          return new Response(`<!doctype html>
        <html lang="en" data-theme="baseline">
        <link rel="stylesheet" href="/dist/styles.css">
        <link rel="stylesheet" href="/dist/elements/preupgrade.css">
        ${includeCompat ? `<link rel="stylesheet" href="${compatCss}">` : ""}
        <style>body { margin: 16px } .app-bar-frame { position: relative; height: 120px; }</style>
        <div data-material-compat="3.16" class="app-bar-frame" id="ssr">
          ${renderElement("m-app-bar", { headline: "Server", type: "medium", "no-scroll": true })}
        </div>
        <div id="current"></div><div id="previous" data-material-compat="3.16"></div>
        <script type="module">
          import * as api from "/dist/index.js";
          window.compatMaterial = api;
          window.defineCompatElements = async () => {
            await Promise.all([
              ${includeCompat ? 'import("/dist/compat/3.16-elements.js"),' : ""}
              import("/dist/elements/css/top-app-bar.js"),
              import("/dist/elements/css/icon-button.js"),
              import("/dist/elements/css/split-button.js"),
              import("/dist/elements/css/snackbar.js"),
              import("/dist/elements/css/card.js"),
              import("/dist/elements/css/chips.js"),
              import("/dist/elements/css/checkbox.js"),
              import("/dist/elements/css/drawer.js"),
              import("/dist/elements/css/list.js"),
              import("/dist/elements/css/timepicker.js"),
            ]);
            const { defineAppBar, defineIconButton, defineSplitButton, defineSnackbar, defineCard, defineChips, defineCheckbox, defineNavigationDrawer, defineList, defineTimepicker } = await import("/dist/elements/index.js");
            defineAppBar();
            defineIconButton();
            defineSplitButton();
            defineSnackbar();
            defineCard();
            defineChips();
            defineCheckbox();
            defineNavigationDrawer();
            defineList();
            defineTimepicker();
          };
        </script>`, { headers: { "Content-Type": "text/html" } });
        }
        if (!path.startsWith("/dist/")) return new Response(null, { status: 404 });
        const file = resolve(dist, path.slice("/dist/".length));
        if (!file.startsWith(dist + "/")) return new Response(null, { status: 404 });
        return new Response(Bun.file(file));
      },
    });

    try {
  const page = await context.newPage();
  const errors: string[] = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.goto(`http://127.0.0.1:${server.port}/`);
  const srTitleInset = () => page.locator("#ssr m-app-bar").evaluate(host => {
    const bar = host.shadowRoot!.querySelector(".mtrl-top-app-bar")!;
    const headline = bar.querySelector(".mtrl-top-app-bar__headline")!;
    return headline.getBoundingClientRect().left - bar.getBoundingClientRect().left;
  });
  const beforeUpgrade = await srTitleInset();
  const listEdges = () => page.evaluate(() => Array.from(document.querySelectorAll("m-list"), host => {
    const root = host.shadowRoot?.querySelector(".mtrl-list") ?? host;
    const box = root.getBoundingClientRect();
    const rows = host.shadowRoot?.querySelector(".mtrl-list__content") ?? host;
    return Array.from(rows.children, child => {
      const rect = child.getBoundingClientRect();
      return [rect.left - box.left, box.right - rect.right];
    });
  }));
  await page.evaluate(() => {
    for (const zone of ["current", "previous"]) {
      for (const padding of [undefined, "true", "false"]) {
        const host = document.createElement("m-list");
        if (padding !== undefined) host.setAttribute("padding", padding);
        host.innerHTML = '<m-list-item>Row</m-list-item><m-list-item kind="divider"></m-list-item>' +
          '<m-list-item kind="divider" inset></m-list-item>';
        document.getElementById(zone)!.append(host);
      }
    }
  });
  const beforeLists = await listEdges();
  const nestedInsets = await page.evaluate(() => {
    const outer = document.createElement("m-list");
    outer.innerHTML = '<m-list-item><m-list padding="true"><m-list-item>Nested</m-list-item></m-list></m-list-item>';
    document.getElementById("previous")!.append(outer);
    const inner = outer.querySelector("m-list")!;
    const measure = () => inner.firstElementChild!.getBoundingClientRect().left - inner.getBoundingClientRect().left;
    const standard = measure();
    inner.style.setProperty("--mtrl-list-padding-inline", "16px");
    const custom = measure();
    outer.remove();
    return [standard, custom];
  });
  assert.deepEqual(nestedInsets, [8, 16], "nested explicit list padding before definition");
  const hydrated = await page.evaluate(async () => {
    const host = document.querySelector("#ssr m-app-bar")!;
    const root = host.shadowRoot;
    await (window as unknown as CompatWindow).defineCompatElements();
    await new Promise(requestAnimationFrame);
    return root === host.shadowRoot;
  });
  const afterUpgrade = await srTitleInset();
  const expectedLists = [8, 8, 0, includeCompat ? 0 : 8, 8, 0].map(inset =>
    [[inset, inset], [0, 0], [inset + 16, inset + 16]]);
  assert.deepEqual(beforeLists, expectedLists, "list edges before definition");
  assert.deepEqual(await listEdges(), expectedLists, "list edges after definition");
  await page.evaluate(() => document.querySelectorAll("m-list").forEach(host => host.remove()));

  const checkboxReadings = await page.evaluate(() => {
    const { createCheckbox } = (window as unknown as CompatWindow).compatMaterial;
    const readings = [];
    for (const zone of ["current", "previous"] as const) {
      const fixture = document.createElement("section");
      document.getElementById(zone)!.append(fixture);
      for (const api of ["factory", "element"] as const) {
        for (const state of ["checked", "indeterminate", "disabled"] as const) {
          let root: ParentNode;
          if (api === "factory") {
            const checkbox = createCheckbox({ checked: state !== "indeterminate", disabled: state === "disabled" });
            fixture.append(checkbox.element);
            if (state === "indeterminate") checkbox.setIndeterminate(true);
            root = checkbox.element;
          } else {
            const checkbox = document.createElement("m-checkbox");
            checkbox.toggleAttribute("checked", state !== "indeterminate");
            checkbox.toggleAttribute("disabled", state === "disabled");
            fixture.append(checkbox);
            if (state === "indeterminate") checkbox.indeterminate = true;
            root = checkbox.shadowRoot!;
          }
          const icon = root.querySelector(".mtrl-checkbox__icon")!;
          const style = getComputedStyle(icon);
          const layer = getComputedStyle(icon, "::before");
          readings.push({ zone, api, state, border: style.borderTopWidth, layer: [layer.width, layer.height] });
        }
      }
      fixture.remove();
    }
    return readings;
  });
  for (const { zone, api, state, border, layer } of checkboxReadings) {
    const label = `${engine} checkbox ${zone}/${api}/${state}`;
    assert.equal(border, includeCompat && zone === "previous" ? "2px" : "0px", `${label}: selected outline width`);
    assert.deepEqual(layer, ["40px", "40px"], `${label}: selected state layer size`);
  }
  console.log(`${engine}: checkbox outlines and 40px state layers passed in both zones`);

  const chipCases = await page.evaluate(() => {
    const { createChips } = (window as unknown as CompatWindow).compatMaterial;
    const cases = [];
    for (const zone of ["current", "previous"] as const) {
      for (const api of ["factory", "element"] as const) {
        for (const variant of ["filter", "input"] as const) {
          const id = `compat-${zone}-${api}-${variant}`;
          const fixture = document.createElement("section");
          fixture.id = id;
          const before = document.createElement("button");
          before.textContent = "Before chip";
          fixture.append(before);
          if (api === "factory") {
            const set = createChips({ chips: [{ type: variant, label: variant, selected: true }] });
            fixture.append(set.element);
          } else {
            const set = document.createElement("m-chips");
            const chip = document.createElement("m-chip");
            chip.setAttribute("variant", variant);
            chip.setAttribute("value", variant);
            chip.setAttribute("selected", "");
            chip.textContent = variant;
            set.append(chip);
            fixture.append(set);
          }
          document.getElementById(zone)!.append(fixture);
          cases.push({ id, zone, variant });
        }
      }
    }
    return cases;
  });
  const chipReadings = [];
  for (const { id, zone, variant } of chipCases) {
    const fixture = page.locator(`#${id}`);
    const chip = fixture.locator(`.mtrl-chip--${variant}`);
    const action = chip.locator(".mtrl-chip__action");
    const readChip = () => chip.evaluate(element => {
      const corners = (style: CSSStyleDeclaration) =>
        [style.borderTopLeftRadius, style.borderTopRightRadius, style.borderBottomRightRadius, style.borderBottomLeftRadius].map(Number.parseFloat);
      const { width, height } = element.getBoundingClientRect();
      // A filter chip focuses its cell, while a two-action input chip focuses
      // the primary button and leaves the cell-level pseudo-element inactive.
      const owner = element.hasAttribute("tabindex") ? element : element.querySelector(".mtrl-chip__action")!;
      return {
        selected: element.classList.contains("mtrl-chip--selected"),
        focusVisible: owner.matches(":focus-visible"),
        corners: corners(getComputedStyle(element)),
        ring: owner === element ? corners(getComputedStyle(element, "::before")) : null,
        outline: getComputedStyle(element).outlineWidth,
        cap: Math.min(width, height) / 2,
      };
    });
    await fixture.getByRole("button", { name: "Before chip" }).focus();
    await page.keyboard.press("Tab");
    const selected = await readChip();
    await action.click();
    const resting = await readChip();
    await action.click();
    const reselected = await readChip();
    console.log(`${engine} ${id}: corners ${selected.corners.join("/")}px, focus ring ${selected.ring ? `${selected.ring.join("/")}px` : "on action"}, outlines ${[selected.outline, resting.outline, reselected.outline].join("/")}`);
    chipReadings.push({ id, zone, variant, selected, resting, reselected });
    await fixture.evaluate(element => element.remove());
  }
  const outlineFailures: string[] = [];
  for (const { id, zone, variant, selected, resting, reselected } of chipReadings) {
    assert.equal(selected.focusVisible, true, `${id}: keyboard focus is on the chip or its action`);
    assert.equal(selected.ring !== null, variant === "filter", `${id}: focus ring path`);
    assert.deepEqual([selected.selected, resting.selected, reselected.selected], [true, false, true], id);
    const restingCorner = includeCompat && zone === "previous" ? 8 : 12;
    assert.deepEqual(resting.corners, Array(4).fill(restingCorner), `${id}: deselected corners`);
    const selectedOutline = includeCompat && zone === "previous" ? "1px" : "0px";
    const actual = [selected.outline, resting.outline, reselected.outline].join("/");
    const expected = `${selectedOutline}/1px/${selectedOutline}`;
    if (actual !== expected) outlineFailures.push(`${id}: ${actual} instead of ${expected}`);
  }
  for (const { id, zone, selected, reselected } of chipReadings) {
    if (includeCompat && zone === "previous") continue;
    assert(selected.corners.every(radius => radius >= selected.cap) &&
      reselected.corners.every(radius => radius >= reselected.cap), `${id}: selected corners stay full`);
    if (selected.ring) assert(selected.ring.every(radius => radius >= selected.cap + 5), `${id}: the focus corners stay full`);
  }
  console.log(`${engine}: default selected chip pill and focus ring passed`);
  if (includeCompat) {
    for (const { id, zone, selected, reselected } of chipReadings) {
      if (zone !== "previous") continue;
      assert.deepEqual([selected.corners, selected.ring, reselected.corners],
        [[8, 8, 8, 8], selected.ring ? [13, 13, 13, 13] : null, [8, 8, 8, 8]], `${id}: 3.16 selected corners and focus ring`);
    }
    console.log(`${engine}: 3.16 selected chip corners and focus ring passed`);
  }
  assert.deepEqual(outlineFailures, [], "selected chip outline widths follow the 3.16 opt-in");

  const settings = [
    { root: "current", explicit: false, oldOptions: false },
    { root: "previous", explicit: false, oldOptions: false },
    { root: "previous", explicit: true, oldOptions: false },
    { root: "current", explicit: true, oldOptions: true },
  ];
  const results = [];
  for (const settingsAtMount of settings) {
    results.push(await page.evaluate(async ({ root, explicit, oldOptions }) => {
      const { createAppBar, createIconButton, createSplitButton, createSnackbar, createTabs,
        createList, createSelect, createTooltip, createTimePicker } = (window as unknown as CompatWindow).compatMaterial;
      const parent = document.getElementById(root)!;
      const row = document.createElement("section");
      parent.append(row);
      const icon = '<svg viewBox="0 0 24 24"><path d="M4 4h16v16H4z"/></svg>';
      const frame = document.createElement("div");
      frame.className = "app-bar-frame";
      row.append(frame);
      const bar = createAppBar({ title: "Trips", scrollable: false, insetLayout: explicit ? (oldOptions ? "wide" : "standard") : undefined });
      const action = createIconButton({ icon, ariaLabel: "Back" }).element;
      bar.addLeadingElement(action);
      frame.append(bar.element);
      const edge = action.getBoundingClientRect();
      const inset = edge.left - bar.element.getBoundingClientRect().left;

      const split = createSplitButton({ text: "Save", chevronAlignment: explicit ? (oldOptions ? "center" : "optical") : undefined });
      row.append(split.element);
      const arrow = split.trailingElement.querySelector("svg")!.getBoundingClientRect();
      const trail = split.trailingElement.getBoundingClientRect();
      const offset = arrow.left + arrow.width / 2 - trail.left - trail.width / 2;

      const snackbar = createSnackbar({ message: "Saved", dismissible: true, compactClose: explicit ? oldOptions : undefined });
      row.append(snackbar.element);
      snackbar.show();
      const close = parseFloat(getComputedStyle(snackbar.closeButton!).width);
      const tabs = createTabs({ tabs: [{ text: "Trips", value: "trips", state: "active" }] });
      row.append(tabs.element);
      if (explicit) {
        tabs.element.style.setProperty("--mtrl-tabs-container-color", oldOptions ? "transparent" : "rgb(12, 34, 56)");
        tabs.element.style.setProperty("--mtrl-tabs-label-line-height", oldOptions ? "1.2" : "20px");
      }
      const tabColor = getComputedStyle(tabs.element).backgroundColor;
      const label = tabs.element.querySelector<HTMLElement>(".mtrl-button__text");
      if (!label) throw new Error("the tab has a label");
      const lineHeight = parseFloat(getComputedStyle(label).lineHeight) / parseFloat(getComputedStyle(label).fontSize);

      const list = createList({ variant: "segmented", tone: explicit ? (oldOptions ? "surface-container" : "surface") : undefined, items: [{ id: "one", text: "One" }] });
      row.append(list.element);
      const item = list.element.querySelector(".mtrl-list__item")!;
      const listColor = getComputedStyle(item).backgroundColor;

      const menuContainer = document.createElement("div");
      if (root === "current") menuContainer.setAttribute("data-material-compat", "3.16");
      document.body.append(menuContainer);
      const select = createSelect({
        label: "Plan", options: [{ id: "one", text: "One" }],
        popupSurface: explicit ? (oldOptions ? "expressive" : "baseline") : undefined,
        menu: { container: menuContainer },
      });
      row.append(select.element);
      select.open();
      let popup: HTMLElement | null = null;
      const timeout = performance.now() + 2000;
      while (!popup && performance.now() < timeout) {
        await new Promise(requestAnimationFrame);
        popup = menuContainer.querySelector(".mtrl-select__menu.mtrl-menu--visible");
      }
      if (!popup) throw new Error("the select did not open in its portal");
      const firstRadius = Number.parseFloat(getComputedStyle(popup).borderTopLeftRadius);
      // Include the expressive menu's existing corner transition.
      await Promise.allSettled(popup.getAnimations().map(animation => animation.finished));
      const radius = parseFloat(getComputedStyle(popup).borderTopLeftRadius);
      select.close();

      const anchor = document.createElement("button");
      anchor.textContent = "Tooltip anchor";
      row.append(anchor);
      anchor.scrollIntoView({ block: "center" });
      const tip = createTooltip({ text: "Tip", showDelay: 0, caret: explicit ? oldOptions : undefined }).setTarget(anchor);
      tip.show(true);
      const caret = !!tip.element.querySelector(".mtrl-tooltip__arrow");
      tip.destroy();

      const picker = createTimePicker({ title: "Time", value: "09:00", dialSpring: explicit ? (oldOptions ? "default-spatial" : "fast-spatial") : undefined });
      row.append(picker.element);
      picker.open();
      const dial = picker.dialogElement.querySelector<HTMLElement>(".mtrl-time-picker__dial-face")!;
      const hour = dial.querySelector('[role="option"]')!;
      hour.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, key: "Enter" }));
      const duration = parseFloat(getComputedStyle(dial).transitionDuration) * 1000;
      picker.destroy();

      const pixel = (color: string) => {
        const canvas = document.createElement("canvas");
        const ctx = canvas.getContext("2d")!;
        ctx.fillStyle = color;
        ctx.fillRect(0, 0, 1, 1);
        return String(ctx.getImageData(0, 0, 1, 1).data);
      };
      const color = (role: string) => getComputedStyle(row).getPropertyValue("--mtrl-sys-color-" + role).trim();
      const measured = {
        edge: edge.width, inset, offset, close,
        tabs: pixel(tabColor) === pixel("transparent") ? "transparent"
          : pixel(tabColor) === pixel(color("surface")) ? "surface" : tabColor,
        lineHeight: Math.round(lineHeight * 100) / 100,
        list: pixel(listColor) === pixel(color("surface-container")) ? "surface-container"
          : pixel(listColor) === pixel(color("surface")) ? "surface" : listColor,
        firstRadius, radius, caret, duration,
      };
      row.remove();
      menuContainer.remove();
      snackbar.destroy();
      select.destroy();
      return measured;
    }, settingsAtMount));
  }
  const moved = await page.evaluate(async data => {
    const { createTooltip, createTimePicker } = (window as unknown as CompatWindow).compatMaterial;
    const legacy = document.getElementById("previous")!;
    const standard = document.getElementById("current")!;
    const outer = document.createElement("div");
    const shadow = outer.attachShadow({ mode: "open" });
    const slot = document.createElement("slot");
    shadow.append(slot);
    const split = document.createElement("m-split-button");
    split.setAttribute("label", "Save");
    outer.append(split);
    legacy.append(outer);

    const offset = () => {
      const button = split.shadowRoot!.querySelector(".mtrl-split-button__trailing")!.getBoundingClientRect();
      const icon = split.shadowRoot!.querySelector(".mtrl-split-button__chevron")!.getBoundingClientRect();
      return icon.left + icon.width / 2 - button.left - button.width / 2;
    };
    const offsets = [offset()];
    standard.append(outer);
    offsets.push(offset());
    standard.setAttribute("data-material-compat", "unknown");
    offsets.push(offset());
    standard.setAttribute("data-material-compat", "3.16");
    offsets.push(offset());
    split.setAttribute("chevron-alignment", "optical");
    offsets.push(offset());
    standard.removeAttribute("data-material-compat");

    const scoped = document.createElement("div");
    scoped.setAttribute("data-material-compat", "3.16");
    scoped.append(slot);
    shadow.append(scoped);
    const css = document.createElement("link");
    css.rel = "stylesheet";
    css.href = data.compat ? data.css : "/dist/styles/split-button.css";
    shadow.append(css);
    await new Promise<void>((resolve, reject) => {
      css.addEventListener("load", () => resolve(), { once: true });
      css.addEventListener("error", () => reject(new Error("shadow stylesheet failed")), { once: true });
    });
    split.removeAttribute("chevron-alignment");
    offsets.push(offset());

    const anchor = document.createElement("button");
    anchor.textContent = "Nested tooltip";
    outer.append(anchor);
    anchor.scrollIntoView({ block: "center" });
    const tip = createTooltip({ text: "Tip", showDelay: 0 }).setTarget(anchor);
    const measureTip = () => {
      tip.show(true);
      return [!!tip.element.querySelector(".mtrl-tooltip__arrow"),
        Math.round(parseFloat(tip.element.style.top) - anchor.getBoundingClientRect().bottom)];
    };
    const tips = [measureTip()];
    standard.append(anchor);
    anchor.scrollIntoView({ block: "center" });
    tips.push(measureTip());
    tip.destroy();

    const picker = createTimePicker({ title: "Time", value: "09:00", container: document.body });
    outer.append(picker.element);
    picker.open();
    const animate = () => {
      const dial = picker.dialogElement.querySelector(".mtrl-time-picker__dial-face")!;
      const option = dial.querySelector('[role="option"]')!;
      option.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, key: "Enter" }));
      return parseFloat(getComputedStyle(dial).transitionDuration) * 1000;
    };
    const springs = [animate()];
    standard.append(picker.element);
    springs.push(animate());
    picker.destroy();

    const snackbar = document.createElement("m-snackbar") as HTMLElement & { compactClose: boolean };
    snackbar.setAttribute("message", "Saved");
    snackbar.setAttribute("dismissible", "");
    legacy.append(snackbar);
    const buttonWidth = () => parseFloat(getComputedStyle(snackbar.shadowRoot!.querySelector(".mtrl-snackbar__close")!).width);
    const closeWidths = [buttonWidth()];
    snackbar.setAttribute("compact-close", "false");
    closeWidths.push(buttonWidth());
    snackbar.compactClose = true;
    closeWidths.push(buttonWidth());

    return { offsets, tips, springs, closeWidths };
  }, { compat: includeCompat, css: compatCss });
  const changedLooks = await page.evaluate(() => {
    const { createCard, createDrawer, createList } = (window as unknown as CompatWindow).compatMaterial;
    const current = document.getElementById("current")!;
    const previous = document.getElementById("previous")!;
    const drawerFactory = () => createDrawer({
      open: true, items: [{ id: "home", label: "Home", active: true }, { id: "profile", label: "Profile" }],
    }).element;
    const drawerElement = () => {
      const host = document.createElement("m-navigation-drawer");
      host.setAttribute("value", "home");
      host.setAttribute("open", "");
      host.innerHTML = '<m-navigation-drawer-item value="home">Home</m-navigation-drawer-item><m-navigation-drawer-item value="profile">Profile</m-navigation-drawer-item>';
      return host;
    };
    const drawerWeights = [drawerFactory, drawerElement].map(create => {
      const drawer = create();
      const weights = () => ["home", "profile"].map(id => getComputedStyle(
        (drawer.shadowRoot ?? drawer).querySelector(`[data-id="${id}"] .mtrl-drawer__item-label`)!,
      ).fontWeight);
      current.append(drawer);
      const outside = weights();
      previous.append(drawer);
      const inside = weights();
      drawer.style.setProperty("--mtrl-drawer-selected-label-weight", "600");
      const explicit = weights();
      drawer.remove();
      return { outside, inside, explicit };
    });

    const spacings = [undefined, "uniform", "lines"] as const;
    const listSpacing = [false, true].map(element => [current, previous].flatMap(ancestor =>
      spacings.map(rowSpacing => {
        const host = element ? document.createElement("m-list") : createList({
          variant: "segmented", rowSpacing, items: [
            { id: "one", text: "One" }, { id: "two", text: "Two", supportingText: "Supporting text" },
            { id: "three", text: "Three", overline: "Overline", supportingText: "Supporting text" },
          ],
        }).element;
        if (element) {
          host.setAttribute("variant", "segmented");
          if (rowSpacing) host.setAttribute("row-spacing", rowSpacing);
          host.innerHTML = '<m-list-item>One</m-list-item><m-list-item supporting-text="Supporting text">Two</m-list-item><m-list-item overline="Overline" supporting-text="Supporting text">Three</m-list-item>';
        }
        ancestor.append(host);
        const padding = Array.from((host.shadowRoot ?? host).querySelectorAll(".mtrl-list__item"), item =>
          Number.parseFloat(getComputedStyle(item).paddingBlockStart));
        host.remove();
        return padding;
      }),
    ));

    const listInsets = [false, true].map(element => [current, previous].flatMap(ancestor =>
      [undefined, true, false].map(padding => {
        const host = element ? document.createElement("m-list") : createList({
          padding, items: [{ id: "one", text: "One" }],
        }).element;
        if (element) {
          if (padding !== undefined) host.setAttribute("padding", String(padding));
          host.innerHTML = "<m-list-item>One</m-list-item>";
        }
        ancestor.append(host);
        const row = (host.shadowRoot ?? host).querySelector(".mtrl-list__item")!;
        const inset = row.getBoundingClientRect().left - host.getBoundingClientRect().left;
        host.remove();
        return inset;
      }),
    ));

    const cardRipples = [false, true].map(element => [undefined, true, false].map(ripple => {
      const host = element ? document.createElement("m-card") : createCard({ clickable: true, ripple }).element;
      if (element) {
        host.setAttribute("clickable", "");
        if (ripple === true) host.setAttribute("ripple", "");
        if (ripple === false) host.setAttribute("no-ripple", "");
      }
      const press = (ancestor: HTMLElement) => {
        ancestor.append(host);
        const card = host.shadowRoot?.querySelector(".mtrl-card") ?? host;
        card.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, composed: true }));
        const wave = !!card.querySelector(".mtrl-ripple-wave.active:not(.fade-out)");
        card.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, composed: true }));
        return wave;
      };
      const waves = [press(current), press(previous), press(current)];
      host.remove();
      return waves;
    }));
    const factory = createCard({ variant: "filled", clickable: true, content: { text: "Factory card" } }).element;
    factory.id = "compat-pressed-factory";
    const element = document.createElement("m-card");
    element.id = "compat-pressed-element";
    element.setAttribute("clickable", "");
    element.setAttribute("variant", "filled");
    element.textContent = "Element card";
    previous.append(factory, element);
    return { drawerWeights, listSpacing, listInsets, cardRipples };
  });
  const pressedCards = [];
  const mountedBeforePress = [];
  const factoryTarget = "#compat-pressed-factory";
  const elementTarget = "#compat-pressed-element";
  for (const [target, card] of [[factoryTarget, factoryTarget], [elementTarget, `${elementTarget} .mtrl-card`]]) {
    const pressed = page.locator(card);
    mountedBeforePress.push(await pressed.evaluate(node => !!node.querySelector(".mtrl-ripple")));
    await pressed.hover();
    await page.mouse.down();
    pressedCards.push(await settle(page, {
      target,
      read: () => pressed.evaluate(card => ({
        wave: !!card.querySelector(".mtrl-ripple-wave"),
        layer: Number.parseFloat(getComputedStyle(card, "::before").opacity),
      })),
    }));
    await page.mouse.up();
  }
  await page.setViewportSize({ width: 600, height: 680 });
  const sectionAndBar = await page.evaluate(() => {
    const { createAppBar, createDrawer } = (window as unknown as CompatWindow).compatMaterial;
    const current = document.getElementById("current")!;
    const previous = document.getElementById("previous")!;
    const icon = '<svg viewBox="0 0 24 24" width="24" height="24"><path d="M4 4h16v16H4z"/></svg>';
    const barSettings = [[current, undefined], [previous, undefined], [previous, "standard"]] as const;
    const bars = barSettings.map(([scope, insetLayout]) => (["small", "medium", "large"] as const).map(type => {
      const bar = createAppBar({ type, title: "Trips", scrollable: false, insetLayout });
      const leading = document.createElement("button");
      leading.innerHTML = icon;
      bar.addLeadingElement(leading);
      const frame = document.createElement("div");
      frame.className = "app-bar-frame";
      scope.append(frame);
      frame.append(bar.element);
      const start = bar.element.getBoundingClientRect().left;
      const button = leading.getBoundingClientRect();
      const reading = {
        padding: Number.parseFloat(getComputedStyle(leading).paddingInlineStart),
        width: button.width,
        height: button.height,
        inset: button.left - start,
        glyph: leading.querySelector("svg")!.getBoundingClientRect().left - start,
        title: bar.getHeadlineElement().getBoundingClientRect().left - start,
      };
      bar.destroy();
      frame.remove();
      return reading;
    }));
    const sections = [false, true].flatMap(element => ["ltr", "rtl"].map(dir => {
      const items = (id: string) => [{ id: `${id}-child`, label: "Child" }];
      const host = element ? document.createElement("m-navigation-drawer") : createDrawer({
        variant: "standard", open: true, items: [
          { id: "top", label: "Top" },
          { id: "plain", type: "section", label: "Plain", expanded: true, items: items("plain") },
          { id: "icon", type: "section", label: "Icon", icon, expanded: true, items: items("icon") },
        ],
      }).element;
      if (element) {
        host.setAttribute("open", "");
        host.innerHTML = `<m-navigation-drawer-item value="top">Top</m-navigation-drawer-item>
          <m-navigation-drawer-item value="plain" label="Plain" expanded>
            <m-navigation-drawer-item value="plain-child">Child</m-navigation-drawer-item>
          </m-navigation-drawer-item>
          <m-navigation-drawer-item value="icon" label="Icon" icon='${icon}' expanded>
            <m-navigation-drawer-item value="icon-child">Child</m-navigation-drawer-item>
          </m-navigation-drawer-item>`;
      }
      const frame = document.createElement("div");
      frame.dir = dir;
      frame.append(host);
      const read = () => {
        const root = host.shadowRoot ?? host;
        const bounds = (id: string) => root.querySelector(`[data-id="${id}"] .mtrl-drawer__active-indicator`)!.getBoundingClientRect();
        const top = bounds("top");
        return ["plain-child", "icon-child"].map(id => {
          const child = bounds(id);
          return dir === "ltr" ? [child.left - top.left, top.right - child.right] : [top.right - child.right, child.left - top.left];
        });
      };
      current.append(frame);
      const outside = read();
      previous.append(frame);
      const inside = read();
      host.style.setProperty("--mtrl-drawer-section-child-indent", "20px");
      const explicit = read();
      frame.remove();
      return { outside, inside, explicit };
    }));
    return { bars, sections };
  });
  const dialAtOpen = await page.evaluate(async () => {
    const { createTimePicker } = (window as unknown as CompatWindow).compatMaterial;
    const duration = (root: ParentNode) => Number.parseFloat(getComputedStyle(
      root.querySelector(".mtrl-time-picker__dial-face")!,
    ).transitionDuration) * 1000;
    const ready = async (root: ParentNode) => {
      const deadline = performance.now() + 2000;
      while (!root.querySelector("dialog[open]") && performance.now() < deadline) {
        await new Promise(requestAnimationFrame);
      }
      if (!root.querySelector("dialog[open]")) throw new Error("the initially open time picker did not show");
    };
    document.documentElement.setAttribute("data-material-compat", "3.16");
    const detached = createTimePicker({ title: "Detached" });
    detached.open();
    const atOpen = duration(detached.dialogElement);
    detached.destroy();
    const eager = createTimePicker({ title: "Initially open", open: true });
    await ready(eager.element);
    const initiallyOpen = duration(eager.dialogElement);
    eager.destroy();
    const element = document.createElement("m-timepicker");
    element.setAttribute("dial-spring", "fast-spatial");
    document.getElementById("previous")!.append(element);
    (element as HTMLElement & { show: () => void }).show();
    const explicit = duration(element.shadowRoot!);
    element.removeAttribute("dial-spring");
    const reset = duration(element.shadowRoot!);
    element.remove();
    document.documentElement.removeAttribute("data-material-compat");
    return { atOpen, initiallyOpen, explicit, reset };
  });
  const gapFailures: string[] = [];
  for (const width of [880, 480]) {
    const atViewport = await context.newPage();
    await atViewport.setViewportSize({ width, height: 700 });
    await atViewport.goto(`http://127.0.0.1:${server.port}/`);
    const gaps = await atViewport.evaluate(async () => {
      const { compatMaterial: { createAppBar, createIconButton }, defineCompatElements } = window as unknown as CompatWindow;
      await defineCompatElements();
      const icon = '<svg width="24" height="24" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 4h16v16H4z"/></svg>';
      const labels = ["Search", "More"] as const;
      const readings = [];
      for (const kind of ["factory", "element"] as const) {
        for (const dir of ["ltr", "rtl"]) {
          for (const [zone, insetLayout] of [
            ["current", undefined], ["previous", undefined], ["previous", "standard"], ["previous", "wide"],
          ] as const) {
            const frame = document.createElement("div");
            frame.className = "app-bar-frame";
            frame.dir = dir;
            let targets: () => Element[];
            let remove: () => void;
            if (kind === "factory") {
              const bar = createAppBar({ type: "small", title: "Trips", scrollable: false, insetLayout });
              const buttons = labels.map(ariaLabel => createIconButton({ ariaLabel, icon }));
              for (const button of buttons) bar.addTrailingElement(button.element);
              frame.append(bar.element);
              targets = () => buttons.map(button => button.element);
              remove = () => {
                for (const button of buttons) button.destroy();
                bar.destroy();
              };
            } else {
              const bar = document.createElement("m-app-bar");
              bar.setAttribute("headline", "Trips");
              bar.setAttribute("no-scroll", "");
              if (insetLayout) bar.setAttribute("inset-layout", insetLayout);
              const buttons = labels.map(label => {
                const button = document.createElement("m-icon-button");
                button.slot = "trailing";
                button.setAttribute("icon", icon);
                button.setAttribute("aria-label", label);
                return button;
              });
              bar.append(...buttons);
              frame.append(bar);
              targets = () => buttons.map(button => button.shadowRoot!.querySelector("button")!);
              remove = () => bar.remove();
            }
            document.getElementById(zone)!.append(frame);
            await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
            const [search, more] = targets().map(button => button.getBoundingClientRect());
            const gap = dir === "rtl" ? search!.left - more!.right : more!.left - search!.right;
            readings.push({ kind, dir, zone, insetLayout, gap });
            remove();
            frame.remove();
          }
        }
      }
      return readings;
    });
    assert.equal(gaps.length, 16, "trailing actions cover both APIs, directions and inset options");
    const previousGap = width === 880 ? 8 : 4;
    for (const { kind, dir, zone, insetLayout, gap } of gaps) {
      const expected = insetLayout === "wide" || (includeCompat && zone === "previous" && !insetLayout) ? previousGap : 0;
      const label = `${engine} ${width}px ${kind} ${dir} ${zone} ${insetLayout ?? "auto"}`;
      console.log(`${label}: trailing gap ${gap}px (expected ${expected}px)`);
      if (Math.abs(gap - expected) > 0.02) gapFailures.push(`${label}: ${gap}px instead of ${expected}px`);
    }
    await atViewport.close();
  }
  assert.deepEqual(gapFailures, [], "trailing action spacing follows the 3.16 opt-in and explicit insets");
  // Bare app bar buttons at both widths, factory and element, in both
  // directions, against geometry read from the published 3.16.13 package.
  // A fresh page per width: an adopted shadow sheet's media state can stick
  // from the viewport it was first resolved at when no app bar is mounted
  // during the resize; not seen when an app bar stays mounted, same in 3.16.13.
  const bareBars: Array<Record<string, unknown>> = [];
  if (includeCompat) {
    for (const width of [880, 480] as const) {
      const atViewport = await context.newPage();
      await atViewport.setViewportSize({ width, height: 700 });
      await atViewport.goto(`http://127.0.0.1:${server.port}/`);
      await atViewport.evaluate(async () => (window as unknown as CompatWindow).defineCompatElements());
      bareBars.push(...await atViewport.evaluate(async (at: number) => {
        const { createAppBar } = (window as unknown as CompatWindow).compatMaterial;
        const zone = document.getElementById("previous")!;
        const icon = '<svg viewBox="0 0 24 24" width="24" height="24"><path d="M4 4h16v16H4z"/></svg>';
        const readings: Array<Record<string, unknown>> = [];
        for (const mode of ["factory", "element"] as const) {
          for (const dir of ["ltr", "rtl"] as const) {
            for (const type of ["small", "medium", "large"] as const) {
              const frame = document.createElement("div");
              frame.className = "app-bar-frame";
              frame.dir = dir;
              zone.append(frame);
              let bar: HTMLElement;
              let button: HTMLButtonElement;
              if (mode === "factory") {
                const made = createAppBar({ type, title: "Trips", scrollable: false });
                button = document.createElement("button");
                button.innerHTML = icon;
                made.addLeadingElement(button);
                bar = made.element;
              } else {
                const host = document.createElement("m-app-bar");
                host.setAttribute("type", type);
                host.setAttribute("headline", "Trips");
                button = document.createElement("button");
                button.slot = "leading";
                button.innerHTML = icon;
                host.append(button);
                bar = host;
              }
              frame.append(bar);
              await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
              const scope = (bar.shadowRoot ?? bar) as ParentNode;
              const root = scope.querySelector(".mtrl-top-app-bar") as HTMLElement | null;
              const box = (root ?? bar).getBoundingClientRect();
              const edge = button.getBoundingClientRect();
              const glyph = button.querySelector("svg")!.getBoundingClientRect();
              const headline = scope.querySelector(".mtrl-top-app-bar__headline")!.getBoundingClientRect();
              const trailing = scope.querySelector(".mtrl-top-app-bar__trailing")!;
              const style = getComputedStyle(button);
              readings.push({
                mode, dir, type, viewport: at,
                display: style.display,
                margin: style.marginInlineStart,
                padding: style.paddingInlineStart,
                trailingGap: getComputedStyle(trailing).columnGap,
                width: edge.width,
                height: edge.height,
                glyph: dir === "ltr" ? glyph.left - box.left : box.right - glyph.right,
                title: dir === "ltr" ? headline.left - box.left : box.right - headline.right,
              });
              frame.remove();
            }
          }
        }
        return readings;
      }, width));
      await atViewport.close();
    }
  }
  console.log(engine, JSON.stringify({
    beforeUpgrade, afterUpgrade, hydrated, results, moved, changedLooks, pressedCards, mountedBeforePress, sectionAndBar, dialAtOpen, bareBars,
  }));
  assert(hydrated, "the SSR app bar retains its declarative shadow root during upgrade");
  for (const value of [beforeUpgrade, afterUpgrade]) {
    assert.equal(value, includeCompat ? 32 : 16, "SSR title inset");
  }
  const linked = renderElement("m-app-bar", { headline: "Server" }, "", { styles: "link", cssBase: "/dist/elements/css" });
  const links = Array.from(linked.matchAll(/href="([^"]+)"/g), ([, href]) => new URL(href!, server.url).pathname);
  assert.equal(links.includes(compatCss), includeCompat, "SSR links the shadow addon only when registered");
  // The owner's decision (2026-12-14): the default select popup is the menu's
  // expressive surface, 16px corners. The 3.16 compat layer keeps the popup
  // default it shipped: a portal marked data-material-compat="3.16" reads the
  // old 4px baseline corner, and a source inside that zone reads the 3.16 menu.
  const modern = { edge: 48, inset: 4, offset: -1, close: 48, tabs: "surface", lineHeight: 1.43, list: "surface", firstRadius: 16, radius: 16, caret: false, duration: 325 };
  const baselinePopup = { ...modern, firstRadius: 4, radius: 4 };
  const previous = { edge: 40, inset: 16, offset: 0, close: 40, tabs: "transparent", lineHeight: 1.2, list: "surface-container", firstRadius: 16, radius: 16, caret: true, duration: 450 };
  assert.deepEqual(results, [includeCompat ? baselinePopup : modern, includeCompat ? previous : modern, { ...baselinePopup, tabs: "rgb(12, 34, 56)", duration: 425 }, previous]);
  assert.deepEqual(moved, includeCompat ? {
    offsets: [0, -1, -1, 0, -1, 0],
    tips: [[true, 8], [false, 4]],
    springs: [450, 325],
    closeWidths: [40, 48, 40],
  } : {
    offsets: [-1, -1, -1, -1, -1, -1],
    tips: [[false, 4], [false, 4]],
    springs: [325, 325],
    closeWidths: [48, 48, 40],
  });
  // #1245 aligned the default active drawer label to M3 LabelLargeProminent (700),
  // matching the 3.16 compat zone; explicit --mtrl-drawer-selected-label-weight still overrides it.
  const weights = { outside: ["700", "500"], inside: ["700", "500"], explicit: ["600", "500"] };
  const uniform = [10, 10, 10];
  const byLines = [8, 8, 12];
  const spacings = [uniform, uniform, byLines, includeCompat ? byLines : uniform, uniform, byLines];
  const ripples = [[true, !includeCompat, true], [true, true, true], [false, false, false]];
  assert.deepEqual(changedLooks, {
    drawerWeights: [weights, weights],
    listSpacing: [spacings, spacings],
    listInsets: [false, true].map(() => [8, 8, 0, includeCompat ? 0 : 8, 8, 0]),
    cardRipples: [ripples, ripples],
  }, "drawer weight, list padding, and card press respect the zone and explicit overrides");
  for (const pressed of pressedCards) {
    if (includeCompat) assert.deepEqual(pressed, { wave: false, layer: 0.1 });
    else assert.equal(pressed?.wave, true);
  }
  assert.deepEqual(mountedBeforePress, [!includeCompat, !includeCompat], "automatic cards in the zone have no mounted ripple");
  const section = {
    outside: [[0, 0], [12, 0]],
    inside: [[includeCompat ? 12 : 0, 0], [12, 0]],
    explicit: [[20, 0], [12, 0]],
  };
  assert.deepEqual(sectionAndBar.sections, Array.from({ length: 4 }, () => section),
    "drawer children match the published inset in both directions, and the app's token wins");
  // The bare SVG edge-target fix aligns the standard layout with Material.
  // Opting into 3.16 still selects the geometry of the published package.
  const standardButton = { padding: 0, width: 48, height: 48, inset: 4, glyph: 16 };
  assert.deepEqual(sectionAndBar.bars[0], [
    { ...standardButton, title: 76 },
    { ...standardButton, title: 16 },
    { ...standardButton, title: 16 },
  ], "standard bare buttons use 48 px targets at a 4 px inset");
  assert.deepEqual(sectionAndBar.bars[2], sectionAndBar.bars[0], "explicit standard app bar geometry wins inside the zone");
  if (includeCompat) {
    const stable = [
      { padding: 8, width: 40, glyph: 36, title: 100 },
      { padding: 8, width: 40, glyph: 52, title: 44 },
      { padding: 8, width: 40, glyph: 52, title: 44 },
    ];
    const readings = sectionAndBar.bars[1]!;
    assert.deepEqual(readings.map(({ padding, width, glyph, title }) => ({ padding, width, glyph, title })), stable,
      "bare factory buttons and title insets match published 3.16.13 at 600 px");
    for (const { height } of readings) assert.ok(Math.abs(height - 45) <= 1, `published button is about 45 px tall, got ${height}`);
  }
  const publishedBareButton = {
    factory: {
      880: { display: "block", margin: "16px", padding: "0px", width: 24, height: 29, glyph: [32, 32, 32], title: [96, 32, 32] },
      480: { display: "block", margin: "16px", padding: "8px", width: 40, height: 45, glyph: [36, 52, 52], title: [100, 44, 44] },
    },
    element: {
      880: { display: "block", margin: "16px", padding: "0px", width: 24, height: 29, glyph: [32, 32, 32], title: [96, 32, 32] },
      480: { display: "block", margin: "16px", padding: "0px", width: 24, height: 29, glyph: [28, 44, 44], title: [84, 44, 44] },
    },
  } as const;
  const publishedReadings = new Map<string, Record<string, unknown>>();
  for (const mode of ["factory", "element"] as const) {
    for (const width of [880, 480] as const) {
      const row = publishedBareButton[mode][width];
      for (const dir of ["ltr", "rtl"] as const) {
        (["small", "medium", "large"] as const).forEach((type, index) => {
          publishedReadings.set(`${mode} ${width} ${dir} ${type}`, {
            display: row.display, margin: row.margin, padding: row.padding,
            boxWidth: row.width, boxHeight: row.height, glyph: row.glyph[index], title: row.title[index],
            trailingGap: width === 880 ? "8px" : "4px",
          });
        });
      }
    }
  }
  if (includeCompat) {
    assert.equal(bareBars.length, 24, "the bare-button set covers every case");
    const wrong = bareBars.flatMap(reading => {
      const key = `${reading.mode} ${reading.viewport} ${reading.dir} ${reading.type}`;
      const expected = publishedReadings.get(key)!;
      const problems: string[] = [];
      for (const field of ["display", "margin", "padding", "trailingGap"] as const) {
        if (reading[field] !== expected[field]) problems.push(`${field} ${JSON.stringify(reading[field])} not ${JSON.stringify(expected[field])}`);
      }
      // The height measures 29.5 on CI's WebKit, so it compares within 1 px.
      // The width, the glyph's leading edge and the title's leading edge are
      // what moves on screen and compare exactly.
      if (reading.width !== expected.boxWidth) problems.push(`width ${reading.width} not ${expected.boxWidth}`);
      const height = reading.height as number;
      const wantedHeight = expected.boxHeight as number;
      if (!(Math.abs(height - wantedHeight) <= 1)) problems.push(`height ${height} not ${wantedHeight} within 1 px`);
      for (const field of ["glyph", "title"] as const) {
        if (reading[field] !== expected[field]) problems.push(`${field} ${JSON.stringify(reading[field])} not ${JSON.stringify(expected[field])}`);
      }
      return problems.length ? [`${key}: ${problems.join(", ")}`] : [];
    });
    assert.deepEqual(wrong, [], `bare app bar buttons match the published 3.16.13 at 880 and 480 px`);
  }
  assert.deepEqual(dialAtOpen, {
    atOpen: includeCompat ? 450 : 325,
    initiallyOpen: includeCompat ? 450 : 325,
    explicit: 425,
    reset: includeCompat ? 450 : 325,
  }, "the dial resolves its scope before opening and after removal of an explicit spring");
  assert.match(renderElement("m-snackbar", { "compact-close": false, message: "Saved" }), /compact-close="false"/);
  assert.match(renderElement("m-tooltip", { caret: false, text: "Tip" }), /caret="false"/);
  assert.deepEqual(errors, []);
  console.log(`${engine}: ${includeCompat ? "opt-in compatibility" : "core defaults"} and explicit overrides match`);
    } finally {
      server.stop();
    }
  });
}
