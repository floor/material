Section: Changed

**Cleanup scopes.** `add` and `destroy` remain own arrow functions. `destroyed` is now a prototype getter and is no longer an own enumerable key. Object spreads and `Object.assign` copies read it as `undefined` instead of taking a snapshot of its value. In Chromium, fast-property scopes went from 0/500 to 500/500 both before and after destroy. Direct reads stay live, and the library shares scopes by reference.
