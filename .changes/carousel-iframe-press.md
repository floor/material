Section: Fixed

**Carousel.** A drag in a same-origin iframe captures, moves and releases, whether the carousel was created inside the frame or by the page's factory mounted into it. A `<m-carousel>` defined in the page and mounted across documents is not covered: the page document's constructed shadow stylesheet is rejected when the element is adopted, so the carousel renders without its styles.
