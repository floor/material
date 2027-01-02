// test/export-deprecation.test.ts
//
// A consumer sees an export's @deprecated tag wherever it is written: on the
// declaration itself, or on the re-export statement an index uses. The pins
// must see the same thing, or a name deprecated at its declaration is pinned
// as plain public and its later removal reads as unannounced.
import { describe, expect, test } from "bun:test";
import { rmSync } from "node:fs";
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import ts from "typescript";
import { deprecationOf } from "../scripts/export-deprecation";
import { SUBPATHS } from "../scripts/root-exports";

const DECLARATION = [
  "/** @deprecated The whole symbol is deprecated. */",
  "export const moved = 1;",
  "export const plain = 2;",
  "/** @deprecated */",
  "export const bare = 3;",
  "/** @deprecated The declaration's note loses to the export site's. */",
  "export const tagged = 4;",
  "",
].join("\n");

const INDEX = [
  "export {",
  "  moved,",
  "  plain,",
  "  bare,",
  "  /** @deprecated The export site says so. */",
  "  tagged,",
  '} from "./declaration";',
  "",
].join("\n");

const DIRECT = ["/** @deprecated The module's own declaration. */", "export const direct = 1;", ""].join("\n");

describe("an export's deprecation, resolved through its declaration", () => {
  const exportsOf = async (entry: string, files: Record<string, string>) => {
    const directory = await mkdtemp(join(tmpdir(), "export-deprecation-"));
    try {
      for (const [name, text] of Object.entries(files)) await writeFile(join(directory, name), text);
      const program = ts.createProgram([join(directory, entry)], {
        strict: true, skipLibCheck: true, noEmit: true,
        target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext, moduleResolution: ts.ModuleResolutionKind.Bundler,
      });
      const checker = program.getTypeChecker();
      const source = program.getSourceFile(join(directory, entry));
      if (!source) throw new Error(`${entry} is not in the program`);
      const symbols = checker.getExportsOfModule(checker.getSymbolAtLocation(source)!);
      return Object.fromEntries(symbols.map((symbol) => [symbol.name, deprecationOf(checker, symbol)]));
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  };
  const read = () => exportsOf("index.ts", { "declaration.ts": DECLARATION, "index.ts": INDEX });

  test("a tag on the declaration counts, with its note", async () => {
    expect((await read()).moved).toEqual({ note: "The whole symbol is deprecated.", where: "declaration" });
  });

  test("an untagged export of an untagged declaration has no deprecation", async () => {
    expect((await read()).plain).toBeUndefined();
  });

  test("a bare @deprecated is a deprecation with an empty note", async () => {
    expect((await read()).bare).toEqual({ note: "", where: "declaration" });
  });

  test("the export site's tag wins over the declaration's, so a move keeps its path note", async () => {
    expect((await read()).tagged).toEqual({ note: "The export site says so.", where: "export" });
  });

  test("a module that declares and exports the name in place still has the declaration's tag", async () => {
    // No alias hop: the exported symbol is the declaration, and the tag is still the declaration's
    expect((await exportsOf("direct.ts", { "direct.ts": DIRECT })).direct).toEqual({ note: "The module's own declaration.", where: "declaration" });
  });
});

describe("notices on unused public core exports", () => {
  const namesByArea = {
    canvas: ["CleanupManager", "AnimationFrameManager"],
    compose: ["withThrottle", "withDebounce", "withEnhancedEvents", "withPosition", "createComponent", "compose", "transform"],
    dom: ["createEventManager", "createSVGElement", "batchAttributes", "removeAttributes"],
    state: ["createStore", "loggingMiddleware", "deriveFiltered"],
    utils: ["once", "getInheritedBackground", "colorToRGBA", "isObject", "byString"],
  };
  const entry = (area: string) => join(import.meta.dir, "../src/core", area, "index.ts");
  const areas = ["", ...SUBPATHS];
  const program = ts.createProgram(areas.map(entry), {
    strict: true, skipLibCheck: true, noEmit: true,
    target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext, moduleResolution: ts.ModuleResolutionKind.Bundler,
  });
  const checker = program.getTypeChecker();
  const exportsAt = (area: string) => {
    const source = program.getSourceFile(entry(area))!;
    return new Map(checker.getExportsOfModule(checker.getSymbolAtLocation(source)!).map(symbol => [symbol.name, symbol]));
  };
  const notice = (symbol: ts.Symbol | undefined) => symbol && deprecationOf(checker, symbol);
  const houseWording = /^(?:use .+\. )?It keeps working throughout 3\.x\.$/;

  for (const [area, names] of Object.entries(namesByArea)) {
    test(`material/core/${area} has a 3.x compatibility notice for each unused export`, () => {
      const areaExports = exportsAt(area);
      const core = exportsAt("");
      for (const name of names) {
        const note = notice(areaExports.get(name))?.note;
        expect(note ?? "").toMatch(houseWording);
        if (core.has(name)) expect(notice(core.get(name))?.note).toBe(note);
      }
    });
  }

  test("every compose overload carries the notice", () => {
    const symbol = exportsAt("compose").get("compose")!;
    const declarations = checker.getAliasedSymbol(symbol).declarations!;
    expect(declarations.length).toBeGreaterThan(1);
    for (const declaration of declarations) {
      const tag = ts.getJSDocTags(declaration).find(tag => tag.tagName.text === "deprecated");
      expect(ts.getTextOfJSDocComment(tag?.comment) ?? "").toMatch(houseWording);
    }
  });

  test("the exports with active internal users are still supported", () => {
    const core = exportsAt("");
    for (const name of ["throttle", "debounce", "createStateEventManager", "hasLifecycle", "hasEmit"]) {
      expect(core.has(name)).toBe(true);
      expect(notice(core.get(name))).toBeUndefined();
    }
    const state = exportsAt("state");
    expect(state.has("createEventManager")).toBe(true);
    expect(notice(state.get("createEventManager"))).toBeUndefined();
  });

  test("private helpers stay outside the core public paths", () => {
    for (const area of areas) {
      const exports = exportsAt(area);
      expect(exports.has("withBadge")).toBe(false);
      expect(exports.has("isMobileDevice")).toBe(false);
    }
  });
});
