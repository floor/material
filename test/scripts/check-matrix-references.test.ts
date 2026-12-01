import { expect, test } from "bun:test";
import { pinnedSourceDp } from "../../scripts/check-matrix-references";

test("reads the numeric value of the cited declaration", () => {
  expect(pinnedSourceDp("    public val HorizontalSpacing: Dp = 8.0.dp", "HorizontalSpacing", "chips/element-gap/assist")).toBe("8dp");
  expect(pinnedSourceDp("    public val ContentPadding: PaddingValues = PaddingValues(horizontal = 8.dp)", "ContentPadding", "chips/leading-padding/assist")).toBe("8dp");
});

test("reads the 4dp branch for the pinned avatar start inset", () => {
  const declaration = "        val start = if (hasAvatar || !hasLeadingIcon) 4.dp else 8.dp";
  expect(pinnedSourceDp(declaration, "start", "chips/leading-padding-avatar/input")).toBe("4dp");
  expect(pinnedSourceDp(declaration, "start", "chips/leading-padding/input")).toBeUndefined();
});

test("leaves unrelated literals and expressions to the source citation check", () => {
  expect(pinnedSourceDp("val OtherPadding = 9.dp // ContentPadding", "ContentPadding", "chips/leading-padding/assist")).toBeUndefined();
  expect(pinnedSourceDp("val ContentPadding = PaddingValues(start = 4.dp, end = 8.dp)", "ContentPadding", "chips/leading-padding/assist")).toBeUndefined();
  expect(pinnedSourceDp("val HorizontalSpacing = OtherSpacing + 8.dp", "HorizontalSpacing", "chips/element-gap/assist")).toBeUndefined();
});
