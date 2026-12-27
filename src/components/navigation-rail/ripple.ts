// src/components/navigation-rail/ripple.ts
import { mountRailRipple as mount } from '../../core/navigation/ripple';

/** A CSS-animated state layer with no document listeners, timers, or animation frames. */
export const mountRailRipple = (root: HTMLElement, className: (part: string) => string): () => void =>
    mount(root, className, true);
