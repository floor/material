// test/build/catalogue-server-entry.test.ts
//
// The catalogue identity gate's rule for a declared opt-in entry's server
// subpath: adding the key requires its module, its declaration and its own
// check script, and only an opt-in entry may have one. Each refused shape is a
// case here; scripts/check-catalogue-identity.ts runs the same function over
// the packed tarball.
import { describe, test, expect } from "bun:test";
import { allowsServerWriterEffects, serverEntryProblems, type ServerEntryShipment } from "../../scripts/identity-server-entry";

const KEY = "./components/scaffold/server";
const TARGETS = { types: "./dist/components/scaffold/server.d.ts", import: "./dist/components/scaffold/server.js" };

const shipment = (overrides: Partial<ServerEntryShipment> = {}): ServerEntryShipment => ({
  exports: { [KEY]: TARGETS },
  scripts: { "scaffold-server:check": "bunx --bun playwright test browser-checks/scaffold-server.pw.ts && bun run scripts/check-scaffold-server-package.ts" },
  members: new Set(["dist/components/scaffold/server.js", "dist/components/scaffold/server.d.ts"]),
  optIn: new Set(["scaffold"]),
  ...overrides,
});

describe("an opt-in entry's server subpath", () => {
  test("a complete shipment has no problems", () => {
    expect(serverEntryProblems(shipment())).toEqual([]);
  });

  test("the key without the module is refused", () => {
    const problems = serverEntryProblems(shipment({ members: new Set(["dist/components/scaffold/server.d.ts"]) }));
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain("server.js");
  });

  test("the key without the declaration is refused", () => {
    const problems = serverEntryProblems(shipment({ members: new Set(["dist/components/scaffold/server.js"]) }));
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain("server.d.ts");
  });

  test("the key without either file is refused", () => {
    const problems = serverEntryProblems(shipment({ members: new Set() }));
    expect(problems).toHaveLength(2);
  });

  test("the key without its own check script is refused", () => {
    for (const scripts of [{}, { "scaffold-server:check": "bun run scripts/check-scaffold.ts" }, {
      "scaffold-server:check": "bunx --bun playwright test browser-checks/scaffold-server.pw.ts",
    }]) {
      const problems = serverEntryProblems(shipment({ scripts }));
      expect(problems).toHaveLength(1);
      expect(problems[0]).toContain("scaffold-server:check");
    }
  });

  test("the key on a component that is not a declared opt-in entry is refused", () => {
    const problems = serverEntryProblems(shipment({ optIn: new Set() }));
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain("not a declared opt-in entry");
  });

  test("targets that are not that exact module are refused", () => {
    const problems = serverEntryProblems(shipment({ exports: { [KEY]: { types: "./dist/components/scaffold/element.d.ts", import: "./dist/components/scaffold/element.js" } } }));
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain("must name exactly");
  });
});


test("only a complete opt-in server writer may gain an import effect", () => {
  const before = ["**/ssr/react.js", "**/ssr/vue.js"];
  const effect = "**/components/scaffold/server.js";
  const after = [...before, effect];
  expect(allowsServerWriterEffects(before, after, shipment())).toBe(true);
  expect(allowsServerWriterEffects(before, [...after, effect], shipment())).toBe(false);
  expect(allowsServerWriterEffects(before, [...after, "**/react/scaffold.js"], shipment())).toBe(false);
  expect(allowsServerWriterEffects(before, [before[0], effect], shipment())).toBe(false);
  expect(allowsServerWriterEffects(before, after, shipment({ optIn: new Set() }))).toBe(false);
  expect(allowsServerWriterEffects(before, after, shipment({ exports: {} }))).toBe(false);
  expect(allowsServerWriterEffects(before, after, shipment({ members: new Set() }))).toBe(false);
});
