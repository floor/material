Section: Fixed

**FAB menu renders before upgrade.** The server draws the FAB and icon when closed, and the settled actions when open. Previously the open fixture had no shadow root and both action labels were undrawn. The open and closed fixtures now measure 0.00 px of movement in Chromium and WebKit. An open list stays visible through upgrade, and an initially open menu preserves the page’s focus. With automatic presentation, the 1024 × 768 server viewport shows a menu preview. At a client width below 600 px, the live component switches to a list.
