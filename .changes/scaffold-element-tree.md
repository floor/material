Section: Fixed

**The scaffold element builds its tree with DOM calls.** A scaffold created in the page, and a layout change after that, builds its regions and panes without assigning a markup string, so it builds under `require-trusted-types-for 'script'`. A tree a server already wrote is kept.
