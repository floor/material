Section: Changed

**Carousel idle memory.** The carousel's internal motion methods and slide record array use plain properties. In Chromium, both objects went from 0 to 200 fast-property objects out of 200 in factory and custom-element runs.
