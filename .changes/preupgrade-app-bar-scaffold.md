Section: Fixed

**Pre-upgrade app bar height in flow.** Keep fixed pre-upgrade `<m-app-bar>` and `<m-top-app-bar>` hosts at their bar height (`64 px`, `112 px`, `152 px`) with `position: absolute` and `contain: layout` instead of collapsing the host to `height: 0`. Out-of-flow overlay bars still contribute `0 px` to layout, while any container that places the bar in flow (`position: static`, including `<m-scaffold>` and auto-sized grid rows) reserves the upgraded bar's full height at first paint with zero shift on upgrade.
