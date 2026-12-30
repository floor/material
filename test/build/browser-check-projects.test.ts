import { expect, test } from "bun:test";
import { GROUPS, select } from "../../scripts/ci-checks";
import { declaredEnginesOfCheck, fullGroupsJobs } from "../../scripts/gate-log";
import { guardJobs } from "../../scripts/guard-checks";

const { scripts } = await Bun.file("package.json").json() as { scripts: Record<string, string> };
const explicitProjects = Object.entries(scripts).flatMap(([check, command]) => {
  const required = new Set([...command.matchAll(/\s--project=([\w-]+)(?=\s|$)/g)].map(([, engine]) => engine!));
  if (!required.size) return [];
  const spec = /browser-checks\/[\w./-]+\.pw\.ts/.exec(command)?.[0];
  if (!spec) throw new Error(`${check} names a Playwright project without a spec`);
  return [{ check, spec, required }];
});

test("CI and the gate include every explicitly requested Playwright project", () => {
  expect(explicitProjects.length).toBeGreaterThan(0);
  const selected = select({
    files: explicitProjects.map(({ spec }) => spec),
    fastTier: true,
    base: "main",
    components: new Set(),
    scripts,
    imports: new Map(),
  }).matrix;
  const guards = guardJobs(explicitProjects.map(({ check }) => ({ check, reasons: [] })), [], undefined, scripts);
  const gateJobs = fullGroupsJobs();
  const missing: string[] = [];

  for (const { check, required } of explicitProjects) {
    const choices: [string, Array<string | null>][] = [
      ...GROUPS.filter((group) => group.checks.includes(check))
        .map((group): [string, string[]] => [group.group, group.browsers.split(/\s+/)]),
      ...selected.filter((group) => group.checks.includes(check))
        .map((group): [string, string[]] => [`selected ${group.group}`, group.browsers.split(/\s+/)]),
      ["selector", selected.filter((group) => group.checks.includes(check)).flatMap((group) => group.browsers.split(/\s+/))],
      ["guard jobs", guards.filter((job) => job.check === check).flatMap((job) => job.engines ?? (job.engine ? [job.engine] : []))],
      ["gate engines", declaredEnginesOfCheck(check)],
      ["full gate jobs", gateJobs.filter((job) => job.check === check).flatMap((job) => job.engines ?? (job.engine ? [job.engine] : []))],
    ];
    for (const [source, engines] of choices) {
      for (const engine of required) {
        if (!engines.includes(engine)) missing.push(`${check}: ${source} is missing ${engine}`);
      }
    }
  }
  expect(missing).toEqual([]);
});
