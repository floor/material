import { basename, resolve } from "node:path";
import { bindings, matrixRowId } from "./conformance/matrix-bindings";
import { readMatrix } from "./conformance/matrix-store";

export type VariantRow = {
  id: string;
  variant?: string;
  compose: { file: string | null; symbol: string | null };
  spec: { section: string; url: string };
};

const size = ["xsmall", "small", "medium", "large", "xlarge"];
const direction = ["horizontal", "vertical"];
const presentation = ["standard", "modal"];
const treatment = ["filled", "outlined", "elevated", "tonal", "text"];
const axes: Readonly<Record<string, readonly (readonly string[])[]>> = {
  "app-bar": [size],
  "top-app-bar": [size],
  badge: [size],
  "bottom-sheet": [presentation, ["expanded", "partial"]],
  button: [size, treatment],
  "button-group": [size, ["connected", "standard"]],
  card: [treatment],
  carousel: [["hero", "centered-hero", "multi-browse", "uncontained"]],
  chips: [["assist", "filter", "input", "suggestion"]],
  datepicker: [["modal", "docked"]],
  dialog: [["basic", "full-screen"]],
  divider: [direction],
  "extended-fab": [size],
  fab: [["baseline", ...size]],
  "icon-button": [size, treatment],
  list: [["baseline", "segmented"], ["one-line", "two-line", "three-line"]],
  menu: [["baseline", "standard", "segmented", "vibrant"]],
  "navigation-bar": [direction],
  "navigation-drawer": [presentation],
  "navigation-rail": [["collapsed", "expanded"], ["baseline", ...direction]],
  progress: [["circular", "linear"]],
  search: [["contained", "divided"], ["docked", "fullscreen"]],
  select: [treatment],
  "side-sheet": [presentation],
  slider: [size, direction],
  "split-button": [size, treatment],
  tabs: [["primary", "secondary"]],
  "text-field": [treatment],
  timepicker: [["dial", "input", "scroll"], direction],
  toolbar: [["docked", "floating"], ["standard", "vibrant"], direction],
  tooltip: [["plain", "rich"]],
};

const sizeAlias = { xs: "xsmall", s: "small", m: "medium", l: "large", xl: "xlarge" } as const;

function words(text: string): string {
  return text.replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/([A-Z])([A-Z][a-z])/g, "$1 $2")
    .toLowerCase()
    .replace(/\bx[- ](small|large)\b/g, "x$1")
    .replace(/\b(centred|centre)\b/g, "centered")
    .replace(/\bfull[- ]screen\b/g, "fullscreen")
    .replace(/\b(one|two|three|multi|centered)[- ](line|browse|hero)\b/g, "$1_$2")
    .replace(/[^a-z0-9_]+/g, " ");
}

function qualifiers(text: string, axis: readonly string[]): string[] {
  const tokens = words(text).split(" ");
  return axis.filter(value => tokens.includes(words(value)));
}

const fixtureCases = new Map(bindings.flatMap(binding => binding.rows.map(
  row => [matrixRowId(binding.id, row.key), row.case] as const,
)));

function rowVariant(row: VariantRow, component: string, fixtureCase = fixtureCases.get(row.id)): string {
  const variant = row.variant ?? "";
  if (component === "navigation-rail" && /\bexpanded\b/.test(variant) && fixtureCase?.startsWith("expanded/") &&
      !qualifiers(variant, direction).length) return variant + " horizontal";
  if (component === "fab" && variant === "default") return "baseline";
  const fixtureSize = fixtureCase?.split("/")[1];
  if (axes[component]?.includes(size) && !qualifiers(variant, size).length &&
      fixtureSize && Object.hasOwn(sizeAlias, fixtureSize)) {
    return variant + " " + sizeAlias[fixtureSize as keyof typeof sizeAlias];
  }
  return variant;
}

function referenceQualifiers(text: string, axis: readonly string[], component: string): string[] {
  // `label-text`, `input-text`, `supporting-text`, and `text-field(s)` are
  // property or component names, not a `text` button treatment.
  const withoutProperty = text
    .replace(/\b(?:label|input|supporting)[- ]text\b/g, "label")
    .replace(/\btext[- ]fields?\b/g, "field");
  // The navigation specs also call their horizontal bar short and their vertical bar tall.
  const withAliases = (component === "navigation-bar" || component === "navigation-rail") && axis.includes("horizontal")
    ? words(withoutProperty).replace(/\bshort\b/g, "horizontal").replace(/\btall\b/g, "vertical")
    : withoutProperty;
  return qualifiers(withAliases, axis);
}

type Coordinate = "compose" | "spec";
type Mismatch = { row: string; coordinate: Coordinate; reference: string; expected: string; cited: string };
type Exception = Pick<Mismatch, "row" | "coordinate" | "reference" | "expected" | "cited"> & { reason: string };

export const variantExceptions: readonly Exception[] = [
  {
    row: "button/outline-width/outlined", coordinate: "compose", reference: "ButtonSmallTokens.kt#OutlinedOutlineWidth",
    expected: "medium", cited: "small",
    reason: "Button.kt:1464–1466 uses the Small width in the shared OutlinedButton border across sizes.",
  },
  {
    row: "navigation-rail/icon-size/expanded", coordinate: "compose", reference: "NavigationRailBaselineItemTokens.kt#IconSize",
    expected: "horizontal", cited: "baseline",
    reason: "WideNavigationRail.kt:1424–1425 uses the common rail icon size when laying out the horizontal item.",
  },
];

export function variantMismatches(row: VariantRow, fixtureCase?: string): Mismatch[] {
  const component = row.id.split("/")[0]!;
  const variant = rowVariant(row, component, fixtureCase);
  const file = row.compose.file;
  const fixture = (fixtureCase ?? fixtureCases.get(row.id) ?? "").split("/").slice(0, 2).join(" ");
  const token = file?.endsWith("Tokens.kt") ? basename(file, ".kt") : "";
  const sections = row.spec.section.split("·").map(section => section.trim());
  const mismatches: Mismatch[] = [];
  for (const axis of axes[component] ?? []) {
    const explicit = qualifiers(variant, axis);
    const expected = explicit.length ? explicit : qualifiers(fixture, axis);
    if (expected.length !== 1) continue;
    // The grouped menu's layout and its palette are independent dimensions.
    const relevantSections = component === "menu" && expected[0] === "segmented"
      ? sections.filter(section => !/^(?:Standard|Vibrant) colou?rs$/i.test(section))
      : sections;
    const specParent = referenceQualifiers(relevantSections.slice(0, -1).join(" "), axis, component);
    const citations: [Coordinate, string, string[]][] = [
      ["compose", `${file}#${row.compose.symbol}`, referenceQualifiers(token, axis, component)],
      ["spec", `${row.spec.url} · ${row.spec.section}`, specParent.length ? specParent :
        referenceQualifiers(relevantSections.at(-1) ?? "", axis, component)],
    ];
    for (const [coordinate, reference, cited] of citations) {
      // Generic references and sections spanning both variants can serve either.
      if (cited.length && !cited.includes(expected[0]!)) {
        mismatches.push({ row: row.id, coordinate, reference, expected: expected[0]!, cited: cited.join(", ") });
      }
    }
  }
  return mismatches;
}

export function checkMatrixVariants(rows: readonly VariantRow[], exceptions = variantExceptions) {
  const problems: Mismatch[] = [];
  const allowed: Exception[] = [];
  for (const row of rows) {
    for (const mismatch of variantMismatches(row)) {
      const exception = exceptions.find(entry => entry.row === mismatch.row && entry.coordinate === mismatch.coordinate &&
        entry.reference === mismatch.reference && entry.expected === mismatch.expected && entry.cited === mismatch.cited &&
        entry.reason.trim());
      if (exception) allowed.push(exception);
      else problems.push(mismatch);
    }
  }
  return { problems, allowed };
}

if (import.meta.main) {
  const matrix = await readMatrix<VariantRow>(resolve(import.meta.dir, ".."));
  const rows = matrix.components.flatMap(component => component.properties);
  const { problems, allowed } = checkMatrixVariants(rows);
  for (const item of allowed) console.log(`allowed: ${item.row} · ${item.reason}`);
  for (const item of problems) {
    console.error(`${item.row}: ${item.coordinate} reference ${item.reference} cites ${item.cited}; expected ${item.expected}`);
  }
  console.log(`Matrix variants: ${rows.length} rows, ${allowed.length} exceptions used, ${problems.length} mismatches.`);
  if (problems.length) process.exitCode = 1;
}
