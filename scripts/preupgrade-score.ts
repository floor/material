// Layout-instability snapshots and scoring shared by both pre-upgrade checks.
import assert from "node:assert/strict";
import type { Frame, Page } from "playwright";

type MeasurementPage = Page | Frame;

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}
export interface Snapshot {
  frame: Box;
  /** The host (or, for the React page, each rendered child), then the siblings that follow. */
  hosts: Box[];
  siblings: Box[];
  /**
   * Where each host's label text is, relative to that host's border box. Set
   * for a button with an icon: the light-DOM text before upgrade, the label
   * element after. A trailing icon can move the label while the host's box
   * stays put, which the score cannot see.
   */
  labels: (Point | null)[];
}

/** A box relative to the host's border box. `y` is the top, `h` its height. */
export interface Point {
  x: number;
  y: number;
  h: number;
}

export const snapshot = (p: MeasurementPage, hosts: string, siblings: string): Promise<Snapshot> =>
  p.evaluate(
    ([hostSelector, siblingSelector]) => {
      const box = (element: Element): Box => {
        const r = element.getBoundingClientRect();
        return { x: r.x, y: r.y, w: r.width, h: r.height };
      };
      // What the host shows in the page: its box, and the boxes of what its
      // shadow root renders, which may sit outside it (the top app bar's
      // absolute bar). A zero-area host can still paint that bar on its
      // generated boxes; those boxes count too, or the score reads an empty
      // host against the upgraded bar. Not what is hidden, fixed to the
      // viewport or in the top layer, which appears over the page rather than
      // moving it; and clipped to the viewport, where a closed drawer's sheet
      // waits off-screen.
      const inPage = (element: Element): boolean =>
        element.checkVisibility({ opacityProperty: true, visibilityProperty: true }) &&
        getComputedStyle(element).position !== "fixed" &&
        !element.matches(":modal, :popover-open");
      // A generated box has no element. Copy the properties that place it onto
      // a probe, read that, and remove the probe before anything else is read.
      const generatedBox = (host: Element, which: "::before" | "::after"): Box | null => {
        const style = getComputedStyle(host, which);
        if (style.content === "none" || style.display === "none" || style.visibility === "hidden" || Number(style.opacity) === 0) return null;
        const probe = document.createElement("span");
        probe.style.pointerEvents = "none";
        probe.style.visibility = "hidden";
        probe.style.position = style.position;
        probe.style.display = style.display;
        probe.style.width = style.width;
        probe.style.height = style.height;
        probe.style.margin = style.margin;
        probe.style.inset = style.inset;
        probe.style.top = style.top;
        probe.style.right = style.right;
        probe.style.bottom = style.bottom;
        probe.style.left = style.left;
        probe.style.transform = style.transform;
        probe.style.translate = style.translate;
        host.append(probe);
        const rect = probe.getBoundingClientRect();
        probe.remove();
        if (rect.width <= 0 || rect.height <= 0) return null;
        return { x: rect.x, y: rect.y, w: rect.width, h: rect.height };
      };
      const visual = (host: Element): Box => {
        const own = box(host);
        const raw = [host, ...Array.from(host.shadowRoot?.children ?? [])].filter(inPage).map(box);
        if (own.w === 0 || own.h === 0) {
          for (const which of ["::before", "::after"] as const) {
            const generated = generatedBox(host, which);
            if (generated) raw.push(generated);
          }
        }
        const boxes = raw
          .filter((b) => b.w > 0 && b.h > 0)
          .map((b) => {
            const x = Math.max(b.x, 0);
            const y = Math.max(b.y, 0);
            return { x, y, w: Math.min(b.x + b.w, innerWidth) - x, h: Math.min(b.y + b.h, innerHeight) - y };
          })
          .filter((b) => b.w > 0 && b.h > 0);
        if (!boxes.length) return { ...box(host), w: 0, h: 0 };
        const x = Math.min(...boxes.map((b) => b.x));
        const y = Math.min(...boxes.map((b) => b.y));
        const right = Math.max(...boxes.map((b) => b.x + b.w));
        const bottom = Math.max(...boxes.map((b) => b.y + b.h));
        return { x, y, w: right - x, h: bottom - y };
      };
      // Before upgrade the label is the host's text. After upgrade it is the
      // label element (the part that holds the slot). The host's own box can
      // stay still while this point moves.
      const labelAt = (host: Element): Point | null => {
        if (host.localName !== "m-button" || !host.hasAttribute("icon")) return null;
        const origin = host.getBoundingClientRect();
        const place = (rect: DOMRect): Point => ({ x: rect.x - origin.x, y: rect.y - origin.y, h: rect.height });
        const painted = host.shadowRoot?.querySelector("[part~='label'], .mtrl-button__text");
        if (painted) return place(painted.getBoundingClientRect());
        const text = Array.from(host.childNodes).find(
          (node) => node.nodeType === 3 && (node.textContent ?? "").trim() !== "",
        );
        if (!text) return null;
        const range = document.createRange();
        range.selectNodeContents(text);
        return place(range.getBoundingClientRect());
      };
      const hostElements = Array.from(document.querySelectorAll(hostSelector));
      return {
        frame: box(document.getElementById("stage") as Element),
        hosts: hostElements.map(visual),
        siblings: Array.from(document.querySelectorAll(siblingSelector), box),
        labels: hostElements.map(labelAt),
      };
    },
    [hosts, siblings] as const
  );

/** Area of the union of rectangles inside the frame, on a 1 px grid. */
const unionArea = (rects: Box[], frame: Box): number => {
  if (!rects.length) return 0;
  const w = Math.ceil(frame.w);
  const h = Math.ceil(frame.h);
  const grid = new Uint8Array(w * h);
  let area = 0;
  for (const r of rects) {
    if (r.w <= 0 || r.h <= 0) continue;
    const x0 = Math.max(0, Math.floor(r.x - frame.x));
    const y0 = Math.max(0, Math.floor(r.y - frame.y));
    const x1 = Math.min(w, Math.ceil(r.x - frame.x + r.w));
    const y1 = Math.min(h, Math.ceil(r.y - frame.y + r.h));
    for (let y = y0; y < y1; y++) {
      for (let x = x0; x < x1; x++) {
        if (!grid[y * w + x]) {
          grid[y * w + x] = 1;
          area++;
        }
      }
    }
  }
  return area;
};

/** Impact fraction times distance fraction, over a frame that holds both states. */
export const score = (before: Snapshot, after: Snapshot, bounds?: Box): number => {
  const frame = bounds ?? { x: before.frame.x, y: before.frame.y, w: before.frame.w, h: Math.max(before.frame.h, after.frame.h, 1) };
  const impact: Box[] = [];
  let distance = 0;
  const shifted = (a: Box, b: Box): void => {
    // An empty previous box had no visible start. Size changes can affect
    // the impact area of a move, but cannot create a move on their own.
    if (a.w <= 0 || a.h <= 0) return;
    const moved = Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));
    if (moved < 0.5) return;
    distance = Math.max(distance, moved);
    impact.push(a, b);
  };
  assert.equal(before.hosts.length, after.hosts.length, "The hosts changed between the snapshots");
  before.hosts.forEach((box, i) => shifted(box, after.hosts[i]));
  before.siblings.forEach((box, i) => shifted(box, after.siblings[i]));
  if (!distance || frame.w <= 0 || frame.h <= 0) return 0;
  const impactFraction = unionArea(impact, frame) / (frame.w * frame.h);
  const distanceFraction = Math.min(1, distance / Math.max(frame.w, frame.h));
  return impactFraction * distanceFraction;
};
