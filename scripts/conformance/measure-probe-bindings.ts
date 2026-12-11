import { createReadStream } from "node:fs";
import { mkdir } from "node:fs/promises";
import { createInterface } from "node:readline";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { entries } from "./entries";
import { bindings, matrixRowId } from "./matrix-bindings";
import { engines, generateMatrix, readFixture, type FixtureReadings } from "./matrix";
import { componentPath, matrixJson, type ComponentRecord } from "./matrix-store";
import type { RowBinding, Status } from "./matrix-types";
import type { BindingCandidate } from "./probe-bindings";
import { publishedReviewInventory, type PublishedRow } from "./probe-reviewed-bindings";
import type { SnapshotCase } from "./probe-snapshot";
import type { BoundPart } from "./real-theme-parts";
import { catalogueEntry, resolveToken } from "./reference-resolver";

type Candidate = { token: string; cataloguePage: string; binding: BindingCandidate };
type Sweep = { inputs: { captures: string }; totals: { component: string; bindingReady: number }[] };
type Target = Candidate & { component: string; fixture: string; capture: string };
type Outcome = { component: string; cataloguePage: string; token: string; row?: string; status: Status; reason?: string };
type Planned = { target: Target; row: RowBinding };

const bindingPath = "conformance/probe-measurement-bindings.json";
const root = resolve(import.meta.dir, "../..");

async function casesAt(file: string, ids: ReadonlySet<string>) {
  const cases = new Map<string, SnapshotCase>();
  const lines = createInterface({ input: createReadStream(file), crlfDelay: Infinity });
  let header = false;
  let complete = false;
  let count = 0;
  for await (const line of lines) {
    if (!line) continue;
    if (!header) {
      const ending = ',"cases":[';
      if (!line.endsWith(ending) || JSON.parse(line.slice(0, -ending.length) + "}").theme?.kind !== "probe") {
        throw new Error(`${file}: expected a probe receipt`);
      }
      header = true;
      continue;
    }
    if (complete) throw new Error(`${file}: unexpected data after completion`);
    if (line.startsWith('],"caseCount":')) {
      const footer = JSON.parse("{" + line.slice(2));
      complete = footer.complete === true && footer.exit === 0 && footer.caseCount === count;
      continue;
    }
    // Dumper frames have one JSON case per line, with a possible trailing comma.
    const match = /^\{"id":("(?:[^"\\]|\\.)*")/.exec(line);
    if (!match) throw new Error(`${file}: expected a fixture case`);
    count++;
    const id = JSON.parse(match[1]!) as string;
    if (ids.has(id)) {
      if (cases.has(id)) throw new Error(`${file}: repeated fixture case ${id}`);
      cases.set(id, JSON.parse(line.replace(/,$/, "")));
    }
  }
  if (!complete) throw new Error(`${file}: missing complete probe footer`);
  return cases;
}

function plan(target: Target, captured: SnapshotCase): RowBinding {
  const { token, cataloguePage, binding } = target;
  const entry = catalogueEntry(token, cataloguePage);
  const reference = resolveToken(token, { cataloguePage });
  if (!entry?.page || !entry.read || reference.state !== "not-yet-measured" || captured.proof.status !== "verified") {
    throw new Error("Missing applicable reference or verified capture");
  }
  const path = binding.inheritance?.paintedElement ?? binding.element;
  const [nodePath, pseudo] = path.split("::");
  const nodes = new Map(captured.nodes.map(node => [node.id, node]));
  const node = nodes.get(nodePath!);
  const paint = pseudo ? node?.pseudos.find(part => part.id === path) : node;
  if (!node || !paint?.paint.visible) throw new Error("Missing captured painted node");
  const interaction = binding.interaction?.node && binding.interaction.selector
    ? { path: binding.interaction.node, selector: binding.interaction.selector } : undefined;
  const identity: BoundPart["identity"] = nodePath!.split("/").flatMap((step, index, steps) => {
    if (step === "shadow") return [];
    const ancestor = nodes.get(steps.slice(0, index + 1).join("/"));
    if (!ancestor) throw new Error("Missing captured ancestor");
    return [{ tag: ancestor.tag, classes: (ancestor.attributes.class ?? "").split(/\s+/).filter(Boolean).sort() }];
  });
  const property = binding.inheritance && binding.property === "color" && node.svgCurrentColor.length === 1
    ? node.svgCurrentColor[0]! : binding.property;
  if (!paint.style[property]) throw new Error("Missing captured CSS longhand");
  const style = property.replace(/^-/, "").replace(/-([a-z])/g, (_, letter: string) => letter.toUpperCase());
  const aspect = /(?:color$|^(?:fill|stroke)$)/.test(property) ? "colour"
    : property.endsWith("-radius") ? "shape" : property === "box-shadow" ? "elevation"
      : /^(?:font-|line-height|letter-spacing)/.test(property) ? "typography" : "other";
  const key = "probe/" + token.replace(/^md\.comp\./, "").replaceAll(".", "/");
  return {
    key, property: token, aspect, case: binding.case,
    probe: { part: "probe:" + key, style },
    m3Token: token,
    // The references check compares spec.section exactly with the generator's form.
    spec: { value: reference.value, url: entry.page, section: `Tokens & specs · ${token}`, read: entry.read },
    boundPart: {
      path, identity, property, bindingElement: binding.element, bindingProperty: binding.property,
      state: captured.state, ...(interaction && { interaction }),
    },
  };
}

async function main() {
  const { values } = parseArgs({ options: {
    reports: { type: "string", multiple: true }, out: { type: "string" },
  } });
  if (!values.reports?.length || !values.out) throw new Error("Use --reports <sweep directory> --out <new evidence directory>");
  const out = resolve(values.out);
  await mkdir(out, { recursive: true });
  const targets = new Map<string, Target>();
  for (const dir of values.reports) {
    const sweep = await Bun.file(join(dir, "probe-sweep-summary.json")).json() as Sweep;
    for (const { component, bindingReady } of sweep.totals) {
      if (!bindingReady) continue;
      const fixture = bindings.find(binding => binding.id === component)?.fixture ?? component;
      const report = await Bun.file(join(dir, component + ".probe-report.json")).json() as { candidates: Candidate[] };
      if (report.candidates.length !== bindingReady) throw new Error(`${component}: incomplete candidate list`);
      for (const candidate of report.candidates) targets.set(JSON.stringify([component, candidate.cataloguePage, candidate.token]), {
        ...candidate, component, fixture, capture: join(sweep.inputs.captures, fixture + ".json"),
      });
    }
  }
  const outcomes: Outcome[] = [];
  const none = (target: Target, reason: string) => outcomes.push({
    component: target.component, cataloguePage: target.cataloguePage, token: target.token, status: "no-value", reason,
  });
  const planned = new Map<string, Planned[]>();
  const groups = new Map<string, Target[]>();
  for (const target of targets.values()) {
    const group = groups.get(target.capture) ?? [];
    group.push(target);
    groups.set(target.capture, group);
  }
  for (const [file, group] of groups) {
    const captured = await casesAt(file, new Set(group.map(target => target.binding.case)));
    for (const target of group) {
      const row = captured.get(target.binding.case);
      if (!row) {
        none(target, "Exact fixture case is absent in the capture");
        continue;
      }
      try {
        const proposed = plan(target, row);
        const component = planned.get(target.component) ?? [];
        component.push({ target, row: proposed });
        planned.set(target.component, component);
      } catch (error) {
        none(target, String(error));
      }
    }
  }

  const added: Record<string, RowBinding[]> = {};
  const measured = new Map<string, FixtureReadings>();
  for (const [component, candidates] of planned) {
    const fixture = candidates[0]!.target.fixture;
    const entry = entries.get(fixture);
    if (!entry) {
      for (const { target } of candidates) none(target, "Fixture has no published matrix component");
      continue;
    }
    const { component: published } = await Bun.file(join(root, componentPath(component))).json() as ComponentRecord<PublishedRow>;
    const reviewed = new Set(publishedReviewInventory(component, published.properties)
      .flatMap(row => [...row.tokens]));
    const parts: Record<string, Record<string, BoundPart>> = {};
    for (const { row } of candidates) (parts[row.case] ??= {})[row.probe.part] = row.boundPart!;
    const ids = Object.keys(parts);
    const themeCases = [...new Set(candidates.filter(({row}) => ["colour", "shape", "typography"].includes(row.aspect))
      .map(({row}) => row.case))];
    const metricCases = [...new Set(candidates.filter(({row}) => ["shape", "typography", "elevation"].includes(row.aspect))
      .map(({row}) => row.case))];
    const readings: FixtureReadings = [];
    for (const engine of engines) {
      const measurements = await readFixture(entry, ids, engine, themeCases, metricCases, parts).catch(async () => {
        // A failed state in a batch must not discard the other verified cases.
        const surviving = new Map();
        for (const id of ids) {
          try {
            const result = await readFixture(entry, [id], engine, themeCases.filter(key => key === id),
              metricCases.filter(key => key === id), { [id]: parts[id]! });
            surviving.set(id, result.get(id)!);
          } catch (error) {
            console.error(`${component} ${engine} ${id}: ${error}`);
          }
        }
        return surviving;
      });
      readings.push({ engine, measurements });
    }
    await Bun.write(join(out, component + ".real-theme-readings.json"), matrixJson(readings.map(({engine, measurements}) =>
      ({ engine, cases: [...measurements.values()] }))));
    for (const { row, target } of candidates) {
      const missing = readings.find(({ measurements }) => {
        const result = measurements.get(row.case);
        if (!result?.parts[row.probe.part]) return true;
        if (row.aspect !== "colour") return false;
        return !result.themes || ["light", "dark", "seed"].some(theme =>
          !result.themes![theme as "light" | "dark" | "seed"][row.probe.part]);
      });
      if (missing) {
        none(target, `${missing.engine}: exact node, pseudo or state could not be verified in the stock theme`);
        continue;
      }
      const existing = bindings.find(binding => binding.id === component)?.rows ?? [];
      if (reviewed.has(target.token) || existing.some(prior => prior.key === row.key || prior.m3Token === row.m3Token || prior.m3Tokens?.includes(row.m3Token!))) {
        none(target, "Token is already protected by a matrix binding");
        continue;
      }
      (added[component] ??= []).push(row);
    }
    measured.set(component, readings);
  }

  const output = join(out, "matrix-rows.json");
  const ids = new Map<string, Target>();
  for (const [component, rows] of Object.entries(added)) {
    const fixture = bindings.find(binding => binding.id === component)!;
    fixture.rows.push(...rows);
    for (const row of rows) {
      const target = planned.get(component)!.find(item => item.row === row)!.target;
      ids.set(matrixRowId(component, row.key), target);
    }
  }
  if (ids.size) {
    await generateMatrix(entries, false, {
      out: output, rowIds: new Set(ids.keys()),
      readComponent: async binding => measured.get(binding.id)!,
    });
    const matrix = await Bun.file(output).json() as { components: {id: string; properties: {
      id: string; m3Token: string; status: { spec: Status };
    }[]}[] };
    for (const component of matrix.components) {
      for (const row of component.properties) outcomes.push({
        component: component.id, cataloguePage: ids.get(row.id)!.cataloguePage,
        token: row.m3Token, row: row.id, status: row.status.spec,
      });
    }
  }
  const counts = {
    total: targets.size,
    measured: outcomes.filter(outcome => outcome.row).length,
    match: outcomes.filter(outcome => outcome.status === "match").length,
    mismatch: outcomes.filter(outcome => outcome.status === "drift").length,
    none: outcomes.filter(outcome => outcome.status === "no-value").length,
  };
  if (outcomes.length !== targets.size) throw new Error("Measurement ledger did not account for every target");
  const current = await Bun.file(join(root, bindingPath)).json() as Record<string, RowBinding[]>;
  for (const [component, rows] of Object.entries(added)) (current[component] ??= []).push(...rows);
  await Bun.write(join(out, "probe-measurement-bindings.json"), matrixJson(current));
  await Bun.write(join(out, "measurement-summary.json"), matrixJson({ reports: values.reports, counts, outcomes }));
  await Bun.write(join(out, "row-to-token.tsv"), [
    ["component", "catalogue_page", "row", "token", "status", "reason"],
    ...outcomes.map(row => [row.component, row.cataloguePage, row.row, row.token, row.status, row.reason]),
  ].map(row => row.join("\t")).join("\n") + "\n");
  console.log(counts);
}
await main();
