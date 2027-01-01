// scripts/readme-blocks.ts
/**
 * The fenced examples of README.md and the mark a fence can
 * carry on the line above it:
 *
 *   <!-- example: run, shows "Sign up" -->
 *     The fence is a whole example. readme-browser:check builds it with Vite from
 *     the packed package, opens it in Chromium and waits for that text to be
 *     visible. A reader who copies the fence gets the same page.
 *   <!-- example: continues -->
 *     The fence goes on from the one before it (it uses its names). readme:check
 *     compiles the two together; it is not run.
 *
 * A fence with no mark is a fragment: compiled when it is TypeScript, not run.
 */
import assert from "node:assert/strict";

export const FILES = ["README.md"] as const;

/** Installation instructions use the stable package; next previews are served from next.md3.io, not npm. */
export function installSectionProblems(file: string, text: string): string[] {
  const install = "npm install material";
  const section = /<!-- install -->([\s\S]*?)<!-- \/install -->/.exec(text)?.[1];
  if (!section) return [`${file}: no <!-- install --> section`];
  const lines = section.split("\n").filter(line => line.startsWith("npm install"));
  const problems: string[] = [];
  if (lines.length !== 1 || lines[0] !== install) {
    problems.push(`${file}: the install line is ${JSON.stringify(lines)}. It must be "${install}"`);
  }
  if (/`next` tag|material@next/.test(section)) {
    problems.push(`${file}: the install section must not name the npm next tag or material@next; previews are built at next.md3.io`);
  }
  return problems;
}

/** Sentences and their inline code counts for the README readability rules. */
export function* readmeSentences(prose: string): Iterable<{ text: string; codeSpans: number }> {
  let start = 0;
  let codeSpans = 0;
  // Consume matching backtick runs before looking for whitespace after prose punctuation.
  for (const match of prose.matchAll(/(?<!`)(`+)(?!`)[\s\S]+?(?<!`)\1(?!`)|(?<=[.:;?!])\s+/g)) {
    if (match[1]) {
      codeSpans++;
      continue;
    }
    yield { text: prose.slice(start, match.index), codeSpans };
    start = match.index + match[0].length;
    codeSpans = 0;
  }
  if (start < prose.length) yield { text: prose.slice(start), codeSpans };
}

/** Only this file's inline component paths can supply a factory missing from the root. */
export function hasReadmeFactory(
  name: string,
  spans: readonly string[],
  exports: { root: string[]; components: Record<string, string[]> },
): boolean {
  return exports.root.includes(name) || spans.some(path =>
    Object.hasOwn(exports.components, path) && exports.components[path].includes(name));
}

export interface Block {
  file: string;
  line: number;
  lang: string;
  code: string;
  /** The text that must be visible when the example has run; undefined when it is not run. */
  shows?: string;
  /** Goes on from the previous fence. */
  continues: boolean;
}

export interface Doc { file: string; text: string; blocks: Block[]; prose: string; spans: string[]; links: string[]; slugs: Set<string> }

/** GitHub's heading anchor: lower case, punctuation dropped, spaces to hyphens. */
const slug = (heading: string): string =>
  heading.trim().toLowerCase().replace(/[^\p{L}\p{N} _-]/gu, "").replace(/ /g, "-");

export const headingSlugs = (text: string): Set<string> =>
  new Set([...text.replace(/^```[\s\S]*?^```/gm, "").matchAll(/^#{1,6} (.+)$/gm)].map(match => slug(match[1])));

export const parseText = (file: string, text: string): Doc => {
  const blocks: Block[] = [];
  const lines = text.split("\n");
  const proseLines: string[] = [];
  for (let index = 0; index < lines.length; index++) {
    const open = /^```(\w+)\s*$/.exec(lines[index]);
    if (!open) { proseLines.push(lines[index]); continue; }
    const start = index;
    const code: string[] = [];
    for (index++; index < lines.length && lines[index] !== "```"; index++) code.push(lines[index]);
    assert(index < lines.length, `${file}:${start + 1}: the code block is not closed`);
    const mark = /^<!-- example: (.+) -->$/.exec(lines[start - 1] ?? "")?.[1];
    const shows = mark === undefined ? undefined : /^run, shows "([^"]+)"$/.exec(mark)?.[1];
    assert(mark === undefined || mark === "continues" || shows !== undefined,
      `${file}:${start}: the mark is \`example: run, shows "<visible text>"\` or \`example: continues\`, not "${mark}"`);
    assert(mark !== "continues" || blocks.length > 0, `${file}:${start}: nothing for this fence to continue`);
    blocks.push({ file, line: start + 1, lang: open[1], code: code.join("\n"), shows, continues: mark === "continues" });
  }
  const prose = proseLines.join("\n");
  return {
    file, text, blocks, prose,
    spans: [...prose.matchAll(/`([^`\n]+)`/g)].map(match => match[1]),
    links: [...prose.matchAll(/\]\(([^)\s]+)\)/g)].map(match => match[1]),
    slugs: headingSlugs(text),
  };
};

export const parse = async (file: string): Promise<Doc> => parseText(file, await Bun.file(file).text());
