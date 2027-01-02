import ts from "typescript";
import { dirname, join, relative, resolve } from "node:path";
import { readFile, readdir, writeFile } from "node:fs/promises";
import { recordCatalogueInputs, recordCatalogueSourceOutput, type CatalogueInputGraph } from "./catalogue-input-graph";

const VENDOR_APACHE_BANNER = /^\/\*![\s\S]*?Copyright (20\d\d) Google LLC[\s\S]*?Licensed under the Apache License, Version 2\.0[\s\S]*?\*\//;

/**
 * Condense the 16-line Apache-2.0 boilerplate header in vendored theme modules
 * into a single-line `@license` pointer naming the copyright year, Google LLC,
 * Apache-2.0, and the package's root `NOTICE` file.
 */
export function compactVendorLicenceBanner(filename: string, text: string): string {
  if (!/(?:^|[/\\])theme[/\\]vendor[/\\]/.test(filename)) return text;
  return text.replace(
    VENDOR_APACHE_BANNER,
    "/*! @license Copyright $1 Google LLC | Apache-2.0 (see NOTICE) */",
  );
}

/** Drop runtime prose without losing the annotations consumers need for tree shaking, or a licence banner. */
export function printRuntimeModule(filename: string, text: string): string {
  text = compactVendorLicenceBanner(filename, text);
  const file = ts.createSourceFile(filename, text, ts.ScriptTarget.Latest, true);
  const comments = new Map<number, number>();
  function visit(node: ts.Node): void {
    for (const position of [node.pos, node.end]) {
      for (const range of [...ts.getLeadingCommentRanges(text, position) ?? [], ...ts.getTrailingCommentRanges(text, position) ?? []]) {
        const comment = text.slice(range.pos, range.end);
        if (!keepComment(comment)) comments.set(range.pos, range.end);
      }
    }
    node.getChildren(file).forEach(visit);
  }
  visit(file);
  for (const [start, end] of [...comments].sort(([a], [b]) => b - a)) {
    text = text.slice(0, start) + text.slice(start, end).replace(/[^\r\n]/g, " ") + text.slice(end);
  }
  return ts.createPrinter().printFile(ts.createSourceFile(filename, text, ts.ScriptTarget.Latest, true));
}

// The transpiler's full minify is newer than the installed @types/bun declares
// (the same lag ci-commands.test.ts works around for Bun.YAML): the split
// minifyWhitespace/minifyIdentifiers options are accepted and ignored, and
// only `minify` shortens identifiers.
//
// The transpiler also substitutes `process.env.NODE_ENV` with "development"
// unless told otherwise, which would compile the adapters' isDevelopment()
// check to `true` and make every production server render warn. Defining the
// expression to itself keeps the read at runtime, where it belongs.
const adapterMinifier = new Bun.Transpiler({
  loader: "js",
  minify: true,
  define: { "process.env.NODE_ENV": "process.env.NODE_ENV" },
} as unknown as ConstructorParameters<typeof Bun.Transpiler>[0]);

/**
 * The SSR adapter entries ship minified. They are side-effect entries with no
 * exports, read by no one from node_modules: 16,631 bytes of readable wrapper
 * on main, and shrinking them is packed bytes off every install. The
 * transpiler keeps the module format, the import specifiers (including the
 * side-effect "./index.js") and their order; identifiers and syntax are
 * shortened and the comments go.
 */
export function minifyAdapterModule(text: string): string {
  return adapterMinifier.transformSync(text);
}

/** The comments a module carries that the shipped text keeps, in source order. */
export function keptCommentsOf(filename: string, text: string): string[] {
  text = compactVendorLicenceBanner(filename, text);
  const file = ts.createSourceFile(filename, text, ts.ScriptTarget.Latest, true);
  const kept = new Set<string>();
  function visit(node: ts.Node): void {
    for (const position of [node.pos, node.end]) {
      for (const range of [...ts.getLeadingCommentRanges(text, position) ?? [], ...ts.getTrailingCommentRanges(text, position) ?? []]) {
        const comment = text.slice(range.pos, range.end);
        if (keepComment(comment)) kept.add(comment);
      }
    }
    node.getChildren(file).forEach(visit);
  }
  visit(file);
  return [...kept];
}

/**
 * The strip's licence guard, callable on any pair: every kept comment the
 * source carries must occur in the result, or the build stops naming the file
 * and the comment that went missing.
 */
export function assertKeptCommentsSurvive(filename: string, source: string, stripped: string): void {
  for (const comment of keptCommentsOf(filename, source)) {
    if (!stripped.includes(comment)) {
      throw new Error(`${filename}: the readable dist dropped a kept comment: ${comment.replace(/\s+/g, " ").slice(0, 200)}`);
    }
  }
}

/**
 * What every shipped runtime module goes through: prose out, PURE annotations
 * and licence banners in. A module that carries a kept comment takes the
 * banner-keeping printer; every other module takes the plain comment-free
 * printer, so its output is byte-identical to what it was. The strip checks
 * itself: a kept comment the result no longer holds fails the build, naming
 * the file and the comment.
 */
export function stripRuntimeComments(filename: string, text: string): string {
  text = compactVendorLicenceBanner(filename, text);
  const stripped = keptCommentsOf(filename, text).length > 0 ? printRuntimeModule(filename, text)
    : ts.createPrinter({ removeComments: true }).printFile(
      ts.createSourceFile(filename, text, ts.ScriptTarget.Latest, true),
    );
  assertKeptCommentsSurvive(filename, text, stripped);
  return stripped;
}

/**
 * Ship a declaration's hover documentation, cut to what a typed consumer reads,
 * and no other prose. A declaration keeps its JSDoc block's first summary
 * sentence, its `@param` names without their descriptions, its `@default`, and
 * any `@deprecated` note whole — the note is what an editor names the
 * replacement from, and what TypeScript's deprecation suggestions (6385/6387)
 * are read from. `@example` blocks and the remaining prose stay in the source:
 * keeping every JSDoc block whole was measured at +150,392 bytes on the packed
 * tarball, over the package's ceiling; this cut was measured at +56,126.
 * Every non-JSDoc comment goes, as before.
 */
export function printDeclarationModule(filename: string, text: string): string {
  const file = ts.createSourceFile(filename, text, ts.ScriptTarget.Latest, true);
  const comments = new Map<number, number>();
  function visit(node: ts.Node): void {
    for (const position of [node.pos, node.end]) {
      for (const range of [...ts.getLeadingCommentRanges(text, position) ?? [], ...ts.getTrailingCommentRanges(text, position) ?? []]) {
        comments.set(range.pos, range.end);
      }
    }
    node.getChildren(file).forEach(visit);
  }
  visit(file);
  for (const [start, end] of [...comments].sort(([a], [b]) => b - a)) {
    const comment = text.slice(start, end);
    if (/^\/\*\*(?!\/)/.test(comment)) {
      const compact = compactDeclarationComment(comment);
      if (compact !== comment) text = text.slice(0, start) + compact + text.slice(end);
      continue;
    }
    text = text.slice(0, start) + comment.replace(/[^\r\n]/g, " ") + text.slice(end);
  }
  return ts.createPrinter().printFile(ts.createSourceFile(filename, text, ts.ScriptTarget.Latest, true));
}

/** Emit the original module graph so consumers can tree-shake and code-split it. */
export function buildModules(outdir: string, graph?: CatalogueInputGraph) {
  const config = ts.readConfigFile("tsconfig.json", ts.sys.readFile);
  if (config.error) throw new Error(ts.flattenDiagnosticMessageText(config.error.messageText, "\n"));
  const parsed = ts.parseJsonConfigFileContent(config.config, ts.sys, process.cwd(), {
    rootDir: resolve("src"),
    outDir: resolve(outdir),
    noEmit: false,
    noEmitOnError: true,
    declaration: true,
    sourceMap: false,
    declarationMap: false,
    // The write pass below strips prose per file kind (runtime JS and
    // declarations alike); the emit keeps comments so PURE annotations
    // and import specifiers reach it intact.
    removeComments: false,
  });
  const program = ts.createProgram(parsed.fileNames, parsed.options);
  const diagnostics = [...parsed.errors, ...ts.getPreEmitDiagnostics(program)];
  if (diagnostics.length) {
    throw new Error(ts.formatDiagnosticsWithColorAndContext(diagnostics, {
      getCanonicalFileName: (name) => name,
      getCurrentDirectory: ts.sys.getCurrentDirectory,
      getNewLine: () => "\n",
    }));
  }

  const result = program.emit(undefined, (filename, text, _bom, _onError, sourceFiles) => {
    const member = relative(resolve(outdir), filename).replace(/\\/g, "/");
    if (graph && sourceFiles) {
      const shipped = member === "ssr/render-element.d.ts" ? "ssr/index.d.ts" : member;
      recordCatalogueInputs(graph.members, `dist/${shipped}`, sourceFiles.map(source => source.fileName));
      for (const source of sourceFiles) recordCatalogueSourceOutput(graph, member, source.fileName, text);
    }
    // SSR JavaScript is bundled separately with its dev-only dependencies.
    // Its public declaration has no imports; keep the internal helpers private.
    if (member.startsWith("ssr/")) {
      if (filename.endsWith("/ssr/render-element.d.ts")) {
        ts.sys.writeFile(join(outdir, "ssr/index.d.ts"), printDeclarationModule(filename, text));
      }
      if (filename.endsWith("/ssr/react.js") || filename.endsWith("/ssr/svelte.js") || filename.endsWith("/ssr/vue.js") || filename.endsWith("/ssr/solid.js")) {
        // The adapters ship in the package like every other runtime module,
        // minified after the specifier rewrite: nothing imports their names,
        // so only the side effects and the import order have to survive.
        ts.sys.writeFile(filename, minifyAdapterModule(text.replace('"./index"', '"./index.js"')));
      }
      if (filename.endsWith("/ssr/host.js") || filename.endsWith("/ssr/host-browser.js")) {
        ts.sys.writeFile(filename, stripRuntimeComments(filename, text));
      }
      if (filename.endsWith("/ssr/react.d.ts") || filename.endsWith("/ssr/svelte.d.ts") || filename.endsWith("/ssr/vue.d.ts") || filename.endsWith("/ssr/solid.d.ts")) ts.sys.writeFile(filename, printDeclarationModule(filename, text));
      if (filename.endsWith("/ssr/host.d.ts")) {
        ts.sys.writeFile(filename, printDeclarationModule(filename, text.replace('"./index"', '"./index.js"')));
      }
      return;
    }
    // Node and browsers require explicit extensions and directory index paths.
    // Rewrite only module specifiers, including dynamic and declaration imports.
    const sourceName = join(resolve("src"), relative(resolve(outdir), filename))
      .replace(/\.js$|\.d\.ts$/, ".ts");
    const file = ts.createSourceFile(filename, text, ts.ScriptTarget.Latest, true);
    const edits: { start: number; end: number; value: string }[] = [];
    function visit(node: ts.Node) {
      if (ts.isStringLiteral(node) && node.text.startsWith(".")) {
        const parent = node.parent;
        const isModule =
          ((ts.isImportDeclaration(parent) || ts.isExportDeclaration(parent)) && parent.moduleSpecifier === node) ||
          (ts.isCallExpression(parent) && parent.expression.kind === ts.SyntaxKind.ImportKeyword && parent.arguments[0] === node) ||
          (ts.isLiteralTypeNode(parent) && ts.isImportTypeNode(parent.parent));
        if (isModule) {
          const module = ts.resolveModuleName(node.text, sourceName, parsed.options, ts.sys).resolvedModule;
          if (!module) throw new Error(`Cannot resolve ${node.text} from ${sourceName}`);
          let specifier = relative(dirname(sourceName), module.resolvedFileName)
            .replace(/\\/g, "/").replace(/(?:\.d)?\.tsx?$/, ".js");
          if (!specifier.startsWith(".")) specifier = `./${specifier}`;
          edits.push({ start: node.getStart(file), end: node.getEnd(), value: JSON.stringify(specifier) });
        }
      }
      ts.forEachChild(node, visit);
    }
    visit(file);
    for (const edit of edits.sort((a, b) => b.start - a.start)) {
      text = text.slice(0, edit.start) + edit.value + text.slice(edit.end);
    }
    if (filename.endsWith(".js")) {
      // Avoid shipping API prose twice. Identifiers, pure annotations and licence
      // banners stay: `stripShippedModules` removes indentation and blank lines
      // afterwards and never reprints, so stack traces still name the code.
      text = stripRuntimeComments(filename, text);
      // The scaffold's server entry reads its stylesheet from the registry, as
      // the default server entry reads the elements' CSS: importing its own
      // opt-in module first fills it, so a consumer needs no setup. The text is
      // written by buildStyles; this entry is the only consumer of that file.
      if (member === "components/scaffold/server.js") text = 'import "../../elements/css/scaffold.js";\n' + text;
    }
    if (filename.endsWith(".d.ts")) {
      // Keep the public hover cut before the reachability pass removes
      // documentation belonging only to unreferenced internal declarations.
      text = printDeclarationModule(filename, text);
    }
    ts.sys.writeFile(filename, text);
  });
  if (result.emitSkipped || result.diagnostics.length) throw new Error("Module emission failed");
}

/** Bundle the server implementation and linkedom, sharing mtrl's existing modules. */
export async function buildSSR(outdir: string, graph?: CatalogueInputGraph) {
  const src = resolve("src");
  const server = resolve(src, "ssr");
  const packages = new Set<string>();
  const result = await Bun.build({
    entrypoints: [join(server, "index.ts"), join(server, "browser.ts")],
    outdir: join(outdir, "ssr"),
    target: "node", format: "esm", minify: true,
    metafile: graph !== undefined,
    plugins: [{
      name: "shared-mtrl-modules",
      setup(build) {
        build.onLoad({ filter: /\/node_modules\// }, ({ path }) => {
          const root = path.match(/.*\/node_modules\/(?:@[^/]+\/)?[^/]+/)?.[0];
          if (root) packages.add(root);
          return undefined;
        });
        // SSR has no canvas rendering. Bundle linkedom's own fallback instead
        // of leaving its optional native canvas require in the published entry.
        build.onResolve({ filter: /\/canvas\.cjs$/ }, args => {
          if (!args.importer.includes("/linkedom/")) return;
          return { path: Bun.resolveSync(args.path.replace(/canvas\.cjs$/, "canvas-shim.cjs"), dirname(args.importer)) };
        });
        build.onResolve({ filter: /^\.\.?\// }, args => {
          if (!args.importer.startsWith(server + "/")) return;
          const dependency = Bun.resolveSync(args.path, dirname(args.importer));
          if (!dependency.startsWith(src + "/") || dependency.startsWith(server + "/")) return;
          // Keep the CSS registry, HTML policy and global defaults shared with
          // the public mtrl entries. Only SSR and its npm dependencies bundle.
          return { path: "../" + relative(src, dependency).replace(/\.ts$/, ".js"), external: true };
        });
      },
    }],
  } as Parameters<typeof Bun.build>[0] & { metafile: boolean }) as Awaited<ReturnType<typeof Bun.build>> & {
    metafile?: string | { outputs: Record<string, { inputs: Record<string, unknown> }> };
  };
  if (!result.success) throw new AggregateError(result.logs, "SSR bundle failed");
  if (graph) {
    const meta = typeof result.metafile === "string" ? JSON.parse(result.metafile) as Exclude<typeof result.metafile, string> : result.metafile;
    if (!meta) throw new Error("SSR bundle did not emit its input graph");
    for (const [file, output] of Object.entries(meta.outputs)) {
      const member = relative(resolve(outdir), resolve(outdir, "ssr", file)).replace(/\\/g, "/");
      recordCatalogueInputs(graph.members, `dist/${member}`, Object.keys(output.inputs));
    }
  }
  // Minification must not drop the bundled dependencies' redistribution notices.
  const notices: string[] = [];
  for (const root of [...packages].sort()) {
    const license = (await readdir(root)).find(name => /^licen[cs]e(?:\..*)?$/i.test(name));
    if (!license) throw new Error(`Missing bundled dependency license: ${root}`);
    const { name, version } = await Bun.file(join(root, "package.json")).json();
    notices.push(`${name}@${version}\n${await Bun.file(join(root, license)).text()}`);
  }
  const entry = join(outdir, "ssr/index.js");
  // CSS modules are generated by buildStyles; importing them here populates
  // the same registry the renderer reads, without any consumer setup.
  ts.sys.writeFile(entry, `/*! Bundled dependency notices\n${notices.join("\n").replace(/\*\//g, "* /")}*/\n` +
    'import "../elements/css/index.js";\nimport "../elements/css/segmented-button.js";\n' + await Bun.file(entry).text());
}

/** A comment the shipped file keeps: a pure annotation, a licence banner or an @license/@preserve block. */
function keepComment(comment: string): boolean {
  return /[@#]__PURE__/.test(comment) || comment.startsWith("/*!") || /@license|@preserve/.test(comment);
}

/**
 * A declaration's JSDoc, cut to what the package ships: the first summary
 * sentence, described `@param` names without their types and descriptions,
 * `@default`, and the whole `@deprecated` note. `@example`, the remaining prose
 * and a `@param` no source line described are dropped.
 */
function compactDeclarationComment(comment: string): string {
  const body = comment.replace(/^\/\*\*/, "").replace(/\*\/\s*$/, "");
  const lines = body.split(/\r?\n/).map(line => line.replace(/^\s*\*\s?/, "").trim());
  const prose: string[] = [];
  const tags: { name: string; lines: string[] }[] = [];
  for (const line of lines) {
    const tag = /^@(\w+)\b/.exec(line);
    if (tag) tags.push({ name: tag[1]!, lines: [line] });
    else if (tags.length) tags[tags.length - 1]!.lines.push(line);
    else prose.push(line);
  }
  const summary = prose.filter(line => line !== "");
  // The first sentence, wherever it ends: a summary line can run on into the
  // next sentence and wrap before a full stop, and only its first sentence is
  // the summary. With no full stop anywhere the first line is all there is.
  const first = /^(.*?[.!?])(?:\s|$)/.exec(summary.join(" "))?.[1] ?? summary[0] ?? "";
  const kept: string[] = first ? [first] : [];
  for (const tag of tags) {
    if (tag.name === "param") {
      const match = /^@param\s+(?:\{[^}]*\}\s+)?([\w$.-]+)(.*)$/.exec(tag.lines[0]!);
      // A bare `@param name` describes nothing, and the name is already on the
      // signature the hover shows: it ships only when some line described it.
      const described = match !== null && [match[2] ?? "", ...tag.lines.slice(1)].some(line => line.trim() !== "");
      if (match && described) kept.push(`@param ${match[1]}`);
    } else if (tag.name === "default") {
      kept.push(tag.lines[0]!);
    } else if (tag.name === "deprecated") {
      kept.push(...tag.lines.filter(line => line !== ""));
    }
  }
  if (kept.length === 0) return "";
  if (kept.length === 1) return `/** ${kept[0]} */`;
  return `/**\n${kept.map(line => ` * ${line}`).join("\n")}\n */`;
}

/** The leaf nodes of the parse: every token, trivia and JSDoc excluded. */
function tokenNodes(file: ts.SourceFile): ts.Node[] {
  const tokens: ts.Node[] = [];
  const visit = (node: ts.Node): void => {
    // A JSDoc comment is an AST node, not a token: the strip removes it as prose.
    if (node.kind >= ts.SyntaxKind.FirstJSDocNode && node.kind <= ts.SyntaxKind.LastJSDocNode) return;
    const children = node.getChildren(file);
    if (children.length === 0) {
      tokens.push(node);
      return;
    }
    for (const child of children) visit(child);
  };
  visit(file);
  return tokens;
}

/** The tokens of a parsed module: JSDoc and zero-length tokens excluded. */
function tokensOf(file: ts.SourceFile): string[] {
  return tokenNodes(file).map((node) => node.getText(file)).filter((token) => token.length > 0);
}

/**
 * Refuse two texts whose token streams differ: a fold (`process.env.NODE_ENV`
 * turned into a literal), a rewritten literal or two joined tokens fails here,
 * before the difference can reach a consumer.
 */
function assertTokenStreams(filename: string, before: string[], after: string[]): void {
  const shared = Math.min(before.length, after.length);
  for (let i = 0; i < shared; i += 1) {
    if (before[i] !== after[i]) {
      throw new Error(`${filename}: the strip changed token ${i + 1}: ${JSON.stringify(before[i])} -> ${JSON.stringify(after[i])}`);
    }
  }
  if (before.length !== after.length) {
    throw new Error(`${filename}: the strip changed the token count, ${before.length} -> ${after.length}`);
  }
}

/** The strip's own guard, callable on any pair: the token stream must match token for token. */
export function assertMatchingTokens(filename: string, before: string, after: string): void {
  const parse = (text: string): ts.SourceFile => ts.createSourceFile(filename, text, ts.ScriptTarget.Latest, true);
  assertTokenStreams(filename, tokensOf(parse(before)), tokensOf(parse(after)));
}

/**
 * Remove comments (except the ones a consumer's bundler and the licence need),
 * blank lines and indentation, and nothing else: no reprint, no constant fold,
 * no redefine. Every token, every line and every identifier stays as emitted.
 * `process.env.NODE_ENV` is a runtime read in the package and stays one.
 *
 * The function checks its own work: the stripped text is parsed again and its
 * token stream must equal the original's, every line that carried a token must
 * still carry one, no line may grow, and every kept comment must survive.
 */
export function stripModuleText(filename: string, text: string): string {
  const file = ts.createSourceFile(filename, text, ts.ScriptTarget.Latest, true);

  const removals = new Map<number, number>();
  const protectedRanges: Array<[number, number]> = [];
  function visitComments(node: ts.Node): void {
    for (const position of [node.pos, node.end]) {
      for (const range of [...ts.getLeadingCommentRanges(text, position) ?? [], ...ts.getTrailingCommentRanges(text, position) ?? []]) {
        const comment = text.slice(range.pos, range.end);
        if (keepComment(comment)) protectedRanges.push([range.pos, range.end]);
        else removals.set(range.pos, range.end);
      }
    }
    node.getChildren(file).forEach(visitComments);
  }
  visitComments(file);

  // Literal text is content, not formatting: whitespace inside a string, a
  // template or a regex literal is part of what the program says, and a kept
  // comment must reach the consumer exactly as written.
  function visitLiterals(node: ts.Node): void {
    if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node) || ts.isTemplateExpression(node) || ts.isRegularExpressionLiteral(node)) {
      protectedRanges.push([node.getStart(file), node.getEnd()]);
      return;
    }
    node.getChildren(file).forEach(visitLiterals);
  }
  visitLiterals(file);
  protectedRanges.sort(([a], [b]) => a - b);
  let protectedIndex = 0;
  const protectedAt = (position: number): boolean => {
    while (protectedIndex < protectedRanges.length && protectedRanges[protectedIndex][1] <= position) protectedIndex += 1;
    return protectedIndex < protectedRanges.length && protectedRanges[protectedIndex][0] <= position;
  };

  // Comments out. A space stands in where the comment separated two tokens, so
  // a deletion can never join them; the offset map keeps every kept byte
  // attributable to its source position.
  let withoutComments = "";
  const sourceOffset: number[] = [];
  for (let i = 0; i < text.length; ) {
    const end = removals.get(i);
    if (end !== undefined) {
      const before = withoutComments.length > 0 ? withoutComments[withoutComments.length - 1] : "";
      const after = text[end] ?? "";
      if (before !== "" && after !== "" && !/\s/.test(before) && !/\s/.test(after)) {
        withoutComments += " ";
        sourceOffset.push(i);
      }
      i = end;
      continue;
    }
    withoutComments += text[i];
    sourceOffset.push(i);
    i += 1;
  }

  // Indentation and blank lines out, one newline per line break, so every
  // statement keeps its own line and the file stays readable. Whitespace that
  // belongs to a literal or a kept comment is left alone.
  const lines: string[] = [];
  let lineStart = 0;
  for (const line of withoutComments.split("\n")) {
    const start = lineStart;
    lineStart += line.length + 1;
    let first = 0;
    while (first < line.length && (line[first] === " " || line[first] === "\t")) first += 1;
    let last = line.length;
    while (last > first && (line[last - 1] === " " || line[last - 1] === "\t")) last -= 1;
    if (first === last) continue;
    const from = first > 0 && !protectedAt(sourceOffset[start]) ? first : 0;
    const to = last < line.length && !protectedAt(sourceOffset[start + line.length - 1]) ? last : line.length;
    lines.push(line.slice(from, to));
  }
  const stripped = lines.length > 0 ? `${lines.join("\n")}\n` : "";

  const tokenPositions = tokenNodes(file).filter((node) => node.getText(file).length > 0);
  const afterFile = ts.createSourceFile(filename, stripped, ts.ScriptTarget.Latest, true);
  assertTokenStreams(filename, tokenPositions.map((node) => node.getText(file)), tokensOf(afterFile));
  const keptComments = (value: string): number => (value.match(/[@#]__PURE__|\/\*!|@license|@preserve/g) ?? []).length;
  if (keptComments(text) !== keptComments(stripped)) throw new Error(`${filename}: the strip dropped a kept comment`);
  const codeLines = new Set(tokenPositions.map((node) => file.getLineAndCharacterOfPosition(node.getStart(file)).line));
  const strippedLines = stripped.split("\n").filter((line) => line !== "");
  if (strippedLines.length < codeLines.size) {
    throw new Error(`${filename}: the strip joined lines, ${codeLines.size} code lines became ${strippedLines.length}`);
  }
  const longest = Math.max(0, ...text.split("\n").map((line) => line.length));
  if (strippedLines.some((line) => line.length > longest)) throw new Error(`${filename}: the strip grew a line past ${longest} chars`);
  return stripped;
}

/**
 * The shipped modules keep their identifiers, their tokens, their pure
 * annotations and their licence banners; indentation, blank lines and prose
 * comments go. A consumer's bundler minifies what it keeps, so the formatting
 * costs the tarball and buys nothing at runtime, while `node_modules/material`
 * still debugs by name and still reads `process.env.NODE_ENV` at runtime.
 *
 * Four sets are left exactly as emitted:
 * - `ssr/`: the index is already minified, and the four adapter entries have
 *   their own minification change;
 * - `elements/css/`: `check-elements-css` compares the CSS text these modules
 *   register with the shipped stylesheets, byte for byte;
 * - `styles/`: the same check compares each style module with the import block
 *   `elementStyleModule` generates, byte for byte;
 * - `svelte/`: `check-svelte` matches the generated barrel's export text
 *   (`export { default as TextField } from "./TextField.svelte";`).
 *
 * Runs after the prunes, so both parsers keep reading the emitted formatting.
 */
export async function stripShippedModules(outdir: string): Promise<{ files: number; bytes: number }> {
  let files = 0;
  let bytes = 0;
  const walk = async (directory: string): Promise<void> => {
    for (const entry of await readdir(join(outdir, directory), { withFileTypes: true })) {
      const path = directory === "" ? entry.name : `${directory}/${entry.name}`;
      if (entry.isDirectory()) {
        if (path === "ssr" || path === "elements/css" || path === "styles" || path === "svelte") continue;
        await walk(path);
        continue;
      }
      if (!entry.name.endsWith(".js")) continue;
      const file = join(outdir, path);
      const text = await readFile(file, "utf8");
      const stripped = stripModuleText(file, text);
      if (stripped === text) continue;
      await writeFile(file, stripped);
      files += 1;
      bytes += text.length - stripped.length;
    }
  };
  await walk("");
  return { files, bytes };
}
