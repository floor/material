Section: Fixed

**Progress and loading indicators paint at their first box.** A factory builds its element detached, so the first measure read no width and the first bitmap stayed blank until the debounced resize; the canvas now paints at its first real box, before that frame's paint.
