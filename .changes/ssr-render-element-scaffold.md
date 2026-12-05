Section: Fixed

**Server rendering: `renderElement` renders the scaffold.** `renderElement('m-scaffold')` threw "Unknown renderable tag", and a scaffold inside another element's children was written without its declarative root. Once `material/components/scaffold/server` is imported, both render with the same root and page rule as `renderScaffold`, and the scaffold's children are rendered like any other element's. Without the import, the error now names the entry. The SSR entry does not import the scaffold, so its size is unchanged apart from the hand-over.
