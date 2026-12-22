Section: Fixed

**Text field**: Connected text field groups now support two axes in one block, as the M3 card form shows: `createTextFieldGroup({ rows: [1, 2] })` or `<m-text-field-group rows="1,2">` puts one field on top and two side by side under it, with corners following each field's row and column (16dp outer, 4dp where fields meet, 2dp gaps). The 3.22.0 single-axis API is unchanged. (#2064)
