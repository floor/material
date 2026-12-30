import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { JSDOM } from "jsdom";

const dom = new JSDOM("<!doctype html><html><body></body></html>", {
  url: "http://localhost/",
  pretendToBeVisual: true,
});
const g = globalThis as any;
const previous = new Map<string, PropertyDescriptor | undefined>();
const globals = {
  window: dom.window,
  document: dom.window.document,
  HTMLElement: dom.window.HTMLElement,
  Element: dom.window.Element,
  Node: dom.window.Node,
  Event: dom.window.Event,
  MouseEvent: dom.window.MouseEvent,
  KeyboardEvent: dom.window.KeyboardEvent,
  CustomEvent: dom.window.CustomEvent,
  MutationObserver: dom.window.MutationObserver,
  DOMRect: dom.window.DOMRect,
  getComputedStyle: dom.window.getComputedStyle.bind(dom.window),
  requestAnimationFrame: (cb: FrameRequestCallback) => setTimeout(() => cb(Date.now()), 0),
};
for (const [key, value] of Object.entries(globals)) {
  previous.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
}

import { createPositioner } from "../../../src/components/menu/features/position";
import type { MenuConfig, MenuFeatureHost } from "../../../src/components/menu/types";

const makeRect = (left: number, top: number, width: number, height: number): DOMRect => ({
  left,
  top,
  right: left + width,
  bottom: top + height,
  width,
  height,
  x: left,
  y: top,
  toJSON: () => ({}),
});

const placeInHost = (opts: {
  hostLeft: number;
  hostWidth: number;
  overflowX: string;
  openerLeft: number;
  openerWidth: number;
  menuWidth: number;
  dir?: "ltr" | "rtl";
  position?: MenuConfig["position"];
}) => {
  Object.defineProperty(window, "innerWidth", { configurable: true, value: 800 });
  Object.defineProperty(window, "innerHeight", { configurable: true, value: 600 });

  const host = document.createElement("div");
  host.style.position = "relative";
  host.style.overflowX = opts.overflowX;
  host.style.overflowY = "visible";
  host.style.direction = opts.dir ?? "ltr";
  Object.defineProperty(host, "clientWidth", { configurable: true, value: opts.hostWidth });
  Object.defineProperty(host, "clientLeft", { configurable: true, value: 0 });
  Object.defineProperty(host, "clientTop", { configurable: true, value: 0 });
  Object.defineProperty(host, "scrollLeft", { configurable: true, value: 0 });
  Object.defineProperty(host, "scrollTop", { configurable: true, value: 0 });
  host.getBoundingClientRect = () => makeRect(opts.hostLeft, 0, opts.hostWidth, 400);

  const opener = document.createElement("button");
  opener.style.direction = opts.dir ?? "ltr";
  opener.getBoundingClientRect = () => makeRect(opts.openerLeft, 100, opts.openerWidth, 40);

  const menu = document.createElement("div");
  menu.style.direction = opts.dir ?? "ltr";
  Object.defineProperty(menu, "offsetParent", { configurable: true, value: host });
  const origClone = menu.cloneNode.bind(menu);
  menu.cloneNode = (deep?: boolean) => {
    const clone = origClone(deep) as HTMLElement;
    clone.getBoundingClientRect = () => makeRect(0, 0, opts.menuWidth, 120);
    return clone;
  };

  host.append(opener, menu);
  document.body.appendChild(host);

  const hostApi: MenuFeatureHost = {
    element: menu,
    getClass: (name) => `mtrl-${name}`,
    emit: () => undefined,
  } as unknown as MenuFeatureHost;
  const positioner = createPositioner(hostApi, {
    opener,
    items: [],
    position: opts.position ?? "bottom-start",
    offset: 8,
  });
  positioner.positionMenu(opener);
  return { menu, leftInViewport: opts.hostLeft + parseFloat(menu.style.left) };
};

beforeEach(() => {
  document.body.replaceChildren();
});

afterEach(() => {
  document.body.replaceChildren();
});

describe("menu positioning inside a positioned host", () => {
  test("clamps RTL bottom-start menu inside a horizontally clipping host", () => {
    const { menu, leftInViewport } = placeInHost({
      hostLeft: 400,
      hostWidth: 320,
      overflowX: "hidden",
      openerLeft: 416,
      openerWidth: 60,
      menuWidth: 200,
      dir: "rtl",
      position: "bottom-start",
    });
    expect(leftInViewport).toBe(400);
    expect(menu.style.right).toBe("");
  });

  test("clamps LTR menu to viewport right edge instead of host right edge when overflow is visible", () => {
    const { menu, leftInViewport } = placeInHost({
      hostLeft: 120,
      hostWidth: 900,
      overflowX: "visible",
      openerLeft: 700,
      openerWidth: 80,
      menuWidth: 200,
      dir: "ltr",
      position: "bottom-start",
    });
    // 800 viewport - 16 margin - 200 menu = 584
    expect(leftInViewport).toBe(584);
    expect(menu.style.right).toBe("");
  });

  test("lets the 16 px margin give way when the menu fits inside the bare host bounds", () => {
    const { leftInViewport } = placeInHost({
      hostLeft: 100,
      hostWidth: 210,
      overflowX: "hidden",
      openerLeft: 105,
      openerWidth: 40,
      menuWidth: 200,
      dir: "ltr",
      position: "bottom-start",
    });
    expect(leftInViewport).toBe(105);
  });

  test("keeps a menu that already fits comfortably at its computed position", () => {
    const { menu, leftInViewport } = placeInHost({
      hostLeft: 100,
      hostWidth: 600,
      overflowX: "hidden",
      openerLeft: 200,
      openerWidth: 60,
      menuWidth: 200,
      dir: "ltr",
      position: "bottom-start",
    });
    expect(leftInViewport).toBe(200);
    expect(menu.style.right).toBe("");
  });

  test("aligns to host left when menu is wider than the clipping host", () => {
    const { leftInViewport } = placeInHost({
      hostLeft: 150,
      hostWidth: 160,
      overflowX: "clip",
      openerLeft: 180,
      openerWidth: 40,
      menuWidth: 200,
      dir: "ltr",
      position: "bottom-start",
    });
    expect(leftInViewport).toBe(150);
  });

  test("keeps a fitting menu at the clipping host's bare left edge when the opener starts there", () => {
    const { menu, leftInViewport } = placeInHost({
      hostLeft: 400,
      hostWidth: 320,
      overflowX: "hidden",
      openerLeft: 400,
      openerWidth: 60,
      menuWidth: 200,
      dir: "ltr",
      position: "bottom-start",
    });
    expect(leftInViewport).toBe(400);
    expect(menu.style.right).toBe("");
  });

  test("keeps a fitting menu flush at the clipping host's bare right edge", () => {
    const { menu, leftInViewport } = placeInHost({
      hostLeft: 400,
      hostWidth: 320,
      overflowX: "hidden",
      openerLeft: 520,
      openerWidth: 60,
      menuWidth: 200,
      dir: "ltr",
      position: "bottom-start",
    });
    expect(leftInViewport).toBe(520);
    expect(menu.style.right).toBe("");
  });

  test("keeps the 16 px window margin inside a clipping host spanning the viewport", () => {
    const { menu, leftInViewport } = placeInHost({
      hostLeft: 0,
      hostWidth: 800,
      overflowX: "hidden",
      openerLeft: 0,
      openerWidth: 60,
      menuWidth: 200,
      dir: "ltr",
      position: "bottom-start",
    });
    expect(leftInViewport).toBe(16);
    expect(menu.style.right).toBe("");
  });
});
