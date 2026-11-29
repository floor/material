Section: Fixed

**Form elements.** Edited values and checked states survive when a control is detached past a microtask and reinserted. This includes values set by properties. Password fields keep their live value while leaving browser form-restoration state empty.
