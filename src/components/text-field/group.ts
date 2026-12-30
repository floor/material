// src/components/text-field/group.ts
import { PREFIX } from "../../core/config";
import type {
  TextFieldGroupComponent,
  TextFieldGroupConfig,
  TextFieldGroupField,
  TextFieldGroupOrientation,
} from "./types";

const fieldElement = (item: TextFieldGroupField): HTMLElement =>
  item instanceof HTMLElement ? item : item.element;

const COMPONENT = "text-field-group";
const ROW_TOP_ATTRIBUTE = "data-mtrl-rows-top";
const ROW_END_ATTRIBUTE = "data-mtrl-rows-end";
const rowJoinOwners = new WeakMap<HTMLElement, object>();

/**
 * Creates a connected group of text fields (M3 Expressive connected text fields).
 *
 * Fields stack by default, the arrangement Material shows for connected fields;
 * `orientation: "horizontal"` connects them side by side.
 *
 * Outer corners stay 16dp (`large`), inner connected corners tighten to 4dp
 * (`extra-small`) with a 2dp gap, and a field showing an error disconnects so
 * the corners on both sides of the break return to 16dp until the error clears.
 */
export function createTextFieldGroup(config: TextFieldGroupConfig = {}): TextFieldGroupComponent {
  const prefix = config.prefix ?? PREFIX;
  const orientation: TextFieldGroupOrientation = config.orientation === "horizontal" ? "horizontal" : "vertical";
  const baseClass = `${prefix}-${COMPONENT}`;

  const element = document.createElement("div");
  element.setAttribute("role", "group");
  element.className = `${baseClass} ${baseClass}--${orientation}`;
  if (config.class) {
    for (const token of config.class.split(/\s+/)) {
      if (token) element.classList.add(token);
    }
  }
  if (config.ariaLabel) element.setAttribute("aria-label", config.ariaLabel);
  if (config.ariaLabelledBy) element.setAttribute("aria-labelledby", config.ariaLabelledBy);

  const fields = config.fields ? [...config.fields] : [];
  const rows = parseRows(config.rows, fields.length);
  let structureObserver: MutationObserver | undefined;
  let fieldObserver: MutationObserver | undefined;
  const owner = {};
  const ownedFields = new Set<HTMLElement>();
  let observedFields: HTMLElement[] = [];
  const clearMarks = (field: HTMLElement): void => {
    field.removeAttribute(ROW_TOP_ATTRIBUTE);
    field.removeAttribute(ROW_END_ATTRIBUTE);
  };
  let syncBlockJoins: (() => void) | undefined;
  if (rows) {
    // Two-axis layout (M3 card form): wrap fields into row containers.
    element.classList.add(`${baseClass}--rows`);
    let index = 0;
    for (const count of rows) {
      const row = document.createElement("div");
      row.className = `${baseClass}__row`;
      for (let c = 0; c < count; c++) row.appendChild(fieldElement(fields[index++]!));
      element.appendChild(row);
    }
    const errorClass = `${prefix}-text-field--error`;
    const isClean = (field: HTMLElement): boolean =>
      !field.classList.contains(errorClass) && !field.hasAttribute("error");
    const currentRows = (): HTMLElement[][] => {
      const current: HTMLElement[][] = [];
      for (const child of Array.from(element.children)) {
        if (!child.classList.contains(`${baseClass}__row`)) continue;
        const rowFields = Array.from(child.children).filter((node): node is HTMLElement => node.nodeType === 1);
        if (rowFields.length) current.push(rowFields);
      }
      return current;
    };
    syncBlockJoins = (): void => {
      const current = currentRows();
      const currentFields = current.flat();
      for (const field of Array.from(ownedFields)) {
        if (currentFields.includes(field)) continue;
        ownedFields.delete(field);
        if (rowJoinOwners.get(field) === owner) {
          clearMarks(field);
          rowJoinOwners.delete(field);
        }
      }
      for (const field of currentFields) rowJoinOwners.set(field, owner);
      if (fieldObserver) {
        const same = observedFields.length === currentFields.length
          && currentFields.every((field, i) => field === observedFields[i]);
        if (!same) {
          fieldObserver.disconnect();
          observedFields = currentFields;
          for (const field of currentFields) {
            fieldObserver.observe(field, { attributes: true, attributeFilter: ["class", "error"] });
          }
        }
      }
      ownedFields.clear();
      for (const field of currentFields) ownedFields.add(field);
      const errors = currentFields.map((field) => !isClean(field));
      const joins = rowsJoins(current.map((row) => row.length), errors);
      let index = 0;
      for (const row of current) {
        for (const field of row) {
          const clean = !errors[index];
          field.toggleAttribute(ROW_TOP_ATTRIBUTE, clean && joins.top[index]!);
          field.toggleAttribute(ROW_END_ATTRIBUTE, clean && joins.bottom[index]!);
          index++;
        }
      }
    };
    if (typeof MutationObserver === "function") {
      fieldObserver = new MutationObserver(syncBlockJoins);
      structureObserver = new MutationObserver(syncBlockJoins);
      structureObserver.observe(element, { childList: true, subtree: true });
    }
    syncBlockJoins();
  } else {
    for (const field of fields) {
      element.appendChild(fieldElement(field));
    }
  }

  return {
    element,
    orientation,
    rows,
    fields,
    destroy: () => {
      structureObserver?.disconnect();
      fieldObserver?.disconnect();
      for (const field of Array.from(ownedFields)) {
        if (rowJoinOwners.get(field) !== owner) continue;
        clearMarks(field);
        rowJoinOwners.delete(field);
      }
      ownedFields.clear();
      observedFields = [];
      element.remove();
    },
  };
}

/** Block-side joins for two-axis rows: top[j] / bottom[j] are true when field j
 * is clean and a clean field in the adjacent row overlaps its horizontal span. */
export interface RowJoins {
  top: boolean[];
  bottom: boolean[];
}

export const rowsJoins = (rows: readonly number[], errors: readonly boolean[]): RowJoins => {
  const total = rows.reduce((sum, count) => sum + count, 0);
  const top = new Array<boolean>(total).fill(false);
  const bottom = new Array<boolean>(total).fill(false);
  const starts: number[] = [];
  let start = 0;
  for (const count of rows) {
    starts.push(start);
    start += count;
  }
  const joins = (r: number, c: number, otherRow: number): boolean => {
    if (otherRow < 0 || otherRow >= rows.length) return false;
    const count = rows[r]!;
    const otherCount = rows[otherRow]!;
    if (!count || !otherCount) return false;
    const otherStart = starts[otherRow]!;
    const limit = (c + 1) * otherCount;
    let j = Math.floor((c * otherCount) / count);
    while (j < otherCount && j * count < limit) {
      if (!errors[otherStart + j]) return true;
      j++;
    }
    return false;
  };
  let index = 0;
  for (let r = 0; r < rows.length; r++) {
    const count = rows[r]!;
    for (let c = 0; c < count; c++, index++) {
      if (errors[index]) continue;
      top[index] = joins(r, c, r - 1);
      bottom[index] = joins(r, c, r + 1);
    }
  }
  return { top, bottom };
};

/**
 * Validates `rows` counts: positive integers summing to the field count.
 * Returns undefined when no rows layout is requested.
 */
export const parseRows = (rows: readonly number[] | undefined, fieldCount: number): readonly number[] | undefined => {
  if (rows === undefined) return undefined;
  const counts = [...rows];
  if (!counts.length || counts.some((n) => !Number.isInteger(n) || n < 1)) {
    throw new RangeError("TextFieldGroup rows must be positive integers");
  }
  if (counts.reduce((a, b) => a + b, 0) !== fieldCount) {
    throw new RangeError("TextFieldGroup rows must sum to the number of fields");
  }
  return counts;
};

/**
 * Parses the element's `rows` attribute (`"1,2"`, whitespace or comma
 * separated) through the same validation as the factory. Invalid or
 * mismatched values return undefined so the element keeps the single axis.
 */
export const parseRowsAttribute = (value: string | null, fieldCount: number): readonly number[] | undefined => {
  if (value === null) return undefined;
  const counts = value.trim().split(/[,\s]+/).filter(Boolean).map(Number);
  if (!counts.length) return undefined;
  try {
    return parseRows(counts, fieldCount);
  } catch {
    return undefined;
  }
};

export default createTextFieldGroup;
