// src/components/text-field/features/rows.ts
//
// Multiline rows/maxRows for the text field: rows fixes the visible line count
// (a fixed-height layout that scrolls inside), maxRows caps auto-grow at that
// line count. Both apply only to multiline fields; rows wins over maxRows; an
// invalid value is ignored. The geometry lives in the stylesheet; this feature
// validates the options, warns in development, and sets the class and custom
// property the stylesheet reads.
import { warnDev } from "../../../core/utils/warn";

export interface RowsConfig {
  rows?: unknown;
  maxRows?: unknown;
  multiline?: boolean;
  type?: string;
  prefix?: string;
  componentName?: string;
}

interface RowsComponent {
  element: HTMLElement;
  input?: HTMLInputElement | HTMLTextAreaElement;
}

export interface TextFieldRowsState {
  rows?: number;
  maxRows?: number;
}

export interface TextFieldRowsController {
  update: (rows: unknown, maxRows: unknown) => void;
}

/** One controller per field root; the element host updates attributes through it. */
const controllers = new WeakMap<HTMLElement, TextFieldRowsController>();

/** Live update for a field root, called by the element host's attribute updates. */
export const updateTextFieldRows = (element: HTMLElement, rows: unknown, maxRows: unknown): void => {
  controllers.get(element)?.update(rows, maxRows);
};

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

export const withRows =
  // `& object` lets a component config that shares no key with RowsConfig through.
  <T extends RowsConfig & object>(config: T) =>
  <C extends RowsComponent>(component: C): C => {
    const PREFIX = config.prefix || "mtrl";
    const COMPONENT = config.componentName || "text-field";
    const rowsClass = `${PREFIX}-${COMPONENT}--rows`;
    const maxRowsClass = `${PREFIX}-${COMPONENT}--max-rows`;
    const rowsVar = `--${PREFIX}-${COMPONENT}-rows`;
    const maxRowsVar = `--${PREFIX}-${COMPONENT}-max-rows`;
    const multiline = Boolean(config.multiline || config.type === "multiline");

    const update = (rowsRaw: unknown, maxRowsRaw: unknown): void => {
      const state = resolveRowsState(rowsRaw, maxRowsRaw, multiline);
      component.element.classList.toggle(rowsClass, state.rows !== undefined);
      component.element.classList.toggle(maxRowsClass, state.maxRows !== undefined);
      if (state.rows !== undefined) component.element.style.setProperty(rowsVar, String(state.rows));
      else component.element.style.removeProperty(rowsVar);
      if (state.maxRows !== undefined) component.element.style.setProperty(maxRowsVar, String(state.maxRows));
      else component.element.style.removeProperty(maxRowsVar);
    };

    controllers.set(component.element, { update });
    update(config.rows, config.maxRows);
    return component;
  };
