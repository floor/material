/** Keep the initial time selectable even when it falls between two steps. */
export const scrollValues = (min: number, max: number, value: number, step: number): number[] =>
  Array.from({ length: max - min + 1 }, (_, index) => min + index)
    .filter(item => item % step === 0 || item === value);
