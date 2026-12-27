import assert from "node:assert/strict";
import { resolve } from "node:path";
import { engines, test } from "./fixtures";

engines("chromium", "firefox", "webkit");

const root = resolve(import.meta.dir, "..");
// A published build can be checked as before/after evidence without touching
// the repository's own dist, as menu-appearance does.
const dist = resolve(process.env.MTRL_DRAWER_DIST ?? resolve(root, "dist"));

type Frame = { panel: number; painted: number; exposed: number; opacity: number; scale: number };
type Phase = { trace: Frame[]; animations: number; end: number };

const factory = "createNavigationDrawer";
const module = "components/drawer";
const menuModule = "components/menu";
// One section of rows, a second section nested below it (holding a nested
// section label and its own rows), and a row after both so the panel moves
// content outside itself. A menu sits beside them for the frame-by-frame
// comparison: the drawer section takes the menu's reveal because Material
// defines no drawer sub-menu.
const fixture = `
  const drawer = createNavigationDrawer({ open: true, ripple: false, items: [
    { id: "section", label: "Section", items: [
      { id: "one", label: "One" }, { id: "two", label: "Two" }, { id: "three", label: "Three" }
    ] },
    { id: "nested", label: "Nested section", items: [
      { type: "section", label: "Nested label" },
      { id: "four", label: "Four" }, { id: "five", label: "Five" }
    ] },
    { id: "next", label: "Next row" },
  ] });
  document.querySelector("main").append(drawer.element);
  const opener = document.createElement("button");
  opener.id = "menu-opener";
  opener.type = "button";
  opener.textContent = "Menu";
  document.querySelector("main").append(opener);
  window.menuFixture = createMenu({ opener, items: [
    { id: "menu-one", text: "One" }, { id: "menu-two", text: "Two" }
  ] });
  window.toggleFixture = (open, id = "section") => open ? drawer.expandSection(id) : drawer.collapseSection(id);
`;

for (const reducedMotion of ["no-preference", "reduce"] as const) {
  test(`drawer rows stay aligned with the section height (${reducedMotion})`, async ({ page }) => {
    const server = Bun.serve({
      port: 0,
      fetch(request) {
        const file = new URL(request.url).pathname;
        if (file.startsWith("/dist/")) {
          const path = resolve(dist, file.slice("/dist/".length));
          if (!path.startsWith(dist + "/")) return new Response(null, { status: 404 });
          return new Response(Bun.file(path));
        }
        return new Response(`<!doctype html><meta charset="utf-8"><html data-theme="baseline">
          <link rel="stylesheet" href="/dist/styles.css">
          <main style="position:relative;height:600px"></main>
          <script type="module">
            import { ${factory} } from "/dist/${module}/index.js";
            import { createMenu } from "/dist/${menuModule}/index.js";
            ${fixture}
          </script>`, { headers: { "content-type": "text/html" } });
      },
    });
    try {
      await page.emulateMedia({ reducedMotion });
      await page.goto(server.url.toString());
      await page.waitForFunction(() => document.querySelector("main")?.children.length, null, { timeout: 5000 });
      await page.evaluate(() => document.fonts.ready.then(() => undefined));
      const result = await page.evaluate(async (withMenu) => {
        type MenuReading = { scale: number; opacity: number };
        type MenuPhase = { trace: MenuReading[]; animations: number; end: number };
        interface FixtureWindow {
          toggleFixture(open: boolean, id?: string): void;
          menuFixture: {
            element: HTMLElement;
            open(): void;
            close(event?: Event, restoreFocus?: boolean): void;
          };
        }
        const w = window as unknown as FixtureWindow;
        const panelOf = (id: string) => document
          .querySelector(`.mtrl-drawer__group[data-section-id="${id}"]`)!
          .querySelector(".mtrl-drawer__group-items") as HTMLElement;
        const toggle = (open: boolean, id = "section") => w.toggleFixture(open, id);
        const scaleOf = (transform: string) => {
          if (!transform || transform === "none") return 1;
          return new DOMMatrixReadOnly(transform).d;
        };
        const read = (panel: HTMLElement): Frame => {
          const inner = panel.firstElementChild as HTMLElement;
          const panelBox = panel.getBoundingClientRect();
          const rowsBox = inner.getBoundingClientRect();
          const style = getComputedStyle(inner);
          return {
            panel: panelBox.height,
            painted: rowsBox.height,
            exposed: Math.max(0, Math.min(rowsBox.bottom, panelBox.bottom) - Math.max(rowsBox.top, panelBox.top)),
            opacity: Number(style.opacity),
            scale: scaleOf(style.transform),
          };
        };
        const animations = (panel: HTMLElement) => panel.getAnimations({ subtree: true });
        const frames = async (panel: HTMLElement, act: () => void, until = Infinity): Promise<Phase> => {
          act();
          // Sample the actual CSS transitions at fixed times, independent of
          // how fast the runner schedules rAF.
          const active = animations(panel);
          for (const animation of active) {
            animation.pause();
            animation.currentTime = 0;
          }
          await Promise.all(active.map(animation => animation.ready));
          const end = Math.min(until, Math.max(0, ...active.map(animation => Number(animation.effect?.getComputedTiming().endTime ?? 0))));
          const trace = [read(panel)];
          for (let time = 16; time < end; time += 16) {
            for (const animation of active) animation.currentTime = time;
            trace.push(read(panel));
          }
          for (const animation of active) animation.currentTime = end;
          trace.push(read(panel));
          if (end < until) {
            for (const animation of active) animation.finish();
            await new Promise(requestAnimationFrame);
          } else {
            // Keep the interrupted transition at the sampled position. Firefox
            // can otherwise derive the reversal's start from elapsed document
            // time, independently of the paused transition's currentTime.
            for (const animation of active) {
              animation.timeline = null;
              animation.currentTime = end;
            }
          }
          return { trace, animations: active.length, end };
        };
        const settle = async (panel: HTMLElement, act: () => void) => {
          act();
          for (const animation of animations(panel)) animation.finish();
          await new Promise(requestAnimationFrame);
        };
        const firstEasing = (value: string) => value.startsWith("cubic-bezier(")
          ? value.slice(0, value.indexOf(")") + 1)
          : value.split(", ")[0];
        const panel = panelOf("section");
        const nestedPanel = panelOf("nested");
        const inner = panel.firstElementChild as HTMLElement;
        const innerStyle = getComputedStyle(inner);
        const panelStyle = getComputedStyle(panel);
        const timing = {
          sectionDuration: innerStyle.transitionDuration.split(", ")[0],
          sectionEasing: firstEasing(innerStyle.transitionTimingFunction),
          panelDuration: panelStyle.transitionDuration.split(", ")[0],
          panelEasing: firstEasing(panelStyle.transitionTimingFunction),
        };
        const closed = read(panel);
        const open = await frames(panel, () => toggle(true));
        const close = await frames(panel, () => toggle(false));
        const halfway = await frames(panel, () => toggle(true), 112);
        const reverse = await frames(panel, () => toggle(false));
        await settle(panel, () => toggle(true));
        const mainBeforeNested = read(panel).panel;
        const nestedOpen = await frames(nestedPanel, () => toggle(true, "nested"));
        const nestedClose = await frames(nestedPanel, () => toggle(false, "nested"));
        const mainAfterNested = read(panel).panel;
        const drawerRoot = document.querySelector(".mtrl-drawer") as HTMLElement;
        // The section is open here, where the expanded rule already holds
        // scaleY(1), so setting the token starts no transition of its own.
        drawerRoot.style.setProperty("--mtrl-drawer-section-reveal-scale", "1");
        await new Promise(requestAnimationFrame);
        const scaleOneClose = await frames(panel, () => toggle(false));
        const scaleOneOpen = await frames(panel, () => toggle(true));
        const scaleOne = { open: scaleOneOpen, close: scaleOneClose };
        drawerRoot.style.removeProperty("--mtrl-drawer-section-reveal-scale");

        let menu: { open: MenuPhase; close: MenuPhase; duration: string; easing: string } | null = null;
        if (withMenu) {
          const fixtureMenu = w.menuFixture;
          const menuEl = fixtureMenu.element;
          const readMenu = (): MenuReading => {
            const style = getComputedStyle(menuEl);
            return { scale: scaleOf(style.transform), opacity: Number(style.opacity) };
          };
          const waitVisible = async (visible: boolean) => {
            const started = performance.now();
            while (menuEl.classList.contains("mtrl-menu--visible") !== visible) {
              if (performance.now() - started > 2000) throw new Error("menu visibility state did not change");
              await new Promise(requestAnimationFrame);
            }
          };
          const menuFrames = async (act: () => void, visible: boolean) => {
            act();
            await waitVisible(visible);
            const active = menuEl.getAnimations();
            for (const animation of active) {
              animation.pause();
              animation.currentTime = 0;
            }
            await Promise.all(active.map(animation => animation.ready));
            const end = Math.max(0, ...active.map(animation => Number(animation.effect?.getComputedTiming().endTime ?? 0)));
            const trace = [readMenu()];
            for (let time = 16; time < end; time += 16) {
              for (const animation of active) animation.currentTime = time;
              trace.push(readMenu());
            }
            for (const animation of active) animation.currentTime = end;
            trace.push(readMenu());
            for (const animation of active) animation.finish();
            await new Promise(requestAnimationFrame);
            const style = getComputedStyle(menuEl);
            return {
              phase: { trace, animations: active.length, end } as MenuPhase,
              duration: style.transitionDuration.split(", ")[0],
              easing: firstEasing(style.transitionTimingFunction),
            };
          };
          const menuOpen = await menuFrames(() => fixtureMenu.open(), true);
          const menuClose = await menuFrames(() => fixtureMenu.close(undefined, false), false);
          menu = {
            open: menuOpen.phase,
            close: menuClose.phase,
            duration: menuOpen.duration,
            easing: menuOpen.easing,
          };
        }
        return {
          closed, open, close, halfway, reverse, nestedOpen, nestedClose,
          mainStable: [mainBeforeNested, mainAfterNested] as [number, number],
          scaleOne, menu, timing,
        };
      }, reducedMotion === "no-preference");

      const { closed, open, close, halfway, reverse, nestedOpen, nestedClose, mainStable, scaleOne, menu, timing } = result;
      const phases = { open, close, halfway, reverse, nestedOpen, nestedClose, "scale 1 open": scaleOne.open, "scale 1 close": scaleOne.close };
      assert.equal(closed.panel, 0);
      const full = open.trace.at(-1)!.panel;
      const nestedFull = nestedOpen.trace.at(-1)!.panel;
      assert.ok(full > 100, "expanded section lays out all three rows");
      assert.ok(nestedFull > 50, "expanded nested section lays out its label and rows");
      assert.equal(close.trace.at(-1)!.panel, 0);
      assert.equal(reverse.trace.at(-1)!.panel, 0);
      assert.equal(nestedClose.trace.at(-1)!.panel, 0);
      assert.equal(scaleOne.close.trace.at(-1)!.panel, 0);
      assert.ok(Math.abs(mainStable[0] - mainStable[1]) < 0.5, "expanding the nested section leaves the section above it unchanged");

      // #2294's gap: the painted rows and the panel height stay together on
      // every frame. This runs before the stretch assertions so 3.23.10 fails
      // on its gap rather than on its scaling.
      const gaps = Object.entries(phases).map(([name, phase]) =>
        [name, Math.max(...phase.trace.map(frame => Math.abs(frame.panel - frame.exposed)))] as const);
      console.log("Maximum panel-to-rows gap (px)", Object.fromEntries(gaps));
      assert.ok(gaps.every(([, gap]) => gap < 1), `maximum gap between the panel and its rows: ${JSON.stringify(gaps)} px`);

      if (reducedMotion === "reduce") {
        const animations = [open, close, halfway, reverse, nestedOpen, nestedClose, scaleOne.open, scaleOne.close]
          .reduce((sum, phase) => sum + phase.animations, 0);
        assert.equal(animations, 0, "nothing transitions under reduced motion");
        assert.ok(open.trace.every(frame => frame.panel === full && frame.scale === 1 && frame.opacity === 1),
          "opening jumps to the full section under reduced motion");
        assert.ok(close.trace.every(frame => frame.panel === 0 && frame.opacity === 0),
          "closing jumps to nothing under reduced motion");
        assert.equal(halfway.trace[0]!.panel, full, "an interrupted open does not travel under reduced motion");
        assert.equal(reverse.trace[0]!.panel, 0, "an interrupted close does not travel under reduced motion");
        assert.ok(nestedOpen.trace.every(frame => frame.panel === nestedFull), "the nested section jumps open under reduced motion");
        assert.equal(nestedClose.trace[0]!.panel, 0);
        assert.ok(scaleOne.open.trace.every(frame => frame.panel === full && frame.scale === 1),
          "scale 1 jumps straight to full height under reduced motion");
        return;
      }

      // Default stretch: the rows grow from the header like the menu, so the
      // painted rows' height equals the panel height on every frame, and the
      // opacity rides the same curve.
      assert.equal(closed.opacity, 0);
      const defaultPhases = [
        ["open", open, full], ["close", close, full], ["halfway", halfway, full], ["reverse", reverse, full],
        ["nested open", nestedOpen, nestedFull], ["nested close", nestedClose, nestedFull],
      ] as const;
      for (const [name, phase, height] of defaultPhases) {
        const worstPainted = Math.max(...phase.trace.map(frame => Math.abs(frame.painted - frame.panel)));
        assert.ok(worstPainted <= 1, `${name}: painted rows height tracks the panel height on every frame (worst ${worstPainted.toFixed(2)} px)`);
        const worstScale = Math.max(...phase.trace.map(frame => Math.abs(frame.scale - frame.panel / height)));
        assert.ok(worstScale <= 0.03, `${name}: rows scale with the panel height on every frame (worst ${worstScale.toFixed(3)})`);
        const worstOpacity = Math.max(...phase.trace.map(frame => Math.abs(frame.opacity - frame.panel / height)));
        assert.ok(worstOpacity <= 0.03, `${name}: opacity rides the panel height on every frame (worst ${worstOpacity.toFixed(3)})`);
      }
      assert.ok(closed.scale < 0.01, `closed section holds rows at scaleY(0), as the menu does (${closed.scale})`);
      const mids = (phase: Phase) => phase.trace.filter(frame => frame.scale > 0.05 && frame.scale < 0.95).length;
      assert.ok(mids(open) >= 2 && mids(close) >= 2 && mids(halfway) >= 1 && mids(reverse) >= 1,
        "opening and closing sample the stretch mid-motion");
      const halfwayHeight = halfway.trace.at(-1)!.panel;
      assert.ok(halfwayHeight > 0 && halfwayHeight < full, "reversal starts partway through opening");
      assert.ok(reverse.trace.some(frame => frame.panel > 0 && frame.panel < halfwayHeight), "reversal samples the collapsing section");
      assert.ok(Math.abs(reverse.trace[0]!.opacity - halfway.trace.at(-1)!.opacity) <= 0.03,
        "opacity continues from where the interruption stopped it");
      assert.ok(Math.abs(reverse.trace[0]!.scale - halfway.trace.at(-1)!.scale) <= 0.03,
        "rows scale continues from where the interruption stopped it");

      // The target is the menu itself: same duration, scale and fade on the
      // same curve, frame for frame.
      assert.equal(timing.sectionDuration, "0.25s", "the rows take the menu's duration-medium1");
      assert.equal(timing.panelDuration, "0.25s", "the panel takes the menu's duration-medium1");
      assert.ok(timing.sectionEasing.startsWith("cubic-bezier(0.3, 0, 0, 1)"), `rows easing is emphasized: ${timing.sectionEasing}`);
      assert.ok(timing.panelEasing.startsWith("cubic-bezier(0.3, 0, 0, 1)"), `panel easing is emphasized: ${timing.panelEasing}`);
      assert.ok(menu, "the menu was sampled");
      assert.equal(menu.duration, "0.25s", "the menu takes duration-medium1");
      assert.ok(menu.easing.startsWith("cubic-bezier(0.3, 0, 0, 1)"), `menu easing is emphasized: ${menu.easing}`);
      for (const [name, sectionPhase, menuPhase] of [["opening", open, menu.open], ["closing", close, menu.close]] as const) {
        assert.equal(Math.round(sectionPhase.end), Math.round(menuPhase.end), `${name}: section and menu share the duration`);
        assert.equal(sectionPhase.trace.length, menuPhase.trace.length, `${name}: section and menu sampled at the same times`);
        let worstScale = 0;
        let worstOpacity = 0;
        for (const [index, frame] of sectionPhase.trace.entries()) {
          const target = menuPhase.trace[index]!;
          worstScale = Math.max(worstScale, Math.abs(frame.scale - target.scale));
          worstOpacity = Math.max(worstOpacity, Math.abs(frame.opacity - target.opacity));
        }
        console.log(`Section vs menu worst drift (${name})`, { scale: +worstScale.toFixed(3), opacity: +worstOpacity.toFixed(3) });
        assert.ok(worstScale <= 0.03, `${name}: rows scale like the menu on every frame (worst ${worstScale.toFixed(3)})`);
        assert.ok(worstOpacity <= 0.03, `${name}: rows fade like the menu on every frame (worst ${worstOpacity.toFixed(3)})`);
      }
      assert.ok(menu.open.trace.some(frame => frame.scale > 0.2 && frame.scale < 0.8), "the menu's opening scale was sampled mid-motion");
      assert.ok(menu.close.trace.some(frame => frame.scale > 0.2 && frame.scale < 0.8), "the menu's closing scale was sampled mid-motion");

      // Value 1: the plain uncovering, with the fade, and still no gap.
      for (const [name, phase] of [["scale 1 open", scaleOne.open], ["scale 1 close", scaleOne.close]] as const) {
        const worstPainted = Math.max(...phase.trace.map(frame => Math.abs(frame.painted - full)));
        assert.ok(worstPainted <= 1, `${name}: the rows keep their full height (worst ${worstPainted.toFixed(2)} px)`);
        const worstScale = Math.max(...phase.trace.map(frame => Math.abs(frame.scale - 1)));
        assert.ok(worstScale <= 0.001, `${name}: the rows are not stretched (worst ${worstScale.toFixed(4)})`);
        const worstOpacity = Math.max(...phase.trace.map(frame => Math.abs(frame.opacity - frame.panel / full)));
        assert.ok(worstOpacity <= 0.03, `${name}: the fade rides the panel height (worst ${worstOpacity.toFixed(3)})`);
        assert.ok(phase.trace.some(frame => frame.panel > 0 && frame.panel < full), `${name}: the panel height still travels`);
      }
      assert.ok(scaleOne.open.trace[0]!.panel < 20, "scale 1 opens from an empty panel");
    } finally {
      server.stop(true);
    }
  });
}
