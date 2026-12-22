Section: Added

**Components**: `createTextFieldGroup` and `<m-text-field-group>` accept a two-axis rows layout (`rows: [1, 2]` in the factory, `rows="1,2"` on the element) so connected fields can form blocks like the M3 card form: one field on top, two side by side under it. Corners follow each field's row and column (16dp outer, 4dp where fields meet, 2dp gaps), a field in error still separates, and SSR emits the same markup. The 3.22.0 single-axis API is unchanged. (#2064)
