# Right-to-left layouts and mixed content

[Breakpoints and adaptive controls](breakpoints.md) · [Grids, spacing and density](grids-and-spacing.md)

On an Arabic message screen, the sender starts on the right, the back arrow points right and the time sits on the left. Play a voice message and its timeline still runs from left to right. Use the reading direction for the screen and give the player its own direction.

The [Material 3 bidirectionality guide](https://m3.material.io/foundations/layout/bidirectionality-rtl) covers layout, text, icons, time and gestures. All Material 3 links on this page were read on December 23, 2026.

## Set the direction at the right boundary

Set both the language and the direction on the document when the whole page is in Arabic. For a translated part of a page, put them on that part instead.

```html
<section lang="ar" dir="rtl" aria-label="البريد الوارد">
  <article class="message">
    <strong>ليلى</strong>
    <span>رحلة إلى ليون</span>
    <time datetime="09:20">09:20</time>
  </article>
</section>
```

```css
.message {
  display: flex;
  flex-wrap: wrap;
  gap: var(--mtrl-space-100, 8px);
  padding-inline: var(--mtrl-space-200, 16px);
  text-align: start;
}
.message time {
  margin-inline-start: auto;
}
```

Keep the sender, subject and time in reading order in the DOM. The flex row follows its inherited direction. Reversing the children a second time would put the sender back on the left. The same principle applies to [spacing](https://m3.material.io/styles/spacing/overview) and the [panes of a layout](https://m3.material.io/foundations/layout/scaffold/panes). Prefer leading and trailing edges for content that should move with the language.

Set the initial direction in the HTML so server-rendered controls have the correct starting edge. If you give an overlay its own container outside this subtree, put that container in the same direction as the trigger.

## Decide which icons should turn

A leading icon moves with its label. Whether its drawing should turn depends on what the icon means. The [M3 examples for directional icons](https://m3.material.io/foundations/layout/bidirectionality-rtl) distinguish the following cases.

| Icon | What to do in RTL |
| --- | --- |
| Back, forward, send | Mirror the drawing. |
| Help | Mirror when the locale calls for it, as in Urdu or Persian. |
| Check, clock, circular refresh, playback controls | Keep the drawing upright and preserve the direction of motion. |

For a button, pair the supplied `icon` with `iconDirectional: true` in the factory or use the boolean `icon-directional` attribute on the element. Keep one source drawing. Supplying an already reversed arrow and asking the component to mirror it would reverse it twice.

The following examples use the custom elements. Register them once if the app has not already registered them.

```js
import 'material/styles/base'
import 'material/elements/css'
import { defineButton, defineSlider, defineTextField } from 'material/elements'

defineButton()
defineSlider()
defineTextField()
```

```html
<div lang="ar" dir="rtl">
  <m-button
    icon-directional
    icon='<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M20 11H7.8l5.6-5.6L12 4l-8 8 8 8 1.4-1.4L7.8 13H20z"/></svg>'>
    رجوع
  </m-button>
</div>
```

For separate leading and trailing icons, choose their directions independently. If a button switches from a directional arrow to a check, mark only the arrow. Keep the label, badge, focus indicator and hit area in the normal layout.

## Keep a player left to right

[Media controls follow the timeline](https://m3.material.io/foundations/layout/bidirectionality-rtl) even in an RTL document. An **LTR island** is a subtree with `dir="ltr"` inside that document. Put the boundary around the player controls and leave the caption in the page direction.

```html
<figure lang="ar" dir="rtl">
  <figcaption>رسالة صوتية من ليلى</figcaption>
  <div dir="ltr">
    <m-slider min="0" max="90" value="30" step="1"
              aria-label="موضع التشغيل بالثواني"></m-slider>
    <span>0:30 / 1:30</span>
  </div>
</figure>
```

The example shows the initial playback position. In a player, update the time display and playback position together. Here the minimum is on the left. Dragging right or pressing ArrowRight increases the value. A horizontal slider elsewhere on the RTL page increases toward the left.

The same technique works for a chart whose axis runs left to right, including charts in Persian and Urdu. Set `dir="rtl"` again on a nested caption if needed. Ordinary linear progress follows reading direction with a Hebrew exception, where progress stays left to right. Circular progress and clocks always turn clockwise.

## Let addresses and ordinary text use different directions

[Mixed text](https://m3.material.io/foundations/layout/bidirectionality-rtl) needs special care around punctuation and numbers. In a [text field](https://m3.material.io/components/text-fields/guidelines), the surrounding direction controls the label, icons and supporting text. The input direction controls the entry itself.

```html
<form lang="ar" dir="rtl">
  <m-text-field name="recipient" label="المستلم" type="email"
                value="rosa@example.org"></m-text-field>
  <m-text-field name="subject" label="الموضوع" input-dir="auto"
                value="رحلة إلى ليون"></m-text-field>
</form>
```

| Desired behavior | Element | Factory |
| --- | --- | --- |
| Use the type default | Omit `input-dir` | Omit `inputDir` |
| Let the browser determine direction from the value | `input-dir="auto"` | `inputDir: 'auto'` |
| Fix the value direction | `input-dir="ltr"` or `"rtl"` | `inputDir: 'ltr'` or `'rtl'` |
| Follow the surrounding field | `input-dir="inherit"` | `inputDir: 'inherit'` |

Ordinary text and multiline inputs default to automatic direction. Email, URL and telephone inputs default to LTR based on their type. Removing an explicit override restores the type default. Keep the original value intact when pasting, editing or submitting. For a received message that mixes languages, try an address, a phone number beginning with `+` and an Arabic subject with a Latin place name.

## Check the interaction as well as the layout

The [M3 guidance on gestures, navigation and time](https://m3.material.io/foundations/layout/bidirectionality-rtl) applies beyond the initial frame. Try the following with a message selected, then switch the surrounding direction while a control has focus.

| Control | What to check in RTL |
| --- | --- |
| Badge and tooltip | A default attached badge moves to top left. A top-start tooltip aligns to the trigger’s right edge. Explicit left and right placements stay physical. |
| Tabs | ArrowLeft advances to the next enabled tab. The indicator stays aligned after scrolling. |
| Time picker | On a 12-hour clock the period selector sits to the left of the digits. The 3 stays on the right of the dial. |
| Horizontal slider and carousel | ArrowLeft increases the ordinary slider and advances the carousel. Swiping the carousel to the right advances it. Check the reverse inside an LTR island. |
| Select | The leading check sits on the right. The popup follows the trigger, Enter commits the choice and Escape returns focus. |
| Floating toolbar | The horizontal tool order mirrors. A button at the trailing edge moves to the left. |

Keep the selected value, focused control and logical order stable through the direction change. Check the first paint and the upgraded controls with the same markup.
