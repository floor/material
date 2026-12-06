Section: Changed

**Date picker** builds its calendar elements on the first open, not at creation. `open()` still renders the calendar, focus, and accessible name synchronously in the same frame, and calendar API calls, value setters, `setMinDate`, and `setMaxDate` before the first open are reflected when it opens.
