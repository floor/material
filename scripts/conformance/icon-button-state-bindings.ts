import { generate } from "./m3-bindings";
import type { Probe, RowSpec } from "./matrix-types";

const variants = new Set(["filled", "tonal", "outlined", "standard"]);
const states = { focused: "focus-visible", hovered: "hover", pressed: "pressed" } as const;

function stateCase(suffix: string, set: string | null): string {
  const variant = set?.split(".").at(-1);
  if (!variant || !variants.has(variant)) return "";
  const interaction = /^(?:(selected|unselected)\.)?(focused|hovered|pressed)\.icon\.color$/.exec(suffix);
  if (interaction) {
    const [, selection = "default", state] = interaction;
    return `${variant}/m/${selection}/${states[state as keyof typeof states]}`;
  }
  if (/^disabled\.(icon|container)\.(color|opacity)$/.test(suffix) || suffix === "disabled.outline.color") {
    return `${variant}/m/disabled`;
  }
  if (suffix === "unselected.disabled.outline.color") return "outlined/m/unselected/disabled";
  if (/^selected\.disabled\.container\.(color|opacity)$/.test(suffix)) return "outlined/m/selected/disabled";
  return "";
}

const generated = generate("icon-button", {
  id: "icon-button",
  fixture: "icon-button",
  caseFor: stateCase,
  parts: { root: "root", label: "icon", icon: "icon", paint: "state layer" },
  sectionFor: () => "Tokens & specs",
}, { includeState: true });

export const iconButtonStateRows = generated.rows.filter(row => row.case && row.token).map(row => {
  const [variant, , selection, state] = row.case.split("/");
  const suffix = row.key.split("/").at(-1)!;
  const property = suffix.split(".").slice(-2).join("-").replace("color", "colour");
  const key = `${property}/${variant}/${state ? `${selection}/${state}` : "default/disabled"}`;
  let probe: Probe = row.probe;
  if (property === "outline-colour") probe = { part: "root", style: "borderTopColor" };
  if ("read" in probe && probe.read === "opacity" && probe.part === "icon") {
    probe = { ...probe, paint: "color" };
  }
  return {
    row: [key, row.property, row.aspect, row.case, probe, row.token, variant] satisfies RowSpec,
    spec: row.spec,
  };
});
