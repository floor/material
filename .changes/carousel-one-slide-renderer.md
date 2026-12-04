Section: Fixed

**Carousel.** The windowed engine builds each slide with one renderer and builds its scroller, track and layer directly, instead of a second slides feature on a detached element. `withSlides` stays exported. The index, the accessible name and the image loading are still written at mount, and that markup matches the old maker. On the 200-instance, three-slide cohort the idle heap goes from 14,789.32 B to 14,052.34 B per factory and from 16,212.98 B to 15,611.44 B per element. The idle ceilings are 14,474 B and 16,080 B.
