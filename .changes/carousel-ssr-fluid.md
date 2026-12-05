Section: Fixed

**Carousel.** A server-rendered fluid carousel (without an authored pixel width) now emits piecewise-linear `@container` rules with `cqi` units inside its preview stylesheet so the browser resolves keyline widths, transforms, clips and visibility for the container's real inline size on first paint instead of falling back to the 1,024 px server estimate. Authored-width carousels keep their static preview unchanged.
