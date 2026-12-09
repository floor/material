// test/components/progress/first-frame.test.ts
//
// The markup a server render uses in place of the canvas: the linear bars as
// percentages with pixel caps and SVG circles for the round ends, the
// circular arcs and the loading outline as SVG. No DOM globals: the builders
// take the document they write into.
import { describe, expect, test } from "bun:test";
import { JSDOM } from "jsdom";
import { circularFirstFrame, linearFirstFrame } from "../../../src/components/progress/features/first-frame";
import { loadingFirstFrame } from "../../../src/components/loading-indicator/features/first-frame";
import { indicatorOutline } from "../../../src/components/loading-indicator/features/outline";
import { indeterminateFrame, determinateFrame } from "../../../src/components/loading-indicator/features/motion";
import { LOADING_INDICATOR_DETERMINATE_SHAPES } from "../../../src/components/loading-indicator/constants";
import { shapeCircle, shapeSoftBurst, sampleProfile } from "../../../src/core/shapes/material";

const document = new JSDOM("<!doctype html><body></body>").window.document;

const bodies = (element: Element): HTMLElement[] => Array.from(element.querySelectorAll(":scope > div")) as HTMLElement[];
const circles = (element: Element): SVGSVGElement[] => Array.from(element.querySelectorAll(":scope > svg")) as SVGSVGElement[];

describe("the linear first frame", () => {
  test("a determinate value is a track with the gap, the active bar and the stop dot", () => {
    const frame = linearFirstFrame(document, {
      strokeWidth: 4, height: 4, progress: 0.4, buffer: 0, indeterminate: false, wavy: false, showStop: true,
    });
    expect(frame.getAttribute("style")).toContain("inset-inline:4px");
    expect(frame.getAttribute("style")).toContain("height:4px");
    const [track, indicator] = bodies(frame);
    expect(track!.getAttribute("style")).toContain("min(40%, 8px)");
    expect(track!.getAttribute("style")).toContain("var(--mtrl-sys-color-secondary-container");
    expect(indicator!.getAttribute("style")).toContain("clamp(0px, calc(40% - 2px)");
    expect(indicator!.getAttribute("style")).toContain("var(--mtrl-sys-color-primary");
    // Two round caps per bar and the stop dot, all circles
    expect(circles(frame)).toHaveLength(5);
  });

  test("nothing is drawn for the active bar at exactly 0, and the track is whole", () => {
    const frame = linearFirstFrame(document, {
      strokeWidth: 4, height: 4, progress: 0, buffer: 0, indeterminate: false, wavy: false, showStop: true,
    });
    expect(bodies(frame)).toHaveLength(1);
    expect(circles(frame)).toHaveLength(3);
    expect(bodies(frame)[0]!.getAttribute("style")).toContain("min(0%, 8px)");
  });

  test("a full bar drops the track, as the drawing does", () => {
    const frame = linearFirstFrame(document, {
      strokeWidth: 4, height: 4, progress: 1, buffer: 0, indeterminate: false, wavy: false, showStop: true,
    });
    expect(bodies(frame)).toHaveLength(1);
    expect(bodies(frame)[0]!.getAttribute("style")).toContain("var(--mtrl-sys-color-primary");
  });

  test("the indeterminate first frame is the whole track at t = 0", () => {
    const frame = linearFirstFrame(document, {
      strokeWidth: 4, height: 4, progress: 0, buffer: 0, indeterminate: true, wavy: false, showStop: false,
    });
    expect(bodies(frame)).toHaveLength(1);
    expect(bodies(frame)[0]!.getAttribute("style")).toContain("var(--mtrl-sys-color-secondary-container");
    expect(circles(frame)).toHaveLength(2);
  });

  test("a wave is a tile in the wave's full height, with a mirrored tile for rtl", () => {
    const frame = linearFirstFrame(document, {
      strokeWidth: 4, height: 10, progress: 0.4, buffer: 0, indeterminate: false, wavy: true, showStop: true,
    });
    const wave = frame.querySelector("[data-mtrl-first-frame-wave]") as HTMLElement;
    expect(wave).not.toBeNull();
    expect(wave.getAttribute("style")).toContain("height:10px");
    expect(wave.getAttribute("style")).toContain("--mtrl-first-frame-wave-ltr:url(");
    expect(wave.getAttribute("style")).toContain("--mtrl-first-frame-wave-rtl:url(");
    const ltr = wave.getAttribute("style")!.match(/--mtrl-first-frame-wave-ltr:url\("([^"]+)"\)/)![1]!;
    const rtl = wave.getAttribute("style")!.match(/--mtrl-first-frame-wave-rtl:url\("([^"]+)"\)/)![1]!;
    expect(ltr).not.toBe(rtl);
    expect(decodeURIComponent(ltr)).toContain("<svg");
    // A mask, not a painting: white stroke, the colour from background-color
    expect(decodeURIComponent(ltr)).toContain('stroke="#fff"');
    expect(decodeURIComponent(ltr)).not.toContain("var(");
    expect(wave.getAttribute("style")).toContain("background-color:var(--mtrl-sys-color-primary");
    // The wave's own start cap joins the track's two
    expect(circles(frame)).toHaveLength(4);
  });

  test("a wave near the end keeps its bar inside the box", () => {
    const frame = linearFirstFrame(document, {
      strokeWidth: 4, height: 10, progress: 0.996, buffer: 0, indeterminate: false, wavy: true, showStop: true,
    });
    const wave = frame.querySelector("[data-mtrl-first-frame-wave]") as HTMLElement;
    expect(wave.getAttribute("style")).toContain("width:calc(clamp(4px, calc(99.6% + 2px), 100%) - 0px)");
  });

  test("the stop dot clears a thick track", () => {
    const frame = linearFirstFrame(document, {
      strokeWidth: 8, height: 8, progress: 0.4, buffer: 0, indeterminate: false, wavy: false, showStop: true,
    });
    const dot = circles(frame).at(-1)!;
    expect(dot.getAttribute("style")).toContain("inset-block-start:2px");
    expect(dot.getAttribute("style")).toContain("inset-inline-end:2px");
  });

  test("the wavy stop dot uses stroke width for its trailing inset, not wave height (#1052)", () => {
    const thin = linearFirstFrame(document, {
      strokeWidth: 4, height: 10, progress: 0.5, buffer: 0, indeterminate: false, wavy: true, showStop: true,
    });
    const thinDot = circles(thin).at(-1)!;
    expect(thinDot.getAttribute("style")).toContain("inset-block-start:3px");
    expect(thinDot.getAttribute("style")).toContain("inset-inline-end:0px");

    const thick = linearFirstFrame(document, {
      strokeWidth: 8, height: 14, progress: 0.5, buffer: 0, indeterminate: false, wavy: true, showStop: true,
    });
    const thickDot = circles(thick).at(-1)!;
    expect(thickDot.getAttribute("style")).toContain("inset-block-start:5px");
    expect(thickDot.getAttribute("style")).toContain("inset-inline-end:2px");
  });
});

describe("the circular first frame", () => {
  test("a determinate value is a track arc and the active arc", () => {
    const frame = circularFirstFrame(document, { size: 40, strokeWidth: 4, progress: 0.4, indeterminate: false, wavy: false });
    const paths = frame.querySelectorAll("path");
    expect(paths).toHaveLength(2);
    expect(paths[0]!.getAttribute("stroke")).toContain("secondary-container");
    expect(paths[1]!.getAttribute("stroke")).toContain("primary");
    expect(paths[1]!.getAttribute("stroke-linecap")).toBe("round");
    expect(paths[1]!.getAttribute("d")).toStartWith("M20.000 2.000A");
  });

  test("at 0 only the track shows, as a full circle", () => {
    const frame = circularFirstFrame(document, { size: 40, strokeWidth: 4, progress: 0, indeterminate: false, wavy: false });
    const paths = frame.querySelectorAll("path");
    expect(paths).toHaveLength(1);
    // A single A command from a point to itself is no arc: two half arcs
    expect(paths[0]!.getAttribute("d")!.match(/A/g)).toHaveLength(2);
  });

  test("at 1 the indicator is a full circle over no track", () => {
    const frame = circularFirstFrame(document, { size: 40, strokeWidth: 4, progress: 1, indeterminate: false, wavy: false });
    const paths = frame.querySelectorAll("path");
    expect(paths).toHaveLength(1);
    expect(paths[0]!.getAttribute("stroke")).toContain("primary");
    expect(paths[0]!.getAttribute("d")!.match(/A/g)).toHaveLength(2);
  });

  test("wavy samples the arc from the drawing's own maths", () => {
    const frame = circularFirstFrame(document, { size: 40, strokeWidth: 4, progress: 0.4, indeterminate: false, wavy: true });
    const active = frame.querySelectorAll("path")[1]!;
    expect(active.getAttribute("d")).toContain("L");
  });
});

describe("the loading first frame", () => {
  test("is the outline the canvas fills, in currentColor", () => {
    const profiles = LOADING_INDICATOR_DETERMINATE_SHAPES.map((name) =>
      sampleProfile(name === "circle" ? shapeCircle() : shapeSoftBurst(), 360)
    );
    const frame = determinateFrame(0.5);
    const svg = loadingFirstFrame(document, 48, profiles, frame);
    const path = svg.querySelector("path")!;
    const points = indicatorOutline(profiles, frame, 48);
    expect(path.getAttribute("fill")).toBe("currentColor");
    expect(path.getAttribute("d")).toStartWith(`M${points[0]!.x.toFixed(3)} ${points[0]!.y.toFixed(3)}`);
    expect(points).toHaveLength(360);
  });

  test("the first indeterminate frame starts on the first shape at a quarter turn", () => {
    const frame = indeterminateFrame(0, 7);
    expect(frame.index).toBe(0);
    expect(frame.progress).toBe(0);
    expect(frame.rotation).toBe(90);
  });
});
