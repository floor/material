import { describe, expect, test } from "bun:test";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import {
  manifestPlacementFailures, mergeCheckManifests, parseCheckManifest, readCheckManifests, unknownManifestChecks,
} from "../../scripts/ci-check-manifests";

async function withRoot(run: (root: string, write: (rel: string, body: unknown) => Promise<void>) => Promise<void>) {
  const root = await mkdtemp(join(tmpdir(), "material-ci-checks-"));
  const write = async (rel: string, body: unknown) => {
    const full = join(root, rel);
    await mkdir(dirname(full), { recursive: true });
    await Bun.write(full, typeof body === "string" ? body : JSON.stringify(body, null, 2) + "\n");
  };
  try {
    await run(root, write);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

describe("per-component check manifests", () => {
  test("reads one manifest per component folder and merges them into COVERS and NO_CHECK_OF_ITS_OWN", () => withRoot(async (root, write) => {
    await write("src/components/button/button.ts", "export {};");
    await write("src/components/card/card.ts", "export {};");
    await write("src/components/badge/badge.ts", "export {};");
    await write("scripts/ci-checks/button.json", { checks: ["md2:check", "button:check"] });
    await write("scripts/ci-checks/card.json", { checks: ["md2:check"] });
    await write("scripts/ci-checks/badge.json", { checks: [], noCheckOfItsOwn: true });

    const manifests = readCheckManifests(root);
    expect([...manifests.keys()]).toEqual(["badge", "button", "card"]);
    if (manifests.has("button")) expect([...manifests.get("button")!.checks]).toEqual(["button:check", "md2:check"]);
    expect(mergeCheckManifests(manifests)).toEqual({
      covers: {
        "button:check": ["button"],
        "md2:check": ["button", "card"],
      },
      noCheckOfItsOwn: ["badge"],
    });
  }));

  test("returns no manifests when the directory is absent", () => withRoot(async (root) => {
    expect(readCheckManifests(root).size).toBe(0);
  }));

  test("rejects a stray entry in the manifests directory", () => withRoot(async (root, write) => {
    await write("src/components/button/button.ts", "export {};");
    await write("scripts/ci-checks/notes.txt", "not a manifest");
    expect(() => readCheckManifests(root)).toThrow("Stray file scripts/ci-checks/notes.txt: expected <component>.json");
  }));

  test("rejects a manifest named after no component folder", () => withRoot(async (root, write) => {
    await write("src/components/button/button.ts", "export {};");
    await write("scripts/ci-checks/stray.json", { checks: ["button:check"] });
    expect(() => readCheckManifests(root)).toThrow("scripts/ci-checks/stray.json: named after no folder of src/components");
  }));

  test("rejects malformed manifests", () => withRoot(async (root, write) => {
    await write("src/components/button/button.ts", "export {};");
    await write("scripts/ci-checks/button.json", "{ not json");
    expect(() => readCheckManifests(root)).toThrow("scripts/ci-checks/button.json: invalid JSON");
    await write("scripts/ci-checks/button.json", ["button:check"]);
    expect(() => readCheckManifests(root)).toThrow("scripts/ci-checks/button.json: a check manifest is a JSON object");
    await write("scripts/ci-checks/button.json", { checks: ["button:check"], covers: [] });
    expect(() => readCheckManifests(root)).toThrow("scripts/ci-checks/button.json: unknown key covers");
    await write("scripts/ci-checks/button.json", { checks: "button:check" });
    expect(() => readCheckManifests(root)).toThrow("scripts/ci-checks/button.json: checks must be an array of check names");
    await write("scripts/ci-checks/button.json", { checks: ["button:check", "button:check"] });
    expect(() => readCheckManifests(root)).toThrow("scripts/ci-checks/button.json: duplicate check button:check");
    await write("scripts/ci-checks/button.json", { checks: ["button:check"], noCheckOfItsOwn: true });
    expect(() => readCheckManifests(root)).toThrow("scripts/ci-checks/button.json: a component with no check of its own must not list checks");
    await write("scripts/ci-checks/button.json", { checks: [], noCheckOfItsOwn: "yes" });
    expect(() => readCheckManifests(root)).toThrow("scripts/ci-checks/button.json: noCheckOfItsOwn must be a boolean");
  }));

  test("reports a manifest check that is not a command in GROUPS", () => {
    const typo = parseCheckManifest("scripts/ci-checks/select.json", { checks: ["select:check", "select-typo:check"] });
    const manifests = new Map([["select", typo]]);
    expect(unknownManifestChecks(manifests, new Set(["select:check"]))).toEqual(["select: select-typo:check"]);
    expect(unknownManifestChecks(manifests, new Set(["select:check", "select-typo:check"]))).toEqual([]);
  });

  test("reports a component with no manifest and a manifest that places nothing", () => withRoot(async (root, write) => {
    await write("src/components/button/button.ts", "export {};");
    await write("src/components/card/card.ts", "export {};");
    await write("src/components/badge/badge.ts", "export {};");
    await write("scripts/ci-checks/button.json", { checks: ["button:check"] });
    await write("scripts/ci-checks/card.json", { checks: [] });
    const components = new Set(["badge", "button", "card"]);
    expect(manifestPlacementFailures(components, readCheckManifests(root))).toEqual([
      "badge: no manifest scripts/ci-checks/badge.json",
      "card: lists no checks and is not marked noCheckOfItsOwn",
    ]);
  }));
});
