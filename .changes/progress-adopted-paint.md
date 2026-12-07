Section: Fixed

**Progress.** A progress bar created detached and connected or adopted into a document or iframe in a later task now paints on its first real layout frame instead of waiting for `observeCanvasResize`'s 100 ms debounce. Subsequent resize events keep the 100 ms debounce.
