import { describe, expect, it } from "bun:test";
import { SCHEMA_CALLER_FIXTURES } from "./fixtures";
import type { DomNodeSnapshot } from "./types";

function collectTags(node: DomNodeSnapshot, out: Set<string> = new Set()): Set<string> {
  out.add(node.tag);
  for (const child of node.children ?? []) {
    if (typeof child !== "string") {
      collectTags(child, out);
    }
  }
  return out;
}

describe("schema caller fixtures (#2102)", () => {
  it("captures unique, non-empty caller fixtures with sources and coverage notes", () => {
    expect(SCHEMA_CALLER_FIXTURES.length).toBeGreaterThanOrEqual(7);
    const ids = new Set<string>();
    for (const fixture of SCHEMA_CALLER_FIXTURES) {
      expect(ids.has(fixture.id)).toBe(false);
      ids.add(fixture.id);
      expect(fixture.source.length).toBeGreaterThan(0);
      expect(fixture.description.length).toBeGreaterThan(0);
      expect(fixture.coverageNote.length).toBeGreaterThan(0);
      expect(fixture.expectedDom.tag.length).toBeGreaterThan(0);
      expect(fixture.expectedInstances.length).toBeGreaterThan(0);
    }
  });

  it("matches every expected instance tag to a tag present in the captured DOM", () => {
    for (const fixture of SCHEMA_CALLER_FIXTURES) {
      const domTags = collectTags(fixture.expectedDom);
      for (const inst of fixture.expectedInstances) {
        expect(domTags.has(inst.tag)).toBe(true);
      }
    }
  });

  it("records reveal expectations for skeleton-and-reveal and marks pending/reveal and factory bridge out of scope", () => {
    const byId = new Map(SCHEMA_CALLER_FIXTURES.map((f) => [f.id, f]));

    const skeleton = byId.get("skeleton-and-reveal");
    expect(skeleton?.coverage).toBe("out-of-scope");
    expect(skeleton?.expectedReveal).toBeDefined();
    expect(skeleton?.expectedReveal?.creatorCallsBeforeReveal).toBe(0);
    expect(skeleton?.expectedReveal?.creatorCallsAfterReveal).toBe(1);
    expect(skeleton?.expectedReveal?.preservesSlotIdentity).toBe(true);
    expect(skeleton?.expectedReveal?.clearsAriaBusy).toBe(true);

    const objectCreators = byId.get("object-schema-creators");
    expect(objectCreators?.coverage).toBe("out-of-scope");

    const form = byId.get("form-layout-with-factories");
    expect(form?.coverage).toBe("partial");
    expect(form?.expectedInstances.map((i) => i.name)).toContain("info.username");
    expect(form?.expectedInstances.map((i) => i.name)).toContain("submit");
  });
});
