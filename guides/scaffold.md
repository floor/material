# Scaffold

## Custom widths before upgrade

The stock page stylesheet uses the default layout breakpoints before a hand-written
`<m-scaffold>` upgrades. To set a custom breakpoint before first paint, load the
published `material/styles/scaffold` and `material/elements/preupgrade.css`
stylesheets, then put a literal container rule in the page head. A linked
stylesheet loaded after those sheets also works.

This list-detail example uses `two-pane-min-width="780"` and
`fixed-pane-width="340"` with `navigation="auto"`. The list and detail slots go
side by side at 780 px. In the 780–839 px band, the bottom navigation bar stays
visible and the leading rail stays hidden. Put these rules after the stock sheets
so the pane grid and navigation change together.

```css
@container mtrl-preupgrade-scaffold (780px <= width < 840px) {
  m-scaffold[layout="list-detail"][two-pane-min-width="780"][fixed-pane-width="340"]:not(:defined) > [slot="list"] {
    display: block;
    flex: 0 0 340px;
    margin-inline: var(--mtrl-scaffold-margin-start) 24px;
    grid-column: 2;
    inline-size: 340px;
  }

  m-scaffold[layout="list-detail"][two-pane-min-width="780"][fixed-pane-width="340"]:not(:defined) > [slot="detail"] {
    display: block;
    flex: 1 1 0;
    margin-inline: 0 var(--mtrl-scaffold-margin-end);
    grid-column: 3;
  }

  m-scaffold[layout="list-detail"][two-pane-min-width="780"][fixed-pane-width="340"][navigation="auto"]:not(:defined) > [slot="leading"] {
    display: none;
  }

  m-scaffold[layout="list-detail"][two-pane-min-width="780"][fixed-pane-width="340"][navigation="auto"]:not(:defined) > [slot="bottom"] {
    display: block;
  }
}
```

The query follows the scaffold's container width. Its margins and grid columns
respect direction inherited from CSS. Keep the lengths in the query literal and
match the attribute values exactly, including their spelling. To adapt this
example, check the bands where your pane count, pane width or navigation mode
differs from the stock styles, and supply rules for those bands. Use
`:not([fixed-pane-width])` to scope a rule to markup that omits that attribute.

The rules stop applying when the element is defined, and the scaffold then uses
its normal layout. This example covers the indicated list-detail band. Other
layouts need their own rules, and stock pre-upgrade rail height and split-pane
bottom-bar position can still differ from the defined element.
