// src/components/text-field/features/rows.ts
//
// Multiline rows/maxRows for the text field: rows fixes the visible line count
// (a fixed-height layout that scrolls inside), maxRows caps auto-grow at that
// line count. Both apply only to multiline fields; rows wins over maxRows; an
// invalid value is ignored. The geometry lives in the stylesheet; this module
// validates the options, warns in development, and sets the class and custom
// property the stylesheet reads. It allocates nothing for a field that uses
// neither option, so the default field's idle heap stays where it was.
import { PREFIX } from "../../../core/config";
import { warnDev } from "../../../core/utils/warn";

export interface TextFieldRowsState {
  rows?: number;
  maxRows?: number;
}

const normalizeRows = (name: "rows" | "maxRows", value: unknown): number | undefined => {
  if (value === undefined || value === null) return undefined;
  const numeric = typeof value === "number"
    ? value
    : typeof value === "string" && value.trim() !== ""
      ? Number(value)
      : Number.NaN;
  if (!Number.isInteger(numeric) || numeric < 1) {
    warnDev("text-field", `${name} must be a positive integer; got ${JSON.stringify(value)}, ignored`);
    return undefined;
  }
  return numeric;
};

/** Validates the two options and warns for every use the API does not honour. */
export const resolveRowsState = (
  rowsRaw: unknown,
  maxRowsRaw: unknown,
  multiline: boolean,
): TextFieldRowsState => {
  const rows = normalizeRows("rows", rowsRaw);
  const maxRows = normalizeRows("maxRows", maxRowsRaw);
  if (!multiline) {
    if (rows !== undefined || maxRows !== undefined) {
      warnDev("text-field", "rows and maxRows apply only to multiline fields, ignored");
    }
    return {};
  }
  if (rows !== undefined && maxRows !== undefined) {
    warnDev("text-field", "rows is set with maxRows; rows wins and maxRows is ignored");
    return { rows };
  }
  if (rows !== undefined) return { rows };
  if (maxRows !== undefined) return { maxRows };
  return {};
};

const baseClass = (input: HTMLInputElement | HTMLTextAreaElement | undefined): string => {
  const first = input?.className?.trim().split(/\s+/)[0] ?? "";
  return first.endsWith("__input") ? first.slice(0, -"__input".length) : `${PREFIX}-text-field`;
};

/**
 * Applies rows/maxRows to a field root and its input: classes plus the two
 * custom properties the stylesheet reads. Called once at creation by the
 * factory and on each element attribute change; the element host's update
 * handlers pass the raw attribute text so invalid and removed values are seen.
 */
export const applyTextFieldRows = (
  element: HTMLElement,
  input: HTMLInputElement | HTMLTextAreaElement | undefined,
  rowsRaw: unknown,
  maxRowsRaw: unknown,
): void => {
  if (rowsRaw === undefined && maxRowsRaw === undefined) return;
  const base = baseClass(input);
  const dash = base.indexOf("-");
  const PREFIX = dash > 0 ? base.slice(0, dash) : base;
  const component = dash > 0 ? base.slice(dash + 1) : "";
  const rowsClass = `${base}--rows`;
  const maxRowsClass = `${base}--max-rows`;
  const rowsVar = `--${PREFIX}-${component}-rows`;
  const maxRowsVar = `--${PREFIX}-${component}-max-rows`;
  const state = resolveRowsState(rowsRaw, maxRowsRaw, (input?.localName || input?.tagName || "").toLowerCase() === "textarea");
  element.classList.toggle(rowsClass, state.rows !== undefined);
  element.classList.toggle(maxRowsClass, state.maxRows !== undefined);
  if (state.rows !== undefined) element.style.setProperty(rowsVar, String(state.rows));
  else element.style.removeProperty(rowsVar);
  if (state.maxRows !== undefined) element.style.setProperty(maxRowsVar, String(state.maxRows));
  else element.style.removeProperty(maxRowsVar);
};
