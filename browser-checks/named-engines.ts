/**
 * The engines a spec names in its file-level `engines(...)` line: the ones its
 * script ran in. All three when the spec has no such line. The line starts at
 * the margin and is read under the name the spec imports the helper by
 * (`engines as ranIn`).
 *
 * `playwright.config.ts` reads it to leave a spec out of an engine it does not
 * name, and `compare.ts` to know where a spec must pass.
 */
export const ENGINES = ["chromium", "firefox", "webkit"] as const;
export type Engine = (typeof ENGINES)[number];

/** Engines explicitly requested by Playwright's project flags. */
export const projectEngines = (args: readonly string[]): Engine[] => {
  const projects = args.flatMap((arg, index) => {
    if (arg === "--project") return [args[index + 1]];
    return arg.startsWith("--project=") ? [arg.slice("--project=".length)] : [];
  });
  return ENGINES.filter((engine) => projects.includes(engine));
};

export const namedEngines = (text: string): Engine[] => {
  const helper = /\bengines as (\w+)/.exec(text)?.[1] ?? "engines";
  const call = new RegExp(`^${helper}\\(([^)]*)\\);`, "m").exec(text);
  const named = call ? (call[1]!.match(/chromium|firefox|webkit/g) as Engine[] | null) : null;
  return named ?? [...ENGINES];
};
