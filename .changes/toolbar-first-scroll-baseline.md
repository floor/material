Section: Fixed

**Toolbar scroll behavior.** Creating a toolbar no longer reads the scroll position immediately; it takes the first reading on the next frame to avoid repeated layout during connected upgrades. If a scroll event arrives first, its position establishes the baseline before the threshold is evaluated.
