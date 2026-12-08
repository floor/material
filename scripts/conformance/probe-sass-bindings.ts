import type { SassPartWitness, SassWitness } from "./probe-bindings";
import type { WitnessBuild } from "./probe-component-proof-bindings";
import type { ProbeSnapshot, ProbeStylesheet } from "./probe-snapshot-bindings";

type TraceRow = Pick<SassWitness, "role" | "channel"> & { part?: string; guards?: readonly unknown[]; fallbackFor?: string };
type TraceSelectors = Readonly<Record<string, Readonly<Record<string, readonly TraceRow[]>>>>;

export type SassSidecar = {
  schema: 1;
  sourceHash: string;
  deliveries: Readonly<Record<string, {
    sha256: string;
    sheets: Readonly<Record<string, TraceSelectors>>;
    parts?: Readonly<Record<string, Readonly<Record<string, string>>>>;
  }>>;
};

export function sassWitnesses(snapshot: ProbeSnapshot, sidecar: SassSidecar, servedSheets: readonly string[]): WitnessBuild {
  if (sidecar.schema !== 1 || !snapshot.theme.source || snapshot.theme.source !== sidecar.sourceHash) {
    throw new Error("Sass witness source does not match the probe snapshot");
  }
  const css: ProbeStylesheet[] = [];
  const witnesses: SassWitness[] = [];
  const parts: SassPartWitness[] = [];
  let hasPartIndex = false;
  const measured = new Map(snapshot.theme.css.map(sheet => [sheet.file, sheet.sha256]));

  for (const file of servedSheets) {
    const delivery = sidecar.deliveries[file];
    if (!delivery || measured.get(file) !== delivery.sha256) {
      throw new Error(`Sass witness delivery does not match the probe snapshot: ${file}`);
    }
    css.push({ file, sha256: delivery.sha256 });
    if (delivery.parts) {
      hasPartIndex = true;
      for (const selectors of Object.values(delivery.parts)) {
        for (const [selector, part] of Object.entries(selectors)) parts.push({ selector, part });
      }
    }
    for (const selectors of Object.values(delivery.sheets)) {
      for (const [selector, properties] of Object.entries(selectors)) {
        for (const [property, rows] of Object.entries(properties)) {
          for (const { role, channel, part, guards, fallbackFor } of rows) {
            if (part && !guards?.length) witnesses.push({ selector, property, role, channel, part, ...(fallbackFor && { fallbackFor }) });
          }
        }
      }
    }
  }

  return { css, sidecar: witnesses, ...(hasPartIndex && { parts }) };
}
