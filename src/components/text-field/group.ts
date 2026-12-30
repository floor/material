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
  let rowObserver: MutationObserver | undefined;
  const rowFields: HTMLElement[][] = [];
  if (rows) {
    // Two-axis layout (M3 card form): wrap fields into row containers.
    element.classList.add(`${baseClass}--rows`);
    let index = 0;
    for (const count of rows) {
      const row = document.createElement("div");
      row.className = `${baseClass}__row`;
      const rowElements: HTMLElement[] = [];
      for (let c = 0; c < count; c++) {
        const field = fieldElement(fields[index++]!);
        rowElements.push(field);
        row.appendChild(field);
      }
      rowFields.push(rowElements);
      element.appendChild(row);
    }
    const errorClass = `${prefix}-text-field--error`;
    const isClean = (field: HTMLElement): boolean =>
      !field.classList.contains(errorClass) && !field.hasAttribute("error");
    const overlaps = (r: number, c: number, otherRow: number): boolean => {
      if (otherRow < 0 || otherRow >= rowFields.length) return false;
      const count = rowFields[r]!.length;
      const otherCount = rowFields[otherRow]!.length;
      for (let j = 0; j < otherCount; j++) {
        if (!isClean(rowFields[otherRow]![j]!)) continue;
        if (c * otherCount < (j + 1) * count && j * count < (c + 1) * otherCount) return true;
      }
      return false;
    };
    const syncBlockJoins = (): void => {
      for (let r = 0; r < rowFields.length; r++) {
        for (let c = 0; c < rowFields[r]!.length; c++) {
          const field = rowFields[r]![c]!;
          const clean = isClean(field);
          field.toggleAttribute(ROW_TOP_ATTRIBUTE, clean && overlaps(r, c, r - 1));
          field.toggleAttribute(ROW_END_ATTRIBUTE, clean && overlaps(r, c, r + 1));
        }
      }
    };
    if (typeof MutationObserver === "function") {
      rowObserver = new MutationObserver(syncBlockJoins);
      for (const row of rowFields) {
        for (const field of row) {
          rowObserver.observe(field, { attributes: true, attributeFilter: ["class", "error"] });
        }
      }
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
      rowObserver?.disconnect();
      for (const row of rowFields) {
        for (const field of row) {
          field.removeAttribute(ROW_TOP_ATTRIBUTE);
          field.removeAttribute(ROW_END_ATTRIBUTE);
        }
      }
      element.remove();
    },
  };
}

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
