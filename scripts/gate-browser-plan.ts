import { ENGINES, namedEngines, type Engine } from "../browser-checks/named-engines";
import { unitsOf, type Timings, type Unit } from "../browser-checks/timings";
import { browserSpecs } from "./browser-check-command";
import type { GuardJob } from "./gate-log";

export interface BrowserGateUnit extends Unit {
  file: string;
  grep?: string;
  commands: string[];
}

interface BrowserCheckPlan {
  engines: Engine[];
  units: Set<string>;
  omitted: Array<{ file: string; engine: Engine; reason: string }>;
}

export interface BrowserGatePlan {
  checks: Map<string, BrowserCheckPlan>;
  units: BrowserGateUnit[];
}

/** Reconstruct supported invocations even if a historical selector omitted specs. */
export function withBrowserSpecs(jobs: readonly GuardJob[], scripts: Readonly<Record<string, string>>): GuardJob[] {
  return jobs.map(({ specs: _specs, ...job }) => {
    const specs = (job.engine || job.engines?.length) && browserSpecs(job.check, job.command, scripts[job.check]);
    return specs ? { ...job, specs } : job;
  });
}

/** Plan a unit once for each exact file, engine and case shared by picked checks. */
export function planBrowserChecks(
  jobs: readonly GuardJob[],
  readSpec: (file: string) => string,
  timings: Timings = {},
): BrowserGatePlan {
  const grouped = new Map<string, GuardJob[]>();
  for (const job of jobs) {
    if (!job.engine && !job.engines?.length) continue;
    const shared = grouped.get(job.command) ?? [];
    shared.push(job);
    grouped.set(job.command, shared);
  }
  const checks = new Map<string, BrowserCheckPlan>();
  const units = new Map<string, BrowserGateUnit>();
  const enginesByFile = new Map<string, Engine[]>();
  for (const [command, selected] of grouped) {
    const first = selected[0]!;
    if (first.check === "bottom-app-bar-toolbar:check" || !first.specs?.length) continue;
    const selectedEngines = new Set(
      selected.flatMap((job) => job.engines?.length ? job.engines : (job.engine ? [job.engine] : [])),
    );
    const engines = ENGINES.filter((engine) => selectedEngines.has(engine));
    // Older selectors may omit explicit projects; running the command keeps
    // their engine coverage until they can describe the entire check.
    if (engines.length !== selectedEngines.size
      || first.specs.some(({ project }) => project && !engines.includes(project))) continue;
    const check: BrowserCheckPlan = { engines, units: new Set(), omitted: [] };
    checks.set(command, check);
    for (const { file, grep, project } of first.specs) {
      let named = enginesByFile.get(file);
      if (!named) enginesByFile.set(file, (named = namedEngines(readSpec(file))));
      if (project && !named.includes(project)) throw new Error(`${command} requests ${project}, which ${file} does not name`);
      const applicable = project ? named.filter((engine) => engine === project) : named;
      const name = file.split("/").at(-1)!.replace(/\.pw\.ts$/, "");
      for (const engine of engines) {
        if ((!project || project === engine) && !applicable.includes(engine)) {
          check.omitted.push({ file, engine, reason: `does not name ${engine}` });
        }
      }
      for (const { engine, seconds } of unitsOf([name], () => applicable, timings, engines)) {
        const key = JSON.stringify([file, engine, grep ?? null]);
        if (check.units.has(key)) continue;
        check.units.add(key);
        const shared = units.get(key);
        if (shared) shared.commands.push(command);
        else units.set(key, { spec: key, file, grep, engine, seconds, commands: [command] });
      }
    }
  }
  return { checks, units: [...units.values()] };
}

export function noBrowserUnitsResult(check: BrowserCheckPlan): string {
  const reasons = [...new Set(check.omitted.map(({ file, reason }) => `${file} ${reason}`))];
  return `n/a: no Playwright units for ${check.engines.join(" ")} (${reasons.join(", ")})`;
}
