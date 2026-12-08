// src/components/list/tone.ts
//
// The tones a segmented list's rows take. Private: the config validates them
// and the list names the class they add; a caller has the typed values on
// `tone` and the attribute, so nothing here is exported from the subpath.
export const LIST_TONES = {
  SURFACE: 'surface',
  SURFACE_CONTAINER: 'surface-container',
} as const;
