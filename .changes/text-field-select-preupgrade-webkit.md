Section: Fixed

**Text field and select.** Hand-written `<m-text-field>` and `<m-select>` hosts styled with the pre-upgrade sheet now keep their baseline on upgrade in WebKit instead of shifting inline siblings by 14.5 px (or 34.5 px with `maxlength` or `supporting-text`). Long labels stay within the field, and focus outlines and elevation shadows paint outside it.
