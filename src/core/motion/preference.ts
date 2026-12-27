const query = '(prefers-reduced-motion: reduce)';

export const readReduction = (view: Window): boolean => view.matchMedia?.(query).matches ?? false;

/** Watch only the live phase. The preference can change before we subscribe. */
export function untilReduced(view: Window, finish: () => void): () => void {
  let media: MediaQueryList | undefined = view.matchMedia?.(query);
  const dispose = () => {
    media?.removeEventListener?.('change', check);
    media = undefined;
  };
  const check = () => {
    if (media?.matches) {
      dispose();
      finish();
    }
  };
  media?.addEventListener?.('change', check);
  check();
  return dispose;
}
