// scripts/carousel-faults.ts
//
// What a carousel check bundles beside the source: a fault planted for the
// check to show that it fails without what it guards (MUTATE=<name>), and a
// probe that reports where the strip is, which the page cannot read: there is
// no scroll position.
import type { BunPlugin } from "bun";

/** A file, a text in it, and what the fault puts there */
export type Fault = [file: RegExp, from: string, to: string];

/** A fault: one edit, or several edits that must all be planted together. */
export type FaultSet = Fault | readonly Fault[];

const ENGINE = /carousel\/engine\/windowed\.ts$/;
/** `carousel.element.__strip()`: the strip's position, and the stop of a slide near it, in the strip's own pixels. */
const PROBE: Fault = [ENGINE, "  const announce = createAnnouncer(element);",
  "  (element as any).__strip = () => ({ position: core.position(), stop: (index: number) => layout ? layout.stops.of(index, core.position()) : 0 });\n  const announce = createAnnouncer(element);"];

const edit = (text: string, [, from, to]: Fault, what: string, path: string): string => {
  if (text.split(from).length !== 2) throw new Error(`${what}: its text is not in ${path} once`);
  return text.replace(from, () => to);
};

/**
 * The plugin that plants MUTATE's fault and, with `probe`, the strip's probe; none when there is
 * nothing to plant. An unknown fault, or a text that is not in its file once, stops the check.
 */
export const plantFault = (faults: Record<string, FaultSet>, { probe = false } = {}): BunPlugin[] => {
  const name = process.env.MUTATE;
  const fault = name ? faults[name] : undefined;
  if (name && !fault) throw new Error(`no fault ${name}; there are ${Object.keys(faults).join(", ")}`);
  const planted: Fault[] = !fault ? [] : Array.isArray(fault[0]) ? [...(fault as readonly Fault[])] : [fault as Fault];
  const edits: Array<[Fault, string]> = [...planted.map((one): [Fault, string] => [one, `fault ${name}`]), ...(probe ? [[PROBE, "probe"] as [Fault, string]] : [])];
  if (!edits.length) return [];
  return [{
    name: "carousel-check",
    setup(build) {
      // One loader per file, whatever object its pattern is: a second loader of the same file would never run.
      for (const source of new Set(edits.map(([[file]]) => file.source))) {
        build.onLoad({ filter: new RegExp(source) }, async ({ path }) => {
          let text = await Bun.file(path).text();
          let said = false;
          for (const [one, what] of edits) if (one[0].source === source) {
            text = edit(text, one, what, path);
            if (!said && planted.includes(one)) { said = true; console.log(`MUTATE ${name}: planted in ${path.split("/src/").pop()}`); }
          }
          return { contents: text, loader: "ts" };
        });
      }
    },
  }];
};
