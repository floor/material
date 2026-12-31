/**
 * Whether a keyboard or input event belongs to an IME composition: the
 * standard `isComposing` flag, or the keyCode 229 keydown some engines
 * (Safari) send right after `compositionend`. One check for every component
 * that must leave composition events to the IME.
 */
export const isImeComposing = (event: { isComposing?: boolean; keyCode?: number }): boolean =>
  event.isComposing === true || event.keyCode === 229;
