Section: Fixed

**Scaffold pre-upgrade app bar height.** Restored `#949`'s pre-upgrade app bar styles and updated `scaffoldPageRules` and the scaffold pre-upgrade fallback so fixed `<m-app-bar slot="top">` hosts keep their in-flow height (`64 px`, `112 px`, `152 px`) inside `<m-scaffold>` before upgrade while standalone app bars keep their zero-height overlay host.
