Section: Fixed

- **Select**: `SelectOption` now includes `{ type: 'divider' }` as a discriminated union (`SelectOptionItem | SelectDivider`), and `getOptions()` / `setValue()` skip divider entries.
