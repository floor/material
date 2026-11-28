Section: Added

**`removeIcon()` on the icon manager `withIcon` builds.** The manager a component gets from `withIcon` can remove its icon element; the next `setIcon` builds it again with the configured size and position classes, at the configured position. The type is `RemovableIconManager`. `IconManager` keeps its three methods, so a manager written against it still compiles.
