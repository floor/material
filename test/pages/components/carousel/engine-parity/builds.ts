// test/pages/components/carousel/engine-parity/builds.ts
//
// The engine's bundle for the parity test, from this tree (or SOURCE), read
// through a plugin that shows its position and reports its decisions.
import { resolve } from "node:path";
import * as sass from "sass";
import { directionArmsPrelude, sassOptions } from "../../../../../scripts/build-styles";

export const root = resolve(import.meta.dir, "../../../../..");
process.chdir(root);
export const scratch = resolve(root, "tmp/engine-parity");
type Edit = [file: RegExp, from: string, to: string];

export const patched = (text: string, pairs: Array<[from: string, to: string]>, file: string): string => {
  for (const [from, to] of pairs) {
    if (text.split(from).length !== 2) throw new Error(`${file}: ${text.split(from).length - 1} of ${from.slice(0, 60)}`);
    text = text.replace(from, () => to);
  }
  return text;
};
const engine: Array<[string, string]> = [
  ["  const announce = createAnnouncer(element);", "  (window as any).__core = core; const announce = createAnnouncer(element);"],
];
/** An entry's script, with its files read through `edit`. */
export const bundled = async (entry: string, filter: RegExp, edit: (text: string, path: string) => string): Promise<string> => {
  const output = await Bun.build({ entrypoints: [entry], target: "browser", format: "esm", plugins: [{ name: "read", setup(builder) {
    builder.onLoad({ filter }, async ({ path }) => ({ contents: edit(await Bun.file(path).text(), path), loader: "ts" }));
  } }] });
  if (!output.success) throw new Error(String(output.logs));
  return output.outputs[0]!.text();
};
/** The engine's script. `edits` changes its own files, for a switch or a fault. */
export const bundle = async (edits: Edit[] = []): Promise<string> => {
  const entry = resolve(scratch, "engine-entry.ts");
  const source = resolve(process.env.SOURCE ?? "src");
  await Bun.write(entry, `import { createCarousel } from "${source}/components/carousel/index"; import { windowedEngine } from "${source}/components/carousel/windowed-engine"; Object.assign(window, { createCarousel, windowedEngine });`);
  return bundled(entry, /(carousel\/(windowed-engine|(?:engine\/)?\w+)\.ts$|core\/scroll\/(engine|viewport|input|motion|release|landing|track)\.ts$)/, (source, path) => {
    let text = source;
    for (const [file, from, to] of edits) if (file.test(path)) text = patched(text, [[from, to]], path);
    if (path.endsWith("core/scroll/engine.ts")) {
      return patched(text, [
        ["motion.letGo(plan, landing);", "(window as any).__decide?.({ kind: plan.kind, hand: velocity, landing, position: motion.position() }); motion.letGo(plan, landing);"],
        ["if (!gap && !motion.moving()) options.onRest(position);",
          'if (!gap && !motion.moving()) { (window as any).__decide?.({ kind: "settle", hand: speed, landing: target, position }); options.onRest(position); }'],
      ], path);
    }
    if (!path.endsWith("/windowed.ts")) return text;
    if (text.includes("attachScrollInput")) {
      return patched(text, [[engine[0]![0], "  (window as any).__core = { ...core, jump: (px: number) => core.scrollTo(px, 'jump') }; const announce = createAnnouncer(element);"]], path);
    }
    text = patched(text, engine, path);
    // What is let go: with a motion, or on the stop it is on.
    // An older SOURCE tree reads position as a getter; this tree reads it as a method.
    const method = "core.letGo(release({ position: core.position(), velocity, landing, start, end }), landing);";
    const getter = "core.letGo(release({ position: core.position, velocity, landing, start, end }), landing);";
    const call = text.includes(method);
    const read = call ? "core.position()" : "core.position";
    return patched(text, [[call ? method : getter,
      `const motion = release({ position: ${read}, velocity, landing, start, end }); (window as any).__decide?.({ kind: motion.kind, hand: velocity, landing, position: ${read} }); core.letGo(motion, landing);`],
    ["if (stop === position) settled();", "if (stop === position) { (window as any).__decide?.({ kind: \"settle\", hand: speed, landing: stop, position }); settled(); }"]], path);
  });
};

export const css = sass.compileString(directionArmsPrelude() + (await Bun.file("src/styles/main.scss").text()), sassOptions()).css;

// The standalone 62a226f53 replay kit accepts a browser mount module.
// Run this file to bundle the current adapter, then pass tmp/engine-parity/mount.js to the kit.
if (import.meta.main) {
  const script = await bundle([
    [/\/windowed\.ts$/, "const settled = (): void => {",
      "const settled = (): void => { (window as any).__rest?.();"],
    [/\/windowed\.ts$/, "const layoutObserverEntry: LayoutObserverEntry = {",
      "(window as any).__probe = { selected: () => index, resize: () => resize() }; const layoutObserverEntry: LayoutObserverEntry = {"],
  ]);
  await Bun.write(resolve(scratch, "mount.js"), script + `
export function mount({ box, count, loop, variant }) {
  const slides = Array.from({ length: count }, (_, i) => ({ title: "Item " + (i + 1), image: "/img.svg?" + i, alt: "" }));
  const carousel = window.createCarousel({ engine: window.windowedEngine, slides, loop, variant, landing: "A", padding: 0 });
  box.append(carousel.element);
  const target = carousel.element.querySelector(".mtrl-carousel__scroller");
  const { position, jump, moving } = window.__core;
  return { target, read: position, jump, moving, ...window.__probe, destroy: () => carousel.destroy() };
}
`);
}
