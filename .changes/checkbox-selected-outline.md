Section: Fixed

**Checkbox.** Selected boxes use the filled shape without an outline by default, including when disabled, matching the 0 dp width in Compose [CheckboxTokens.kt:122–135 at `08ec699d`](https://github.com/androidx/androidx/blob/08ec699d5ada44a374a61c892f3701e941916a0f/compose/material3/material3/src/commonMain/kotlin/androidx/compose/material3/tokens/CheckboxTokens.kt#L122-L135). The 3.16 compatibility stylesheet restores the 2 px outline, and forced colours retain the visible outline.
