# Accessibility

We target [WCAG 2.2 Level AA](https://www.w3.org/TR/WCAG22/) for material components. We use Material 3 guidance for component design and interaction. Level AA conformance depends on the complete page, including its content, colours and how the components are used. [Material 3 accessibility guidance](https://m3.material.io/foundations/accessible-design/overview) (read 2026-12-16).

## What we check

- We test keyboard navigation, focus containment and return in Chromium, Firefox and WebKit. [Modal focus check](scripts/check-modal-focus-trap.ts)
- We check text field labels, descriptions and errors in unit tests, and error alerts in Chromium, Firefox and WebKit. [Text field unit tests](test/components/text-field/accessibility.test.ts) · [Error alert check](scripts/check-text-field-error-alert.ts)
- We inspect Chromium's accessibility tree for names on icon controls and checked states on menu items. We do not publish manual screen reader test results. [Icon naming check](scripts/check-a11y-svg-f.ts) · [Menu checked-state check](scripts/check-menu-item-checked.ts)

## Known issues and reporting

We track [open accessibility issues](https://github.com/floor/material/issues?q=is%3Aissue+is%3Aopen+accessibility), including [extra tab stops on cards with slotted actions](https://github.com/floor/material/issues/1847) and [input-chip remove targets below the Material 3 width](https://github.com/floor/material/issues/1343).

For a public report, choose **Bug report** from our [issue templates](https://github.com/floor/material/issues/new/choose). Include the material version, component, browser and OS, any assistive technology and version you used, and steps to reproduce the expected and observed behaviour.

If the report involves a security vulnerability or has sensitive details you cannot share publicly, use the private reporting route in [SECURITY.md](SECURITY.md).
