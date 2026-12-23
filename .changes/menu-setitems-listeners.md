Section: Fixed

**Menu**: `setItems` (and `select.setOptions`) releases the old items' listeners on rebuild, so repeated rebuilds no longer leak them. (#2081)
