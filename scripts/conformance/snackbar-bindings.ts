import type { Aspect, Probe, RowSpec } from "./matrix-types";

// Snackbar typography font-family tokens bound against M3's snackbar token
// table (read 2026-12-06; cited in conformance/spec-values.json). The
// composite *.type tokens resolve to null in M3 and remain unbound for the
// auditor's resolver rule.

type SnackbarRow = [
  key: string, property: string, aspect: Aspect, fixture: string,
  probe: Probe, token?: string, variant?: string, m3Token?: string,
];

const css = (part: string, style: string): Probe => ({ part, style });

const ROWS: SnackbarRow[] = [
  ["m3/snackbar/supporting-text/font", "Supporting text font", "typography", "light/single/action-close", css("message", "fontFamily"), undefined, undefined, "md.comp.snackbar.supporting-text.font"],
  ["m3/snackbar/action/label-text/font", "Action label text font", "typography", "light/single/action-close", css("action", "fontFamily"), undefined, undefined, "md.comp.snackbar.action.label-text.font"],
];

export const snackbarBindings: RowSpec[] = ROWS.map(
  ([key, property, aspect, fixture, probe, token, variant, m3Token]): RowSpec => [
    key, property, aspect, fixture, probe, token, variant, m3Token,
  ],
);
