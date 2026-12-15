// Only the elements used by the nine live cards, plus their shadow styles.
import { defineCard, defineButton, defineIconButton, defineButtonGroup, defineSplitButton, defineFabMenu, defineLoadingIndicator, defineToolbar, defineProgress, defineCarousel, defineDatepicker, defineTimepicker } from 'material/elements';
import 'material/elements/css/card';
import 'material/elements/css/button-group';
import 'material/elements/css/split-button';
import 'material/elements/css/fab-menu';
import 'material/elements/css/loading-indicator';
import 'material/elements/css/toolbar';
import 'material/elements/css/progress';
import 'material/elements/css/carousel';
import 'material/elements/css/datepicker';
import 'material/elements/css/timepicker';
for (const define of [defineCard, defineButton, defineIconButton, defineButtonGroup, defineSplitButton, defineFabMenu, defineLoadingIndicator, defineToolbar, defineProgress, defineCarousel, defineDatepicker, defineTimepicker]) define();
// Native title links retain modified-click, keyboard, and no-script navigation.
// A card's lower region is one link; its live demo remains independently usable.
document.querySelector('[data-open-time]')?.addEventListener('click', () => document.querySelector('m-timepicker').show());
