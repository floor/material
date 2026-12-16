// src/components/card/card.ts
import { pipe } from '../../core/compose/pipe';
import { createBase, withElement } from '../../core/compose/component';
import type { ElementComponent } from '../../core/compose/component';
import { withEvents } from '../../core/compose/features/events';
import { withVariant } from '../../core/compose/features/variant';
import { withRipple } from '../../core/compose/features/ripple';
import { withLifecycle } from '../../core/compose/features/lifecycle';
import { getCleanup } from '../../core/compose/cleanup';
import { compat } from '../../compat/hooks';
import { PREFIX } from '../../core/config';
import { createCardLink } from "./link";
import { withAPI } from './api';
import { NESTED_ACTION_SELECTOR } from './content';
import { CardComponent, CardConfig } from './types';
import { 
  createBaseConfig, 
  getElementConfig, 
  getApiConfig, 
  withInteractiveBehavior,
  processInlineConfig,
  applyInlineConfiguration
} from './config';

/**
 * Keeps the wave for the card's own press. The ripple starts one for every
 * pointerdown that reaches the card's root, and two kinds are not the card's:
 * a press on a child action of a card that promotes its child actions (the
 * child owns that click, as the card's click forwarding has it), and any press
 * while the card is disabled, which a descendant that takes pointer events
 * still sends up. This listener is added after the ripple's, so it runs after
 * it in the same dispatch, and takes back the wave just started before
 * anything is painted.
 */
const withOwnPress = (config: CardConfig) => <C extends ElementComponent>(component: C): C => {
  const rippled = withRipple({ ...config, ripple: true })(component);
  const { element, ripple } = rippled;
  const refuse = (event: Event): void => {
    const disabled =
      element.getAttribute('aria-disabled') === 'true' ||
      element.classList.contains(`${component.getClass('card')}--state-disabled`);
    const childAction =
      config.promoteChildActions &&
      ((event.target as Element).closest?.(NESTED_ACTION_SELECTOR) || element) !== element;
    if (disabled || childAction) {
      element.querySelector(`:scope > .${PREFIX}-ripple`)?.lastElementChild?.remove();
    }
  };
  element.addEventListener('pointerdown', refuse);
  const cleanup = getCleanup(component);
  cleanup.add(() => element.removeEventListener('pointerdown', refuse));
  if (config.ripple === undefined && compat) cleanup.add(compat.cardRipple(element, ripple, refuse));
  return rippled;
};

/**
 * Creates a new Card component following Material Design 3 principles.
 * 
 * Material Design 3 Cards are surfaces that display content and actions about a single topic.
 * Cards can contain text, media, and UI controls. They provide entry points to more 
 * detailed information and can include interactive elements.
 * 
 * @param {CardConfig} config - Card configuration object
 * @returns {CardComponent} Card component instance with the following API methods:
 * - `addContent(contentElement)`: Adds content to the card
 * - `setHeader(headerElement)`: Sets the card header
 * - `addMedia(mediaElement, position)`: Adds media to the card
 * - `setActions(actionsElement)`: Sets the card actions section
 * - `makeDraggable(dragStartCallback)`: Makes the card draggable
 * - `focus()`: Sets focus to the card
 * - `destroy()`: Destroys the card component and removes event listeners
 * 
 * @throws {Error} Throws an error if card creation fails
 * @category Components
 * @example
 * ```typescript
 * // Create a basic card
 * const card = createCard({
 *   variant: 'elevated',
 *   header: {
 *     title: 'Card Title',
 *     subtitle: 'Secondary text'
 *   },
 *   content: {
 *     text: 'Card content goes here.'
 *   }
 * });
 * 
 * // Create an interactive card with actions
 * const cardWithActions = createCard({
 *   variant: 'filled',
 *   interactive: true,
 *   header: { title: 'Interactive Card' },
 *   content: { text: 'Click the buttons below.' },
 *   buttons: [
 *     { text: 'Action 1', variant: 'text' },
 *     { text: 'Action 2', variant: 'filled' }
 *   ]
 * });
 * 
 * // Card with media
 * const mediaCard = createCard({
 *   media: {
 *     src: '/path/to/image.jpg',
 *     alt: 'Descriptive alt text',
 *     aspectRatio: '16:9'
 *   },
 *   header: { title: 'Media Card' }
 * });
 * 
 * // Using API methods
 * const card = createCard();
 * const content = document.createElement('div');
 * content.className = 'mtrl-card__content';
 * content.textContent = 'Added programmatically';
 * card.addContent(content);
 * card.makeDraggable();
 *
 * // Loading card composition (createCard + createProgress)
 * const progress = createProgress({ variant: 'linear', indeterminate: true, ariaLabel: 'Loading article' });
 * const loadingBody = createCardContent({ children: [progress.element] });
 * const loadingCard = createCard({
 *   variant: 'outlined',
 *   header: { title: 'Daily briefing', subtitle: 'Fetching latest updates' },
 *   aria: { busy: 'true' },
 * });
 * loadingCard.addContent(loadingBody);
 *
 * // Expandable card composition (createCard + plain createIconButton, WAI-ARIA APG disclosure pattern)
 * const expandMore = '<svg viewBox="0 0 24 24"><path fill="currentColor" d="M7.41 8.59 12 13.17l4.59-4.58L18 10l-6 6-6-6z"/></svg>';
 * const expandLess = '<svg viewBox="0 0 24 24"><path fill="currentColor" d="M7.41 15.41 12 10.83l4.59 4.58L18 14l-6-6-6 6z"/></svg>';
 * const details = createCardContent({ text: 'Expanded details section.' });
 * details.id = 'trip-card-details';
 * details.hidden = true;
 * const expandButton = createIconButton({
 *   icon: expandMore,
 *   ariaLabel: 'Trip details',
 * });
 * expandButton.element.setAttribute('aria-expanded', 'false');
 * expandButton.element.setAttribute('aria-controls', details.id);
 * expandButton.on('click', () => {
 *   const expanded = details.hidden;
 *   details.hidden = !expanded;
 *   expandButton.element.setAttribute('aria-expanded', String(expanded));
 *   expandButton.setIcon(expanded ? expandLess : expandMore);
 * });
 * const expandableCard = createCard({ variant: 'elevated', content: { text: 'Summary' } });
 * expandableCard.setHeader(createCardHeader({ title: 'Trip summary', action: expandButton.element }));
 * expandableCard.addContent(details);
 * ```
 */
const createCard = (config: CardConfig = {}): CardComponent => {
  // Process inline configuration (map shorthand properties)
  const processedConfig = processInlineConfig(config);
  const baseConfig = createBaseConfig(processedConfig);

  try {
    // Create the core card component
    const card = pipe(
      createBase,
      withEvents(),
      withElement(getElementConfig(baseConfig)),
      withVariant(baseConfig),
      // A clickable card is a button, and its press is the ripple, unless
      // `ripple: false` keeps the static pressed layer. withRipple mounts
      // nothing unless the config asks for it: clickable is the request.
      baseConfig.href === undefined && baseConfig.clickable && baseConfig.ripple !== false
        ? withOwnPress(baseConfig)
        : <C extends ElementComponent>(c: C): C => c,
      withLifecycle(),
      withInteractiveBehavior,
      comp => withAPI({ ...getApiConfig(comp), config: baseConfig })(comp)
    )(baseConfig);
    
    createCardLink(card);

    // Apply any inline configuration
    applyInlineConfiguration(card, processedConfig);
    
    return card;
  } catch (error) {
    console.error('Card creation error:', error instanceof Error ? error.message : String(error));
    throw new Error(`Failed to create card: ${error instanceof Error ? error.message : String(error)}`);
  }
};

export default createCard;