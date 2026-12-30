// test/components/menu/own-zoom-right-edge-parity.test.ts
//
// Stub-geometry parity for a menu without its own zoom (#2307): the menu's
// written style values must match next 39d2845ad in every host. The table was
// recorded from next 39d2845ad with the geometry below (800x400 viewport,
// 160x300 natural menu, 60x32 opener at top 120, left 40/360/730, offset 8).
// #2536 clamps the right edge with a numeric left and clears right; a menu
// with its own zoom converts that numeric left with its own zoom.
import { describe, test, expect, afterAll } from "bun:test";
import { createPositioner } from "../../../src/components/menu/features/position";

const VIEWPORT = { width: 800, height: 400 };
const NATURAL = { width: 160, height: 300 };
const OPENER_TOP = 120;
const OPENER_HEIGHT = 32;
const OPENER_WIDTH = 60;
const OPENER_LEFT: Record<string, number> = { left: 40, middle: 360, right: 730 };

interface HostSpec {
  name: string;
  positioned: boolean;
  zoom: number;
  border: number;
  scrollLeft: number;
  scrollTop: number;
  overflow: string;
  overflowX: string;
  overflowY: string;
}

const HOSTS: HostSpec[] = [
  { name: "none", positioned: false, zoom: 1, border: 0, scrollLeft: 0, scrollTop: 0, overflow: "visible", overflowX: "visible", overflowY: "visible" },
  { name: "positioned", positioned: true, zoom: 1, border: 0, scrollLeft: 0, scrollTop: 0, overflow: "visible", overflowX: "visible", overflowY: "visible" },
  { name: "bordered", positioned: true, zoom: 1, border: 5, scrollLeft: 0, scrollTop: 0, overflow: "visible", overflowX: "visible", overflowY: "visible" },
  { name: "scrolled", positioned: true, zoom: 1, border: 0, scrollLeft: 25, scrollTop: 45, overflow: "auto", overflowX: "auto", overflowY: "auto" },
  { name: "clipping", positioned: true, zoom: 1, border: 0, scrollLeft: 0, scrollTop: 0, overflow: "visible", overflowX: "visible", overflowY: "clip" },
  { name: "zoomed", positioned: true, zoom: 0.8, border: 3, scrollLeft: 0, scrollTop: 0, overflow: "visible", overflowX: "visible", overflowY: "visible" },
];

const rect = (left: number, top: number, width: number, height: number) => ({
  left, top, width, height, right: left + width, bottom: top + height, x: left, y: top,
});

const classList = () => {
  const set = new Set<string>();
  return {
    add: (...names: string[]) => { for (const name of names) set.add(name); },
    remove: (...names: string[]) => { for (const name of names) set.delete(name); },
    toggle: (name: string, force?: boolean) => {
      const next = force === undefined ? !set.has(name) : force;
      if (next) set.add(name); else set.delete(name);
      return next;
    },
    contains: (name: string) => set.has(name),
  };
};

const saved = {
  window: (globalThis as any).window,
  document: (globalThis as any).document,
  getComputedStyle: (globalThis as any).getComputedStyle,
};
afterAll(() => {
  (globalThis as any).window = saved.window;
  (globalThis as any).document = saved.document;
  (globalThis as any).getComputedStyle = saved.getComputedStyle;
});

interface StyleValues {
  top: string;
  left: string;
  right: string;
  width: string;
  maxHeight: string;
}

const positionCase = (
  host: HostSpec,
  dir: "ltr" | "rtl",
  posName: "left" | "middle" | "right",
  widthMode: "auto" | "100%",
  menuOwnZoom = "1",
): StyleValues => {
  const hostRect = host.positioned
    ? rect(100, 50, (500 + host.border * 2) * host.zoom, (300 + host.border * 2) * host.zoom)
    : null;
  const body: any = { children: new Set<object>(), appendChild(child: object) { this.children.add(child); return child; }, removeChild(child: object) { this.children.delete(child); return child; } };
  const context: any = host.positioned ? {
    getBoundingClientRect: () => hostRect,
    clientLeft: host.border,
    clientTop: host.border,
    clientWidth: 500,
    clientHeight: 300,
    scrollLeft: host.scrollLeft,
    scrollTop: host.scrollTop,
    currentCSSZoom: host.zoom,
    __computed: { direction: dir, zoom: String(host.zoom), overflow: host.overflow, overflowX: host.overflowX, overflowY: host.overflowY },
    children: new Set<object>(),
    appendChild(child: object) { this.children.add(child); return child; },
    removeChild(child: object) { this.children.delete(child); return child; },
  } : null;

  const menuStyle: Record<string, any> = {};
  const menu: any = {
    style: menuStyle,
    classList: classList(),
    parentElement: host.positioned ? context : body,
    offsetParent: host.positioned ? context : body,
    currentCSSZoom: host.zoom * Number(menuOwnZoom),
    __computed: { direction: dir, zoom: menuOwnZoom, overflow: "visible", overflowX: "visible", overflowY: "visible" },
    cloneNode: () => {
      const tempStyle: Record<string, any> = { ...menuStyle };
      return {
        style: tempStyle,
        classList: classList(),
        getBoundingClientRect: () => {
          const width = Number.isFinite(parseFloat(tempStyle.width)) ? parseFloat(tempStyle.width) : NATURAL.width;
          const maxHeight = parseFloat(tempStyle.maxHeight);
          const height = Number.isFinite(maxHeight) ? Math.min(NATURAL.height, maxHeight) : NATURAL.height;
          return rect(0, 0, width * host.zoom * Number(menuOwnZoom), height * host.zoom * Number(menuOwnZoom));
        },
      };
    },
  };
  const opener: any = {
    getBoundingClientRect: () => rect(OPENER_LEFT[posName]!, OPENER_TOP, OPENER_WIDTH, OPENER_HEIGHT),
    closest: () => null,
    __computed: { direction: dir, zoom: "1" },
  };

  (globalThis as any).window = { innerWidth: VIEWPORT.width, innerHeight: VIEWPORT.height, pageXOffset: 0, pageYOffset: 0 };
  (globalThis as any).document = { documentElement: { scrollLeft: 0, scrollTop: 0 }, body };
  (globalThis as any).getComputedStyle = (element: any) => ({
    direction: element?.__computed?.direction ?? "ltr",
    zoom: element?.__computed?.zoom ?? "1",
    overflow: element?.__computed?.overflow ?? "visible",
    overflowX: element?.__computed?.overflowX ?? "visible",
    overflowY: element?.__computed?.overflowY ?? "visible",
  });

  const config: any = { offset: 8, autoFlip: false, ...(widthMode === "100%" ? { width: "100%" } : {}) };
  const positioner = createPositioner({ getClass: (name: string) => `mtrl-${name}`, element: menu } as any, config);
  positioner.positionElement(menu, opener, "bottom-start", false);
  return {
    top: menuStyle.top ?? "",
    left: menuStyle.left ?? "",
    right: menuStyle.right ?? "",
    width: menuStyle.width ?? "",
    maxHeight: menuStyle.maxHeight ?? "",
  };
};

// Recorded from next 39d2845ad with the geometry above;
// top|left|right|width|maxHeight.
const NEXT_39D2845AD: Record<string, string> = {
  "none/ltr/left/auto": "160px|40px|||192px",
  "none/ltr/left/100%": "160px|40px||60px|192px",
  "none/ltr/middle/auto": "160px|360px|||192px",
  "none/ltr/middle/100%": "160px|360px||60px|192px",
  "none/ltr/right/auto": "160px|624px|||192px",
  "none/ltr/right/100%": "160px|724px||60px|192px",
  "none/rtl/left/auto": "160px|16px|||192px",
  "none/rtl/left/100%": "160px|40px||60px|192px",
  "none/rtl/middle/auto": "160px|260px|||192px",
  "none/rtl/middle/100%": "160px|360px||60px|192px",
  "none/rtl/right/auto": "160px|624px|||192px",
  "none/rtl/right/100%": "160px|724px||60px|192px",
  "positioned/ltr/left/auto": "110px|-60px|||192px",
  "positioned/ltr/left/100%": "110px|-60px||60px|192px",
  "positioned/ltr/middle/auto": "110px|260px|||192px",
  "positioned/ltr/middle/100%": "110px|260px||60px|192px",
  "positioned/ltr/right/auto": "110px|524px|||192px",
  "positioned/ltr/right/100%": "110px|624px||60px|192px",
  "positioned/rtl/left/auto": "110px|-84px|||192px",
  "positioned/rtl/left/100%": "110px|-60px||60px|192px",
  "positioned/rtl/middle/auto": "110px|160px|||192px",
  "positioned/rtl/middle/100%": "110px|260px||60px|192px",
  "positioned/rtl/right/auto": "110px|524px|||192px",
  "positioned/rtl/right/100%": "110px|624px||60px|192px",
  "bordered/ltr/left/auto": "105px|-65px|||192px",
  "bordered/ltr/left/100%": "105px|-65px||60px|192px",
  "bordered/ltr/middle/auto": "105px|255px|||192px",
  "bordered/ltr/middle/100%": "105px|255px||60px|192px",
  "bordered/ltr/right/auto": "105px|519px|||192px",
  "bordered/ltr/right/100%": "105px|619px||60px|192px",
  "bordered/rtl/left/auto": "105px|-89px|||192px",
  "bordered/rtl/left/100%": "105px|-65px||60px|192px",
  "bordered/rtl/middle/auto": "105px|155px|||192px",
  "bordered/rtl/middle/100%": "105px|255px||60px|192px",
  "bordered/rtl/right/auto": "105px|519px|||192px",
  "bordered/rtl/right/100%": "105px|619px||60px|192px",
  "scrolled/ltr/left/auto": "155px|25px|||192px",
  "scrolled/ltr/left/100%": "155px|25px||60px|192px",
  "scrolled/ltr/middle/auto": "155px|285px|||192px",
  "scrolled/ltr/middle/100%": "155px|285px||60px|192px",
  "scrolled/ltr/right/auto": "155px|365px|||192px",
  "scrolled/ltr/right/100%": "155px|465px||60px|192px",
  "scrolled/rtl/left/auto": "155px|25px|||192px",
  "scrolled/rtl/left/100%": "155px|25px||60px|192px",
  "scrolled/rtl/middle/auto": "155px|185px|||192px",
  "scrolled/rtl/middle/100%": "155px|285px||60px|192px",
  "scrolled/rtl/right/auto": "155px|365px|||192px",
  "scrolled/rtl/right/100%": "155px|465px||60px|192px",
  "clipping/ltr/left/auto": "110px|-60px|||192px",
  "clipping/ltr/left/100%": "110px|-60px||60px|192px",
  "clipping/ltr/middle/auto": "110px|260px|||192px",
  "clipping/ltr/middle/100%": "110px|260px||60px|192px",
  "clipping/ltr/right/auto": "110px|524px|||192px",
  "clipping/ltr/right/100%": "110px|624px||60px|192px",
  "clipping/rtl/left/auto": "110px|-84px|||192px",
  "clipping/rtl/left/100%": "110px|-60px||60px|192px",
  "clipping/rtl/middle/auto": "110px|160px|||192px",
  "clipping/rtl/middle/100%": "110px|260px||60px|192px",
  "clipping/rtl/right/auto": "110px|524px|||192px",
  "clipping/rtl/right/100%": "110px|624px||60px|192px",
  "zoomed/ltr/left/auto": "134.49999999999997px|-78px|||192px",
  "zoomed/ltr/left/100%": "134.49999999999997px|-78px||75px|192px",
  "zoomed/ltr/middle/auto": "134.49999999999997px|322px|||192px",
  "zoomed/ltr/middle/100%": "134.49999999999997px|322px||75px|192px",
  "zoomed/ltr/right/auto": "134.49999999999997px|692px|||192px",
  "zoomed/ltr/right/100%": "134.49999999999997px|777px||75px|192px",
  "zoomed/rtl/left/auto": "134.49999999999997px|-108px|||192px",
  "zoomed/rtl/left/100%": "134.49999999999997px|-78px||75px|192px",
  "zoomed/rtl/middle/auto": "134.49999999999997px|236.99999999999997px|||192px",
  "zoomed/rtl/middle/100%": "134.49999999999997px|322px||75px|192px",
  "zoomed/rtl/right/auto": "134.49999999999997px|692px|||192px",
  "zoomed/rtl/right/100%": "134.49999999999997px|777px||75px|192px",
};

describe("menu without its own zoom matches next 39d2845ad style values (#2307)", () => {
  test("top, left, right, width and maxHeight match next 39d2845ad for every host/edge/width", () => {
    const failures: string[] = [];
    for (const host of HOSTS) {
      for (const dir of ["ltr", "rtl"] as const) {
        for (const posName of ["left", "middle", "right"] as const) {
          for (const widthMode of ["auto", "100%"] as const) {
            const key = `${host.name}/${dir}/${posName}/${widthMode}`;
            const value = positionCase(host, dir, posName, widthMode);
            const actual = `${value.top}|${value.left}|${value.right}|${value.width}|${value.maxHeight}`;
            if (actual !== NEXT_39D2845AD[key]) failures.push(`${key}: expected ${NEXT_39D2845AD[key]}, got ${actual}`);
          }
        }
      }
    }
    expect(failures).toEqual([]);
  });

  test("a menu's own zoom converts the numeric right-edge left and clears right", () => {
    const host = HOSTS[0]!;
    const none = positionCase(host, "ltr", "right", "auto");
    expect(none.left).toBe("624px");
    expect(none.right).toBe("");
    const zoomed = positionCase(host, "ltr", "right", "auto", "0.7");
    expect(zoomed.right).toBe("");
    // The written left is in the menu's own pixels: left * 0.7 + width * 0.7 = 800 - 16.
    expect(parseFloat(zoomed.left) * 0.7 + NATURAL.width * 0.7).toBeCloseTo(784, 6);
  });
});
