import type { CaseResult, PartResult } from "./measure";
import { colourThemes, parseColour } from "./matrix-colours";
import type { CornerProperty, RowBinding } from "./matrix-types";

export type TypographyDetails = {
  font?: string;
  size: string;
  weight: string;
  lineHeight: string;
  tracking: string;
};
export type MetricDetails = { radius: string } | { elevation: string; shadow?: string } | TypographyDetails;
type MetricProbe = {
  part: string; kind: "shape" | "typography" | "elevation"; style: string; corners?: readonly CornerProperty[];
  /** A radius that fills the box is a pill, even when its pixels also name a smaller corner token. */
  pill?: true;
  requireFont?: string;
  typographyRole?: string;
};

export const typographyRoles = [
  "display-large", "display-medium", "display-small",
  "headline-large", "headline-medium", "headline-small",
  "title-large", "title-medium", "title-small",
  "body-large", "body-medium", "body-small",
  "label-large", "label-medium", "label-small",
] as const;
// The M3 Expressive emphasized type styles cited by component tokens, read
// from the M3 type scale (m3.material.io/styles/typography/type-scale-tokens,
// read 2026-12-16). The library emits the 15 baseline typescale tokens only,
// so the nominal metrics are stated here for role identification.
export const emphasizedTypography: Readonly<Record<string, TypographyDetails>> = {
  EmphasizedDisplayLarge: { size: "57px", weight: "500", lineHeight: "64px", tracking: "-0.25px" },
  EmphasizedTitleMedium: { size: "16px", weight: "600", lineHeight: "24px", tracking: "0.15px" },
};
export const shapeRoles = [
  "none", "extra-small", "small", "medium", "large", "large-increased",
  "extra-large", "extra-large-increased", "extra-extra-large", "full",
] as const;

export const pascal = (name: string) =>
  name.split("-").map(part => part[0]!.toUpperCase() + part.slice(1)).join("");

// Distinct values below the clamp of the smallest measured container expose
// which corner token a computed radius follows, even when base values agree.
export const shapeOverrides = Object.fromEntries(shapeRoles.map((step, index) => [
  `--mtrl-sys-shape-corner-${step}`, `${index + 1.5}px`,
]));

export function typeMetrics(style: Record<string, string>): TypographyDetails {
  return {
    size: style.fontSize!,
    weight: style.fontWeight === "normal" ? "400" : style.fontWeight!,
    lineHeight: style.lineHeight!,
    tracking: style.letterSpacing === "normal" || style.letterSpacing === "0" ? "0px" : style.letterSpacing!,
  };
}

/** M3 expresses individual type dimensions in pt or sp; the web matrix compares CSS px. */
export function typographyScalar(style: string, value: string | null): number | undefined {
  const reading = value?.trim();
  if (style === "fontWeight") {
    if (reading === "normal") return 400;
    if (reading === "bold") return 700;
    return reading && /^\d+(?:\.\d+)?$/.test(reading) ? Number(reading) : undefined;
  }
  if (style !== "fontSize" && style !== "lineHeight" && style !== "letterSpacing") return;
  if (style === "letterSpacing" && (reading === "normal" || reading === "0")) return 0;
  const length = /^([+-]?\d+(?:\.\d+)?)\s*(?:px|pt|dp|sp)$/.exec(reading ?? "");
  if (length) return Number(length[1]);
}

const typographyDimensions = {
  fontSize: "size", fontWeight: "weight", lineHeight: "lineHeight", letterSpacing: "tracking",
} as const;

export function typographyRoleValue(style: string, roleTypography: TypographyDetails | undefined): string | undefined {
  if (Object.hasOwn(typographyDimensions, style)) {
    return roleTypography?.[typographyDimensions[style as keyof typeof typographyDimensions]];
  }
}

export function identifyTypography(readings: TypographyDetails[], nominal: Record<string, TypographyDetails>): string | null {
  const props = ["size", "weight", "lineHeight", "tracking"] as const;
  const matches = Object.keys(nominal).filter(role => readings.every(reading =>
    props.every(key => reading[key] !== "" && reading[key] !== undefined &&
      Number.parseFloat(reading[key]) === Number.parseFloat(nominal[role]![key])),
  ));
  return matches.length === 1 ? matches[0]! : null;
}

export type ElevationLevel = `Level${0 | 1 | 2 | 3 | 4 | 5}`;

// The current Material elevation shadow geometry from abstract/_variables.scss.
const elevationShadows: Record<string, ElevationLevel> = {
  "0px 1px 2px 0px, 0px 1px 3px 1px": "Level1",
  "0px 1px 2px 0px, 0px 2px 6px 2px": "Level2",
  "0px 1px 3px 0px, 0px 4px 8px 3px": "Level3",
  "0px 2px 3px 0px, 0px 6px 10px 4px": "Level4",
  "0px 4px 4px 0px, 0px 8px 12px 6px": "Level5",
};

// A docked sheet paints a solid zero-blur, zero-spread layer offset along its
// docked edge, so the spring's overshoot does not show the page through the
// gap. It is not part of the elevation and is dropped before the geometry is
// matched. The guard moves along one axis and has no blur or spread.
const isDockedGuard = (layer: string): boolean => {
  const [x, y, blur, spread] = layer.split(" ").map(value => Number.parseFloat(value));
  return [x, y, blur, spread].every(Number.isFinite) && blur === 0 && spread === 0 && (x !== 0) !== (y !== 0);
};

const shadowPaint = /(?:rgba?\([^)]*\)|color\(srgb[^)]*\))/g;

/** Use a single RGB paint for the outer elevation layers. Alpha can differ by layer. */
export function shadowColour(value: string): string | null {
  const colours = new Set<string>();
  for (const layer of value.split(/,(?![^()]*\))/)) {
    const geometry = layer.replace(shadowPaint, "").trim().replace(/\s+/g, " ");
    if (geometry.split(" ").includes("inset") || isDockedGuard(geometry)) continue;
    const paint = layer.match(shadowPaint);
    if (paint?.length !== 1) return null;
    const { hex, opacity } = parseColour(paint[0]!);
    if (opacity > 0) colours.add(hex);
  }
  return colours.size === 1 ? colours.values().next().value! : null;
}

export function elevationRole(value: string): ElevationLevel | null {
  const layers = value.replace(shadowPaint, "")
    .split(",").map(layer => layer.trim().replace(/\s+/g, " "));
  const elevation = layers.filter(layer => !isDockedGuard(layer));
  const geometry = elevation.join(", ");
  if (!elevation.length || geometry === "none" || geometry === "0dp") return "Level0";
  if (/^Level ?[0-5]$/.test(value)) return value.replace(" ", "") as ElevationLevel;
  return Object.hasOwn(elevationShadows, geometry) ? elevationShadows[geometry]! : null;
}

export function metricProbe(row: RowBinding): MetricProbe | undefined {
  const probe = row.probe;
  if (row.aspect === "shape" && "style" in probe && probe.style.endsWith("Radius")) return { ...probe, kind: "shape" };
  if (row.aspect === "typography" && "style" in probe) return { ...probe, kind: "typography" };
  if (row.aspect === "elevation") return { part: probe.part, style: "boxShadow", kind: "elevation" };
}

const corners = ["borderTopLeftRadius", "borderTopRightRadius", "borderBottomRightRadius", "borderBottomLeftRadius"] as const;

function isFull(part: PartResult, measuredCorners: readonly CornerProperty[]): boolean {
  const half = Math.min(part.rect.width, part.rect.height) / 2;
  return half > 0 && measuredCorners.every(corner => {
    const radius = part.style[corner];
    return radius === "50%" || (radius?.endsWith("px") && Number.parseFloat(radius) >= half - 0.01);
  });
}

export function measureMetric(probe: MetricProbe, rows: readonly [CaseResult, ...CaseResult[]], raw: string, id: string): {
  role: string | null;
  resolved: MetricDetails;
  roleTypography?: TypographyDetails;
} {
  const get = (parts: CaseResult["parts"] | undefined): PartResult => {
    const part = parts?.[probe.part];
    if (!part) throw new Error(`${id}: missing role probe part ${probe.part}`);
    return part;
  };
  const variants = rows.flatMap(row => [...colourThemes.map(theme => get(row.themes?.[theme])), get(row.metrics?.compact)]);
  if (probe.kind === "shape") {
    const properties = probe.corners ?? [probe.style];
    const signature = rows.flatMap(row => properties.map(property => get(row.metrics?.shapeProfile).style[property]));
    const radii = variants.flatMap(part => properties.map(property => part.style[property]));
    const sameRadius = radii.every(radius => radius === radii[0]);
    const token = sameRadius ? shapeRoles.find(step =>
      signature.every(value => value === shapeOverrides[`--mtrl-sys-shape-corner-${step}`]),
    ) : undefined;
    let role = token ? `Corner${pascal(token)}` : variants.every(part => isFull(part, probe.corners ?? corners)) ? "CornerFull" : null;
    if (!probe.corners && (role === "CornerExtraSmall" || role === "CornerLarge" || role === "CornerExtraLarge") &&
        probe.style === "borderTopLeftRadius" && variants.every(part =>
      part.style.borderTopRightRadius === part.style.borderTopLeftRadius &&
      part.style.borderBottomLeftRadius === "0px" && part.style.borderBottomRightRadius === "0px",
    )) role = `${role}Top`;
    // An 8px CornerSmall on a 16px track is the pill the unsized track token names.
    // Rows that do not opt in keep the named token, including a sized 8dp corner.
    const probed = (probe.corners ?? [probe.style]) as readonly CornerProperty[];
    if (probe.pill && variants.every(part => isFull(part, probed))) role = "CornerFull";
    return { role, resolved: { radius: raw } };
  }
  if (probe.kind === "typography") {
    const nominal = rows[0].metrics!.typography;
    const roles: Record<string, TypographyDetails> = {
      ...nominal,
      ...emphasizedTypography,
      LabelLargeProminent: { ...nominal.LabelLarge!, weight: "700" },
      LabelMediumProminent: { ...nominal.LabelMedium!, weight: "700" },
    };
    // A caller can cite the authored role and check all four painted metrics
    // even when a different role shares the same tuple.
    const expectedRole = probe.typographyRole;
    const candidates = expectedRole
      ? Object.fromEntries(Object.entries(roles).filter(([role]) => role === expectedRole))
      : roles;
    const baseRole = identifyTypography(variants.map(part => typeMetrics(part.style)), candidates);
    const font = variants[0]!.style.fontFamily;
    const fontMatches = !probe.requireFont || variants.every(part =>
      (part.style.fontFamily ?? "").toLowerCase().includes(probe.requireFont!.toLowerCase()),
    );
    let role = fontMatches ? baseRole : null;
    // Roles such as LabelLarge and TitleSmall share all four metrics. A
    // matching CSS declaration naming one role resolves the tie only when
    // the required font matches and every selected variant still matches the
    // declared role's metrics.
    const declared = variants.map(part => (part.roleDeclarations ?? []).join(","));
    if (fontMatches && role === null && declared[0] && declared.every(value => value === declared[0]) && !declared[0].includes(",")) {
      const candidate = pascal(declared[0]);
      if (Object.hasOwn(roles, candidate)) {
        const props = ["size", "weight", "lineHeight", "tracking"] as const;
        const matches = variants.every(part => {
          const reading = typeMetrics(part.style);
          return props.every(key => reading[key] !== "" && reading[key] !== undefined &&
            Number.parseFloat(reading[key]!) === Number.parseFloat(roles[candidate]![key]!));
        });
        if (matches) role = candidate;
      }
    }
    const details = typeMetrics(variants[0]!.style);
    const resolved: TypographyDetails = probe.requireFont ? { font, ...details } : details;
    return { role, resolved, roleTypography: role === null ? undefined : roles[role] };
  }
  const found = variants.map(part => elevationRole(part.style.boxShadow ?? ""));
  const role = found.every(value => value === found[0]) ? (found[0] ?? null) : null;
  const dp = role ? [0, 1, 3, 6, 8, 12][Number(role.at(-1))] : undefined;
  return { role, resolved: { elevation: dp === undefined ? raw : `${dp}dp`, shadow: variants[0]!.style.boxShadow } };
}
