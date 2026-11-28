Section: Changed

**Carousel scrolling and dragging.** A scroll event reads the carousel's computed direction once, before it writes anything: it read it again after writing each slide's styles, which forced a style recalculation on every scroll event. A drag reads the page zoom where it starts, not on every move.
