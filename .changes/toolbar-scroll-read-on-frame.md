Section: Fixed

**Toolbar.** A toolbar with `scrollBehavior` `exit` or `collapse` reads the scroll position on the first frame after it is created, not at creation, so upgrading connected toolbars no longer forces a layout per toolbar. On a page loaded scrolled, the first frame reads the real position, so exit and collapse behave as before. The exception: a scroll event that arrives before that first frame is compared with the top of the page, so on a page already scrolled it can change state once where it previously would not.
