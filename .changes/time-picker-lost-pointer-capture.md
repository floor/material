Section: Fixed

**Time picker.** A scroll field now shares the carousel engine's drag-release handling: losing pointer capture or receiving a `buttons=0` move mid-flick releases at the hand's speed from the last held sample instead of stopping dead, while a held stop settles, `blur`/`visibilitychange` end an active press, and any later `pointerup` for that pointer is ignored.
