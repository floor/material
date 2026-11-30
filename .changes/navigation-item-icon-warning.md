Section: Fixed

**Navigation bar and rail.** An `<m-navigation-bar-item>` or `<m-navigation-rail-item>` without an `icon` attribute now warns once per connected browser host in development builds where `process.env.NODE_ENV` is defined and not `"production"`, naming the omitted item by its value or position. `material/ssr` and native browser ESM without a `process` global stay silent, and production application bundles that replace `process.env.NODE_ENV` with `"production"` strip the diagnostic with zero added bytes.
