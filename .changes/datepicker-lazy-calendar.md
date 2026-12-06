Section: Changed
Migration: Code that queries the calendar's elements (`[data-date]`, the title, the month and year buttons) before the picker is first opened must wait for `open()`; they exist from the first open, not from creation.

**What changed.** The default date picker (`createDatePicker`) builds its calendar on the first open instead of at creation. Before that the dialog holds only its live region; the calendar API (`goToDate`, `nextMonth`, `showYearView`, …), the value setters, `setMinDate` and `setMaxDate` work on the state and are reflected when the calendar opens. The DOM after the first open is unchanged, and creation no longer pays for every calendar on the page. Before-and-after timings for 250 and 1,000 pickers are not yet measured for this change.
