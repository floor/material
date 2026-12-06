Section: Fixed

**App bar.** Creating a bottom app bar or an app bar no longer reads the scroll position during creation. A connected upgrade was flushing layout once per bar. The bottom app bar reads the position only when auto-hide is on, on the frame after it connects. The app bar takes the same first reading on that frame, and a page that is already scrolled still shows the scrolled state then. A scroll state set by the caller is kept.
