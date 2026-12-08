Section: Fixed

**Button group**: Load press-motion lazily, out of the button-group entry chunk. The chunk starts loading at mount, on pointerenter and on focus; a press that still beats the load is held and the real motion then joins the static timeline from the press's first frame, so first-press and release feedback is unchanged. (#1130)
