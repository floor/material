/**
 * `references:check` verifies the matrix's reference coordinates.
 *
 * The 2026-11-30 answer: "Token line and value, section, URL: fail now." A token
 * row must name a symbol declared at the pinned URL's line and have a value
 * supported by the token. A source citation must contain the symbol at its
 * cited line. Check simple dp literals where the cited declaration supplies one
 * for the measured property. Every row needs a public Material URL, section and calendar date.
 *
 * `COMPOSE_TOKENS_DIR` can supply the released tokens offline. Token bytes are
 * checked against reference.json. Compose source citations use pinned downloads.
 */
import { join, resolve } from "node:path";
import { readMatrix } from "./conformance/matrix-store";

import reference from "../conformance/reference.json";
import { matrixTokens } from "./conformance/matrix-reference";
import { generatedTokenSpec } from "./conformance/token-generator";

type Spec = { value: string | null; url: string; section: string; read: string };
type Compose = { value: string | null; file: string | null; symbol: string | null; line: number | null; url: string; resolved?: { radius?: string } };
type Row = { id: string; m3Token?: string; aspect: string; spec: Spec; compose: Compose; status: { spec: string; compose: string }; issue: string | null };
type Matrix = { components: { id: string; properties: Row[] }[] };

const root = resolve(import.meta.dir, "..");
const sha = reference.reference.compose.commit;
const kotlin = "compose/material3/material3/src/commonMain/kotlin/androidx/compose/material3";
const composeBlob = `https://github.com/androidx/androidx/blob/${sha}/${kotlin}/`;
const composeRaw = `https://raw.githubusercontent.com/androidx/androidx/${sha}/${kotlin}/`;
const kotlinFile = /^(?:\w+\/)*\w+\.kt$/;
const componentUrl = /^https:\/\/m3\.material\.io\/components\/([a-z0-9-]+)\/(?:specs|guidelines)$/;
// Material 3 components index from the 2026-11-19_06-20-01 library snapshot.
const componentSlugs = new Set([
  "all-buttons", "app-bars", "badges", "bottom-sheets", "button-groups", "buttons", "cards", "carousel", "checkbox", "chips",
  "components", "date-pickers", "dialogs", "divider", "extended-fab", "fab-menu", "floating-action-button", "icon-buttons",
  "lists", "loading-indicator", "menus", "navigation-bar", "navigation-drawer", "navigation-rail", "progress-indicators",
  "radio-button", "scroll-fields", "search", "segmented-buttons", "side-sheets", "sliders", "snackbar", "split-button",
  "switch", "tabs", "text-fields", "time-pickers", "toolbars", "tooltips",
]);
const otherMaterialUrls = new Set([
  "https://m3.material.io/foundations/interaction/states/applying-states",
  "https://m3.material.io/foundations/layout/grids-spacing/density",
  "https://m3.material.io/styles/motion/easing-and-duration/applying-easing-and-duration",
]);
const isoDate = /^\d{4}-\d{2}-\d{2}$/;

const prefix = /^(?:ColorSchemeKeyTokens|ShapeKeyTokens|ShapeTokens|TypographyKeyTokens|TypographyTokens|TypefaceTokens|ElevationTokens)\./;
const numericForm = /^([+-]?(?:\d+(?:\.\d+)?|\.\d+))(?:\.?(dp|px|sp|ms|s|%)|f)?$/i;
const kotlinDp = String.raw`[+-]?(?:\d+(?:\.\d+)?|\.\d+)\.dp`;
const directDp = new RegExp(`^(${kotlinDp})$`);
const roundedCornerDp = new RegExp(String.raw`^RoundedCornerShape\((${kotlinDp})\)$`);
const dockedHeightRatio = /^\s*private const val DockedExpandedTableMaxHeightScreenRatio: Float = (\d+)f \/ ([1-9]\d*)f\s*$/;
const roundedDp = new RegExp(String.raw`^(${kotlinDp})\.roundToPx\(\)$`);
const horizontalDp = new RegExp(String.raw`^PaddingValues\(\s*horizontal\s*=\s*(${kotlinDp})\s*\)$`);
const bottomDp = new RegExp(String.raw`^PaddingValues\(\s*bottom\s*=\s*(${kotlinDp})\s*\)$`);
const avatarStartDp = new RegExp(String.raw`^if \(hasAvatar \|\| !hasLeadingIcon\) (${kotlinDp}) else ${kotlinDp}$`);
const dialogDefaultDp = new RegExp(String.raw`^if \(shouldUsePrecisionPointerComponentSizing\.value\) ${kotlinDp} else (${kotlinDp})$`);
const interactiveSizeDp = new RegExp(String.raw`^\s*staticCompositionLocalOf\s*\{\s*(${kotlinDp})\s*\}\s*$`);
const sliderCornerFormula = "if (trackCornerSize == Dp.Unspecified) { if (orientation == Vertical) { size.width / 2 } else { size.height / 2 } } else { trackCornerSize.toPx() }";
const dialogDpSymbols = new Set([
  "DialogMinWidth", "DialogMaxWidth", "dialogPaddingValue", "textPaddingValue", "TitlePadding", "ButtonsMainAxisSpacing",
]);
const listDpSymbols = new Set([
  "ListItemVerticalPadding", "ListItemStartPadding", "ListItemEndPadding", "TrailingContentStartPadding",
]);
const menuDpSymbols = new Set([
  "MenuListItemContainerHeight", "DropdownMenuItemHorizontalPadding", "DropdownMenuItemDefaultMinWidth", "DropdownMenuItemDefaultMaxWidth",
]);
const tooltipDpSymbols = new Set([
  "TooltipMinHeight", "PlainTooltipHorizontalPadding", "PlainTooltipVerticalPadding", "RichTooltipHorizontalPadding",
]);
const timePickerDialogDpSymbols = new Set(["contentPadding", "portTitleTopPadding", "portActionsBottomPadding"]);
const searchDpSymbols = new Set(["SearchBarMinWidth", "SearchBarMaxWidth", "DockedExpandedTableMinHeight"]);
const textFieldDpSymbols = new Map([
  ["TextFieldDefaults.kt", new Set(["MinHeight"])],
  ["TextField.kt", new Set(["TextFieldWithLabelVerticalPadding"])],
  ["TextFieldImpl.kt", new Set(["TextFieldPadding", "SupportingTopPadding"])],
  ["OutlinedTextField.kt", new Set(["OutlinedTextFieldInnerPadding"])],
]);

function normalise(value: string): string {
  const compact = value.replace(prefix, "").replace(/\s+/g, "");
  const numeric = numericForm.exec(compact);
  if (numeric) return `${Number(numeric[1])}${numeric[2] ?? ""}`.toLowerCase();
  return compact
    .replace(/\.dp\b/gi, "")
    .replace(/f$/, "")
    .replace(/(\d)\.0(?=\D|$)/g, "$1")
    .toLowerCase();
}

/** Recognise a direct dp declaration or getter and the cited padding forms. */
export function pinnedSourceDp(line: string, symbol: string, rowId: string, nextLine = ""): string | undefined {
  const declaration = /^\s*(?:@\w+\s+)*(?:(?:public|private|internal|protected|const|inline)\s+)*val\s+(\w+)\s*(?::\s*[^=]+)?(?:\s*=\s*(.+?))?(?:\s+\/\/.*)?\s*$/.exec(line);
  if (!declaration || declaration[1] !== symbol) return undefined;
  const expression = declaration[2] ?? /^\s+get\(\)\s*=\s*(.*?)\s*$/.exec(nextLine)?.[1];
  if (expression === undefined) return undefined;
  const raw = directDp.exec(expression)?.[1] ?? horizontalDp.exec(expression)?.[1] ??
    (rowId.startsWith("dialog/") ? bottomDp.exec(expression)?.[1] : undefined) ??
    (rowId === "chips/leading-padding-avatar/input" && symbol === "start" ? avatarStartDp.exec(expression)?.[1] : undefined) ??
    (/^dialog\/(?:container-padding|body-actions-spacing)\/basic$/.test(rowId) ? dialogDefaultDp.exec(expression)?.[1] : undefined) ??
    (rowId.startsWith("timepicker/dialog-") ? roundedDp.exec(expression)?.[1] : undefined);
  return raw === undefined ? undefined : normalise(raw);
}

function fixedShapeRadius(value: string): string | undefined {
  if (value === "square (RectangleShape)") return "0dp";
  const length = /^(?:topStart\s+)?(\d+(?:\.\d+)?\s*dp)(?:$|\s)/.exec(value)?.[1];
  return length === undefined ? undefined : normalise(length);
}

/** The value forms a token declaration can carry for the stored reference. */
function candidates(raw: string, resolved: string, token: string, typeScale: boolean): Set<string> {
  const forms = [normalise(raw), normalise(resolved)];
  // Compose declares percentage points as unitless floats in named Percent tokens.
  if (token.endsWith("Percent") && /^\d+(?:\.\d+)?$/.test(forms[1]!)) forms.push(`${forms[1]}%`);
  if (!forms.some(value => numericForm.test(value))) forms.push(normalise(token));
  // Type-scale rows carry a named typography role and its resolved metrics.
  const role = typeScale ? /^(\w+?)(?:Tracking|LineHeight|Size|Weight)$/.exec(token)?.[1] : undefined;
  const shape = /^ShapeTokens\.CornerValue(\w+)$/.exec(raw)?.[1];
  return new Set([
    ...forms,
    ...(role ? [normalise(role)] : []),
    ...(shape ? [normalise(`Corner${shape}`)] : []),
  ]);
}

function isCalendarDate(value: string): boolean {
  if (!isoDate.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

async function fetchSource(path: string): Promise<string[]> {
  const response = await fetch(`${composeRaw}${path}`, { signal: AbortSignal.timeout(20_000) });
  if (!response.ok) throw new Error(`Pinned Compose source ${path} returned HTTP ${response.status}`);
  return (await response.text()).split(/\r?\n/);
}

export type ReferenceProblem = { row: string; problem: string };
export type ReferenceCoverage = { token: number; tokenValues: number; shapeRadii: number; source: number; sourceValues: number };

type SpecCitation = Matrix["components"][number]["properties"][number]["spec"];

export function specCitationProblems(id: string, spec: SpecCitation, pages: Record<string, string[]>, m3Token?: string): ReferenceProblem[] {
  const problems: ReferenceProblem[] = [];
  const slug = componentUrl.exec(spec.url)?.[1];
  if (slug && !componentSlugs.has(slug)) {
    problems.push({ row: id, problem: `spec.url names an unknown Material component: ${slug}` });
  } else if (!slug && !otherMaterialUrls.has(spec.url)) {
    problems.push({ row: id, problem: `spec.url is not a canonical m3.material.io URL: ${spec.url}` });
  }
  if (!spec.section.trim()) problems.push({ row: id, problem: "spec.section is empty" });
  if (m3Token) {
    const component = id.split("/")[0]!;
    const expected = generatedTokenSpec(component, m3Token);
    if (!expected || expected.value !== spec.value || expected.url !== spec.url ||
        expected.section !== spec.section || expected.read !== spec.read) {
      problems.push({ row: id, problem: `spec citation does not match the pinned M3 token ${m3Token}` });
    }
  } else {
    // An unbound row may cite the pinned token its section names, even when the page index does not list it.
    const token = /^Tokens & specs · (md\.\S+)$/.exec(spec.section.trim())?.[1];
    const generated = token ? generatedTokenSpec(id.split("/")[0]!, token) : undefined;
    const citesGenerated = generated !== undefined && generated.value === spec.value && generated.url === spec.url &&
      generated.section === spec.section && generated.read === spec.read;
    const accepted = pages[spec.url];
    if (citesGenerated) {
      // The pinned spine carries this token; its citation is validated like an m3Token row.
    } else if (!accepted) problems.push({ row: id, problem: `spec.url has no canonical section index: ${spec.url}` });
    else if (!accepted.includes(spec.section.trim())) {
      problems.push({ row: id, problem: `spec.section is not on the canonical page: ${JSON.stringify(spec.section)}` });
    }
  }
  if (!isCalendarDate(spec.read)) problems.push({ row: id, problem: `spec.read is not a real YYYY-MM-DD date: ${spec.read}` });
  return problems;
}

/** Plant an invalid canonical section on a copy of one row from each live component. */
export async function runReferencePlants(components?: readonly string[]): Promise<void> {
  const { pages } = await Bun.file(join(root, "conformance", "spec-sections.json")).json() as {
    pages: Record<string, string[]>;
  };
  const matrix = await readMatrix<Matrix["components"][number]["properties"][number]>(root);
  const selected = matrix.components.filter(component => !components || components.includes(component.id));
  for (const component of selected) {
    const row = component.properties[0]!;
    if (specCitationProblems(row.id, row.spec, pages, row.m3Token).length) throw new Error(`${row.id}: clean reference plant failed`);
    const changed = { ...row.spec, section: `${row.spec.section} (invalid plant)` };
    const problems = specCitationProblems(row.id, changed, pages, row.m3Token);
    if (!problems.some(problem => problem.problem.includes(row.m3Token ? "does not match the pinned M3 token" : "not on the canonical page"))) {
      throw new Error(`${row.id}: bad section plant escaped the reference verifier`);
    }
  }
  console.log(`Reference plants: ${selected.length} invalid sections refused, ${selected.length} clean restores`);
}

/** Check the released token references and the cited lines in Compose source. */
export async function checkMatrixReferences(components?: readonly string[]): Promise<{ problems: ReferenceProblem[]; coverage: ReferenceCoverage; rows: Matrix["components"][number]["properties"] }> {
  const matrix = await readMatrix<Matrix["components"][number]["properties"][number]>(root);
  const rows = matrix.components.filter(component => !components || components.includes(component.id)).flatMap(component => component.properties);
  const tokenFiles = new Set(Object.keys(reference.tokenHashes));
  const files = [...new Set(rows.flatMap(row =>
    row.compose.file && tokenFiles.has(row.compose.file) ? [row.compose.file] : [],
  ))];
  const tokens = await matrixTokens(root, new Set(files.map(file => file.replace(/\.kt$/, ""))));
  const lookup = new Map(tokens.map(token => [`${token.file.replace(/\.kt$/, "")}.${token.token}`, token]));
  const problems: ReferenceProblem[] = [];
  const coverage: ReferenceCoverage = { token: 0, tokenValues: 0, shapeRadii: 0, source: 0, sourceValues: 0 };
  const sourceCache = new Map<string, Promise<string[]>>();
  const sections = await Bun.file(join(root, "conformance", "spec-sections.json")).json() as {
    pages: Record<string, string[]>;
  };

  for (const row of rows) {
    problems.push(...specCitationProblems(row.id, row.spec, sections.pages, row.m3Token));
    const { file, symbol, line, value, url } = row.compose;
    if (!file) {
      // A cleared citation must clear its value too: a kept value with no source is unsourced.
      if (value !== null) problems.push({ row: row.id, problem: "compose.value is kept but no source file is cited" });
      continue;
    }
    if (!symbol || line === null || !Number.isSafeInteger(line) || line < 1) {
      problems.push({ row: row.id, problem: `${file} needs a Compose symbol and a positive line number` });
      continue;
    }
    const [urlPath = "", anchor = "", ...otherFragments] = (typeof url === "string" ? url : "").split("#");
    if (!tokenFiles.has(file)) {
      // The pinned URL supplies the subdirectory for citations that store a basename.
      const path = urlPath.startsWith(composeBlob) ? urlPath.slice(composeBlob.length) : "";
      if (!kotlinFile.test(path) || (path !== file && !path.endsWith(`/${file}`))) {
        problems.push({ row: row.id, problem: `compose.url does not identify pinned source file ${file}: ${url}` });
        continue;
      }
      const sourceRange = /^L(\d+)(?:-L(\d+))?$/.exec(anchor);
      const start = sourceRange ? Number(sourceRange[1]) : Number.NaN;
      const end = sourceRange?.[2] === undefined ? start : Number(sourceRange[2]);
      if (otherFragments.length !== 0 || sourceRange === null || !(start <= line && line <= end)) {
        problems.push({ row: row.id, problem: `compose.url anchor must cover #L${line}: ${url}` });
        continue;
      }
      let source = sourceCache.get(path);
      if (!source) {
        source = fetchSource(path);
        sourceCache.set(path, source);
      }
      try {
        const lines = await source;
        const cited = lines[line - 1];
        if (cited === undefined) problems.push({ row: row.id, problem: `${file} has no cited line ${line} for ${symbol}` });
        else if (!cited.includes(symbol)) problems.push({ row: row.id, problem: `${file}:${line} does not contain ${symbol}` });
        else {
          coverage.source += 1;
          if (file === "SearchBar.kt" && symbol === "DockedExpandedTableMaxHeightScreenRatio" &&
              row.id === "search/docked-max-height/contained") {
            const ratio = dockedHeightRatio.exec(cited);
            if (ratio === null) {
              problems.push({ row: row.id, problem: `${file}:${line} has no verified docked height ratio` });
            } else {
              const expected = `${600 * Number(ratio[1]) / Number(ratio[2])}dp`;
              if (value !== null && normalise(value) === expected) coverage.sourceValues += 1;
              else problems.push({ row: row.id, problem: `${file}:${line} gives ${symbol} as ${expected} at a 600px viewport, not ${value}` });
            }
            continue;
          }
          if (file === "Slider.kt" && symbol === "cornerSize" && row.id === "slider/track-outer-radius/xs") {
            const formula = lines.slice(line, line + 9).join(" ").trim().replace(/\s+/g, " ");
            const height = directDp.exec(lookup.get("SliderTokens.InactiveTrackHeight")?.raw ?? "")?.[1];
            if (formula !== sliderCornerFormula || height === undefined) {
              problems.push({ row: row.id, problem: `${file}:${line} has no verified half-height radius from SliderTokens.InactiveTrackHeight` });
            } else {
              const expected = `${Number.parseFloat(height) / 2}dp`;
              if (value !== null && normalise(value) === expected) coverage.sourceValues += 1;
              else problems.push({ row: row.id, problem: `${file}:${line} gives ${symbol} as ${expected}, not ${value}` });
            }
            continue;
          }
          if (file === "InteractiveComponentSize.kt" && symbol === "LocalMinimumInteractiveComponentSize" &&
              /^(?:icon-button|checkbox)\/hit-target-/.test(row.id)) {
            const raw = interactiveSizeDp.exec(lines.slice(line, line + 3).join("\n"))?.[1];
            if (raw === undefined) {
              problems.push({ row: row.id, problem: `${file}:${line} has no literal minimum for ${symbol}` });
            } else {
              const expected = `${normalise(raw)} minimum`;
              if (value === expected) coverage.sourceValues += 1;
              else problems.push({ row: row.id, problem: `${file}:${line} gives ${symbol} as ${expected}, not ${value}` });
            }
            continue;
          }
          // Other source citations can derive their values from a constant,
          // such as sheet clearance calculated from the maximum sheet width.
          const chipSpacing = file === "Chip.kt" && row.aspect === "spacing";
          const textFieldGeometry = row.id.startsWith("text-field/") && textFieldDpSymbols.get(file)?.has(symbol);
          const dialogGeometry = file === "AlertDialog.kt" && row.id.startsWith("dialog/") && dialogDpSymbols.has(symbol);
          const listSpacing = file === "ListItem.kt" && row.aspect === "spacing" && row.id.startsWith("list/") && listDpSymbols.has(symbol);
          const menuGeometry = file === "Menu.kt" && row.id.startsWith("menu/") && menuDpSymbols.has(symbol);
          const tooltipGeometry = file === "Tooltip.kt" && row.id.startsWith("tooltip/") && tooltipDpSymbols.has(symbol);
          const selectHeight = file === "TextFieldDefaults.kt" && /^select\/field-height\/(filled|outlined)$/.test(row.id) && symbol === "MinHeight";
          const timePickerDialogPadding = file === "TimePickerDialog.kt" && row.id.startsWith("timepicker/dialog-") &&
            row.aspect === "spacing" && timePickerDialogDpSymbols.has(symbol);
          const searchGeometry = file === "SearchBar.kt" && row.id.startsWith("search/") &&
            row.aspect === "size" && searchDpSymbols.has(symbol);
          const actual = value !== null && (chipSpacing || textFieldGeometry || dialogGeometry || listSpacing ||
            menuGeometry || tooltipGeometry || selectHeight || timePickerDialogPadding || searchGeometry)
            ? normalise(value) : null;
          const numeric = actual === null ? null : numericForm.exec(actual);
          const expected = numeric?.[2] === "dp" ? pinnedSourceDp(cited, symbol, row.id, lines[line]) : undefined;
          if (expected !== undefined) {
            if (expected === actual) coverage.sourceValues += 1;
            else problems.push({ row: row.id, problem: `${file}:${line} gives ${symbol} as ${expected}, not ${value}` });
          }
        }
      } catch (error) {
        problems.push({ row: row.id, problem: `could not verify ${file}:${line}: ${error instanceof Error ? error.message : String(error)}` });
      }
      continue;
    }
    const canonicalPath = urlPath === `${composeBlob}tokens/${file}`;
    const range = /^L(\d+)(?:-L(\d+))?$/.exec(anchor);
    const validAnchor = otherFragments.length === 0 && range !== null && range[1] === String(line) &&
      (range[2] === undefined || Number(range[2]) >= line);
    if (!canonicalPath) problems.push({ row: row.id, problem: `compose.url is not the canonical pinned token URL: ${url}` });
    if (!validAnchor) problems.push({ row: row.id, problem: `compose.url anchor must start at #L${line}: ${url}` });
    const token = lookup.get(`${file.replace(/\.kt$/, "")}.${symbol}`);
    if (!token) {
      problems.push({ row: row.id, problem: `${file} has no token ${symbol}` });
      continue;
    }
    if (token.source !== `${file.replace(/\.kt$/, "")}:${line}`) {
      problems.push({ row: row.id, problem: `${file}:${line} does not declare ${symbol} (declared at ${token.source})` });
      continue;
    }
    if (canonicalPath && validAnchor) coverage.token += 1;
    if (value === null) continue;
    const forms = candidates(token.raw, token.resolved, token.token, file === "TypeScaleTokens.kt" && row.aspect === "typography");
    const literalRadius = row.aspect === "shape" ? roundedCornerDp.exec(token.raw)?.[1] : undefined;
    if (literalRadius !== undefined) forms.add(normalise(literalRadius));
    if (!forms.has(normalise(value))) {
      problems.push({ row: row.id, problem: `${file}:${symbol} is ${token.raw} (${token.resolved}), not ${value}` });
    } else coverage.tokenValues += 1;
    const radius = row.compose.resolved?.radius;
    if (row.aspect !== "shape" || radius === undefined) continue;
    const expectedRadius = fixedShapeRadius(token.resolved);
    if (expectedRadius === undefined) continue;
    if (fixedShapeRadius(radius) === expectedRadius) coverage.shapeRadii += 1;
    else problems.push({ row: row.id, problem: `${file}:${symbol} resolves to radius ${expectedRadius}, not ${radius}` });
  }
  return { problems, coverage, rows };
}

export async function runReferenceChecks(components?: readonly string[]): Promise<number> {
  const { problems, coverage, rows } = await checkMatrixReferences(components);
  const unclean = new Set(problems.map(problem => problem.row));
  const drifting = rows.filter(row => row.status.spec === "drift" || row.status.compose === "drift");
  const unlinked = drifting.filter(row => row.issue === null);
  for (const { row, problem } of problems.slice(0, 40)) console.error(`references: ${row}: ${problem}`);
  if (problems.length > 40) console.error(`references: ${problems.length - 40} more problems`);
  console.log(`references: token citations ${coverage.token} (URL and line checked, ${coverage.tokenValues} values and ${coverage.shapeRadii} fixed radii checked), source citations ${coverage.source} (anchor and symbol checked at the cited line, ${coverage.sourceValues} dp literals checked)`);
  console.log(`references: ${rows.length} rows checked, ${rows.length - unclean.size} clean`);
  console.log(`references: ${drifting.length} drifting rows, ${unlinked.length} without an issue link`);
  return problems.length ? 1 : 0;
}

if (import.meta.main) process.exitCode = await runReferenceChecks();
