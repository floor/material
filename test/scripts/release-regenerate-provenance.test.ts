import { expect, test } from "bun:test";
import { componentsFromProvenanceFailure } from "../../scripts/release/regenerate-artifacts";

const failure = (reason: string) =>
  `matrix-provenance: ${reason}. Run \`bun run build\` and \`bun run conformance --matrix\` for the affected components, then commit their records.`;

const autocompleteMenuRow = "text-field/m3/filled-autocomplete/menu/container/color";

test("a missing bound row of a touched component goes on to remeasure", () => {
  expect(componentsFromProvenanceFailure(
    failure("menu is missing bound rows: menu/gap"),
    new Set(["menu"]),
  )).toEqual(["menu"]);
});

test("a missing bound row of an untouched component throws", () => {
  expect(() => componentsFromProvenanceFailure(
    failure("button is missing bound rows: button/label"),
    new Set(["menu"]),
  )).toThrow("button is missing bound rows");
});

test("any other provenance message throws", () => {
  expect(() => componentsFromProvenanceFailure(
    failure("src/ content differs from the measured tree (recorded abc, found def)"),
    new Set(["menu"]),
  )).toThrow("src/ content differs");
});

test("a touched text-field row that names menu still remeasures only text-field", () => {
  expect(componentsFromProvenanceFailure(
    failure(`text-field is missing bound rows: ${autocompleteMenuRow}`),
    new Set(["text-field"]),
  )).toEqual(["text-field"]);
});

test("the same row in an unexpected-row message remeasures only text-field", () => {
  expect(componentsFromProvenanceFailure(
    failure(`text-field has a duplicate or unexpected row: ${autocompleteMenuRow}`),
    new Set(["text-field"]),
  )).toEqual(["text-field"]);
});

test("a touched component hash mismatch goes on to remeasure", () => {
  expect(componentsFromProvenanceFailure(
    failure("text-field rows or inputHash differ from the measurement record"),
    new Set(["text-field"]),
  )).toEqual(["text-field"]);
});

test("an untouched component named first in the sentence throws", () => {
  expect(() => componentsFromProvenanceFailure(
    failure(`menu is missing bound rows: ${autocompleteMenuRow}`),
    new Set(["text-field"]),
  )).toThrow("menu is missing bound rows");
});
