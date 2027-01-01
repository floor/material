// test/styles/sheet-motion.test.ts
//
// Drawer, side sheet, bottom sheet and dialog move on the M3 Expressive
// springs, not the fixed durations and cubic curves that preceded them.
//
// Sources: Compose ModalNavigationDrawer and DismissibleNavigationDrawer open
// on MotionSchemeKeyTokens.DefaultSpatial and close on FastEffects, with the
// scrim's alpha following the sheet; Compose BottomSheet shows on the default
// spatial spring and hides on fast effects, and ModalBottomSheet fades its
// scrim on DefaultEffects. Compose has no side sheet, so it follows the drawer,
// the surface it shares a shape with; m3.material.io names the default spatial
// spring for surfaces that partly cover the screen. Compose dialogs take their
// motion from the window, so the dialog keeps MDC-Android's shape of motion
// (grow from 0.8 and fade in, fade out) on the matching springs, fading as one
// with its overlay: in on default effects, as ModalBottomSheet fades its scrim,
// out on MDC-Android's own dialog exit curve.
//
// The springs overshoot, so every sliding sheet carries a solid shadow of its
// own colour past the edge it docks to, where the overshoot would open a gap.
import { describe, test, expect, beforeAll } from 'bun:test';
import { compileString } from 'sass';

const compile = (source: string) =>
  compileString(source, { loadPaths: ['src/styles'], style: 'expanded' }).css.replace(/,\n/g, ', ');

const sheets: Record<string, string> = {};
let spring: Record<string, string> = {};

const rules = (css: string, selector: string): string[] => {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const exact = Array.from(css.matchAll(new RegExp(`(^|\\n)${escaped}\\s*\\{([^}]*)\\}`, 'g')), (m) => m[2]);
  if (exact.length) return exact;
  // A direction rule compiles to a selector list — the light-DOM attribute form
  // beside the shadow tree's host-class form — so the selector is one member of
  // the prelude, not the whole of it. Commas inside `:not(:where(...))` do not
  // separate members.
  const members = (prelude: string): string[] => {
    const out: string[] = [];
    let depth = 0;
    let start = 0;
    for (let i = 0; i < prelude.length; i++) {
      const ch = prelude[i];
      if (ch === '(') depth++;
      else if (ch === ')') depth = Math.max(0, depth - 1);
      else if (ch === ',' && depth === 0) {
        out.push(prelude.slice(start, i));
        start = i + 1;
      }
    }
    out.push(prelude.slice(start));
    return out;
  };
  return Array.from(css.matchAll(/(?:^|\n)([^{}\n]+)\{([^}]*)\}/g))
    .filter((m) => members(m[1]!).map((member) => member.trim()).includes(selector))
    .map((m) => m[2]!);
};

// The last declaration outside any media query
const value = (component: string, selector: string, property: string): string | undefined => {
  const outside = sheets[component].replace(/@media[^{]*\{(?:[^{}]*\{[^}]*\})*[^}]*\}/g, '');
  return rules(outside, selector)
    .map((block) => block.match(new RegExp(`(?:^|;|\\n)\\s*${property}\\s*:\\s*([^;]+);`))?.[1].trim())
    .filter((v): v is string => v !== undefined)
    .pop();
};

const reducedMotion = (component: string): string =>
  sheets[component].match(/@media \(prefers-reduced-motion: reduce\)\s*\{([\s\S]*?)\n\}/)?.[1] ?? '';

beforeAll(() => {
  for (const name of ['drawer', 'side-sheet', 'bottom-sheet', 'dialog']) {
    sheets[name] = compile(`@use 'components/${name}';`);
  }
  // The transitions each token produces, from the helper the stylesheets use
  const tokens = ['default-spatial', 'default-effects', 'fast-effects'];
  const probe = compile(`@use 'abstract/mixins' as m;\n${tokens.map((t, i) => `.t${i} { transition: m.spring(P, ${t}); }`).join('\n')}`);
  spring = Object.fromEntries(tokens.map((t, i) => [t, rules(probe, `.t${i}`)[0].match(/transition:\s*P ([^;]+);/)![1]]));
});

const on = (property: string, token: string) => `${property} ${spring[token]}`;

describe('spring tokens', () => {
  test('are the Compose expressive springs: 450ms spatial, 250ms effects, 175ms fast effects', () => {
    expect(spring['default-spatial']).toStartWith('450ms linear(');
    expect(spring['default-effects']).toStartWith('250ms linear(');
    expect(spring['fast-effects']).toStartWith('175ms linear(');
    // spatial overshoots, effects do not
    expect(spring['default-spatial']).toContain('1.015');
    expect(spring['fast-effects']).not.toMatch(/1\.0[0-9]*[1-9]/);
  });
});

describe('drawer', () => {
  test('the modal sheet opens on the spatial spring and closes on fast effects', () => {
    expect(value('drawer', '.mtrl-drawer--open .mtrl-drawer__sheet', 'transition')).toBe(on('transform', 'default-spatial'));
    expect(value('drawer', '.mtrl-drawer__sheet', 'transition')).toBe(on('transform', 'fast-effects'));
  });

  test('the scrim fades in on default effects and out on fast effects', () => {
    expect(value('drawer', '.mtrl-drawer--open .mtrl-drawer__scrim--visible', 'transition')).toBe(on('opacity', 'default-effects'));
    expect(value('drawer', '.mtrl-drawer__scrim', 'transition')).toBe(on('opacity', 'fast-effects'));
    expect(value('drawer', 'dialog.mtrl-drawer.mtrl-drawer--open::backdrop', 'transition')).toBe(on('opacity', 'default-effects'));
    expect(value('drawer', 'dialog.mtrl-drawer::backdrop', 'transition')).toBe(on('opacity', 'fast-effects'));
  });

  test('the standard drawer pushes the page on the same springs, and its sheet stretches over the overshoot', () => {
    expect(value('drawer', '.mtrl-drawer--standard.mtrl-drawer--open', 'transition')).toBe(on('width', 'default-spatial'));
    expect(value('drawer', '.mtrl-drawer--standard', 'transition')).toBe(on('width', 'fast-effects'));
    expect(value('drawer', '.mtrl-drawer--standard .mtrl-drawer__sheet', 'min-width')).toBe('100%');
  });

  test('the standard sheet slides by hanging from the edge facing the page, with no transform of its own', () => {
    // A transform on the same spring carried the sheet 5.5px off the screen
    // edge at the overshoot, measured in Chromium, where the root clips any cover
    expect(value('drawer', '.mtrl-drawer--standard.mtrl-drawer--start .mtrl-drawer__sheet', 'align-self')).toBe('flex-end');
    expect(value('drawer', '.mtrl-drawer--standard.mtrl-drawer--end .mtrl-drawer__sheet', 'align-self')).toBe('flex-start');
    expect(value('drawer', '.mtrl-drawer--standard.mtrl-drawer .mtrl-drawer__sheet, .mtrl-drawer--standard.mtrl-drawer--open .mtrl-drawer__sheet', 'transform')).toBe('none');
  });

  test('the standard sheet keeps the large end corners, mirrored in RTL', () => {
    const indicator = 'var(--mtrl-sys-shape-corner-large, 16px)';
    expect(value('drawer', '.mtrl-drawer--start .mtrl-drawer__sheet', 'border-top-right-radius')).toBe(indicator);
    expect(value('drawer', '.mtrl-drawer--end .mtrl-drawer__sheet', 'border-top-left-radius')).toBe(indicator);
    // No standard override squares the end edge in either direction.
    for (const selector of [
      '.mtrl-drawer--standard.mtrl-drawer--start .mtrl-drawer__sheet',
      '.mtrl-drawer--standard.mtrl-drawer--end .mtrl-drawer__sheet',
      '[dir=rtl] .mtrl-drawer--standard:not(:where(.mtrl-ltr, .mtrl-ltr *)).mtrl-drawer--start .mtrl-drawer__sheet',
      '[dir=rtl] .mtrl-drawer--standard:not(:where(.mtrl-ltr, .mtrl-ltr *)).mtrl-drawer--end .mtrl-drawer__sheet',
    ]) {
      for (const property of ['border-top-left-radius', 'border-top-right-radius', 'border-bottom-left-radius', 'border-bottom-right-radius']) {
        expect(value('drawer', selector, property), `${selector} ${property}`).toBeUndefined();
      }
    }
  });

  test('the modal sheet covers the overshoot gap at the edge it docks to, in either direction', () => {
    const colour = 'var(--mtrl-sys-color-surface-container-low)';
    expect(value('drawer', '.mtrl-drawer--modal.mtrl-drawer--start .mtrl-drawer__sheet', 'box-shadow')).toStartWith(`-32px 0 0 0 ${colour}, `);
    expect(value('drawer', '.mtrl-drawer--modal.mtrl-drawer--end .mtrl-drawer__sheet', 'box-shadow')).toStartWith(`32px 0 0 0 ${colour}, `);
    expect(value('drawer', '[dir=rtl] .mtrl-drawer--modal:not(:where(.mtrl-ltr, .mtrl-ltr *)).mtrl-drawer--start .mtrl-drawer__sheet', 'box-shadow')).toStartWith(`32px 0 0 0 ${colour}, `);
    expect(value('drawer', '[dir=rtl] .mtrl-drawer--modal:not(:where(.mtrl-ltr, .mtrl-ltr *)).mtrl-drawer--end .mtrl-drawer__sheet', 'box-shadow')).toStartWith(`-32px 0 0 0 ${colour}, `);
  });

  test('reduced motion stops the open transitions too, not only the closed ones', () => {
    const block = reducedMotion('drawer');
    for (const selector of ['.mtrl-drawer--open .mtrl-drawer__sheet', '.mtrl-drawer--open .mtrl-drawer__scrim--visible', '.mtrl-drawer--standard.mtrl-drawer--open']) {
      expect(block).toMatch(new RegExp(`${selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}[^{]*\\{\\s*transition: none;`));
    }
    // The pill and the state layer own the item's transitions, so the switch
    // has to reach their pseudo-elements, not only the indicator element.
    for (const selector of ['.mtrl-drawer__active-indicator::before', '.mtrl-drawer__active-indicator::after']) {
      expect(block).toMatch(new RegExp(`${selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}[^{]*\\{\\s*transition: none;`));
    }
  });
});

describe('side sheet', () => {
  test('opens on the spatial spring and closes on fast effects, scrim on effects springs', () => {
    expect(value('side-sheet', '.mtrl-side-sheet--open .mtrl-side-sheet__container', 'transition')).toBe(on('transform', 'default-spatial'));
    expect(value('side-sheet', '.mtrl-side-sheet__container', 'transition')).toBe(on('transform', 'fast-effects'));
    expect(value('side-sheet', '.mtrl-side-sheet--open .mtrl-side-sheet__scrim', 'transition')).toBe(`${on('opacity', 'default-effects')}, visibility 0s`);
    expect(value('side-sheet', '.mtrl-side-sheet__scrim', 'transition')).toBe(`${on('opacity', 'fast-effects')}, visibility 0s linear 175ms`);
    expect(value('side-sheet', 'dialog.mtrl-side-sheet.mtrl-side-sheet--open::backdrop', 'transition')).toBe(on('opacity', 'default-effects'));
    expect(value('side-sheet', 'dialog.mtrl-side-sheet::backdrop', 'transition')).toBe(on('opacity', 'fast-effects'));
  });

  test('both variants cover the overshoot gap at their edge', () => {
    expect(value('side-sheet', '.mtrl-side-sheet--standard.mtrl-side-sheet--end .mtrl-side-sheet__container', 'box-shadow')).toBe('calc(32px * var(--mtrl-side-sheet-direction)) 0 0 0 var(--mtrl-sys-color-surface)');
    expect(value('side-sheet', '.mtrl-side-sheet--standard.mtrl-side-sheet--start .mtrl-side-sheet__container', 'box-shadow')).toBe('calc(-32px * var(--mtrl-side-sheet-direction)) 0 0 0 var(--mtrl-sys-color-surface)');
    // Modal sheets round all four corners, so their overshoot guard is an
    // inset ::before element 1px inside the isolated container (z-index: -1
    // behind content/scrollbars) whose paint-only box-shadow extends 32px
    // outward (1px overlap closes subpixel seams + 31px outward guard) without
    // filling the outer corner cut-outs or adding scroll overflow.
    expect(value('side-sheet', '.mtrl-side-sheet--modal .mtrl-side-sheet__container', 'isolation')).toBe('isolate');
    expect(value('side-sheet', '.mtrl-side-sheet--modal:not(.mtrl-side-sheet--detached) .mtrl-side-sheet__container::before', 'z-index')).toBe('-1');
    expect(value('side-sheet', '.mtrl-side-sheet--modal:not(.mtrl-side-sheet--detached) .mtrl-side-sheet__container::before', 'inset-block')).toBe('var(--mtrl-sys-shape-corner-large, 16px)');
    expect(value('side-sheet', '.mtrl-side-sheet--modal:not(.mtrl-side-sheet--detached) .mtrl-side-sheet__container::before', 'inline-size')).toBe('32px');
    expect(value('side-sheet', '.mtrl-side-sheet--modal:not(.mtrl-side-sheet--detached).mtrl-side-sheet--end .mtrl-side-sheet__container::before', 'inset-inline-end')).toBe('1px');
    expect(value('side-sheet', '.mtrl-side-sheet--modal:not(.mtrl-side-sheet--detached).mtrl-side-sheet--end .mtrl-side-sheet__container::before', 'box-shadow')).toBe('calc(32px * var(--mtrl-side-sheet-direction)) 0 0 0 var(--mtrl-sys-color-surface-container-low)');
    expect(value('side-sheet', '.mtrl-side-sheet--modal:not(.mtrl-side-sheet--detached).mtrl-side-sheet--start .mtrl-side-sheet__container::before', 'inset-inline-start')).toBe('1px');
    expect(value('side-sheet', '.mtrl-side-sheet--modal:not(.mtrl-side-sheet--detached).mtrl-side-sheet--start .mtrl-side-sheet__container::before', 'box-shadow')).toBe('calc(-32px * var(--mtrl-side-sheet-direction)) 0 0 0 var(--mtrl-sys-color-surface-container-low)');
  });

  test('reduced motion stops the open transitions too', () => {
    expect(reducedMotion('side-sheet')).toMatch(/\.mtrl-side-sheet--open \.mtrl-side-sheet__container[^{]*\{\s*transition: none;/);
  });
});

describe('bottom sheet', () => {
  test('shows on the spatial spring in either open state and hides on fast effects', () => {
    for (const state of ['partial', 'expanded']) {
      expect(value('bottom-sheet', `.mtrl-bottom-sheet--${state} .mtrl-bottom-sheet__container`, 'transition')).toBe(`${on('transform', 'default-spatial')}, ${on('max-height', 'default-spatial')}`);
      expect(value('bottom-sheet', `.mtrl-bottom-sheet--${state} .mtrl-bottom-sheet__scrim`, 'transition')).toBe(`${on('opacity', 'default-effects')}, visibility 0s`);
    }
    expect(value('bottom-sheet', '.mtrl-bottom-sheet__container', 'transition')).toBe(`${on('transform', 'fast-effects')}, max-height 0s linear 175ms`);
    expect(value('bottom-sheet', '.mtrl-bottom-sheet--expanded .mtrl-bottom-sheet__container', 'max-height')).toBe('var(--mtrl-bottom-sheet-expanded-height, calc(100% - var(--mtrl-bottom-sheet-top-clearance, var(--mtrl-bottom-sheet-top-clearance-default))))');
    expect(value('bottom-sheet', '.mtrl-bottom-sheet--partial .mtrl-bottom-sheet__container', 'max-height')).toBe('min(var(--mtrl-bottom-sheet-peek-height, 50%), 100% - var(--mtrl-bottom-sheet-top-clearance, var(--mtrl-bottom-sheet-top-clearance-default)))');
    expect(value('bottom-sheet', '.mtrl-bottom-sheet', '--mtrl-bottom-sheet-top-clearance')).toBeUndefined();
    expect(value('bottom-sheet', '.mtrl-bottom-sheet', '--mtrl-bottom-sheet-top-clearance-default')).toBe('72px');
    expect(sheets['bottom-sheet']).toMatch(/@media \(min-width: 641px\)\s*\{\s*\.mtrl-bottom-sheet\s*\{\s*--mtrl-bottom-sheet-top-clearance-default: 56px;/);
    expect(value('bottom-sheet', '.mtrl-bottom-sheet__scrim', 'transition')).toBe(`${on('opacity', 'default-effects')}, visibility 0s linear 250ms`);
  });

  test('reduced motion stops the open transitions too', () => {
    expect(reducedMotion('bottom-sheet')).toMatch(/\.mtrl-bottom-sheet--expanded \.mtrl-bottom-sheet__container[^{]*\{\s*transition: none;/);
  });
});

describe('dialog', () => {
  // material-web (dialog/internal/animations.ts) grows the surface from 35% to
  // 100% over 500ms emphasized while the dialog slides down into place, and
  // reverses it over 150ms on emphasized accelerate. Fading the dialog itself
  // as well as its overlay multiplied the two opacities: a closing dialog was
  // at 4% within 42ms, measured in Chromium on mtrl.app.
  test('the dialog grows in height from the top and slides into place', () => {
    expect(value('dialog', '.mtrl-dialog', 'transform')).toBe('translateY(-50px) scaleY(0.35)');
    expect(value('dialog', '.mtrl-dialog', 'transform-origin')).toBe('top center');
    expect(value('dialog', '.mtrl-dialog--visible', 'transform')).toBe('translateY(0) scaleY(1)');
  });

  test('it grows on emphasized over 500ms and closes on emphasized accelerate over 150ms', () => {
    expect(value('dialog', '.mtrl-dialog--visible', 'transition')).toBe('transform 500ms cubic-bezier(0.3, 0, 0, 1), opacity 50ms linear');
    expect(value('dialog', '.mtrl-dialog', 'transition')).toBe('transform 150ms cubic-bezier(0.3, 0, 0.8, 0.15), opacity 50ms linear 100ms');
  });

  test('the headline and content follow the surface, the actions last', () => {
    expect(value('dialog', '.mtrl-dialog--visible .mtrl-dialog__header, .mtrl-dialog--visible .mtrl-dialog__content', 'transition')).toBe('opacity 250ms linear 50ms');
    expect(value('dialog', '.mtrl-dialog--visible .mtrl-dialog__footer', 'transition')).toBe('opacity 300ms linear 150ms');
  });

  // The dialog is the overlay's child, so the scrim fades on its colour
  test('the scrim fades on its own colour, 500ms in and 150ms out', () => {
    expect(value('dialog', '.mtrl-dialog__overlay', 'background-color')).toBe('transparent');
    expect(value('dialog', '.mtrl-dialog__overlay--visible', 'transition')).toBe('background-color 500ms linear, visibility 0s');
    expect(value('dialog', '.mtrl-dialog__overlay', 'transition')).toBe('background-color 150ms linear, visibility 0s linear 150ms');
  });
});

describe('the sheets keep no fixed-duration curve', () => {
  test('drawer, side sheet and bottom sheet move only on springs', () => {
    // Expanded CSS puts whitespace before the brace: split the sheet into
    // selector/body rules tolerating it (the fixed-string scopes above
    // matched zero rules and guarded nothing).
    const rulesOf = (css: string): Array<{ selector: string; body: string }> =>
      [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => ({ selector: m[1].trim(), body: m[2] }));
    for (const name of ['drawer', 'side-sheet', 'bottom-sheet']) {
      // The drawer's section reveal takes the menu's fixed-duration
      // mechanism on the owner's decision (the panel's height opens the
      // rows, PR #458); the guard covers the sheet's own movement — the
      // modal sheet's transform (opening AND closing rules) and the
      // standard drawer root's width, which is what moves the standard
      // sheet.
      const scoped = name === 'drawer'
        ? rulesOf(sheets[name]).filter((rule) =>
            rule.selector.includes('.mtrl-drawer__sheet') ||
            (/\.mtrl-drawer--standard/.test(rule.selector) && /\bwidth\b/.test(rule.body)))
        : rulesOf(sheets[name]);
      const transitions = scoped.flatMap((rule) =>
        [...rule.body.matchAll(/transition:\s*([^;]+);/g)].map((m) => m[1]))
        .filter((t) => /\b(transform|opacity|width|visibility)\b/.test(t));
      if (name === 'drawer') {
        const transformTransitions = transitions.filter((t) => /\btransform\b/.test(t));
        const widthTransitions = transitions.filter((t) => /\bwidth\b/.test(t));
        expect(scoped.length, 'the drawer guard found the sheet rules it scopes').toBeGreaterThan(0);
        expect(transformTransitions.length, 'the modal sheet transform transitions are scoped (closing and opening)').toBeGreaterThanOrEqual(2);
        expect(widthTransitions.length, 'the standard root width transitions are scoped').toBeGreaterThanOrEqual(2);
      }
      for (const transition of transitions) {
        expect(transition, `${name}: ${transition.slice(0, 60)}`).not.toContain('cubic-bezier');
      }
    }
  });

  // The dialog does not move on springs at all: Compose has no dialog motion,
  // and material-web's own dialog animations are the web source for it
  test('the dialog takes material-web\'s curves, not the springs', () => {
    const transitions = Array.from(sheets.dialog.matchAll(/transition:\s*([^;]+);/g), (m) => m[1]);
    expect(transitions.some((t) => t.includes('linear('))).toBe(false);
  });
});
