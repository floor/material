import { describe, expect, it } from "bun:test";
import { MEASURED_ENV, SCHEMA_CALLER_FIXTURES } from "./fixtures";
import type { DomNodeSnapshot } from "./types";

function collectTags(
  node: DomNodeSnapshot,
  out: Set<string> = new Set(),
): Set<string> {
  out.add(node.tag);
  for (const child of node.children ?? []) {
    if (typeof child !== "string") {
      collectTags(child, out);
    }
  }
  return out;
}

/**
 * Extracts every `{ $factory: string }` name referenced anywhere inside a
 * fixture's `call` payload.
 */
function collectCallFactories(
  value: unknown,
  out: string[] = [],
): string[] {
  if (Array.isArray(value)) {
    for (const item of value) collectCallFactories(item, out);
  } else if (value && typeof value === "object") {
    const rec = value as Record<string, unknown>;
    if (typeof rec.$factory === "string") {
      out.push(rec.$factory);
    }
    for (const v of Object.values(rec)) collectCallFactories(v, out);
  }
  return out;
}

describe("schema caller fixtures (#2102)", () => {
  it("captures unique, single-call fixtures with pinned measurement provenance", () => {
    expect(SCHEMA_CALLER_FIXTURES.length).toBe(11);
    const ids = new Set<string>();
    for (const fixture of SCHEMA_CALLER_FIXTURES) {
      expect(ids.has(fixture.id)).toBe(false);
      ids.add(fixture.id);
      expect(fixture.source.length).toBeGreaterThan(0);
      expect(fixture.measuredWith).toEqual(MEASURED_ENV);
      expect(fixture.description.length).toBeGreaterThan(0);
      expect(fixture.coverageNote.length).toBeGreaterThan(0);
      expect(typeof fixture.call.entry).toBe("string");
      expect("entries" in fixture.call).toBe(false);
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

  it("ties every factory reference in call to a bound component or skeleton-slot instance", () => {
    for (const fixture of SCHEMA_CALLER_FIXTURES) {
      const callFactories = collectCallFactories(fixture.call).sort();
      const instanceFactories = fixture.expectedInstances
        .filter((i) => i.kind === "component" || i.kind === "skeleton-slot")
        .map((i) => i.factory)
        .filter((f): f is string => typeof f === "string")
        .sort();
      expect(instanceFactories).toEqual(callFactories);
    }
  });

  it("ties each call entry to its own named roots and teardown shape", () => {
    const byId = new Map(SCHEMA_CALLER_FIXTURES.map((f) => [f.id, f]));

    const jsx = byId.get("jsx-h-element");
    expect(jsx?.call.entry).toBe("h");
    expect(jsx?.expectedDom.tag).toBe("div");
    expect(jsx?.expectedInstances.map((i) => i.name)).toEqual(["return"]);
    expect(jsx?.expectedTeardown).toBeNull();

    const html = byId.get("html-string-template");
    expect(html?.expectedInstances.map((i) => i.name)).toEqual(["element"]);
    expect(html?.expectedDom.classes).toEqual(["tpl-root"]);

    const fn = byId.get("template-function-schema");
    expect(fn?.expectedInstances.map((i) => i.name)).toEqual([
      "element",
      "fromFn",
    ]);

    const inlineEvt = byId.get("inline-style-and-events");
    expect(inlineEvt?.expectedInstances.map((i) => i.name)).toEqual([
      "element",
      "btn",
    ]);
    expect(inlineEvt?.expectedDom.tag).toBe("button");
  });

  it("separates layout.destroy from form.destroy and captures real leaf boundaries", () => {
    const form = SCHEMA_CALLER_FIXTURES.find(
      (f) => f.id === "form-layout-with-factories",
    );
    expect(form?.coverage).toBe("partial");
    expect(form?.expectedDom.attrs).toEqual({
      method: "POST",
      autocomplete: "off",
    });
    expect(form?.expectedTeardown?.destroysComponents).toEqual([
      "info.username",
      "info.weight",
      "cancel",
      "submit",
    ]);
    expect(form?.expectedTeardown?.removesRoot).toBe(false);
    expect(form?.expectedTeardown?.remainingParentChildren).toBe(2);
    expect(form?.expectedFormTeardown?.destroysFields).toEqual([
      "username",
      "weight",
    ]);
    expect(form?.expectedFormTeardown?.destroysControls).toEqual([
      "submit",
      "cancel",
    ]);
    expect(form?.expectedFormTeardown?.removesFormContainer).toBe(true);
    expect(form?.expectedFormTeardown?.remainingHostChildren).toBe(0);

    const domJson = JSON.stringify(form?.expectedDom);
    expect(domJson).toContain("mtrl-text-field");
    expect(domJson).toContain("mtrl-number-field__controls");
    expect(domJson).toContain("mtrl-button__text");
    expect(domJson).not.toContain("data-label");
  });

  it("distinguishes panel-root vs creator-root skeleton reveal behaviour", () => {
    const byId = new Map(SCHEMA_CALLER_FIXTURES.map((f) => [f.id, f]));

    const panelSkeleton = byId.get("skeleton-and-reveal");
    expect(panelSkeleton?.coverage).toBe("out-of-scope");
    expect(panelSkeleton?.expectedReveal?.updatesRootReference).toBe(false);
    expect(panelSkeleton?.expectedReveal?.preservesSlotIdentity).toBe(true);
    expect(panelSkeleton?.expectedReveal?.clearsAriaBusy).toBe(true);
    expect(JSON.stringify(panelSkeleton?.expectedReveal?.domAfterReveal)).toContain(
      "mtrl-button__text",
    );

    const rootSkeleton = byId.get("skeleton-root-creator");
    expect(rootSkeleton?.coverage).toBe("out-of-scope");
    expect(rootSkeleton?.expectedReveal?.updatesRootReference).toBe(true);
    expect(rootSkeleton?.expectedReveal?.preservesSlotIdentity).toBe(true);
    expect(rootSkeleton?.expectedReveal?.clearsAriaBusy).toBe(true);
    expect(
      rootSkeleton?.expectedInstances.some(
        (i) => i.kind === "skeleton-slot" && i.role === "root",
      ),
    ).toBe(true);
  });
});
