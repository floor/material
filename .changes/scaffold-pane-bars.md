Section: Added

**Scaffold.** Give an individual pane its own top or bottom bar alongside the full-width bars. Declare the slots for server rendering, for example `<m-scaffold pane-bars="list-top"><m-app-bar slot="list-top" title="List"></m-app-bar></m-scaffold>`. An empty declaration reserves the row for that pane. An undeclared bar in a server-rendered shadow root appears after upgrade. Factory callers can declare rows with `paneBars` and place content with `setPaneBar`.
