Section: Changed

**Core**: cleanup scopes keep `add` and `destroy` as own arrows; `destroyed` is a prototype getter.
In Chromium, fast scopes go from 0/500 to 500/500, and a spread or `Object.assign` copy reads it as `undefined`. (#1093)
