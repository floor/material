// test/core/material-shapes.test.ts
//
// The 35 Material 3 Expressive shapes, held to Compose. The fixture
// is Compose Material 3's own MaterialShapes builders, run on graphics-shapes
// 1.0.1 (the version Compose depends on) by scripts/generate-material-shapes.kt:
// every shape here must match it cubic for cubic.
import { describe, expect, test } from "bun:test";
import { resolve } from "node:path";
import {
  materialShape,
  materialShapePath,
  polygonClip,
  polygonBounds,
  polygonPath,
  radialProfile,
  rotatePolygon,
  scalePolygon,
  shape,
  shapeClip,
  shapeCookie4Sided,
  shapeCookie9Sided,
  shapeHeart,
  shapePath,
  shapeSquare,
  type MaterialShapeName,
  type ShapeName,
} from "../../src/core/shapes";
import fixture from "../fixtures/material-shapes.json";

const reference = fixture.shapes as Record<string, number[][]>;
const names = Object.keys(reference) as ShapeName[];

describe("the fixture", () => {
  test("is Compose's MaterialShapes at a recorded revision, on graphics-shapes 1.0.1", () => {
    expect(fixture.source.androidx).toMatch(/^[0-9a-f]{40}$/);
    expect(fixture.source.file).toContain("MaterialShapes.kt");
    expect(fixture.source.graphicsShapes).toBe("androidx.graphics:graphics-shapes-desktop:1.0.1");
    expect(names).toHaveLength(35);
  });
});

describe("every Material shape", () => {
  for (const name of names) {
    test(`${name} matches Compose, cubic for cubic`, () => {
      const cubics = shape(name).cubics;
      const expected = reference[name]!;
      expect(cubics.length).toBe(expected.length);
      let worst = 0;
      cubics.forEach((cubic, i) => cubic.forEach((value, k) => (worst = Math.max(worst, Math.abs(value - expected[i]![k]!)))));
      expect(worst).toBeLessThan(1e-4);
    });
  }

  test("is normalised into the unit square, filling it along its longer side", () => {
    for (const name of names) {
      const [left, top, right, bottom] = polygonBounds(shape(name));
      for (const edge of [left, top]) expect(edge).toBeGreaterThanOrEqual(-1e-9);
      for (const edge of [right, bottom]) expect(edge).toBeLessThanOrEqual(1 + 1e-9);
      expect(Math.max(right - left, bottom - top)).toBeCloseTo(1, 9);
    }
  });

  test("is one closed run of cubics, each starting where the last ended", () => {
    for (const name of names) {
      const cubics = shape(name).cubics;
      expect(cubics.length).toBeGreaterThan(2);
      cubics.forEach((cubic, i) => {
        const next = cubics[(i + 1) % cubics.length]!;
        expect(next[0]).toBe(cubic[6]);
        expect(next[1]).toBe(cubic[7]);
      });
    }
  });

  test("is built once", () => {
    expect(shapeHeart()).toBe(shapeHeart());
    expect(shape("heart")).toBe(shapeHeart());
  });
});

describe("names", () => {
  test("3.0.0 has only Compose's names: the 'cookie4' and 'cookie9' aliases are gone", () => {
    expect(shape("cookie4Sided")).toBe(shapeCookie4Sided());
    expect(shape("cookie9Sided")).toBe(shapeCookie9Sided());
    // @ts-expect-error 'cookie4' was 0.10's alias of 'cookie4Sided'
    expect(() => shape("cookie4")).toThrow();
  });

  test("deprecated aliases point to the renamed functions and type", () => {
    expect(materialShape).toBe(shape);
    expect(materialShapePath).toBe(shapePath);
    const asNew: ShapeName = "heart";
    const asOld: MaterialShapeName = asNew;
    const roundTrip: ShapeName = asOld;
    expect(roundTrip).toBe("heart");
  });
});

describe("SVG paths", () => {
  test("an outline as M, one C per cubic, Z, scaled to the size", () => {
    const polygon = shapeHeart();
    const path = polygonPath(polygon, 48);
    expect(path.startsWith("M")).toBe(true);
    expect(path.endsWith("Z")).toBe(true);
    expect(path.split("C")).toHaveLength(polygon.cubics.length + 1);
    const [x, y] = path.slice(1, path.indexOf("C")).split(" ").map(Number);
    expect(x).toBeCloseTo(polygon.cubics[0]![0] * 48, 2);
    expect(y).toBeCloseTo(polygon.cubics[0]![1] * 48, 2);
  });

  test("the rounded square, at 100", () => {
    expect(polygonPath(shapeSquare(), 100)).toBe(
      "M91.213 91.213C85.784 96.642 78.284 100 70 100C56.667 100 43.333 100 30 100C13.431 100 0 86.569 0 70C0 56.667 0 43.333 0 30C0 13.431 13.431 0 30 0C43.333 0 56.667 0 70 0C86.569 0 100 13.431 100 30C100 43.333 100 56.667 100 70C100 78.284 96.642 85.784 91.213 91.213Z",
    );
  });

  test("shapePath is polygonPath of the named shape", () => {
    expect(shapePath("clover4Leaf", 24)).toBe(polygonPath(shape("clover4Leaf"), 24));
    expect(shapePath("circle")).toBe(polygonPath(shape("circle"), 1));
  });
});

const clipFromPath = (path: string): string => {
  const values = [...path.matchAll(/-?\d+(?:\.\d+)?/g)].map((match) => `${match[0]}%`);
  const [startX, startY, ...rest] = values;
  const curves: string[] = [];
  for (let i = 0; i < rest.length; i += 6) {
    curves.push(
      `curve to ${rest[i + 4]} ${rest[i + 5]} with ${rest[i]} ${rest[i + 1]} / ${rest[i + 2]} ${rest[i + 3]}`,
    );
  }
  return `shape(from ${startX!} ${startY!}, ${curves.join(", ")}, close)`;
};

describe("CSS shape clips", () => {
  test("polygonClip returns a percentage-based shape() outline", () => {
    expect(polygonClip(shapeSquare())).toBe(
      "shape(from 91.213% 91.213%, curve to 70% 100% with 85.784% 96.642% / 78.284% 100%, curve to 30% 100% with 56.667% 100% / 43.333% 100%, curve to 0% 70% with 13.431% 100% / 0% 86.569%, curve to 0% 30% with 0% 56.667% / 0% 43.333%, curve to 30% 0% with 0% 13.431% / 13.431% 0%, curve to 70% 0% with 43.333% 0% / 56.667% 0%, curve to 100% 30% with 86.569% 0% / 100% 13.431%, curve to 100% 70% with 100% 43.333% / 100% 56.667%, curve to 91.213% 91.213% with 100% 78.284% / 96.642% 85.784%, close)",
    );
  });

  test("a rotated, non-normalised polygon keeps its own coordinates, matching polygonPath scaled to percent", () => {
    const polygon = rotatePolygon(scalePolygon(shapeSquare(), 2.4, 1.15), 27);
    expect(polygonBounds(polygon).some((edge) => edge < 0 || edge > 1)).toBe(true);
    expect(polygonClip(polygon)).toBe(clipFromPath(polygonPath(polygon, 100)));
  });

  test("an empty polygon has no clip path, matching polygonPath", () => {
    const empty = { cubics: [], centerX: 0, centerY: 0 };
    expect(polygonPath(empty)).toBe("");
    expect(polygonClip(empty)).toBe("");
  });

  test("shapeClip emits the same coordinates as polygonPath at 100 for all 35 Material shapes", () => {
    for (const name of names) {
      expect(shapeClip(name)).toBe(clipFromPath(polygonPath(shape(name), 100)));
    }
  });

  test("shapeClip matches polygonClip for all 35 Material shapes", () => {
    for (const name of names) {
      const clip = shapeClip(name);
      expect(clip).toBe(polygonClip(shape(name)));
      expect(clip.startsWith("shape(from ")).toBe(true);
      expect(clip.endsWith(", close)")).toBe(true);
      expect(clip.match(/curve to /g)).toHaveLength(shape(name).cubics.length);
      expect(clip).toMatch(/^shape\(from -?\d+(?:\.\d+)?% -?\d+(?:\.\d+)?%(?:, curve to -?\d+(?:\.\d+)?% -?\d+(?:\.\d+)?% with -?\d+(?:\.\d+)?% -?\d+(?:\.\d+)?% \/ -?\d+(?:\.\d+)?% -?\d+(?:\.\d+)?%)*, close\)$/);
      expect(clip).not.toMatch(/NaN|Infinity/);
    }
  });
});

describe("single-shape tree-shaking", () => {
  test("bundling one shape factory with polygonClip leaves the other 34 shapes out", async () => {
    const entry = `import { shapeFlower, polygonClip } from ${JSON.stringify(resolve(import.meta.dir, "../../src/core/shapes/index.ts"))};
globalThis.__shapeClipProbe = { shapeFlower, polygonClip };`;
    const result = await Bun.build({
      entrypoints: ["shape-clip-probe.ts"],
      target: "browser",
      format: "esm",
      minify: true,
      plugins: [{
        name: "shape-clip-probe",
        setup(build) {
          build.onResolve({ filter: /^shape-clip-probe\.ts$/ }, () => ({
            path: "shape-clip-probe.ts",
            namespace: "shape-clip-probe",
          }));
          build.onLoad({ filter: /.*/, namespace: "shape-clip-probe" }, () => ({
            contents: entry,
            loader: "ts",
          }));
        },
      }],
    });
    expect(result.success, String(result.logs)).toBe(true);
    const output = (await Promise.all(result.outputs.map((chunk) => chunk.text()))).join("\n");
    expect(output).toContain("shapeFlower");
    expect(output).toContain("polygonClip");
    expect(output).not.toContain("byName");
    expect(output).not.toContain("materialShape");
    for (const name of names) {
      if (name === "flower") continue;
      const factory = `shape${name[0]!.toUpperCase()}${name.slice(1)}`;
      expect(output).not.toContain(factory);
    }
    expect(output.length).toBeLessThan(8000);
  }, 30000);
});

describe("radial profiles", () => {
  const notStarShaped = ["puffy", "pixelTriangle"];

  test("every star-shaped Material shape has one", () => {
    for (const name of names.filter((n) => !notStarShaped.includes(n))) {
      const profile = radialProfile(shape(name), 120);
      expect(profile.radii).toHaveLength(120);
      expect(profile.maxRadius).toBeGreaterThan(0);
    }
  });

  test("a shape that doubles back as seen from its centroid is refused, not sampled wrong", () => {
    for (const name of notStarShaped) {
      expect(() => radialProfile(shape(name as ShapeName))).toThrow(/not star-shaped/);
    }
  });
});
