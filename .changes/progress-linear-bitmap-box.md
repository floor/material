Section: Fixed

**The linear progress bitmap is the canvas's own box.** The linear host pads 4dp a side and the canvas is width:100% of the content box; the bitmap was sized to the padded box and displayed across the content box, so the drawing was squeezed by the padding and the wave's phase drifted along the bar.
