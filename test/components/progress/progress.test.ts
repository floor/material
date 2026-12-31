// test/components/progress/progress.test.ts
//
// The real component in a JSDOM document with a recording 2D context: what it
// renders, how it is labelled, and what it draws for a given value.
import { describe, test, expect, beforeEach, afterEach } from 'bun:test';
import { JSDOM } from 'jsdom';

const dom = new JSDOM('<!DOCTYPE html><html><body></body></html>', { url: 'http://localhost/', pretendToBeVisual: true });
const g = globalThis as any;
g.window = dom.window;
g.document = dom.window.document;
g.HTMLElement = dom.window.HTMLElement;
g.HTMLCanvasElement = dom.window.HTMLCanvasElement;
g.Element = dom.window.Element;
g.Node = dom.window.Node;
g.Event = dom.window.Event;
g.CustomEvent = dom.window.CustomEvent;
g.MutationObserver = dom.window.MutationObserver;
g.getComputedStyle = dom.window.getComputedStyle.bind(dom.window);
g.ResizeObserver = class { observe() {} disconnect() {} };

let frames: FrameRequestCallback[] = [];
g.requestAnimationFrame = (cb: FrameRequestCallback) => { frames.push(cb); return frames.length; };
g.cancelAnimationFrame = () => {};
const flush = (time = performance.now()) => {
  const pending = frames;
  frames = [];
  for (const cb of pending) cb(time);
};

/** One drawn stroke or fill */
interface Shape {
  kind: 'line' | 'arc' | 'dot';
  color: string;
  lineWidth: number;
  /** for a line: [x0, x1]; for an arc: [from, sweep]; for a dot: [x, y] */
  at: [number, number];
  /** for a line: the points it passes through */
  points?: [number, number][];
}
const recordings = new WeakMap<HTMLCanvasElement, Shape[]>();

dom.window.HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement) {
  const canvas = this;
  if (!recordings.has(canvas)) recordings.set(canvas, []);
  let points: [number, number][] = [];
  let arc: [number, number] | null = null;
  const state = { fillStyle: '', strokeStyle: '', lineWidth: 0, lineCap: '', lineJoin: '' };
  return {
    get fillStyle() { return state.fillStyle; }, set fillStyle(v: string) { state.fillStyle = v; },
    get strokeStyle() { return state.strokeStyle; }, set strokeStyle(v: string) { state.strokeStyle = v; },
    get lineWidth() { return state.lineWidth; }, set lineWidth(v: number) { state.lineWidth = v; },
    get lineCap() { return state.lineCap; }, set lineCap(v: string) { state.lineCap = v; },
    get lineJoin() { return state.lineJoin; }, set lineJoin(v: string) { state.lineJoin = v; },
    setTransform() {}, scale() {},
    clearRect() { recordings.set(canvas, []); },
    beginPath() { points = []; arc = null; },
    moveTo(x: number, y: number) { points.push([x, y]); },
    lineTo(x: number, y: number) { points.push([x, y]); },
    arc(_x: number, _y: number, _r: number, from: number, to: number) { arc = [from, to - from]; },
    closePath() {},
    stroke() {
      const shapes = recordings.get(canvas)!;
      if (arc) shapes.push({ kind: 'arc', color: state.strokeStyle, lineWidth: state.lineWidth, at: arc });
      else if (points.length) {
        const xs = points.map((p) => p[0]);
        shapes.push({ kind: 'line', color: state.strokeStyle, lineWidth: state.lineWidth, at: [Math.min(...xs), Math.max(...xs)], points });
      }
    },
    fill() {
      const shapes = recordings.get(canvas)!;
      if (arc) shapes.push({ kind: 'dot', color: state.fillStyle, lineWidth: 0, at: [0, 0] });
    },
  } as unknown as CanvasRenderingContext2D;
} as any;

import create from '../../../src/components/progress';
import type { ProgressComponent, ProgressConfig, ProgressInternals } from '../../../src/components/progress/types';

// The canvas is off the public type (3.0.0, a contract reservation) and still
// on the object: these tests look at what is drawn, so they read it through
// the internal type.
const createProgress = (config?: ProgressConfig): ProgressComponent & ProgressInternals =>
  create(config) as ProgressComponent & ProgressInternals;

const shapes = (p: { canvas?: unknown }): Shape[] => recordings.get(p.canvas as HTMLCanvasElement) ?? [];
// JSDOM lays nothing out: give every element the width a browser would
let elementWidth = 200;
dom.window.HTMLElement.prototype.getBoundingClientRect = function () {
  return { width: elementWidth, height: 4, top: 0, left: 0, right: elementWidth, bottom: 4, x: 0, y: 0, toJSON: () => ({}) } as DOMRect;
};
const sized = (_p: unknown, width: number) => { elementWidth = width; };

beforeEach(() => { frames = []; document.body.innerHTML = ''; });
afterEach(() => { frames = []; });

describe('progress', () => {

  test('standalone circular progress keeps its 24px floor at creation and setSize', () => {
    for (const shape of ['flat', 'wavy'] as const) {
      const progress = createProgress({ variant: 'circular', shape, size: 20 });
      expect(progress.getSize()).toBe(24);
      expect([progress.canvas.style.width, progress.canvas.style.height]).toEqual(['24px', '24px']);
      expect(progress.canvas.style.maxWidth).toBe('');
      progress.setSize(1);
      expect(progress.getSize()).toBe(24);
      expect([progress.canvas.width, progress.canvas.height]).toEqual([24, 24]);
      progress.setSize(300);
      expect(progress.getSize()).toBe(240);
      progress.destroy();
    }
  });

  test('the private button drawing floor applies at creation and setSize', () => {
    for (const shape of ['flat', 'wavy'] as const) {
      const config = { variant: 'circular' as const, shape, size: 20, minSize: 20 };
      const progress = createProgress(config);
      expect(progress.getSize()).toBe(20);
      expect([progress.canvas.style.width, progress.canvas.style.height]).toEqual(['20px', '20px']);
      expect([progress.canvas.width, progress.canvas.height]).toEqual([20, 20]);
      expect(progress.canvas.style.maxWidth).toBe('none');
      progress.setSize(1);
      expect(progress.getSize()).toBe(20);
      expect([progress.canvas.width, progress.canvas.height]).toEqual([20, 20]);
      progress.setSize(32);
      expect(progress.getSize()).toBe(32);
      expect([progress.canvas.width, progress.canvas.height]).toEqual([32, 32]);
      progress.setSize(300);
      expect(progress.getSize()).toBe(240);
      progress.destroy();
    }
  });

  test('is a labelled progressbar with a canvas and the value in its aria attributes', () => {
    const progress = createProgress({ value: 42, ariaLabel: 'Loading news article' });
    const el = progress.element;
    expect(el.classList.contains('mtrl-progress')).toBe(true);
    expect(el.classList.contains('mtrl-progress--linear')).toBe(true);
    expect(el.getAttribute('role')).toBe('progressbar');
    expect(el.getAttribute('aria-label')).toBe('Loading news article');
    expect(el.getAttribute('aria-valuemin')).toBe('0');
    expect(el.getAttribute('aria-valuemax')).toBe('100');
    expect(el.getAttribute('aria-valuenow')).toBe('42');
    const canvas = el.querySelector('canvas')!;
    expect(canvas.classList.contains('mtrl-progress__canvas')).toBe(true);
    expect(canvas.getAttribute('aria-hidden')).toBe('true');
    expect(createProgress({}).element.getAttribute('aria-label')).toBe('Loading');
  });

  test('an indeterminate indicator carries no value', () => {
    const progress = createProgress({ indeterminate: true });
    expect(progress.element.hasAttribute('aria-valuenow')).toBe(false);
    expect(progress.element.classList.contains('mtrl-progress--indeterminate')).toBe(true);
    expect(progress.isIndeterminate()).toBe(true);
    progress.setIndeterminate(false);
    expect(progress.element.hasAttribute('aria-valuenow')).toBe(true);
    expect(progress.element.classList.contains('mtrl-progress--indeterminate')).toBe(false);
  });

  test('updating an indeterminate indicator keeps its aria value absent until determinate', () => {
    const progress = createProgress({ indeterminate: true });
    progress.setValue(40);
    expect(progress.element.hasAttribute('aria-valuenow')).toBe(false);
    expect(progress.getValue()).toBe(40);

    progress.setIndeterminate(false);
    expect(progress.element.getAttribute('aria-valuenow')).toBe('40');
    progress.setValue(60, false);
    expect(progress.element.getAttribute('aria-valuenow')).toBe('60');

    progress.setIndeterminate(true);
    progress.setValue(80, false);
    expect(progress.element.hasAttribute('aria-valuenow')).toBe(false);
    progress.setIndeterminate(false);
    expect(progress.element.getAttribute('aria-valuenow')).toBe('80');
  });

  // The root is a div, which carries no `disabled` property, so withDisabled
  // could only record the state as a class and an attribute — while
  // isDisabled() read the property alone and answered false forever. progress
  // publishes that manager directly (api.ts: `isDisabled: options.disabled.isDisabled`),
  // so a disabled indicator reported itself enabled, and toggling never came back.
  test('disable() is visible to isDisabled(), and toggles back', () => {
    const progress = createProgress({});
    expect(progress.element.tagName).toBe('DIV');
    expect(progress.isDisabled()).toBe(false);

    progress.disable();
    expect(progress.isDisabled()).toBe(true);
    expect(progress.element.classList.contains('mtrl-progress--disabled')).toBe(true);

    progress.enable();
    expect(progress.isDisabled()).toBe(false);
    expect(progress.element.classList.contains('mtrl-progress--disabled')).toBe(false);
  });

  test('linear: the canvas is as tall as the track, 10px when it waves', () => {
    sized(null, 240);
    const flat = createProgress({});
    expect(flat.canvas.style.height).toBe('4px');
    // The layout width is the container's; the bitmap follows it once the box
    // is measured, so a laid-out bar is not shrunk from a fixed 2048.
    expect(flat.canvas.style.width).toBe('100%');
    expect(flat.canvas.width).toBe(240);
    expect(flat.canvas.height).toBe(4);

    const thick = createProgress({ thickness: 'thick' });
    expect(thick.canvas.style.height).toBe('8px');

    // 3dp of wave above and below a 4dp track is the 10dp the tokens describe
    const wavy = createProgress({ shape: 'wavy' });
    expect(wavy.canvas.style.height).toBe('10px');
  });

  test('linear: the bitmap follows the laid-out width and the device pixel ratio', () => {
    // A 249 px and a 286 px bar at 3x: the backing store is the box's own,
    // not a fixed 2048 x 3 that the compositor shrinks.
    const descriptor = Object.getOwnPropertyDescriptor(dom.window, 'devicePixelRatio');
    Object.defineProperty(dom.window, 'devicePixelRatio', { value: 3, configurable: true });
    try {
      sized(null, 249);
      const progress = createProgress({ value: 40 });
      expect([progress.canvas.width, progress.canvas.height]).toEqual([747, 12]);
      sized(null, 286);
      progress.resize();
      expect([progress.canvas.width, progress.canvas.height]).toEqual([858, 12]);
      expect(progress.canvas.style.width).toBe('100%');
      progress.destroy();
    } finally {
      if (descriptor) Object.defineProperty(dom.window, 'devicePixelRatio', descriptor);
      else delete (dom.window as Record<string, unknown>).devicePixelRatio;
      sized(null, 200);
    }
  });

  test('the canvas is sized from the tokens before it has a box or a context', () => {
    const original = dom.window.HTMLCanvasElement.prototype.getContext;
    dom.window.HTMLCanvasElement.prototype.getContext = (() => null) as typeof original;
    sized(null, 0);
    try {
      const linear = createProgress({ value: 40 });
      expect(linear.canvas.style.width).toBe('100%');
      expect(linear.canvas.style.height).toBe('4px');
      expect(linear.canvas.width).toBe(2048);
      expect(linear.canvas.height).toBe(4);

      const circular = createProgress({ variant: 'circular', indeterminate: true });
      expect(circular.canvas.style.width).toBe('40px');
      expect(circular.canvas.style.height).toBe('40px');
      expect(circular.canvas.width).toBe(40);
      expect(circular.canvas.height).toBe(40);

      const wavy = createProgress({ variant: 'circular', shape: 'wavy' });
      expect(wavy.canvas.style.width).toBe('48px');
      expect(wavy.canvas.height).toBe(48);

      // An 8px track keeps the 3px wave: 14px, as Compose's thick sample
      const thick = createProgress({ thickness: 'thick', shape: 'wavy' });
      expect(thick.canvas.style.height).toBe('14px');
      expect(thick.canvas.height).toBe(14);
    } finally {
      dom.window.HTMLCanvasElement.prototype.getContext = original;
      sized(null, 200);
    }
  });

  test('circular: 40px flat, 48px wavy, and anywhere from 24 to 240 on request', () => {
    expect(createProgress({ variant: 'circular' }).canvas.style.width).toBe('40px');
    expect(createProgress({ variant: 'circular', shape: 'wavy' }).canvas.style.width).toBe('48px');
    const sizable = createProgress({ variant: 'circular', size: 96 });
    expect(sizable.canvas.style.width).toBe('96px');
    expect(sizable.getSize()).toBe(96);
    sizable.setSize(500);
    expect(sizable.getSize()).toBe(240);
    sizable.setSize(2);
    expect(sizable.getSize()).toBe(24);
  });

  test('an unknown initial shape normalizes to flat', () => {
    const progress = createProgress({ shape: 'bogus' as ProgressConfig['shape'] });
    expect(progress.getShape()).toBe('flat');
    expect(progress.element.classList.contains('mtrl-progress--bogus')).toBe(false);
    expect(progress.element.classList.contains('mtrl-progress--wavy')).toBe(false);

    const wavy = createProgress({ shape: 'wavy' });
    expect(wavy.getShape()).toBe('wavy');
    expect(wavy.element.classList.contains('mtrl-progress--wavy')).toBe(true);
    progress.destroy();
    wavy.destroy();
  });

  test('setShape keeps the wavy class in sync on a linear indicator, both ways', () => {
    const progress = createProgress({ shape: 'flat' });
    expect(progress.getShape()).toBe('flat');
    expect(progress.element.classList.contains('mtrl-progress--wavy')).toBe(false);

    progress.setShape('wavy');
    expect(progress.getShape()).toBe('wavy');
    expect(progress.element.classList.contains('mtrl-progress--wavy')).toBe(true);

    progress.setShape('flat');
    expect(progress.getShape()).toBe('flat');
    expect(progress.element.classList.contains('mtrl-progress--wavy')).toBe(false);

    progress.setShape('bogus' as ProgressConfig['shape']);
    expect(progress.getShape()).toBe('flat');
    expect(progress.element.classList.contains('mtrl-progress--bogus')).toBe(false);
    progress.destroy();
  });

  test('setShape keeps the wavy class off a circular indicator', () => {
    const progress = createProgress({ variant: 'circular', shape: 'flat' });
    progress.setShape('wavy');
    expect(progress.getShape()).toBe('wavy');
    expect(progress.element.classList.contains('mtrl-progress--wavy')).toBe(false);
    progress.destroy();
  });

  test('linear determinate: an indicator, a gap, the track, and the stop dot', () => {
    sized(null, 200);
    const progress = createProgress({ value: 50 });
    const drawn = shapes(progress);
    const lines = drawn.filter((s) => s.kind === 'line');
    expect(lines.length).toBe(2);
    // the track comes first, then the indicator over it
    const [track, indicator] = lines as [Shape, Shape];
    expect(indicator.color).not.toBe(track.color);
    expect(indicator.at[0]).toBeCloseTo(2, 0); // the round cap keeps its end inside
    expect(indicator.at[1]).toBeCloseTo(100, 0);
    // a 4dp gap plus the stroke separates the two
    expect(track.at[0] - indicator.at[1]).toBeCloseTo(8, 0);
    expect(track.at[1]).toBeCloseTo(198, 0);
    // and the end of the track is marked
    expect(drawn.some((s) => s.kind === 'dot')).toBe(true);
  });

  test('the stop indicator can be turned off, and never shows while indeterminate', () => {
    sized(null, 200);
    const without = createProgress({ value: 50, showStopIndicator: false });
    expect(shapes(without).some((s) => s.kind === 'dot')).toBe(false);

    const indeterminate = createProgress({ indeterminate: true });
    expect(shapes(indeterminate).some((s) => s.kind === 'dot')).toBe(false);
  });

  test('circular determinate: the arc starts at 12 o\'clock and the track clears both its ends', () => {
    const progress = createProgress({ variant: 'circular', value: 25 });
    const arcs = shapes(progress).filter((s) => s.kind === 'arc');
    expect(arcs.length).toBe(2);
    const [track, indicator] = arcs as [Shape, Shape];
    expect(indicator.at[0]).toBeCloseTo(-Math.PI / 2, 5);
    expect(indicator.at[1]).toBeCloseTo(Math.PI / 2, 5); // a quarter of the circle
    // the track starts after the arc plus a gap and stops a gap before it
    expect(track.at[0]).toBeGreaterThan(indicator.at[0] + indicator.at[1]);
    expect(track.at[1]).toBeLessThan(2 * Math.PI - indicator.at[1]);
  });

  // M3 shows the indeterminate indicator on a fixed track too; it
  // turns with the arc and clears both of its ends, at every frame.
  test('a circular indeterminate indicator keeps its track, clear of both ends of the arc, as it turns', () => {
    const progress = createProgress({ variant: 'circular', indeterminate: true });
    for (const time of [0, 350, 700, 1333, 2200, 4100]) {
      flush(time);
      const arcs = shapes(progress).filter((s) => s.kind === 'arc');
      expect(arcs.length).toBe(2);
      const [track, indicator] = arcs as [Shape, Shape];
      expect(track.color).not.toBe(indicator.color);
      const arcEnd = indicator.at[0] + indicator.at[1];
      // the track starts a gap after the arc's end and stops a gap before its start
      expect(track.at[0]).toBeGreaterThan(arcEnd);
      expect(track.at[0] + track.at[1]).toBeLessThan(indicator.at[0] + 2 * Math.PI);
      // the two gaps are the same
      expect(track.at[0] - arcEnd).toBeCloseTo(indicator.at[0] + 2 * Math.PI - (track.at[0] + track.at[1]), 5);
    }
  });

  test('a wavy indeterminate indicator waves its arc, never its track', () => {
    const progress = createProgress({ variant: 'circular', indeterminate: true, shape: 'wavy' });
    flush(500);
    const drawn = shapes(progress);
    expect(drawn.filter((s) => s.kind === 'arc').length).toBe(1); // the flat track
    expect(drawn.filter((s) => s.kind === 'line').length).toBe(1); // the waved arc
  });

  // The waved bar at `time` ms into the animation, 400px wide, 10px tall:
  // the points of the longest indicator bar
  const wavyBar = (
    direction: 'ltr' | 'rtl',
    time: number,
    config: ProgressConfig = { indeterminate: true },
    tokens: Record<string, string> = {}
  ): [number, number][] => {
    // A determinate wave fades in over 500ms of the view's clock: run that
    // clock a while on once the indicator exists
    const settle = !config.indeterminate;
    frames = [];
    sized(null, 400);
    const progress = createProgress({ shape: 'wavy', ...config });
    progress.element.style.direction = direction;
    for (const [name, value] of Object.entries(tokens)) progress.element.style.setProperty(`--mtrl-progress-wave-${name}`, value);
    document.body.append(progress.element);
    const clock = dom.window.performance;
    const now = clock.now.bind(clock);
    if (settle) Object.defineProperty(clock, 'now', { configurable: true, value: () => now() + 2000 });
    try {
      flush(1000);
      flush(1000 + time);
    } finally {
      if (settle) delete (clock as { now?: unknown }).now;
    }
    // The track is two points; the waved bars are many
    const bars = shapes(progress).filter((s) => (s.points?.length ?? 0) > 2);
    progress.destroy();
    frames = [];
    return bars.reduce((m, s) => (s.at[1] - s.at[0] > m.at[1] - m.at[0] ? s : m)).points!;
  };
  /** The M3 site's wave: a sine raised to the 0.8 power */
  const shaped = (s: number, power = 0.8): number => Math.sign(s) * Math.abs(s) ** power;

  test('linear: the wave is a sine raised to the 0.8 power, rounder at the crest', () => {
    // 800ms in, the 20px indeterminate wave has travelled 16px toward the start
    const points = wavyBar('ltr', 800);
    expect(points.length).toBeGreaterThan(50);
    for (const [x, y] of points) {
      expect(y).toBeCloseTo(5 + 3 * shaped(Math.sin((2 * Math.PI * (x + 16)) / 20)), 6);
    }
    // Crests and crossings are drawn, not skipped between two points
    expect(points.some(([, y]) => Math.abs(y - 8) < 1e-9)).toBe(true);
    expect(points.some(([, y]) => Math.abs(y - 2) < 1e-9)).toBe(true);
    expect(points.some(([, y]) => Math.abs(y - 5) < 1e-9)).toBe(true);
  });

  test('linear: a thick bar keeps the 3px wave and its wavelength', () => {
    // Compose's thick sample: an 8dp stroke in a 14dp container, (14 - 8) / 2 = 3dp
    frames = [];
    sized(null, 400);
    const progress = createProgress({ shape: 'wavy', thickness: 'thick', indeterminate: true });
    document.body.append(progress.element);
    flush(1000);
    flush(1800);
    expect(progress.canvas.style.height).toBe('14px');
    const bars = shapes(progress).filter((s) => (s.points?.length ?? 0) > 2);
    progress.destroy();
    frames = [];
    const points = bars.reduce((m, s) => (s.at[1] - s.at[0] > m.at[1] - m.at[0] ? s : m)).points!;
    for (const [x, y] of points) {
      expect(y).toBeCloseTo(7 + 3 * shaped(Math.sin((2 * Math.PI * (x + 16)) / 20)), 6);
    }
  });

  test('linear: the wave travels toward the start, one wavelength a second', () => {
    // Where the lower crests are, modulo the 20px wavelength
    const crests = (time: number): number[] => [
      ...new Set(
        wavyBar('ltr', time)
          .filter(([, y]) => Math.abs(y - 8) < 1e-9)
          .map(([x]) => Number((((x % 20) + 20) % 20).toFixed(6)))
      ),
    ];
    // 800ms in they sit 16px left of where they started (5px); 100ms on, 2px further left
    expect(crests(800)).toEqual([9]);
    expect(crests(900)).toEqual([7]);
  });

  test('linear: right to left, the bar is the left-to-right one mirrored', () => {
    const ltr = wavyBar('ltr', 850);
    const rtl = wavyBar('rtl', 850);
    expect(rtl.length).toBe(ltr.length);
    ltr.forEach(([x, y], i) => {
      expect(rtl[i]![0]).toBeCloseTo(400 - x, 6);
      expect(rtl[i]![1]).toBeCloseTo(y, 6);
    });
  });

  test('circular: the wave travels back toward the arc\'s start', () => {
    // A quarter of a second in, the crest a quarter wavelength along the arc
    // has come back to its start; three quarters in, the trough has
    const startRadius = (time: number): number => {
      frames = [];
      const progress = createProgress({ variant: 'circular', shape: 'wavy', indeterminate: true });
      flush(1000);
      flush(1000 + time);
      const arc = shapes(progress).find((s) => s.kind === 'line')!;
      progress.destroy();
      frames = [];
      const [x, y] = arc.points![0]!;
      return Math.hypot(x - 24, y - 24);
    };
    // 48px default wavy size: amplitude 1.6, radius 24 less half the 4px stroke less the amplitude
    const amplitude = 1.6;
    const radius = 24 - 2 - amplitude;
    expect(startRadius(250)).toBeCloseTo(radius + amplitude, 4);
    expect(startRadius(750)).toBeCloseTo(radius - amplitude, 4);
  });

  test('circular: the arc\'s wave is a sine raised to the 0.8 power too', () => {
    // 100ms into the 18px wave of a 48px circle, the arc's start sits a tenth
    // of a wavelength off the centre line: sin is 0.588 there, 0.653 shaped
    frames = [];
    const progress = createProgress({ variant: 'circular', shape: 'wavy', indeterminate: true });
    flush(1000);
    flush(1100);
    const arc = shapes(progress).find((s) => s.kind === 'line')!;
    progress.destroy();
    frames = [];
    const [x, y] = arc.points![0]!;
    const amplitude = 1.6;
    const radius = 24 - 2 - amplitude;
    expect(Math.abs(Math.hypot(x - 24, y - 24) - radius)).toBeCloseTo(amplitude * Math.sin(0.2 * Math.PI) ** 0.8, 4);
  });

  // The wave's custom properties
  test('wave custom properties: unset, the wave keeps its defaults', () => {
    // 800ms in, the 40px determinate wave has travelled 32px; 3px crests on a 10px canvas
    const points = wavyBar('ltr', 800, { value: 60 });
    expect(points.length).toBeGreaterThan(50);
    for (const [x, y] of points) {
      expect(y).toBeCloseTo(5 + 3 * shaped(Math.sin((2 * Math.PI * (x + 32)) / 40)), 6);
    }
  });

  test('wave custom properties: set, the wave uses them', () => {
    const tokens = { wavelength: '30px', amplitude: '4px', speed: '0.5', power: '1.5' };
    // 800ms at half a wavelength a second is 12px; 4px crests on a 12px canvas
    const determinate = wavyBar('ltr', 800, { value: 60 }, tokens);
    for (const [x, y] of determinate) {
      expect(y).toBeCloseTo(6 + 4 * shaped(Math.sin((2 * Math.PI * (x + 12)) / 30), 1.5), 6);
    }
    // The indeterminate wavelength is its own
    const indeterminate = wavyBar('ltr', 800, { indeterminate: true }, { ...tokens, 'indeterminate-wavelength': '16px' });
    for (const [x, y] of indeterminate) {
      expect(y).toBeCloseTo(6 + 4 * shaped(Math.sin((2 * Math.PI * (x + 6.4)) / 16), 1.5), 6);
    }

    frames = [];
    const linear = createProgress({ shape: 'wavy', value: 60 });
    linear.element.style.setProperty('--mtrl-progress-wave-amplitude', '4px');
    document.body.append(linear.element);
    flush(1000);
    expect(linear.canvas.style.height).toBe('12px'); // the 4px track and 4px either side

    // The circle: 24px waves at 2 a second put a crest on the arc's start at 125ms
    const startRadius = (time: number): number => {
      frames = [];
      const progress = createProgress({ variant: 'circular', shape: 'wavy', indeterminate: true });
      progress.element.style.setProperty('--mtrl-progress-wave-wavelength', '24px');
      progress.element.style.setProperty('--mtrl-progress-wave-amplitude', '3px');
      progress.element.style.setProperty('--mtrl-progress-wave-speed', '2');
      document.body.append(progress.element);
      flush(1000);
      flush(1000 + time);
      const arc = shapes(progress).find((s) => s.kind === 'line')!;
      progress.destroy();
      frames = [];
      const [x, y] = arc.points![0]!;
      return Math.hypot(x - 24, y - 24);
    };
    expect(startRadius(125)).toBeCloseTo(24 - 2 - 3 + 3, 4);
    expect(startRadius(375)).toBeCloseTo(24 - 2 - 3 - 3, 4);
  });

  test('wave custom properties: a value it does not read keeps the default', () => {
    const tokens = { wavelength: '2rem', amplitude: '-1px', speed: 'fast', power: '0' };
    const points = wavyBar('ltr', 800, { value: 60 }, tokens);
    for (const [x, y] of points) {
      expect(y).toBeCloseTo(5 + 3 * shaped(Math.sin((2 * Math.PI * (x + 32)) / 40)), 6);
    }
  });

  test('wave custom properties: crossed ramp thresholds use the default pair', () => {
    const config = { value: 50 };
    const defaults = wavyBar('ltr', 800, config);
    expect(wavyBar('ltr', 800, config, { 'ramp-start': '0.8', 'ramp-end': '0.2' })).toEqual(defaults);
    expect(wavyBar('ltr', 800, config, { 'ramp-start': '0.95' })).toEqual(defaults);
    expect(wavyBar('ltr', 800, config, { 'ramp-end': '0.05' })).toEqual(defaults);
    expect(wavyBar('ltr', 800, config, { 'ramp-start': '0.8', 'ramp-end': '0.85' })).not.toEqual(defaults);
  });

  test('wave custom properties: read once, and again when the colours are read again', () => {
    // The colours, and the wave with them, are read again when the theme
    // changes or the element is laid out somewhere else: one hook, run here
    // through the element's ResizeObserver. The theme's MutationObserver is
    // shared by the whole run, and bound to the first test document that
    // registers with it while that one's callbacks live, so a theme change in
    // this file is not a signal the suite can wait for.
    const OriginalResizeObserver = g.ResizeObserver;
    const relaid: ((entries: unknown[]) => void)[] = [];
    g.ResizeObserver = class {
      constructor(callback: (entries: unknown[]) => void) { relaid.push(callback); }
      observe() {}
      disconnect() {}
    };
    // Counts the wave reads on the computed styles the component asks for
    const original = dom.window.getComputedStyle;
    let reads = 0;
    dom.window.getComputedStyle = ((element: Element, pseudo?: string | null) => {
      const style = original.call(dom.window, element, pseudo);
      return new Proxy(style, {
        get(target, key) {
          if (key === 'getPropertyValue') {
            return (name: string) => {
              if (name.startsWith('--mtrl-progress-wave-')) reads++;
              return target.getPropertyValue(name);
            };
          }
          const value = Reflect.get(target, key, target);
          return typeof value === 'function' ? value.bind(target) : value;
        },
      });
    }) as typeof original;
    frames = [];
    sized(null, 400);
    const progress = createProgress({ shape: 'wavy', indeterminate: true });
    try {
      progress.element.style.setProperty('--mtrl-progress-wave-amplitude', '4px');
      flush(500);
      expect(reads).toBe(0); // detached: nothing to read yet
      document.body.append(progress.element);
      for (let time = 1000; time <= 2000; time += 100) flush(time);
      expect(reads).toBe(7);
      expect(progress.canvas.style.height).toBe('12px');
      // A change is not looked for frame by frame
      progress.element.style.setProperty('--mtrl-progress-wave-amplitude', '2px');
      flush(2100);
      expect(reads).toBe(7);
      // Read again with the colours, once
      expect(relaid.length).toBeGreaterThan(0);
      for (const callback of relaid) callback([]);
      expect(reads).toBe(14);
      expect(progress.canvas.style.height).toBe('8px');
      flush(2200);
      expect(reads).toBe(14);
    } finally {
      dom.window.getComputedStyle = original;
      g.ResizeObserver = OriginalResizeObserver;
      progress.destroy();
      frames = [];
    }
  });

  test('values are clamped, reported and announced', () => {
    const progress = createProgress({ value: 10 });
    const changes: number[] = [];
    // The emitter's payload, `{ value, max }`, not a DOM event.
    progress.on('change', ({ value }) => changes.push(value));
    progress.setValue(60, false);
    expect(progress.getValue()).toBe(60);
    expect(progress.element.getAttribute('aria-valuenow')).toBe('60');
    expect(changes).toEqual([60]);
    progress.setValue(500, false);
    expect(progress.getValue()).toBe(100);
    progress.setValue(-5, false);
    expect(progress.getValue()).toBe(0);
  });

  test('the progress of an empty upload, 0 / 0, is 0', () => {
    const empty = 0 / 0;
    const created = createProgress({ value: empty, buffer: empty, showLabel: true });
    const updated = createProgress({ value: 40, buffer: 60, showLabel: true });
    updated.setValue(empty, false);
    updated.setBuffer(empty);
    for (const progress of [created, updated]) {
      expect(progress.getValue()).toBe(0);
      expect(progress.getBuffer()).toBe(0);
      expect(progress.getMax()).toBe(100);
      expect(progress.element.getAttribute('aria-valuenow')).toBe('0');
      expect(progress.element.textContent).toBe('0%');
      expect(progress.element.innerHTML).not.toContain('NaN');
      progress.setValue(50, false);
      expect(progress.getValue()).toBe(50);
      progress.destroy();
    }
  });

  test('an empty total announces zero even when the value is omitted', () => {
    const progress = createProgress({ max: 0, showLabel: true });
    expect(progress.element.getAttribute('aria-valuemax')).toBe('0');
    expect(progress.element.getAttribute('aria-valuenow')).toBe('0');
    expect(progress.element.textContent).toBe('0%');
    expect(progress.element.getAttribute('aria-valuetext')).toBe('0%');
    progress.destroy();
  });

  test('creation clamps the announced value to an empty total', () => {
    const progress = createProgress({
      value: 50, max: 0, showLabel: true, labelFormatter: (value, max) => `${value} of ${max}`,
    });
    expect(progress.getValue()).toBe(0);
    expect(progress.element.textContent).toBe('0 of 0');
    expect(progress.element.getAttribute('aria-valuenow')).toBe('0');
    expect(progress.element.getAttribute('aria-valuetext')).toBe('0 of 0');
    progress.destroy();
  });

  test('an empty total follows the formatter and omits value text while indeterminate', () => {
    const progress = createProgress({ max: 0, indeterminate: true, showLabel: true });
    const text = () => progress.element.getAttribute('aria-valuetext');
    expect(text()).toBeNull();
    progress.setIndeterminate(false);
    expect(text()).toBe('0%');
    progress.setLabelFormatter((value, max) => `${value} of ${max}`);
    expect(text()).toBe(progress.element.textContent);
    progress.setIndeterminate(true);
    expect(text()).toBeNull();
    progress.setIndeterminate(false);
    expect(text()).toBe('0 of 0');
    progress.destroy();
  });

  test('a value write refreshes the empty total announcement with the label', () => {
    let message = 'Waiting';
    const progress = createProgress({ max: 0, showLabel: true, labelFormatter: () => message });
    message = 'Empty';
    progress.setValue(50, false);
    expect(progress.element.textContent).toBe(message);
    expect(progress.element.getAttribute('aria-valuetext')).toBe(message);
    progress.destroy();
  });

  test('showing the label again refreshes the empty total announcement', () => {
    let message = 'Waiting';
    const progress = createProgress({ max: 0, showLabel: true, labelFormatter: () => message });
    progress.hideLabel();
    message = 'Empty';
    progress.showLabel();
    expect(progress.element.textContent).toBe(message);
    expect(progress.element.getAttribute('aria-valuetext')).toBe(message);
    progress.destroy();
  });

  test('indeterminate changes leave authored value text alone for a positive total', () => {
    const progress = createProgress({ max: 100, value: 50 });
    progress.element.setAttribute('aria-valuetext', 'Halfway');
    progress.setIndeterminate(true);
    expect(progress.element.getAttribute('aria-valuetext')).toBe('Halfway');
    progress.setIndeterminate(false);
    expect(progress.element.getAttribute('aria-valuetext')).toBe('Halfway');
    progress.destroy();
  });

  test('a NaN maximum falls back to the default range', () => {
    const progress = createProgress({ max: NaN, value: 50 });
    expect(progress.element.getAttribute('aria-valuemax')).toBe('100');
    expect(progress.element.getAttribute('aria-valuenow')).toBe('50');
    expect(progress.getMax()).toBe(100);
    expect(progress.getValue()).toBe(50);
    progress.destroy();
  });

  test('an empty total uses the formatter even without a visible label', () => {
    const progress = createProgress({ max: 0, labelFormatter: (value, max) => `${value} of ${max}` });
    expect(progress.element.textContent).toBe('');
    expect(progress.element.getAttribute('aria-valuetext')).toBe('0 of 0');
    progress.destroy();
  });

  test('a repeated write to an empty total still announces the clamped value', () => {
    const progress = createProgress({ value: 50, max: 0 });
    progress.setValue(50, false);
    expect(progress.element.getAttribute('aria-valuenow')).toBe('0');
    progress.destroy();
  });

  test('a total of 0 stays 0 and is shown as 0%', () => {
    const progress = createProgress({ value: 0, buffer: 0, max: 0, showLabel: true });
    const completed: unknown[] = [];
    progress.on('complete', (detail: unknown) => completed.push(detail));
    progress.setValue(50, false);
    expect(progress.getMax()).toBe(0);
    expect(progress.getValue()).toBe(0);
    expect(completed).toEqual([{ value: 0, max: 0 }]);
    expect(progress.element.textContent).toBe('0%');
    expect(progress.element.innerHTML).not.toContain('NaN');
    progress.destroy();

    const files = createProgress({
      value: 0, max: 0, showLabel: true, labelFormatter: (value, max) => `${value} of ${max}`,
    });
    expect(files.element.textContent).toBe('0 of 0');
    files.destroy();
  });

  test('an immediate update announces the value before firing complete once', () => {
    const progress = createProgress({ value: 0 });
    const events: string[] = [];
    progress.on('change', ({ value }) => events.push(`change:${value}`));
    progress.on('complete', ({ value, max }) => {
      if (value === max) events.push(`complete:${progress.element.getAttribute('aria-valuenow')}`);
    });
    progress.setValue(100, false);
    expect(events).toEqual(['change:100', 'complete:100']);
  });

  // The emitter, as every component's; not DOM CustomEvents.
  test('events carry { value, max } through the emitter, and off() stops them', () => {
    const progress = createProgress({ value: 0, max: 50 });
    const seen: unknown[] = [];
    let dom = 0;
    progress.element.addEventListener('change', () => dom++);
    const handler = (payload: { value: number; max: number }) => seen.push(payload);
    progress.on('change', handler);
    progress.setValue(20, false);
    progress.off('change', handler);
    progress.setValue(30, false);
    expect(seen).toEqual([{ value: 20, max: 50 }]);
    expect(dom).toBe(0);
  });

  test('thickness and shape can change after creation', () => {
    const progress = createProgress({ value: 50 });
    progress.setThickness('thick');
    expect(progress.getThickness()).toBe(8);
    expect(progress.canvas.style.height).toBe('8px');
    progress.setShape('wavy');
    expect(progress.getShape()).toBe('wavy');
    expect(progress.canvas.style.height).toBe('14px'); // 8 + 2 * 3
    progress.setShape('flat');
    expect(progress.canvas.style.height).toBe('8px');
  });

  test('a value change keeps the replacement label formatter', () => {
    const progress = createProgress({ value: 10, showLabel: true, labelFormatter: value => `${value}%` });
    progress.setLabelFormatter((value, max) => `${value} of ${max}`);
    expect(progress.element.textContent).toBe('10 of 100');
    progress.setValue(20, false);
    expect(progress.element.textContent).toBe('20 of 100');
    progress.destroy();
  });

  test('a formatter set while hidden survives showing the label and changing the value', () => {
    const progress = createProgress({ value: 10, showLabel: true, labelFormatter: value => `${value}%` });
    progress.hideLabel();
    progress.setLabelFormatter(value => `${value} files`);
    expect(progress.element.textContent).toBe('');
    progress.showLabel();
    expect(progress.element.textContent).toBe('10 files');
    progress.setValue(20, false);
    expect(progress.element.textContent).toBe('20 files');
    progress.destroy();
  });

  test('the first custom formatter replaces the default percentage on later writes', () => {
    const progress = createProgress({ value: 10, showLabel: true });
    progress.setLabelFormatter(value => `${value} files`);
    expect(progress.element.textContent).toBe('10 files');
    progress.setValue(20, false);
    expect(progress.element.textContent).toBe('20 files');
    progress.destroy();
  });

  test('the label is optional and sits outside the canvas', () => {
    const progress = createProgress({ value: 42, showLabel: true });
    const label = progress.element.querySelector('.mtrl-progress__label');
    expect(label?.textContent).toBe('42%');
    progress.setLabelFormatter((v: number, m: number) => `${v} of ${m}`);
    expect(progress.element.querySelector('.mtrl-progress__label')!.textContent).toBe('42 of 100');
    progress.hideLabel();
    expect(progress.element.querySelector('.mtrl-progress__label')).toBeNull();
    expect(createProgress({ value: 1 }).element.querySelector('.mtrl-progress__label')).toBeNull();
  });

  test('hiding stops the animation and marks the element hidden', () => {
    const progress = createProgress({ indeterminate: true });
    document.body.appendChild(progress.element);
    expect(progress.isVisible()).toBe(true);
    progress.hide();
    expect(progress.element.hasAttribute('hidden')).toBe(true);
    expect(progress.isVisible()).toBe(false);
    frames = [];
    flush();
    expect(frames.length).toBe(0);
    progress.show();
    expect(progress.isVisible()).toBe(true);
    expect(frames.length).toBeGreaterThan(0);
  });

  test('destroy stops everything and removes the element', () => {
    const progress = createProgress({ indeterminate: true });
    document.body.appendChild(progress.element);
    progress.destroy();
    expect(document.body.contains(progress.element)).toBe(false);
    frames = [];
    flush();
    expect(frames.length).toBe(0);
  });
});

// The colours are the theme where the indicator sits, not only the
// page's. JSDOM does not inherit custom properties, so the section's tokens
// are set on the indicator's own element here; in a browser they inherit from
// any ancestor or shadow host (scripts/check-elements.ts samples the pixels,
// and checks the redraw on a theme change of the section; the theme observer
// is a module singleton bound to the first test file's document, so that is
// checked in test/core/utils.theme.test.ts and in the browser, not here).
describe('progress draws the theme of the section it is in', () => {
  const root = document.documentElement.style;
  beforeEach(() => {
    root.setProperty('--mtrl-sys-color-primary', '#6750a4');
    root.setProperty('--mtrl-sys-color-secondary-container', '#e8def8');
  });
  afterEach(() => {
    root.removeProperty('--mtrl-sys-color-primary');
    root.removeProperty('--mtrl-sys-color-secondary-container');
  });
  const dark = (el: HTMLElement): void => {
    el.style.setProperty('--mtrl-sys-color-primary', '#d0bcff');
    el.style.setProperty('--mtrl-sys-color-secondary-container', '#4a4458');
  };
  const colours = (p: { canvas?: unknown }): string[] => [...new Set(shapes(p).map((s) => s.color))].sort();

  test('a themed section, with :root light: the indicator and track take its colours', () => {
    for (const variant of ['linear', 'circular'] as const) {
      const progress = createProgress({ variant, value: 50 });
      dark(progress.element);
      document.body.appendChild(progress.element);
      progress.setValue(60);
      flush(performance.now() + 5000);
      expect(colours(progress)).toEqual(['#4a4458', '#d0bcff']);
      progress.destroy();
    }
  });

  test('detached, it draws the fallbacks and reads its theme once attached', () => {
    const progress = createProgress({ variant: 'circular', value: 50 });
    dark(progress.element);
    expect(colours(progress)).toEqual(['#6750A4', '#E8DEF8']);
    document.body.appendChild(progress.element);
    progress.setValue(60);
    flush(performance.now() + 5000);
    expect(colours(progress)).toEqual(['#4a4458', '#d0bcff']);
    progress.destroy();
  });
});

// The API reads the state withState built from the config. getApiConfig used to
// carry a fallback that built a state of its own when `comp.state` was missing
// -- unreachable, since withState assigns it unconditionally and runs first,
// and wrong if it had ever run, because it ignored the config: max would have
// become 100, thickness thin and shape flat whatever was asked for. The host
// type requires `state` now, so the fallback is gone and this is what says the
// configured values are the ones in play.
describe('the configured state is the state the API reports', () => {
  test('a max other than 100 is the one values are clamped and reported against', () => {
    const progress = createProgress({ value: 30, max: 200 });

    expect(progress.getValue()).toBe(30);
    expect(progress.element.getAttribute('aria-valuemax')).toBe('200');

    // 150 is over the default max and inside this one.
    progress.setValue(150, false);
    expect(progress.getValue()).toBe(150);

    progress.setValue(500, false);
    expect(progress.getValue()).toBe(200);
  });

  test('a configured thickness and shape survive creation', () => {
    const progress = createProgress({ value: 50, thickness: 'thick', shape: 'wavy' });

    expect(progress.getThickness()).toBe(8);
    expect(progress.getShape()).toBe('wavy');
  });

  test('a configured formatter is the one the label uses', () => {
    const progress = createProgress({
      value: 3,
      max: 9,
      showLabel: true,
      labelFormatter: (v: number, m: number) => `${v}/${m}`,
    });

    expect(progress.element.querySelector('.mtrl-progress__label')?.textContent).toBe('3/9');
  });
});

// Created disabled, the bar had aria-disabled; disabled later it got
// only the class, and enable() left a creation-time aria-disabled behind.
describe('progress disabled state', () => {
  test('disable() and enable() set and clear aria-disabled with the state', () => {
    const progress = createProgress({ value: 20 });
    progress.disable();
    expect([progress.isDisabled(), progress.element.getAttribute('aria-disabled')]).toEqual([true, 'true']);
    progress.enable();
    expect([progress.isDisabled(), progress.element.hasAttribute('aria-disabled')]).toEqual([false, false]);
  });

  test('created disabled, enable() clears it all', () => {
    const progress = createProgress({ value: 20, disabled: true });
    expect([progress.isDisabled(), progress.element.getAttribute('aria-disabled')]).toEqual([true, 'true']);
    progress.enable();
    expect([progress.isDisabled(), progress.element.hasAttribute('aria-disabled')]).toEqual([false, false]);
  });
});

// SetValue(150) drew 100 but reported 150 in aria-valuenow, the
// label and change. One clamped value is used everywhere, at creation too.
describe('progress values past the range', () => {
  test('setValue clamps once, and aria, the label, getValue and change all say the drawn value', () => {
    const progress = createProgress({ value: 10, showLabel: true });
    const changes: Array<{ value: number; max: number }> = [];
    progress.on('change', (payload) => changes.push(payload));
    progress.setValue(150);
    expect(progress.getValue()).toBe(100);
    expect(progress.element.getAttribute('aria-valuenow')).toBe('100');
    expect(progress.element.querySelector('.mtrl-progress__label')?.textContent).toBe('100%');
    expect(changes).toEqual([{ value: 100, max: 100 }]);
    progress.setValue(-5);
    expect(progress.getValue()).toBe(0);
    expect(progress.element.getAttribute('aria-valuenow')).toBe('0');
    expect(changes.at(-1)).toEqual({ value: 0, max: 100 });
  });

  test('setting the same clamped value again emits nothing', () => {
    const progress = createProgress({ value: 100 });
    const changes: unknown[] = [];
    progress.on('change', (payload) => changes.push(payload));
    progress.setValue(150);
    expect(changes).toEqual([]);
  });

  test('a value past the range at creation is clamped', () => {
    const progress = createProgress({ value: 150 });
    expect(progress.getValue()).toBe(100);
    expect(progress.element.getAttribute('aria-valuenow')).toBe('100');
  });
});
