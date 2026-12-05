Section: Fixed

**Text field and select.** Server-rendered and pre-upgrade `<m-text-field>` and `<m-select>` controls now use CSS logical properties and Body Small typography for floated labels (with no `:dir()` or physical RTL mirror selectors), so labels, icons, affixes, and outline corners stay still on upgrade in RTL under both `dir="rtl"` and CSS-inherited `direction: rtl`, whether resting or floated, filled or outlined.
