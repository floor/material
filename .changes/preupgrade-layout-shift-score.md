Section: Fixed

**Pre-upgrade layout shift checks.** The scorer now uses movement of a previously visible box's start position. The app bar and top app bar fixtures score zero on the fixed styles. A forced 90 px movement still exceeds the stage threshold and scores 0.0050625 over the full viewport, matching Chromium.
