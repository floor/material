import type { SassWitness } from "./probe-bindings";
import type { WitnessBuild } from "./probe-component-proof-bindings";
import type { ProbeSnapshot, ProbeStylesheet } from "./probe-snapshot-bindings";

type TraceRow = Pick<SassWitness, "role" | "channel"> & { part?: string; guards?: readonly unknown[] };
type TraceSelectors = Readonly<Record<string, Readonly<Record<string, readonly TraceRow[]>>>>;

export type SassSidecar = {
  schema: 1;
  sourceHash: string;
  sheets: Readonly<Record<string, TraceSelectors>>;
  sheetDigests: Readonly<Record<string, { normal: string; traced: string }>>;
};

export function sassWitnesses(snapshot: ProbeSnapshot, sidecar: SassSidecar) {
  if (sidecar.schema !== 1 || !snapshot.theme.source || snapshot.theme.source !== sidecar.sourceHash) {
    throw new Error("Sass witness source does not match the probe snapshot");
  }
  const css: ProbeStylesheet[] = [];
  const witnesses: SassWitness[] = [];
  const unmatchedSheets: string[] = [];
  const measured = new Map(snapshot.theme.css.map(sheet => [sheet.file, sheet.sha256]));

  for (const [sheet, selectors] of Object.entries(sidecar.sheets)) {
    const file = `elements/css/${sheet}.css`;
    const sha256 = sidecar.sheetDigests[sheet]?.normal;
    if (!sha256 || measured.get(file) !== sha256) {
      unmatchedSheets.push(file);
      continue;
    }
    css.push({ file, sha256 });
    for (const [selector, properties] of Object.entries(selectors)) {
      for (const [property, rows] of Object.entries(properties)) {
        for (const { role, channel, part, guards } of rows) {
          if (part && !guards?.length) witnesses.push({ selector, property, role, channel, part });
        }
      }
    }
  }

  return { witnesses: { css, sidecar: witnesses } satisfies WitnessBuild, unmatchedSheets };
}
