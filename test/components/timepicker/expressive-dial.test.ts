// test/components/timepicker/expressive-dial.test.ts
//
// M3 Expressive dial (#1318): the dial is expressive by default, with
// variant: "baseline" as the labelled opt-in for the baseline clock dial.
// The expressive dial keeps the dial in the expressive modal (it used to be
// hidden whenever the expressive modifier was on) and sets the expressive
// layout classes the stylesheet and fixtures read.

import { describe, test, expect, beforeAll, afterAll } from "bun:test";
import { JSDOM } from "jsdom";

const dom = new JSDOM("<!DOCTYPE html><html><body></body></html>", {
  url: "http://localhost/",
  pretendToBeVisual: true,
});
const g = globalThis as any;
g.window = dom.window;
g.document = dom.window.document;
g.navigator = dom.window.navigator;
g.HTMLElement = dom.window.HTMLElement;
g.HTMLCanvasElement = dom.window.HTMLCanvasElement;
g.Element = dom.window.Element;
g.Node = dom.window.Node;
g.Event = dom.window.Event;
g.MouseEvent = dom.window.MouseEvent;
g.KeyboardEvent = dom.window.KeyboardEvent;
g.CustomEvent = dom.window.CustomEvent;
g.getComputedStyle = dom.window.getComputedStyle.bind(dom.window);
g.requestAnimationFrame = (cb: FrameRequestCallback) => setTimeout(() => cb(Date.now()), 0);
g.cancelAnimationFrame = () => {};
g.ResizeObserver = class { observe() {} disconnect() {} unobserve() {} };

import createTimePicker from "../../../src/components/timepicker";
import { createBaseConfig } from "../../../src/components/timepicker/config";

const PREFIX = "mtrl";

describe("M3 Expressive dial (#1318)", () => {
  test("the default dial is expressive", () => {
    expect(createBaseConfig().variant).toBe("expressive");
    const picker = createTimePicker({ value: "14:30" });
    const dialog = picker.dialogElement;
    expect(dialog.classList.contains(`${PREFIX}-time-picker--expressive`)).toBe(true);
    expect(dialog.querySelector(`.${PREFIX}-time-picker__dial`)).not.toBeNull();
    picker.destroy();
  });

  test("variant baseline keeps the baseline dial as the labelled opt-in", () => {
    const picker = createTimePicker({ value: "14:30", variant: "baseline" });
    const dialog = picker.dialogElement;
    expect(dialog.classList.contains(`${PREFIX}-time-picker--expressive`)).toBe(false);
    expect(dialog.classList.contains(`${PREFIX}-time-picker__dialog--dial`)).toBe(true);
    expect(dialog.querySelector(`.${PREFIX}-time-picker__dial`)).not.toBeNull();
    picker.destroy();
  });

  test("a horizontal expressive dial keeps the horizontal layout class", () => {
    const picker = createTimePicker({ value: "14:30", orientation: "horizontal" });
    const dialog = picker.dialogElement;
    expect(dialog.classList.contains(`${PREFIX}-time-picker--expressive`)).toBe(true);
    expect(dialog.classList.contains(`${PREFIX}-time-picker__dialog--horizontal`)).toBe(true);
    picker.destroy();
  });
});
