// src/core/navigation/ripple.ts
/** A CSS-animated state layer with no document listeners, timers, or animation frames. */
export function mountRailRipple(root: HTMLElement, className: (part: string) => string, rail = false): () => void {
    const waveClass = className('__ripple');
    const togglePressed = rail ? `.${className('__toggle')}[data-pressed]` : '';
    const build = (): HTMLElement => {
        const wave = document.createElement('span');
        wave.className = waveClass;
        wave.setAttribute('aria-hidden', 'true');
        return wave;
    };
    const press = (event: Event): void => {
        const target = (event.target as Element).closest<HTMLElement>(`.${className('__item')}, .${className('__toggle')}`);
        if (!target || !root.contains(target) || target.hasAttribute('aria-disabled'))
            return;
        if (event instanceof KeyboardEvent && (event.repeat || !['Enter', ' '].includes(event.key)))
            return;
        if (event.type === 'pointerdown' && (event as PointerEvent).button !== 0)
            return;
        if (root.ownerDocument.defaultView?.matchMedia?.('(prefers-reduced-motion: reduce)').matches)
            return;
        const host = target.querySelector<HTMLElement>(`.${className('__indicator')}`) || target;
        let wave!: HTMLElement;
        if (rail) {
            // Append before measuring: the measurement computes styles, and
            // the pressed state must not be computed once without its wave.
            wave = build();
            host.append(wave);
        }
        const bounds = host.getBoundingClientRect();
        const zoom = (host as { currentCSSZoom?: number }).currentCSSZoom || 1;
        const width = host.offsetWidth;
        const scale = width && Math.abs(bounds.width - width * zoom) > zoom ? bounds.width / width : zoom;
        if (!rail)
            wave = build();
        const size = (Math.max(bounds.width, bounds.height) * 2) / scale;
        const pointer = event instanceof MouseEvent;
        wave.style.width = wave.style.height = `${size}px`;
        wave.style.left = `${(pointer ? event.clientX - bounds.left : bounds.width / 2) / scale - size / 2}px`;
        wave.style.top = `${(pointer ? event.clientY - bounds.top : bounds.height / 2) / scale - size / 2}px`;
        if (!rail)
            host.append(wave);
    };
    const finish = (event: Event): void => {
        const target = event.target as HTMLElement;
        if (!target.classList.contains(waveClass))
            return;
        // A released wave that fades by transition stays until its fade ends,
        // held while its toggle is pressed (#2299).
        if (rail && event.type === 'animationend' && !target.parentElement?.closest(`:active, ${togglePressed}`)
            && parseFloat(getComputedStyle(target).opacity) > 0)
            return;
        target.remove();
    };
    root.addEventListener('pointerdown', press);
    root.addEventListener('keydown', press);
    root.addEventListener('animationend', finish);
    root.addEventListener('animationcancel', finish);
    if (rail)
        root.addEventListener('transitionend', finish);
    return () => {
        root.removeEventListener('pointerdown', press);
        root.removeEventListener('keydown', press);
        root.removeEventListener('animationend', finish);
        root.removeEventListener('animationcancel', finish);
        if (rail)
            root.removeEventListener('transitionend', finish);
        root.querySelectorAll(`.${waveClass}`).forEach(wave => wave.remove());
    };
}
