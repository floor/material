Section: Fixed

**A full linear progress bar no longer paints past its box.** Two `clamp()` bounds were written value-first; at 100% the value sat beyond the max bound and `clamp()` returned its first argument, so the track's start and its trailing cap painted two pixels outside the bar. The bounds are in their order now.
