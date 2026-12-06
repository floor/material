Section: Fixed

**Text field and select.** A server-rendered text field now settles to the same DOM as one built on the page: the pre-upgrade label marker is released after its first painted frame, and the direction marker is written only for right-to-left direction, so a left-to-right field carries no attribute its server render did not.
