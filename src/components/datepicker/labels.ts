// src/components/datepicker/labels.ts
import type { DatePickerConfig, DatePickerLabels } from "./types";

/**
 * The visible words a date picker renders, in one place so the eager and
 * deferred entries start from the same defaults. `{format}` in the input
 * messages is replaced with the picker's date format.
 * @internal
 */
export const DEFAULT_DATE_PICKER_LABELS: DatePickerLabels = {
  cancel: "Cancel",
  confirm: "OK",
  save: "Save",
  selectDate: "Select date",
  selectRange: "Select range",
  date: "Date",
  startDate: "Start date",
  endDate: "End date",
  invalidDate: "Enter a valid date ({format}).",
  unselectableDate: "Date is not selectable.",
  rangeOrder: "End date must be on or after start date.",
  selectableDate: "Enter a selectable date ({format}).",
  selectableRange: "Enter a selectable date range ({format}).",
  requiredDate: "Select a date.",
  requiredRange: "Select a date range.",
};

/** Reads the caller's text options, filling in the default for each omitted one. */
export const resolveDatePickerLabels = (config: DatePickerConfig): DatePickerLabels => ({
  cancel: config.cancelText || DEFAULT_DATE_PICKER_LABELS.cancel,
  confirm: config.confirmText || DEFAULT_DATE_PICKER_LABELS.confirm,
  save: config.saveText || DEFAULT_DATE_PICKER_LABELS.save,
  selectDate: config.selectDateText || DEFAULT_DATE_PICKER_LABELS.selectDate,
  selectRange: config.selectRangeText || DEFAULT_DATE_PICKER_LABELS.selectRange,
  date: config.dateText || DEFAULT_DATE_PICKER_LABELS.date,
  startDate: config.startDateText || DEFAULT_DATE_PICKER_LABELS.startDate,
  endDate: config.endDateText || DEFAULT_DATE_PICKER_LABELS.endDate,
  invalidDate: config.invalidDateText || DEFAULT_DATE_PICKER_LABELS.invalidDate,
  unselectableDate: config.unselectableDateText || DEFAULT_DATE_PICKER_LABELS.unselectableDate,
  rangeOrder: config.rangeOrderText || DEFAULT_DATE_PICKER_LABELS.rangeOrder,
  selectableDate: config.selectableDateText || DEFAULT_DATE_PICKER_LABELS.selectableDate,
  selectableRange: config.selectableRangeText || DEFAULT_DATE_PICKER_LABELS.selectableRange,
  requiredDate: config.requiredDateText || DEFAULT_DATE_PICKER_LABELS.requiredDate,
  requiredRange: config.requiredRangeText || DEFAULT_DATE_PICKER_LABELS.requiredRange,
});
