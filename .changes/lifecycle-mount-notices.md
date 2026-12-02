Section: Deprecated

**Manual mount lifecycle.** `mount`, `unmount`, `onMount`, `onUnmount` and `isMounted` are deprecated for removal in 4.0. Use DOM insertion and removal, explicit setup and cleanup, and `element.isConnected` to check attachment. An `onMount` handler runs only if you call `lifecycle.mount()` yourself. `lifecycle.destroy()` still releases the component's resources.
