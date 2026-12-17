// test/pages/components/carousel/engine-parity/parity.ts
//
// The windowed engine against recordings of its prototype, the base, and of a copy
// of that with its rules as switches: the same events, on one fake clock, must give
// the same decisions and the same positions. recorded.json holds both.
//
//   ENGINES=chromium,firefox,webkit bun run …/parity.ts
//   LANDING=A|B  ONLY=recorded  VERBOSE=1
//   SWITCHES=0     leaves the switches out
//   REPORT=recorded  prints both decisions and the largest distance between the two strips
//   FAULT=slop|sample|curve|clock     puts a small fault in: the test must see it
//
// Nothing of the product is changed: the bundle is read through a plugin that
// shows its core and reports its decisions.
import { resolve } from "node:path";
import { chromium, firefox, webkit } from "playwright";
import { bundle, root } from "./builds";
import { departures } from "./departures";
import { type Recording, type Run, differs, key, open, run, serve } from "./driver";
import { type Stream, streams } from "./streams";
import { baseSide, editsOf, switches } from "./switches";

process.chdir(root);
const RECORDED = resolve(import.meta.dir, "recorded.json");
const names = (process.env.ENGINES ?? "chromium").split(",");
// The exact Chromium traces run alongside the cross-browser prototype comparison.
if (names.includes("chromium") && !process.env.SOURCE) await import("./exact");
const landings = (process.env.LANDING ?? "A,B").split(",") as Array<"A" | "B">;
const wanted = streams.filter(({ name }) => !process.env.ONLY || name.includes(process.env.ONLY));
const faults: Record<string, [file: RegExp, from: string, to: string]> = {
  slop: [/core\/scroll\/motion\.ts$/, "const SLOP = 6;", "const SLOP = 7;"],
  sample: [/core\/scroll\/motion\.ts$/, "const SAMPLE = 100;", "const SAMPLE = 80;"],
  curve: [/core\/scroll\/release\.ts$/, "const duration = (3 * Math.abs(delta)) / speed;", "const duration = (3.01 * Math.abs(delta)) / speed;"],
  clock: [/core\/scroll\/motion\.ts$/, "const releasedAt = view().performance.now();", "const releasedAt = view().performance.now() + 1;"],
};


const scripts = {} as Record<string, string>;
const fault = process.env.FAULT ? [faults[process.env.FAULT]!] : [];
for (const landing of landings) scripts[`engine${landing}`] = await bundle(landing === "B" ? [...fault, ...editsOf(["landing"])] : fault);
const server = serve(scripts);

let failed = 0;
try {
  const recorded: Recording = await Bun.file(RECORDED).json();
  for (const name of names) {
    const browser = await ({ chromium, firefox, webkit } as Record<string, typeof chromium>)[name]!.launch();
    try {
      const page = await browser.newPage({ viewport: { width: 1200, height: 700 } });
      page.on("pageerror", (error) => { failed++; console.log(name, "page error", error.message); });
      const tally: Record<string, [passed: number, all: number]> = {};
      for (const landing of landings) for (const [at, stream] of wanted.entries()) {
        if (!at) await open(page, server.port!, `engine${landing}`);
        const got = await run(page, stream, landing, recorded.unit);
        const reference = recorded.runs[key(stream.ref, landing, stream)];
        const difference = reference ? differs(reference, got, stream.compare === "positions") : "not recorded";
        const group = `${landing} against the ${stream.ref}, ${stream.name.startsWith("recorded") ? "the recorded six" : stream.compare}`;
        if (reference && process.env.REPORT && stream.name.includes(process.env.REPORT)) {
          const at = (one: Run, i: number) => one.positions[Math.min(i, one.positions.length - 1)]!;
          let most = 0;
          for (let i = 0; i < Math.max(reference.positions.length, got.positions.length); i++) most = Math.max(most, Math.abs(at(reference, i) - at(got, i)));
          const told = ({ decisions: [one] }: Run) => one ? `hand ${one.hand.toFixed(1)} from ${one.position.toFixed(2)} to ${one.landing.toFixed(2)}` : "none";
          console.log(`REPORT ${name} ${landing} ${stream.name}: ${stream.ref} ${told(reference)}; engine ${told(got)}; at most ${most.toFixed(1)} px apart in a frame, ${Math.abs(at(reference, 1e9) - at(got, 1e9)).toFixed(2)} at rest`);
        }
        const row = (tally[group] ??= [0, 0]);
        row[1]++;
        if (!difference) row[0]++;
        else {
          failed++;
          if (process.env.VERBOSE) console.log(`DIFF ${name} ${landing} ${stream.name}: ${difference}`);
        }
      }
      // The ruled departures: what the base does, recorded, and what the engine does.
      const held = departures.filter(({ name }) => !process.env.ONLY || name.includes(process.env.ONLY));
      for (const landing of landings) for (const [at, departure] of held.entries()) {
        if (!at) await open(page, server.port!, `engine${landing}`);
        const before = recorded.runs[key("base", landing, departure)];
        const got = await run(page, departure, landing, recorded.unit);
        const [base, ours] = departure.holds;
        const faults = [
          ...(before && base(before) ? [] : [`the base does not: "${departure.says[0]}", ${JSON.stringify(before?.decisions)}, rested ${before?.positions.at(-1)}`]),
          ...(ours(got) ? [] : [`the engine does not: "${departure.says[1]}", ${JSON.stringify(got.decisions)}, rested ${got.positions.at(-1)}, captured ${got.captured}, refused ${JSON.stringify(got.prevented)}`]),
        ];
        if (faults.length) failed++;
        console.log(`${name}: ${landing} row ${departure.row}, ${departure.name}: ${faults.length ? `FAIL ${faults.join("; ")}` : `the base ${departure.says[0]}; the engine ${departure.says[1]}`}`);
      }
      // Each switch alone, then all of them: the engine is then the base where its rule was the difference.
      if (process.env.SWITCHES !== "0" && !process.env.ONLY && !process.env.FAULT) {
        const named = new Map([...streams, ...departures].map((stream) => [stream.name, stream as Stream]));
        const prove = async (label: string, on: string[], rows: Array<{ names: string[]; by: string; landing: string }>): Promise<void> => {
          const script = `engine_${[...on].sort().join("_")}`;
          scripts[script] ??= await bundle(editsOf(on));
          await open(page, server.port!, script);
          const faults: string[] = [];
          let proved = 0;
          for (const { names, by, landing } of rows) for (const one of names) {
            const stream = named.get(one);
            const reference = stream && recorded.runs[key("base", landing, stream)];
            if (!stream || !reference) { faults.push(`${one}: not recorded`); continue; }
            const got = await run(page, stream, landing, recorded.unit);
            const difference = by === "rests" ? (got.decisions.length === 1 && got.decisions[0]!.hand === 0 ? "" : `decided ${JSON.stringify(got.decisions)}`)
              : by === "positions" ? differs(reference, got, true)
              : by === "captured" ? (reference.captured === got.captured ? "" : `captured at ${got.captured}`)
              : JSON.stringify(reference.prevented) === JSON.stringify(got.prevented) ? "" : `refused ${JSON.stringify(got.prevented)}`;
            if (difference) faults.push(`${one}: ${difference}`);
            else proved++;
          }
          if (faults.length) failed++;
          console.log(`${name}: switch ${label}: ${proved} of ${proved + faults.length} ${rows.some(({ by }) => by === "rests") ? "rest" : "are the base's"}${faults.length ? `; FAIL ${faults.slice(0, 3).join("; ")}` : ""}`);
        };
        if (landings.includes("A")) for (const one of switches) for (const { names, by, with: others = [] } of one.proof) {
          await prove(`${one.name}${others.length ? ` with ${others}` : ""} (${by})`, [one.name, ...others], [{ names, by, landing: "A" }]);
        }
        for (const landing of landings) {
          const rows = [
            { names: streams.filter(({ ref }) => ref === "base").map((stream) => stream.name), by: "positions", landing },
            ...switches.filter(({ name }) => baseSide.includes(name)).flatMap(({ proof }) => proof.map(({ names, by }) => ({ names, by, landing }))),
          ];
          await prove(`all on the base's side, landing ${landing}`, [...baseSide, ...(landing === "B" ? ["landing"] : [])], rows);
        }
      }
      for (const [group, [passed, all]] of Object.entries(tally)) console.log(`${name}: ${group}: ${passed} of ${all}`);
    } finally { await browser.close(); }
  }
} finally { server.stop(true); }
console.log(failed ? `${failed} differences` : "equal");
process.exit(failed ? 1 : 0);
