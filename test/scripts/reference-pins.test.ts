import { describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const root = join(import.meta.dir, "../..");
const reference = JSON.parse(readFileSync(join(root, "conformance/reference-pins.json"), "utf8"));

describe("pinned reference files", () => {
  for (const name of ["m3", "flutter"]) {
    test(`${name} is present, pinned and unchanged`, () => {
      const pin = reference.pins[name];
      expect(pin).toBeTruthy();
      expect(pin.file.length).toBeGreaterThan(0);
      expect(pin.sha256).toMatch(/^[0-9a-f]{64}$/);
      expect(pin.read).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(pin.url.length).toBeGreaterThan(0);
      const bytes = readFileSync(join(root, pin.file));
      expect(createHash("sha256").update(bytes).digest("hex")).toBe(pin.sha256);
    });
  }

  test("the m3 file carries only ACTIVE tokens and a deprecated count per component", () => {
    const m3 = JSON.parse(readFileSync(join(root, reference.pins.m3.file), "utf8"));
    const components = Object.values(m3.components as Record<string, { deprecatedCount: number; tokens: Record<string, unknown>[] }>);
    const tokens = components.flatMap(component => component.tokens);
    expect(tokens.length).toBe(1471);
    for (const token of tokens) {
      expect(Object.keys(token).sort()).toEqual(["colour", "compose", "implementations", "kind", "page", "read", "set", "shape", "stateGroup", "toggle", "token", "tokenSet", "value"]);
      expect(typeof token.set.group).toBe("string");
      expect(["enabled", "disabled", "hovered", "focused", "pressed"]).toContain(token.stateGroup);
      expect(["none", "selected", "unselected"]).toContain(token.toggle);
      expect(["colour", "shape", "elevation", "typography", "dimension", "number", "duration", "easing"]).toContain(token.kind);
      for (const impl of ["material", "compose", "flutter"]) {
        expect(typeof token.implementations[impl]).toBe("object");
        expect(typeof token.implementations[impl].status).toBe("string");
      }
    }
    expect(components.every(component => typeof component.deprecatedCount === "number")).toBe(true);
    expect(components.reduce((sum, component) => sum + component.deprecatedCount, 0)).toBe(716);
  });

  test("the flutter file carries its 450 tokens and the pointer mapping", () => {
    const flutter = JSON.parse(readFileSync(join(root, reference.pins.flutter.file), "utf8"));
    const tokens = Object.values(flutter.files as Record<string, Record<string, unknown>>)
      .flatMap(file => Object.keys(file));
    expect(tokens.length).toBe(450);
    expect(Object.keys(flutter.mapping.tokens).length).toBe(450);
  });
});
