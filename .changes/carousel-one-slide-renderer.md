Section: Fixed

**Carousel.** The windowed engine builds each slide with one renderer and builds its scroller, track and layer directly, instead of a second slides feature on a detached element. `withSlides` stays exported. The index, the accessible name and the image loading are still written at mount, and that markup matches the old maker. Idle heap on the 200-instance, three-slide cohort is recorded with the ceiling change.
