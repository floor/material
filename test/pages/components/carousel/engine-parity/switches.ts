// test/pages/components/carousel/engine-parity/switches.ts
//
// The engine's rules, one at a time, put on the base's side or on one
// that was tried. A switch is an edit of the engine's source while a bundle is
// made for a test or a page: there is no switch in the product. An edit whose text
// is not there any more fails the bundle.
export type Edit = [file: RegExp, from: string, to: string];
export interface Switch {
  name: string;
  /** The port plan's row; 0 for one that the base has no part in */
  row: number;
  product: string;
  other: string;
  edits: Edit[];
  /** The recorded streams and departures in which the engine is then the base, and what is compared */
  proof: Array<{ names: string[]; by: "positions" | "refused" | "captured" | "rests"; with?: string[] }>;
}

const input = /carousel\/engine\/input\.ts$/;
const shared = /core\/scroll\/input\.ts$/;
const core = /core\/scroll\/motion\.ts$/;
const wiring = /carousel\/engine\/windowed\.ts$/;
const lateEnds = ["moved on 400 px, 240 ms after", "moved on 7 px, 105 ms after", "moved on 400 px, 240 ms after, the capture lost first"];
const flicks = [1000, 2500, 8000].flatMap((speed) => [60, 75].map((angle) => `mouse at ${angle} degrees, ${speed}`));
const each = (name: string): string[] => [2000, 8000].map((speed) => `${name}, ${speed}`);
const unseen = [...lateEnds, ...each("a move with no button, then the lift"), ...each("a move with no button where it was, then the lift"), ...each("the capture lost first"), ...["A1", "A2", "A3", "B1", "B2", "B3"].map((name) => `recorded ${name}`)];

export const switches: Switch[] = [
  { name: "landing", row: 10, product: "A: whole pages from the stop behind", other: "B: the stop nearest to where the throw would end", proof: [],
    edits: [[/core\/scroll\/landing\.ts$/, "export const ahead: Ahead = wholePages;", "export const ahead: Ahead = nearestToEnd;"]] },
  { name: "captureAtPress", row: 1, product: "the pointer is captured at the first move past the slop", other: "at the press", proof: [{ names: ["pointer capture"], by: "captured" }],
    edits: [[shared, "  const doc = target.ownerDocument;", "  try { target.setPointerCapture(pointerId); } catch {}\n  const doc = target.ownerDocument;"]] },
  { name: "underSlop", row: 2, product: "a press under the slop is a click", other: "it throws at the hand's speed", proof: [{ names: ["5 px in 10 ms"], by: "positions" }], edits: [] },
  { name: "mouseLock", row: 3, product: "a mouse is followed at any angle", other: "across, it is frozen and then thrown from the press", proof: [{ names: flicks, by: "positions" }], edits: [] },
  { name: "touchThrows", row: 4, product: "a finger across is the page's", other: "it is frozen and then thrown from the press", proof: [{ names: ["a finger across, 60 degrees"], by: "positions" }], edits: [] },
  { name: "ignoreButtons", row: 5, product: "a move with the button up ends the press", other: "it is followed", proof: [{ names: unseen, by: "positions", with: ["ignoreLostCapture"] }],
    edits: [[shared, "(held ? options.onMove : leave)(event);", "((true) ? options.onMove : leave)(event);"]] },
  { name: "ignoreLostCapture", row: 5, product: "a lost capture ends the press", other: "nothing", proof: [{ names: [2000, 2500, 8000].map((speed) => `the capture lost and no lift, ${speed}`), by: "positions" }],
    edits: [[shared, "    if (!matches(event) || event.target !== target || !claim(event)) return;\n    leave(event);", "    if (!matches(event) || event.target !== target || !claim(event)) return;\n    void leave;"]] },
  { name: "ignoreBlur", row: 5, product: "a blur ends the press", other: "nothing", proof: [{ names: each("a blur"), by: "positions" }],
    edits: [[shared, "if (event.target === win && claim(event)) leave(event);", "void event;"]] },
  { name: "ignoreHidden", row: 5, product: "a hidden page ends the press", other: "nothing", proof: [{ names: each("a hidden page"), by: "positions" }],
    edits: [[shared, "if (doc.visibilityState === \"hidden\" && claim(event)) leave(event);", "void event;"]] },
  { name: "restOnUnseenEnd", row: 0, product: "an end the hand did not signal throws at its speed", other: "it rests", proof: [{ names: [...each("a move with no button, then the lift"), ...each("the capture lost first"), ...each("a blur"), ...each("a hidden page")], by: "rests" }],
    edits: [
      [shared, "    if ((clientX || clientY) && options.shouldFollowLeave?.(event as PointerEvent)) {", "    if (false) {"],
      [shared, "    if (!active) return;\n    options.onLift(event);", "    options.onCancel(event as PointerEvent);"],
    ] },
  { name: "anyButton", row: 7, product: "the first finger or the primary button", other: "any", proof: [{ names: ["the right button", "a second finger"], by: "positions" }],
    edits: [
      [input, "    if (!e.isPrimary) return;\n", ""],
      [input, "const primary = e.button === 0 && !(e.ctrlKey && e.pointerType === \"mouse\");", "const primary = true;"],
      [shared, "(event.buttons & 1) !== 0", "(event.buttons) !== 0"],
    ] },
  { name: "anyLift", row: 7, product: "its own pointer's lift ends a press", other: "any pointer's", proof: [{ names: ["another pointer's lift"], by: "positions" }],
    edits: [[shared, "    if (!matches(event) || !claim(event)) return;\n    options.onLift(event);", "    if (!claim(event)) return;\n    options.onLift(event);"]] },
  { name: "dragFields", row: 7, product: "a press in a field is the field's", other: "the strip's", proof: [{ names: ["a press in a text field"], by: "positions" }],
    edits: [[wiring, "takes: (target) => !!layout && !isTextEditable(target) && !keepsArrows(target),", "takes: () => !!layout,"]] },
  { name: "nativeDrag", row: 8, product: "a native drag is refused", other: "let through", proof: [{ names: ["a native drag while the hand is down"], by: "refused" }],
    edits: [[input, "(e: DragEvent): void => e.preventDefault()", "(_: DragEvent): void => {}"]] },
  { name: "clickAfterDrag", row: 8, product: "the click after a drag is refused", other: "let through", proof: [{ names: ["the click after a drag"], by: "refused" }],
    edits: [[input, "      swallow = true;\n", ""]] },
  { name: "clickAfterCatch", row: 8, product: "the click after a catch is refused", other: "let through", proof: [{ names: ["the click after a catch"], by: "refused", with: ["clickAfterDrag"] }],
    edits: [[input, "    swallow = moving;\n", "    void moving;\n"]] },
  { name: "softEnds", row: 13, product: "no position is past an end", other: "a spring can swing past one and back", proof: [{ names: ["outward at the first slide"], by: "positions" }],
    edits: [
      [core, "      position = clamp(at);\n", "      position = at;\n"],
      [wiring, "    const stop = Math.abs(speed) < FLING_SPEED ? layout.stops.nearest(position) : ahead(position, speed, flingDistance(speed));\n",
        "    const stop = Math.abs(speed) < FLING_SPEED ? layout.stops.nearest(position) : ahead(position, speed, flingDistance(speed));\n    if (speed && stop === position) { pending = true; throwTo(stop, speed); select(indexAt(stop)); return; }\n"],
    ] },
  { name: "wheelAnyAxis", row: 14, product: "a wheel mostly across is the page's", other: "any deltaX is the strip's", proof: [{ names: ["a wheel mostly across"], by: "positions", with: ["wheelStays"] }, { names: ["a wheel mostly across"], by: "refused" }],
    edits: [[input, "if (Math.abs(delta) < Math.abs(cross)) {", "if (!delta) {"]] },
  { name: "wheelStays", row: 14, product: "fine wheel deltas come to rest on a stop", other: "they stay where they end", proof: [{ names: ["fine wheel deltas, then silence"], by: "positions" }],
    edits: [
      [input, "    if (options.onWheelTurn) {\n", "    if (false && options.onWheelTurn) {\n"],
      [input, "        else options.onRelease(0);", "        else void options;"],
    ] },
];

/** What the base has and a switch cannot give it: each stays the engine's. */
export const without = [
  "the 150 ms decay of a cancel (row 6)", "the loop's shortest way (row 11)", "the 40-slide strip and its stops (row 12)", "Next from the nearest slot (row 15)",
];

/** The edits of a set of switches. Those that meet in one line are written together. */
export const editsOf = (on: string[]): Edit[] => {
  for (const name of on) if (!switches.some((one) => one.name === name)) throw new Error(`no switch ${name}`);
  const edits = switches.filter(({ name }) => on.includes(name)).flatMap((one) => one.edits);
  const [mouse, touch, under] = ["mouseLock", "touchThrows", "underSlop"].map((name) => on.includes(name));
  if (mouse || touch) {
    edits.push(
      [input, "e.timeStamp, e.pointerType !== \"mouse\");", `e.timeStamp, (e.pointerType === "mouse" ? ${mouse ? "\"freeze\"" : "false"} : ${touch ? "\"freeze\"" : "true"}) as boolean);`],
      [core, "          phase = \"idle\";\n          pointer = null;\n          return false;\n        }\n        phase = \"tracking\";\n      }\n",
        "          if ((locked as unknown) === \"freeze\") { (phase as string) = \"frozen\"; return false; }\n          phase = \"idle\";\n          pointer = null;\n          return false;\n        }\n        phase = \"tracking\";\n      }\n      if ((phase as string) === \"frozen\") return false;\n"],
    );
  }
  const dragged = ["phase === \"tracking\"", ...(mouse || touch ? ["(phase as string) === \"frozen\""] : []), ...(under ? ["(phase as string) === \"pending\""] : [])];
  if (dragged.length > 1) edits.push([core, "const dragged = phase === \"tracking\";", `const dragged = ${dragged.join(" || ")};`]);
  return edits;
};
/** Every switch that puts the engine on the base's side. */
export const baseSide = switches.filter(({ row, name }) => row > 0 && name !== "landing").map(({ name }) => name);
