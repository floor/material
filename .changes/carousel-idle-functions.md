Section: Changed

**Carousel idle memory.** Stateless slide helpers and the drag-start handler are created once, the window allocates its slide reuse cache when a slide first leaves it, and a finite layout looks up a stop without building a map. Default corner tokens and slide property names stay per carousel. In the gate cohort of 200 carousels with three slides each, two forced collections and no surviving elements, the middle trial saved 305.02 B of live JS heap per factory instance and 313.52 B per custom element. The ceilings are untouched.
