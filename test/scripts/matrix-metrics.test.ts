import { expect, test } from "bun:test";
import { elevationRole, shadowColour, identifyTypography, measureMetric, shapeOverrides, typographyRoleValue, typographyScalar } from "../../scripts/conformance/matrix-metrics";
import type { CaseResult } from "../../scripts/conformance/measure";

const bodyMedium = { size: "14px", weight: "400", lineHeight: "20px", tracking: "0.25px" };
const titleSmall = { size: "14px", weight: "500", lineHeight: "20px", tracking: "0.1px" };

test("a typography role needs all four metrics in every profile", () => {
  const nominal = { BodyMedium: bodyMedium, TitleSmall: titleSmall };
  expect(identifyTypography([bodyMedium, bodyMedium], nominal)).toBe("BodyMedium");
  expect(identifyTypography([bodyMedium, { ...bodyMedium, lineHeight: "16.8px" }], nominal)).toBeNull();
});

test("identical type profiles do not imply a unique role", () => {
  expect(identifyTypography([titleSmall], { TitleSmall: titleSmall, LabelLarge: titleSmall })).toBeNull();
});

test("a matching CSS role declaration resolves a tie between identical metrics", () => {
  const part = {
    style: { fontSize: "14px", fontWeight: "500", lineHeight: "20px", letterSpacing: "0.1px" },
    rect: { x: 0, y: 0, width: 10, height: 10 },
  };
  const nominal = { size: "14px", weight: "500", lineHeight: "20px", tracking: "0.1px" };
  const row = (labelDeclarations?: string[]): CaseResult => {
    const parts = { label: { ...part, ...(labelDeclarations ? { roleDeclarations: labelDeclarations } : {}) } };
    return {
      id: "label", state: "rest", density: 0, zoom: 1, parts,
      themes: { palettes: { light: {}, dark: {}, seed: {} }, light: parts, dark: parts, seed: parts },
      metrics: { compact: parts, shapeProfile: parts, typography: { TitleSmall: nominal, LabelLarge: nominal } },
    };
  };
  const probe = { part: "label", kind: "typography", style: "fontSize" } as const;
  expect(measureMetric(probe, [row(["label-large"])], "14px", "label").role).toBe("LabelLarge");
  expect(measureMetric({ ...probe, requireFont: "Google Sans Text" }, [row(["label-large"])], "14px", "label").role).toBeNull();
  expect(measureMetric(probe, [row(["title-small"])], "14px", "label").role).toBe("TitleSmall");
  expect(measureMetric(probe, [row(["label-large", "title-small"])], "14px", "label").role).toBeNull();
  expect(measureMetric(probe, [row()], "14px", "label").role).toBeNull();
  const drifted = row(["label-large"]);
  const shifted = { ...drifted, themes: { ...drifted.themes!, dark: { label: { ...part, style: { ...part.style, fontSize: "15px" } } } } };
  expect(measureMetric(probe, [drifted, shifted], "14px", "label").role).toBeNull();
});

test("shadow colour does not change the measured elevation level", () => {
  expect(elevationRole("rgb(0, 0, 0) 0px 1px 2px 0px, rgba(0, 0, 0, 0.2) 0px 1px 3px 1px")).toBe("Level1");
  expect(elevationRole("none")).toBe("Level0");
  expect(elevationRole("rgb(0, 0, 0) 0px 1px 3px 0px")).toBeNull();
});

test("canonical elevation geometry identifies levels three through five", () => {
  expect(elevationRole("rgb(0, 0, 0) 0px 1px 3px 0px, rgb(0, 0, 0) 0px 4px 8px 3px")).toBe("Level3");
  expect(elevationRole("0px 2px 3px 0px rgba(0, 0, 0, 0.3), 0px 6px 10px 4px rgba(0, 0, 0, 0.15)")).toBe("Level4");
  expect(elevationRole("rgb(0, 0, 0) 0px 4px 4px 0px, rgb(0, 0, 0) 0px 8px 12px 6px")).toBe("Level5");
});

test("a docked sheet's solid overshoot guard is not read as elevation geometry", () => {
  expect(elevationRole("rgb(254, 247, 255) 32px 0px 0px 0px")).toBe("Level0");
  expect(elevationRole("")).toBeNull();
  expect(elevationRole("rgb(247, 242, 250) 0px 32px 0px 0px, rgba(0, 0, 0, 0.2) 0px 1px 2px 0px, rgba(0, 0, 0, 0.14) 0px 1px 3px 1px"))
    .toBe("Level1");
  expect(elevationRole("rgb(247, 242, 250) 0px -32px 0px 0px, rgba(0, 0, 0, 0.2) 0px 1px 2px 0px, rgba(0, 0, 0, 0.14) 0px 1px 3px 1px"))
    .toBe("Level1");
});


test("outer shadow paint ignores per-layer alpha and the docked guard", () => {
  const dark = "rgba(10, 20, 30, 0.3) 0px 1px 3px 0px";
  const light = "color(srgb 0.0392 0.0784 0.1176 / 0.15) 0px 4px 8px 3px";
  const guard = "rgb(255, 255, 255) 0px 12px 0px 0px";
  expect(shadowColour(`${dark}, ${light}, ${guard}`)).toBe("#0A141E");
  expect(shadowColour(`${dark}, rgba(50, 60, 70, 0.15) 0px 4px 8px 3px`)).toBeNull();
  expect(shadowColour("none")).toBeNull();
});


test("a pill opt-in names CornerFull when the radius fills the box", () => {
  const visual = {
    style: {
      borderTopLeftRadius: "8px",
      borderTopRightRadius: "2px",
      borderBottomRightRadius: "2px",
      borderBottomLeftRadius: "2px",
    },
    rect: { x: 0, y: 0, width: 120, height: 16 },
  };
  const profile = {
    ...visual,
    style: { ...visual.style, borderTopLeftRadius: shapeOverrides["--mtrl-sys-shape-corner-small"]! },
  };
  const parts = { track: visual };
  const shaped = { track: profile };
  const row: CaseResult = {
    id: "track", state: "rest", density: 0, zoom: 1, parts,
    themes: { palettes: { light: {}, dark: {}, seed: {} }, light: parts, dark: parts, seed: parts },
    metrics: { compact: parts, shapeProfile: shaped, typography: {} },
  };
  const probe = { part: "track", kind: "shape", style: "borderTopLeftRadius" } as const;
  expect(measureMetric(probe, [row], "8px", row.id).role).toBe("CornerSmall");
  expect(measureMetric({ ...probe, pill: true }, [row], "8px", row.id).role).toBe("CornerFull");
  const tall = { track: { ...visual, rect: { ...visual.rect, height: 40 } } };
  const tallRow: CaseResult = {
    ...row,
    parts: tall,
    themes: { palettes: { light: {}, dark: {}, seed: {} }, light: tall, dark: tall, seed: tall },
    metrics: { ...row.metrics!, compact: tall },
  };
  expect(measureMetric({ ...probe, pill: true }, [tallRow], "8px", row.id).role).toBe("CornerSmall");
});

test("scalar typography compares the CSS property without treating a typescale role as a length", () => {
  expect(typographyScalar("letterSpacing", "-0.25pt")).toBe(typographyScalar("letterSpacing", "-0.25px"));
  expect(typographyScalar("letterSpacing", "0pt")).toBe(typographyScalar("letterSpacing", "normal"));
  expect(typographyScalar("fontSize", "14pt")).toBe(typographyScalar("fontSize", "14px"));
  expect(typographyScalar("lineHeight", "20pt")).not.toBe(typographyScalar("lineHeight", "24px"));
  expect(typographyScalar("fontWeight", "normal")).toBe(typographyScalar("fontWeight", "400"));
  expect(typographyScalar("fontSize", "LabelSmall")).toBeUndefined();
  expect(typographyScalar("fontFamily", "Google Sans")).toBeUndefined();
});

test("scalar comparison can read the identified typescale role and detect an unresolved role", () => {
  const part = {
    style: { fontSize: "11px", fontWeight: "500", lineHeight: "16px", letterSpacing: "0.1px" },
    rect: { x: 0, y: 0, width: 10, height: 10 },
  };
  const parts = { label: part };
  const nominal = { size: "11px", weight: "500", lineHeight: "16px", tracking: "0.1px" };
  const row: CaseResult = {
    id: "label", state: "rest", density: 0, zoom: 1, parts,
    themes: { palettes: { light: {}, dark: {}, seed: {} }, light: parts, dark: parts, seed: parts },
    metrics: { compact: parts, shapeProfile: parts, typography: { LabelSmall: nominal } },
  };
  const probe = { part: "label", kind: "typography", style: "letterSpacing" } as const;
  const result = measureMetric(probe, [row], "0.1px", row.id);
  expect(result).toMatchObject({ role: "LabelSmall", roleTypography: nominal });
  expect(typographyRoleValue("letterSpacing", result.roleTypography)).toBe("0.1px");
  const shifted = { label: { ...part, style: { ...part.style, letterSpacing: "0.2px" } } };
  const mismatched = { ...row, themes: { ...row.themes!, dark: shifted } };
  expect(measureMetric(probe, [row, mismatched], "0.1px", row.id)).toMatchObject({ role: null });
  expect(measureMetric(probe, [row, mismatched], "0.1px", row.id).roleTypography).toBeUndefined();
});

test("an authored role still checks its complete metric tuple when another role shares it", () => {
  const part = {
    style: { fontSize: "14px", fontWeight: "500", lineHeight: "20px", letterSpacing: "0.1px", fontFamily: "Roboto, sans-serif" },
    rect: { x: 0, y: 0, width: 10, height: 10 },
  };
  const parts = { label: part };
  const row: CaseResult = {
    id: "label", state: "rest", density: 0, zoom: 1, parts,
    themes: { palettes: { light: {}, dark: {}, seed: {} }, light: parts, dark: parts, seed: parts },
    metrics: { compact: parts, shapeProfile: parts, typography: { LabelLarge: titleSmall, TitleSmall: titleSmall } },
  };
  const probe = { part: "label", kind: "typography", style: "fontSize", typographyRole: "LabelLarge" } as const;
  expect(measureMetric(probe, [row], "14px", row.id).role).toBe("LabelLarge");
  const mismatched = { label: { ...part, style: { ...part.style, lineHeight: "19px" } } };
  const darkDrift = { ...row, themes: { ...row.themes!, dark: mismatched } };
  expect(measureMetric(probe, [darkDrift], "14px", row.id).role).toBeNull();
});

test("the prominent label-medium weight resolves without losing the underlying type dimensions", () => {
  const part = {
    style: { fontSize: "12px", fontWeight: "700", lineHeight: "16px", letterSpacing: "0.5px" },
    rect: { x: 0, y: 0, width: 10, height: 10 },
  };
  const parts = { label: part };
  const nominal = { size: "12px", weight: "500", lineHeight: "16px", tracking: "0.5px" };
  const row: CaseResult = {
    id: "label", state: "rest", density: 0, zoom: 1, parts,
    themes: { palettes: { light: {}, dark: {}, seed: {} }, light: parts, dark: parts, seed: parts },
    metrics: { compact: parts, shapeProfile: parts, typography: { LabelMedium: nominal } },
  };
  const probe = { part: "label", kind: "typography", style: "fontWeight" } as const;
  const result = measureMetric(probe, [row], "700", row.id);
  expect(result).toMatchObject({
    role: "LabelMediumProminent",
    roleTypography: { ...nominal, weight: "700" },
  });
  const shifted = { label: { ...part, style: { ...part.style, fontWeight: "600" } } };
  const mismatched = { ...row, themes: { ...row.themes!, dark: shifted } };
  expect(measureMetric(probe, [row, mismatched], "700", row.id).role).toBeNull();
});
