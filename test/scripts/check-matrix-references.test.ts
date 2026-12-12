import { expect, test } from "bun:test";
import { pinnedSourceDp, specCitationProblems } from "../../scripts/check-matrix-references";
import { appendGeneratedRows, generateComponentRows, generatedTokenSpec } from "../../scripts/conformance/token-generator";
import type { RowBinding } from "../../scripts/conformance/matrix-types";

test("reads the numeric value of the cited declaration", () => {
  expect(pinnedSourceDp("    public val HorizontalSpacing: Dp = 8.0.dp", "HorizontalSpacing", "chips/element-gap/assist")).toBe("8dp");
  expect(pinnedSourceDp("    public val ContentPadding: PaddingValues = PaddingValues(horizontal = 8.dp)", "ContentPadding", "chips/leading-padding/assist")).toBe("8dp");
});

test("reads the 4dp branch for the pinned avatar start inset", () => {
  const declaration = "        val start = if (hasAvatar || !hasLeadingIcon) 4.dp else 8.dp";
  expect(pinnedSourceDp(declaration, "start", "chips/leading-padding-avatar/input")).toBe("4dp");
  expect(pinnedSourceDp(declaration, "start", "chips/leading-padding/input")).toBeUndefined();
});

test("reads a literal getter immediately following its cited text field declaration", () => {
  const row = "text-field/populated-top-padding/filled/rest";
  const declaration = "internal val TextFieldWithLabelVerticalPadding";
  expect(pinnedSourceDp(declaration, "TextFieldWithLabelVerticalPadding", row, "    get() = 8.dp")).toBe("8dp");
  expect(pinnedSourceDp("internal val TextFieldPadding: Dp", "TextFieldPadding", row, "    get() = 16.0.dp")).toBe("16dp");
  expect(pinnedSourceDp(declaration, "TextFieldWithLabelVerticalPadding", row, "    get() = DefaultPadding")).toBeUndefined();
  expect(pinnedSourceDp(declaration, "SupportingTopPadding", row, "    get() = 4.dp")).toBeUndefined();
  expect(pinnedSourceDp(declaration, "TextFieldWithLabelVerticalPadding", row, "internal val AnotherPadding = 4.dp")).toBeUndefined();
});

test("leaves unrelated literals and expressions to the source citation check", () => {
  expect(pinnedSourceDp("val OtherPadding = 9.dp // ContentPadding", "ContentPadding", "chips/leading-padding/assist")).toBeUndefined();
  expect(pinnedSourceDp("val ContentPadding = PaddingValues(start = 4.dp, end = 8.dp)", "ContentPadding", "chips/leading-padding/assist")).toBeUndefined();
  expect(pinnedSourceDp("val HorizontalSpacing = OtherSpacing + 8.dp", "HorizontalSpacing", "chips/element-gap/assist")).toBeUndefined();
});

test("reads the basic dialog bottom padding and default pointer-sizing branch", () => {
  expect(pinnedSourceDp("private val TitlePadding = PaddingValues(bottom = 16.dp)", "TitlePadding", "dialog/title-body-spacing/basic")).toBe("16dp");
  const declaration = "    private val dialogPaddingValue";
  const getter = "        get() = if (shouldUsePrecisionPointerComponentSizing.value) 20.dp else 24.dp";
  expect(pinnedSourceDp(declaration, "dialogPaddingValue", "dialog/container-padding/basic", getter)).toBe("24dp");
  expect(pinnedSourceDp(declaration, "dialogPaddingValue", "dialog/title-body-spacing/basic", getter)).toBeUndefined();
});

test("reads a list padding literal on a declaration with a testing annotation", () => {
  const row = "list/leading-space/standard/rest";
  const declaration = "@VisibleForTesting internal val ListItemStartPadding = 16.dp";
  expect(pinnedSourceDp(declaration, "ListItemStartPadding", row)).toBe("16dp");
  expect(pinnedSourceDp(declaration, "ListItemEndPadding", row)).toBeUndefined();
  expect(pinnedSourceDp("@VisibleForTesting internal val ListItemStartPadding = DefaultPadding", "ListItemStartPadding", row)).toBeUndefined();
});

test("reads the dp literal before rounding in the portrait time picker layout", () => {
  const row = "timepicker/dialog-top-padding/dial-vertical";
  const declaration = "        val portTitleTopPadding = 24.dp.roundToPx()";
  expect(pinnedSourceDp(declaration, "portTitleTopPadding", row)).toBe("24dp");
  expect(pinnedSourceDp(declaration, "portActionsBottomPadding", row)).toBeUndefined();
  expect(pinnedSourceDp(declaration, "portTitleTopPadding", "dialog/container-padding/basic")).toBeUndefined();
});

test("accepts an unbound citation of a pinned composite token that the page index does not list", () => {
  const spec = generatedTokenSpec("chips", "md.comp.chips.label-text.type");
  expect(spec).toBeDefined();
  const pages = { [spec!.url]: ["Measurements", "Tokens & specs · md.comp.chips.label-text"] };
  expect(specCitationProblems("chips/label-type/family", spec!, pages)).toEqual([]);
  expect(specCitationProblems("chips/label-type/family", { ...spec!, value: "LabelSmall" }, pages)).not.toEqual([]);
});

test("an unbound font-family row does not displace the generated identity row of its composite token", () => {
  const generated = generateComponentRows("chips").rows;
  const identity = generated.find(row => row.m3Token === "md.comp.chips.label-text.type");
  expect(identity).toBeDefined();
  const spec = generatedTokenSpec("chips", "md.comp.chips.label-text.type")!;
  const family: RowBinding = {
    key: "chips/label-type/family", property: "Label type · font family", aspect: "typography",
    case: identity!.case, probe: identity!.probe, spec,
  };
  const rows = appendGeneratedRows([family], generated);
  expect(rows.filter(row => row.key === "chips/label-type/family")).toHaveLength(1);
  expect(rows.find(row => row.key === identity!.key)?.m3Token).toBe("md.comp.chips.label-text.type");
  expect(rows.filter(row => row.m3Token === "md.comp.chips.label-text.type")).toHaveLength(1);
});
