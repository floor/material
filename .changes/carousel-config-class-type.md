Section: Changed

**The type of `class` in `CarouselConfig`.** Code that reads `class` from a carousel config as a string now sees `string | string[]`. The option comes from the base component config, as it does for the other components; a string still works as before.
