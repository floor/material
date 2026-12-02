Section: Fixed

**`withText`, `createButton`, and `createExtendedFab` keep eager DOM order and button icon styling on late `setText`.** Calling `setText` after construction now inserts the text span before both any live end-positioned icon and `.mtrl-ripple`, ignores a detached `beforeElement` anchor instead of throwing `NotFoundError`, keeps end icons before `.mtrl-ripple` on late `setIcon`, and keeps the `mtrl-button--icon` modifier synchronized whenever icon and text are both present.
