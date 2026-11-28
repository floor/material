Section: Changed

**A clickable card ripples.** A card created with `clickable: true` (or `<m-card clickable>`) now shows its press as a ripple: a wave from the pointer in the card's content colour at 0.10, the pressed state Material describes and Compose draws for a clickable card. The card was documented as "a button … with the ripple" and composed one, but never switched it on, so a press showed the static 0.10 state layer instead. To keep that look, pass `ripple: false` (or `no-ripple` on the element).
