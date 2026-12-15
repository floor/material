import assert from "node:assert/strict";
import { parseColour } from "./conformance/matrix-colours";
import { elevationRole } from "./conformance/matrix-metrics";
import type { CaseResult } from "./conformance/measure";

const iconStates = ["rest", "hover", "focus", "pressed", "dragged"];
const labelKinds = ["assist", "filter", "input", "suggestion"];
const caseIds = [
  "assist/icon/rest", "filter/hover", "filter/rest", "filter/disabled", "filter/selected/disabled",
  "input/icon/rest", ...iconStates.map(state => `filter/icon/${state}`),
  ...labelKinds.filter(kind => kind !== "filter").map(kind => `${kind}/rest`),
  "filter/icon/rest/compat-3.16", "filter/icon/hover/compat-3.16",
  "filter/icon/disabled/compat-3.16", "filter/selected/disabled/compat-3.16",
];

let failed = false;
for (const engine of ["chromium", "webkit"]) {
  const args = [process.execPath, "run", "scripts/conformance/chips.ts", `--cases=${JSON.stringify(caseIds)}`];
  if (engine === "webkit") args.push("--webkit");
  const fixture = Bun.spawnSync(args, { stdout: "pipe", stderr: "inherit" });
  assert.equal(fixture.exitCode, 0, `${engine} Chip fixture`);
  const { rows } = JSON.parse(fixture.stdout.toString()) as { rows: CaseResult[] };
  const part = (id: string, name: string) => {
    const reading = rows.find(row => row.id === id)?.parts[name];
    assert(reading, `${engine} ${id} ${name}`);
    return reading;
  };
  const gap = (id: string) => {
    const icon = part(id, "leading icon").rect;
    return part(id, "label").rect.x - (icon.x + icon.width);
  };
  const radius = (id: string) => part(id, "chip").style.borderTopLeftRadius;
  const elevation = (id: string) => elevationRole(part(id, "chip").style.boxShadow!);
  const alpha = (id: string, property: "outlineColor" | "backgroundColor") =>
    parseColour(part(id, "chip").style[property]!).opacity;
  const colour = (id: string) => part(id, "leading icon").style.color;
  const primary = colour("assist/icon/rest");
  const onSurfaceVariant = colour("input/icon/rest");
  assert.notEqual(primary, onSurfaceVariant, `${engine} palette distinguishes the two icon roles`);

  const actual = {
    gap: gap("filter/icon/rest"),
    hoverElevation: elevation("filter/hover"),
    radius: radius("filter/rest"),
    outlineOpacity: alpha("filter/disabled", "outlineColor"),
    selectedOpacity: alpha("filter/selected/disabled", "backgroundColor"),
    iconStates: iconStates.map(state => colour(`filter/icon/${state}`)),
    labels: labelKinds.map(kind => {
      const { fontSize, fontWeight, lineHeight, letterSpacing } = part(`${kind}/rest`, "label").style;
      return [fontSize, fontWeight, lineHeight, letterSpacing];
    }),
    legacy: {
      assistGap: gap("assist/icon/rest"),
      gap: gap("filter/icon/rest/compat-3.16"),
      hoverElevation: elevation("filter/icon/hover/compat-3.16"),
      radius: radius("filter/icon/rest/compat-3.16"),
      outlineOpacity: alpha("filter/icon/disabled/compat-3.16", "outlineColor"),
      selectedOpacity: alpha("filter/selected/disabled/compat-3.16", "backgroundColor"),
      icon: colour("filter/icon/rest/compat-3.16"),
    },
  };
  const expected = {
    gap: 4, hoverElevation: "Level1", radius: "12px", outlineOpacity: 0.1, selectedOpacity: 0.1,
    iconStates: iconStates.map(() => onSurfaceVariant),
    labels: labelKinds.map(() => ["14px", "500", "20px", "0.1px"]),
    legacy: { assistGap: 8, gap: 8, hoverElevation: "Level0", radius: "8px", outlineOpacity: 0.12, selectedOpacity: 0.12, icon: primary },
  };
  console.log(`${engine} ${JSON.stringify(actual)}`);
  try {
    assert.deepEqual(actual, expected);
  } catch (error) {
    failed = true;
    console.error(`${engine} ${error}`);
  }
}
assert(!failed, "Chips Expressive defaults");
console.log("Chips Expressive defaults passed in Chromium and WebKit.");
