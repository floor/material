import { expect, test } from "bun:test";
import { componentsFromProvenanceFailure } from "../../scripts/release/regenerate-artifacts";

const failure = (reason: string) =>
  `matrix-provenance: ${reason}. Run \`bun run build\` and \`bun run conformance --matrix\` for the affected components, then commit their records.`;

const roster = ["button", "menu"];

test("a missing bound row of a touched component goes on to remeasure", () => {
  expect(componentsFromProvenanceFailure(
    failure("menu is missing bound rows: menu/gap"),
    new Set(["menu"]),
    roster,
  )).toEqual(["menu"]);
});

test("a missing bound row of an untouched component throws", () => {
  expect(() => componentsFromProvenanceFailure(
    failure("button is missing bound rows: button/label"),
    new Set(["menu"]),
    roster,
  )).toThrow("button is missing bound rows");
});

test("any other provenance message throws", () => {
  expect(() => componentsFromProvenanceFailure(
    failure("src/ content differs from the measured tree (recorded abc, found def)"),
    new Set(["menu"]),
    roster,
  )).toThrow("src/ content differs");
});
