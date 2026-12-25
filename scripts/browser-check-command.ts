import type { Engine } from "../browser-checks/named-engines";

export interface BrowserSpec {
  file: string;
  grep?: string;
  project?: Engine;
}

/** A check can use the planner only when every step is a literal spec invocation. */
export function browserSpecs(check: string, command: string, script: string | undefined): BrowserSpec[] | undefined {
  if (!script || command !== `bun run ${check}`) return undefined;
  const specs: BrowserSpec[] = [];
  for (const step of script.split(" && ")) {
    const match = /^bunx --bun playwright test (browser-checks\/(?:on-demand\/)?[\w-]+\.pw\.ts)(?: -g '(@[\w-]+\$)')?(?: --project=(chromium|firefox|webkit))?$/.exec(step);
    if (!match) return undefined;
    const [, file, grep, project] = match;
    specs.push({ file: file!, ...(grep ? { grep } : {}), ...(project ? { project: project as Engine } : {}) });
  }
  return specs;
}
