Section: Fixed

**Date picker**: Input error regions now take `role="alert"` while an error is shown (and drop it when cleared), and link their id via `addIdRef`/`removeIdRef` so caller `aria-describedby` ids survive. (#1561)
