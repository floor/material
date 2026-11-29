Section: Added

**Fixed tabs on the element.** `<m-tabs scrollable="false">` builds Material's fixed row: the tabs divide the width evenly in one row, with no scroll container. The attribute is a boolean-value one — absent, empty or `"true"` is the scrollable row, as before — and it carries the factory's `scrollable` option under the same word, so the adapters take `scrollable={false}`. Changing it at runtime rebuilds the row and keeps the selection; the `scroll` part is absent in the fixed form.
