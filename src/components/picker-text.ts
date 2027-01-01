/** Substitute one picker placeholder literally, without rescanning the inserted text. */
export const pickerText = (template: string, key: string, value: string | number): string =>
  template.replaceAll(`{${key}}`, () => String(value));
