"""Audited mapping of the 203 pending text-fields rows to select-field-parity:check.

The 203 rows are the 202 md.comp.{filled,outlined}-select.* tokens plus
md.comp.text-fields.supporting-text.type that the md3.io export reported as
notYetMeasured after #2105 removed select from the conformance matrix.

Each mapped token is checked row by row against the FieldSnapshot, states, and
variants that browser-checks/select-field-parity.pw.ts actually compares.  Only
tokens whose property is genuinely read by that check are mapped, and only when
the analogous text-field matrix row is green (spec status match) and the parity
variant is covered.  Directly asserted select values, honest not-implemented and
not-applicable classifications, and everything else notYetMeasured with an
explicit reason stay separate.  The parity gate is fail-closed: if the check
registration, source, or snapshot fields are removed, or a source row is red or
missing, mapped rows fall back to notYetMeasured.
"""
import json
import os
import re

PARITY_CHECK = "select-field-parity:check"
PARITY_SCRIPT = "browser-checks/select-field-parity.pw.ts"
PARITY_COMMAND = "bunx --bun playwright test browser-checks/select-field-parity.pw.ts"
PARITY_GROUP_BROWSERS = 'browsers: "chromium firefox webkit"'

PARITY_MAPPED = {
    'md.comp.filled-select.menu.cascading-menu-indicator.icon.color': {'row': 'menu/m3/menu/cascading-menu-indicator/icon/color', 'variant': 'baseline popup', 'state': 'rest', 'probe': 'subArrowColor'},
    'md.comp.filled-select.menu.cascading-menu-indicator.icon.size': {'row': 'menu/m3/menu/cascading-menu-indicator/icon/size', 'variant': 'baseline popup', 'state': 'rest', 'probe': 'subArrowWidth/Height'},
    'md.comp.filled-select.menu.container.color': {'row': 'menu/container-colour/baseline', 'variant': 'baseline popup', 'state': 'rest', 'probe': 'containerBg'},
    'md.comp.filled-select.menu.container.elevation': {'row': 'menu/container-elevation/baseline/rest', 'variant': 'baseline popup', 'state': 'rest', 'probe': 'containerShadow'},
    'md.comp.filled-select.menu.container.shadow-color': {'row': 'menu/m3/menu/container/shadow-color', 'variant': 'baseline popup', 'state': 'rest', 'probe': 'containerShadow colour'},
    'md.comp.filled-select.menu.container.shape': {'row': 'menu/container-corner/baseline', 'variant': 'baseline popup', 'state': 'rest', 'probe': 'containerRadius'},
    'md.comp.filled-select.menu.divider.color': {'row': 'menu/m3/menu/divider/color', 'variant': 'baseline popup', 'state': 'rest', 'probe': 'dividerBg'},
    'md.comp.filled-select.menu.divider.height': {'row': 'menu/divider-height/baseline/rest', 'variant': 'baseline popup', 'state': 'rest', 'probe': 'dividerHeight'},
    'md.comp.filled-select.menu.list-item.container.height': {'row': 'menu/m3/menu/list-item/container/height', 'variant': 'baseline popup', 'state': 'rest', 'probe': 'itemHeight'},
    'md.comp.filled-select.menu.list-item.label-text.color': {'row': 'menu/m3/menu/list-item/label-text/color', 'variant': 'baseline popup', 'state': 'rest', 'probe': 'labelColor'},
    'md.comp.filled-select.menu.list-item.label-text.font': {'row': 'menu/m3/menu/list-item/label-text/font', 'variant': 'baseline popup', 'state': 'rest', 'probe': 'labelFont'},
    'md.comp.filled-select.menu.list-item.label-text.line-height': {'row': 'menu/m3/menu/list-item/label-text/line-height', 'variant': 'baseline popup', 'state': 'rest', 'probe': 'labelLineHeight'},
    'md.comp.filled-select.menu.list-item.label-text.size': {'row': 'menu/m3/menu/list-item/label-text/size', 'variant': 'baseline popup', 'state': 'rest', 'probe': 'labelSize'},
    'md.comp.filled-select.menu.list-item.label-text.tracking': {'row': 'menu/m3/menu/list-item/label-text/tracking', 'variant': 'baseline popup', 'state': 'rest', 'probe': 'labelTracking'},
    'md.comp.filled-select.menu.list-item.label-text.weight': {'row': 'menu/m3/menu/list-item/label-text/weight', 'variant': 'baseline popup', 'state': 'rest', 'probe': 'labelWeight'},
    'md.comp.filled-select.menu.list-item.with-leading-icon.leading-icon.color': {'row': 'menu/leading-icon-colour/baseline/rest', 'variant': 'baseline popup', 'state': 'rest', 'probe': 'leadIconColor'},
    'md.comp.filled-select.menu.list-item.with-leading-icon.leading-icon.size': {'row': 'menu/m3/menu/list-item/with-leading-icon/leading-icon/size', 'variant': 'baseline popup', 'state': 'rest', 'probe': 'leadIconWidth/Height'},
    'md.comp.filled-select.text-field.active-indicator.color': {'row': 'text-field/active-indicator-colour/filled/rest', 'variant': 'baseline', 'state': 'rest', 'probe': 'input.borderBottomColor/indicator.backgroundColor (baseline)'},
    'md.comp.filled-select.text-field.active-indicator.height': {'row': 'text-field/active-indicator-height/filled/rest', 'variant': 'baseline', 'state': 'rest', 'probe': 'input.borderBottomWidth/indicator.height (baseline)'},
    'md.comp.filled-select.text-field.container.color': {'row': 'text-field/container-colour/filled/rest', 'variant': 'baseline', 'state': 'rest', 'probe': 'input.backgroundColor'},
    'md.comp.filled-select.text-field.container.height': {'row': 'text-field/height/filled', 'variant': 'filled', 'state': 'rest', 'probe': 'input.height'},
    'md.comp.filled-select.text-field.container.shape': {'row': 'text-field/container-shape/filled/rest', 'variant': 'baseline', 'state': 'rest', 'probe': 'input border radii'},
    'md.comp.filled-select.text-field.disabled.active-indicator.color': {'row': 'text-field/active-indicator-colour/filled/disabled', 'variant': 'filled', 'state': 'disabled', 'probe': 'input.borderBottomColor/indicator.backgroundColor'},
    'md.comp.filled-select.text-field.disabled.active-indicator.height': {'row': 'text-field/active-indicator-height/filled/disabled', 'variant': 'baseline', 'state': 'disabled', 'probe': 'input.borderBottomWidth (baseline disabled)'},
    'md.comp.filled-select.text-field.disabled.active-indicator.opacity': {'row': 'text-field/active-indicator-opacity/filled/disabled', 'variant': 'filled', 'state': 'disabled', 'probe': 'indicator.opacity/input.borderBottomColor alpha'},
    'md.comp.filled-select.text-field.disabled.container.color': {'row': 'text-field/container-colour/filled/disabled', 'variant': 'filled', 'state': 'disabled', 'probe': 'input.backgroundColor'},
    'md.comp.filled-select.text-field.disabled.container.opacity': {'row': 'text-field/container-opacity/filled/disabled', 'variant': 'baseline', 'state': 'disabled', 'probe': 'input.backgroundColor alpha'},
    'md.comp.filled-select.text-field.disabled.input-text.color': {'row': 'text-field/input-colour/filled/disabled', 'variant': 'filled', 'state': 'disabled', 'probe': 'input.color'},
    'md.comp.filled-select.text-field.disabled.input-text.opacity': {'row': 'text-field/input-opacity/filled/disabled', 'variant': 'filled', 'state': 'disabled', 'probe': 'input.color alpha'},
    'md.comp.filled-select.text-field.disabled.label-text.color': {'row': 'text-field/label-colour/filled/disabled', 'variant': 'filled', 'state': 'disabled', 'probe': 'label.color'},
    'md.comp.filled-select.text-field.disabled.label-text.opacity': {'row': 'text-field/label-opacity/filled/disabled', 'variant': 'filled', 'state': 'disabled', 'probe': 'label.opacity'},
    'md.comp.filled-select.text-field.disabled.supporting-text.color': {'row': 'text-field/supporting-colour/filled/disabled', 'variant': 'filled', 'state': 'disabled', 'probe': 'supporting.color'},
    'md.comp.filled-select.text-field.disabled.supporting-text.opacity': {'row': 'text-field/supporting-opacity/filled/disabled', 'variant': 'filled', 'state': 'disabled', 'probe': 'supporting.opacity'},
    'md.comp.filled-select.text-field.disabled.trailing-icon.color': {'row': 'text-field/trailing-icon-colour/filled/disabled', 'variant': 'filled', 'state': 'disabled', 'probe': 'trailing.color'},
    'md.comp.filled-select.text-field.disabled.trailing-icon.opacity': {'row': 'text-field/trailing-icon-opacity/filled/disabled', 'variant': 'filled', 'state': 'disabled', 'probe': 'trailing.opacity'},
    'md.comp.filled-select.text-field.error.active-indicator.color': {'row': 'text-field/active-indicator-colour/filled/error', 'variant': 'filled', 'state': 'error', 'probe': 'input.borderBottomColor/indicator.backgroundColor'},
    'md.comp.filled-select.text-field.error.focus.active-indicator.color': {'row': 'text-field/active-indicator-colour/filled/error-focus', 'variant': 'filled', 'state': 'error-focus', 'probe': 'input.borderBottomColor/indicator.backgroundColor'},
    'md.comp.filled-select.text-field.error.focus.input-text.color': {'row': 'text-field/input-colour/filled/error-focus', 'variant': 'filled', 'state': 'error-focus', 'probe': 'input.color'},
    'md.comp.filled-select.text-field.error.focus.label-text.color': {'row': 'text-field/label-colour/filled/error-focus', 'variant': 'filled', 'state': 'error-focus', 'probe': 'label.color'},
    'md.comp.filled-select.text-field.error.focus.supporting-text.color': {'row': 'text-field/supporting-colour/filled/error-focus', 'variant': 'filled', 'state': 'error-focus', 'probe': 'supporting.color'},
    'md.comp.filled-select.text-field.error.focus.trailing-icon.color': {'row': 'text-field/trailing-icon-colour/filled/error-focus', 'variant': 'filled', 'state': 'error-focus', 'probe': 'trailing.color'},
    'md.comp.filled-select.text-field.error.hover.active-indicator.color': {'row': 'text-field/active-indicator-colour/filled/error-hover', 'variant': 'filled', 'state': 'error-hover', 'probe': 'input.borderBottomColor/indicator.backgroundColor'},
    'md.comp.filled-select.text-field.error.hover.input-text.color': {'row': 'text-field/input-colour/filled/error-hover', 'variant': 'filled', 'state': 'error-hover', 'probe': 'input.color'},
    'md.comp.filled-select.text-field.error.hover.label-text.color': {'row': 'text-field/label-colour/filled/error-hover', 'variant': 'filled', 'state': 'error-hover', 'probe': 'label.color'},
    'md.comp.filled-select.text-field.error.hover.state-layer.color': {'row': 'text-field/m3/filled-text-field/error/hover/state-layer/color', 'variant': 'filled', 'state': 'error-hover', 'probe': '3.16 compat error-hover backgroundImage colour on-surface + opacity 0.08'},
    'md.comp.filled-select.text-field.error.hover.state-layer.opacity': {'row': 'text-field/m3/filled-text-field/error/hover/state-layer/opacity', 'variant': 'filled', 'state': 'error-hover', 'probe': '3.16 compat error-hover backgroundImage colour on-surface + opacity 0.08'},
    'md.comp.filled-select.text-field.error.hover.supporting-text.color': {'row': 'text-field/supporting-colour/filled/error-hover', 'variant': 'filled', 'state': 'error-hover', 'probe': 'supporting.color'},
    'md.comp.filled-select.text-field.error.hover.trailing-icon.color': {'row': 'text-field/trailing-icon-colour/filled/error-hover', 'variant': 'filled', 'state': 'error-hover', 'probe': 'trailing.color'},
    'md.comp.filled-select.text-field.error.input-text.color': {'row': 'text-field/input-colour/filled/error', 'variant': 'filled', 'state': 'error', 'probe': 'input.color'},
    'md.comp.filled-select.text-field.error.label-text.color': {'row': 'text-field/label-colour/filled/error', 'variant': 'filled', 'state': 'error', 'probe': 'label.color'},
    'md.comp.filled-select.text-field.error.supporting-text.color': {'row': 'text-field/supporting-colour/filled/error', 'variant': 'filled', 'state': 'error', 'probe': 'supporting.color'},
    'md.comp.filled-select.text-field.error.trailing-icon.color': {'row': 'text-field/trailing-icon-colour/filled/error', 'variant': 'filled', 'state': 'error', 'probe': 'trailing.color'},
    'md.comp.filled-select.text-field.focus.active-indicator.color': {'row': 'text-field/active-indicator-colour/filled/focus', 'variant': 'filled', 'state': 'focus', 'probe': 'input.borderBottomColor/indicator.backgroundColor'},
    'md.comp.filled-select.text-field.focus.active-indicator.height': {'row': 'text-field/active-indicator-height/filled/focus', 'variant': 'baseline', 'state': 'focus', 'probe': 'indicator.height (baseline variant)'},
    'md.comp.filled-select.text-field.focus.input-text.color': {'row': 'text-field/input-colour/filled/focus', 'variant': 'filled', 'state': 'focus', 'probe': 'input.color'},
    'md.comp.filled-select.text-field.focus.label-text.color': {'row': 'text-field/label-colour/filled/focus', 'variant': 'baseline', 'state': 'focus', 'probe': 'label.color (baseline)'},
    'md.comp.filled-select.text-field.focus.supporting-text.color': {'row': 'text-field/supporting-colour/filled/focus', 'variant': 'filled', 'state': 'focus', 'probe': 'supporting.color'},
    'md.comp.filled-select.text-field.hover.active-indicator.color': {'row': 'text-field/active-indicator-colour/filled/hover', 'variant': 'baseline', 'state': 'hover', 'probe': 'input.borderBottomColor (baseline)'},
    'md.comp.filled-select.text-field.hover.active-indicator.height': {'row': 'text-field/active-indicator-height/filled/hover', 'variant': 'baseline', 'state': 'hover', 'probe': 'input.borderBottomWidth (baseline)'},
    'md.comp.filled-select.text-field.hover.input-text.color': {'row': 'text-field/input-colour/filled/hover', 'variant': 'filled', 'state': 'hover', 'probe': 'input.color'},
    'md.comp.filled-select.text-field.hover.state-layer.color': {'row': 'text-field/m3/filled-text-field/hover/state-layer/color', 'variant': 'filled', 'state': 'hover', 'probe': 'input.backgroundImage'},
    'md.comp.filled-select.text-field.hover.state-layer.opacity': {'row': 'text-field/m3/filled-text-field/hover/state-layer/opacity', 'variant': 'filled', 'state': 'hover', 'probe': 'input.backgroundImage'},
    'md.comp.filled-select.text-field.hover.supporting-text.color': {'row': 'text-field/supporting-colour/filled/hover', 'variant': 'filled', 'state': 'hover', 'probe': 'supporting.color'},
    'md.comp.filled-select.text-field.hover.trailing-icon.color': {'row': 'text-field/trailing-icon-colour/filled/hover', 'variant': 'filled', 'state': 'hover', 'probe': 'trailing.color'},
    'md.comp.filled-select.text-field.input-text.color': {'row': 'text-field/input-colour/filled/rest', 'variant': 'filled', 'state': 'rest', 'probe': 'input.color'},
    'md.comp.filled-select.text-field.input-text.font': {'row': 'text-field/m3/filled-text-field/input-text/font', 'variant': 'filled', 'state': 'rest', 'probe': 'input.fontFamily'},
    'md.comp.filled-select.text-field.input-text.line-height': {'row': 'text-field/m3/filled-text-field/input-text/line-height', 'variant': 'filled', 'state': 'rest', 'probe': 'input.lineHeight'},
    'md.comp.filled-select.text-field.input-text.size': {'row': 'text-field/m3/filled-text-field/input-text/size', 'variant': 'filled', 'state': 'rest', 'probe': 'input.fontSize'},
    'md.comp.filled-select.text-field.input-text.tracking': {'row': 'text-field/m3/filled-text-field/input-text/tracking', 'variant': 'filled', 'state': 'rest', 'probe': 'input.letterSpacing'},
    'md.comp.filled-select.text-field.input-text.weight': {'row': 'text-field/m3/filled-text-field/input-text/weight', 'variant': 'filled', 'state': 'rest', 'probe': 'input.fontWeight'},
    'md.comp.filled-select.text-field.label-text.color': {'row': 'text-field/label-colour/filled/rest', 'variant': 'filled', 'state': 'rest', 'probe': 'label.color'},
    'md.comp.filled-select.text-field.label-text.font': {'row': 'text-field/m3/filled-text-field/label-text/font', 'variant': 'filled', 'state': 'rest', 'probe': 'label.fontFamily'},
    'md.comp.filled-select.text-field.label-text.line-height': {'row': 'text-field/m3/filled-text-field/label-text/line-height', 'variant': 'filled', 'state': 'rest', 'probe': 'label.lineHeight'},
    'md.comp.filled-select.text-field.label-text.populated.line-height': {'row': 'text-field/m3/filled-text-field/label-text/populated/line-height', 'variant': 'filled', 'state': 'populated', 'probe': '3.16 compat label.paintedLineHeight via transformScale'},
    'md.comp.filled-select.text-field.label-text.populated.size': {'row': 'text-field/m3/filled-text-field/label-text/populated/size', 'variant': 'filled', 'state': 'populated', 'probe': '3.16 compat label.paintedFontSize via transformScale'},
    'md.comp.filled-select.text-field.label-text.size': {'row': 'text-field/m3/filled-text-field/label-text/size', 'variant': 'filled', 'state': 'rest', 'probe': 'label.fontSize'},
    'md.comp.filled-select.text-field.label-text.tracking': {'row': 'text-field/m3/filled-text-field/label-text/tracking', 'variant': 'filled', 'state': 'rest', 'probe': 'label.letterSpacing'},
    'md.comp.filled-select.text-field.label-text.weight': {'row': 'text-field/m3/filled-text-field/label-text/weight', 'variant': 'filled', 'state': 'rest', 'probe': 'label.fontWeight'},
    'md.comp.filled-select.text-field.supporting-text.color': {'row': 'text-field/supporting-colour/filled/rest', 'variant': 'filled', 'state': 'rest', 'probe': 'supporting.color'},
    'md.comp.filled-select.text-field.supporting-text.font': {'row': 'text-field/m3/filled-text-field/supporting-text/font', 'variant': 'filled', 'state': 'rest', 'probe': 'supporting.fontFamily'},
    'md.comp.filled-select.text-field.supporting-text.line-height': {'row': 'text-field/m3/filled-text-field/supporting-text/line-height', 'variant': 'baseline', 'state': 'rest', 'probe': 'supporting.lineHeight (baseline)'},
    'md.comp.filled-select.text-field.supporting-text.size': {'row': 'text-field/m3/filled-text-field/supporting-text/size', 'variant': 'baseline', 'state': 'rest', 'probe': 'supporting.fontSize'},
    'md.comp.filled-select.text-field.supporting-text.tracking': {'row': 'text-field/m3/filled-text-field/supporting-text/tracking', 'variant': 'baseline', 'state': 'rest', 'probe': 'supporting.letterSpacing'},
    'md.comp.filled-select.text-field.supporting-text.weight': {'row': 'text-field/m3/filled-text-field/supporting-text/weight', 'variant': 'baseline', 'state': 'rest', 'probe': 'supporting.fontWeight'},
    'md.comp.filled-select.text-field.trailing-icon.color': {'row': 'text-field/trailing-icon-colour/filled/rest', 'variant': 'filled', 'state': 'rest', 'probe': 'trailing.color'},
    'md.comp.filled-select.text-field.trailing-icon.size': {'row': 'text-field/trailing-icon-size/filled/rest', 'variant': 'filled', 'state': 'rest', 'probe': 'trailing.width/height'},
    'md.comp.outlined-select.menu.cascading-menu-indicator.icon.color': {'row': 'menu/m3/menu/cascading-menu-indicator/icon/color', 'variant': 'baseline popup', 'state': 'rest', 'probe': 'subArrowColor'},
    'md.comp.outlined-select.menu.cascading-menu-indicator.icon.size': {'row': 'menu/m3/menu/cascading-menu-indicator/icon/size', 'variant': 'baseline popup', 'state': 'rest', 'probe': 'subArrowWidth/Height'},
    'md.comp.outlined-select.menu.container.color': {'row': 'menu/container-colour/baseline', 'variant': 'baseline popup', 'state': 'rest', 'probe': 'containerBg'},
    'md.comp.outlined-select.menu.container.elevation': {'row': 'menu/container-elevation/baseline/rest', 'variant': 'baseline popup', 'state': 'rest', 'probe': 'containerShadow'},
    'md.comp.outlined-select.menu.container.shadow-color': {'row': 'menu/m3/menu/container/shadow-color', 'variant': 'baseline popup', 'state': 'rest', 'probe': 'containerShadow colour'},
    'md.comp.outlined-select.menu.container.shape': {'row': 'menu/container-corner/baseline', 'variant': 'baseline popup', 'state': 'rest', 'probe': 'containerRadius'},
    'md.comp.outlined-select.menu.divider.color': {'row': 'menu/m3/menu/divider/color', 'variant': 'baseline popup', 'state': 'rest', 'probe': 'dividerBg'},
    'md.comp.outlined-select.menu.divider.height': {'row': 'menu/divider-height/baseline/rest', 'variant': 'baseline popup', 'state': 'rest', 'probe': 'dividerHeight'},
    'md.comp.outlined-select.menu.list-item.container.height': {'row': 'menu/m3/menu/list-item/container/height', 'variant': 'baseline popup', 'state': 'rest', 'probe': 'itemHeight'},
    'md.comp.outlined-select.menu.list-item.label-text.color': {'row': 'menu/m3/menu/list-item/label-text/color', 'variant': 'baseline popup', 'state': 'rest', 'probe': 'labelColor'},
    'md.comp.outlined-select.menu.list-item.label-text.font': {'row': 'menu/m3/menu/list-item/label-text/font', 'variant': 'baseline popup', 'state': 'rest', 'probe': 'labelFont'},
    'md.comp.outlined-select.menu.list-item.label-text.line-height': {'row': 'menu/m3/menu/list-item/label-text/line-height', 'variant': 'baseline popup', 'state': 'rest', 'probe': 'labelLineHeight'},
    'md.comp.outlined-select.menu.list-item.label-text.size': {'row': 'menu/m3/menu/list-item/label-text/size', 'variant': 'baseline popup', 'state': 'rest', 'probe': 'labelSize'},
    'md.comp.outlined-select.menu.list-item.label-text.tracking': {'row': 'menu/m3/menu/list-item/label-text/tracking', 'variant': 'baseline popup', 'state': 'rest', 'probe': 'labelTracking'},
    'md.comp.outlined-select.menu.list-item.label-text.weight': {'row': 'menu/m3/menu/list-item/label-text/weight', 'variant': 'baseline popup', 'state': 'rest', 'probe': 'labelWeight'},
    'md.comp.outlined-select.menu.list-item.with-leading-icon.leading-icon.color': {'row': 'menu/leading-icon-colour/baseline/rest', 'variant': 'baseline popup', 'state': 'rest', 'probe': 'leadIconColor'},
    'md.comp.outlined-select.menu.list-item.with-leading-icon.leading-icon.size': {'row': 'menu/m3/menu/list-item/with-leading-icon/leading-icon/size', 'variant': 'baseline popup', 'state': 'rest', 'probe': 'leadIconWidth/Height'},
    'md.comp.outlined-select.text-field.container.height': {'row': 'text-field/height/outlined', 'variant': 'outlined', 'state': 'rest', 'probe': 'input.height'},
    'md.comp.outlined-select.text-field.container.shape': {'row': 'text-field/corner/outlined', 'variant': 'outlined baseline-3.16', 'state': 'rest', 'probe': '3.16 compat outline.leadingRadius'},
    'md.comp.outlined-select.text-field.disabled.input-text.color': {'row': 'text-field/input-colour/outlined/disabled', 'variant': 'outlined', 'state': 'disabled', 'probe': 'input.color'},
    'md.comp.outlined-select.text-field.disabled.input-text.opacity': {'row': 'text-field/input-opacity/outlined/disabled', 'variant': 'outlined', 'state': 'disabled', 'probe': 'input.color alpha'},
    'md.comp.outlined-select.text-field.disabled.label-text.color': {'row': 'text-field/label-colour/outlined/disabled', 'variant': 'outlined', 'state': 'disabled', 'probe': 'label.color'},
    'md.comp.outlined-select.text-field.disabled.label-text.opacity': {'row': 'text-field/label-opacity/outlined/disabled', 'variant': 'outlined', 'state': 'disabled', 'probe': 'label.opacity'},
    'md.comp.outlined-select.text-field.disabled.outline.color': {'row': 'text-field/outline-colour/outlined/disabled', 'variant': 'outlined', 'state': 'disabled', 'probe': 'outline.notchBorderTopColor'},
    'md.comp.outlined-select.text-field.disabled.outline.opacity': {'row': 'text-field/outline-opacity/outlined/disabled', 'variant': 'outlined', 'state': 'disabled', 'probe': 'outline.notchBorderTopColor alpha'},
    'md.comp.outlined-select.text-field.disabled.outline.width': {'row': 'text-field/outline-width/outlined/disabled', 'variant': 'outlined', 'state': 'disabled', 'probe': 'outline.notchBorderTopWidth'},
    'md.comp.outlined-select.text-field.disabled.supporting-text.color': {'row': 'text-field/supporting-colour/outlined/disabled', 'variant': 'outlined', 'state': 'disabled', 'probe': 'supporting.color'},
    'md.comp.outlined-select.text-field.disabled.supporting-text.opacity': {'row': 'text-field/supporting-opacity/outlined/disabled', 'variant': 'outlined', 'state': 'disabled', 'probe': 'supporting.opacity'},
    'md.comp.outlined-select.text-field.disabled.trailing-icon.color': {'row': 'text-field/trailing-icon-colour/outlined/disabled', 'variant': 'outlined', 'state': 'disabled', 'probe': 'trailing.color'},
    'md.comp.outlined-select.text-field.disabled.trailing-icon.opacity': {'row': 'text-field/trailing-icon-opacity/outlined/disabled', 'variant': 'outlined', 'state': 'disabled', 'probe': 'trailing.opacity'},
    'md.comp.outlined-select.text-field.error.focus.input-text.color': {'row': 'text-field/input-colour/outlined/error-focus', 'variant': 'outlined', 'state': 'error-focus', 'probe': 'input.color'},
    'md.comp.outlined-select.text-field.error.focus.label-text.color': {'row': 'text-field/label-colour/outlined/error-focus', 'variant': 'outlined', 'state': 'error-focus', 'probe': 'label.color'},
    'md.comp.outlined-select.text-field.error.focus.outline.color': {'row': 'text-field/outline-colour/outlined/error-focus', 'variant': 'outlined', 'state': 'error-focus', 'probe': 'outline.notchBorderTopColor'},
    'md.comp.outlined-select.text-field.error.focus.supporting-text.color': {'row': 'text-field/supporting-colour/outlined/error-focus', 'variant': 'outlined', 'state': 'error-focus', 'probe': 'supporting.color'},
    'md.comp.outlined-select.text-field.error.focus.trailing-icon.color': {'row': 'text-field/trailing-icon-colour/outlined/error-focus', 'variant': 'outlined', 'state': 'error-focus', 'probe': 'trailing.color'},
    'md.comp.outlined-select.text-field.error.hover.input-text.color': {'row': 'text-field/input-colour/outlined/error-hover', 'variant': 'outlined', 'state': 'error-hover', 'probe': 'input.color'},
    'md.comp.outlined-select.text-field.error.hover.label-text.color': {'row': 'text-field/label-colour/outlined/error-hover', 'variant': 'outlined', 'state': 'error-hover', 'probe': 'label.color'},
    'md.comp.outlined-select.text-field.error.hover.outline.color': {'row': 'text-field/outline-colour/outlined/error-hover', 'variant': 'outlined', 'state': 'error-hover', 'probe': 'outline.leadingBorderTopColor/notchBorderTopColor'},
    'md.comp.outlined-select.text-field.error.hover.supporting-text.color': {'row': 'text-field/supporting-colour/outlined/error-hover', 'variant': 'outlined', 'state': 'error-hover', 'probe': 'supporting.color'},
    'md.comp.outlined-select.text-field.error.hover.trailing-icon.color': {'row': 'text-field/trailing-icon-colour/outlined/error-hover', 'variant': 'outlined', 'state': 'error-hover', 'probe': 'trailing.color'},
    'md.comp.outlined-select.text-field.error.input-text.color': {'row': 'text-field/input-colour/outlined/error', 'variant': 'outlined', 'state': 'error', 'probe': 'input.color'},
    'md.comp.outlined-select.text-field.error.label-text.color': {'row': 'text-field/label-colour/outlined/error', 'variant': 'outlined', 'state': 'error', 'probe': 'label.color'},
    'md.comp.outlined-select.text-field.error.outline.color': {'row': 'text-field/outline-colour/outlined/error', 'variant': 'outlined', 'state': 'error', 'probe': 'outline.notchBorderTopColor'},
    'md.comp.outlined-select.text-field.error.supporting-text.color': {'row': 'text-field/supporting-colour/outlined/error', 'variant': 'outlined', 'state': 'error', 'probe': 'supporting.color'},
    'md.comp.outlined-select.text-field.error.trailing-icon.color': {'row': 'text-field/trailing-icon-colour/outlined/error', 'variant': 'outlined', 'state': 'error', 'probe': 'trailing.color'},
    'md.comp.outlined-select.text-field.focus.input-text.color': {'row': 'text-field/input-colour/outlined/focus', 'variant': 'outlined', 'state': 'focus', 'probe': 'input.color'},
    'md.comp.outlined-select.text-field.focus.label-text.color': {'row': 'text-field/label-colour/outlined/focus', 'variant': 'outlined baseline-3.16', 'state': 'focus', 'probe': 'label.color (3.16 outlined)'},
    'md.comp.outlined-select.text-field.focus.outline.color': {'row': 'text-field/outline-colour/outlined/focus', 'variant': 'outlined baseline-3.16', 'state': 'focus', 'probe': '3.16 compat outline.leadingBorderTopColor'},
    'md.comp.outlined-select.text-field.focus.outline.width': {'row': 'text-field/outline-width/outlined-focus', 'variant': 'outlined baseline-3.16', 'state': 'focus', 'probe': '3.16 compat outline.leadingBorderTopWidth'},
    'md.comp.outlined-select.text-field.focus.supporting-text.color': {'row': 'text-field/supporting-colour/outlined/focus', 'variant': 'outlined', 'state': 'focus', 'probe': 'supporting.color'},
    'md.comp.outlined-select.text-field.hover.input-text.color': {'row': 'text-field/input-colour/outlined/hover', 'variant': 'outlined', 'state': 'hover', 'probe': 'input.color'},
    'md.comp.outlined-select.text-field.hover.label-text.color': {'row': 'text-field/label-colour/outlined/hover', 'variant': 'outlined baseline-3.16', 'state': 'hover', 'probe': 'label.color (3.16 outlined)'},
    'md.comp.outlined-select.text-field.hover.outline.color': {'row': 'text-field/outline-colour/outlined/hover', 'variant': 'outlined baseline-3.16', 'state': 'hover', 'probe': '3.16 compat outline.leadingBorderTopColor'},
    'md.comp.outlined-select.text-field.hover.outline.width': {'row': 'text-field/outline-width/outlined/hover', 'variant': 'outlined', 'state': 'hover', 'probe': 'outline.notchBorderTopWidth'},
    'md.comp.outlined-select.text-field.hover.state-layer.color': {'row': 'text-field/m3/filled-text-field/hover/state-layer/color', 'variant': 'outlined', 'state': 'hover', 'probe': 'hover backgroundImage colour on-surface + opacity 0.08'},
    'md.comp.outlined-select.text-field.hover.state-layer.opacity': {'row': 'text-field/m3/filled-text-field/hover/state-layer/opacity', 'variant': 'outlined', 'state': 'hover', 'probe': 'hover backgroundImage colour on-surface + opacity 0.08'},
    'md.comp.outlined-select.text-field.hover.supporting-text.color': {'row': 'text-field/supporting-colour/outlined/hover', 'variant': 'outlined', 'state': 'hover', 'probe': 'supporting.color'},
    'md.comp.outlined-select.text-field.hover.trailing-icon.color': {'row': 'text-field/trailing-icon-colour/outlined/hover', 'variant': 'outlined', 'state': 'hover', 'probe': 'trailing.color'},
    'md.comp.outlined-select.text-field.input-text.color': {'row': 'text-field/input-colour/outlined/rest', 'variant': 'outlined', 'state': 'rest', 'probe': 'input.color'},
    'md.comp.outlined-select.text-field.input-text.font': {'row': 'text-field/m3/outlined-text-field/input-text/font', 'variant': 'outlined', 'state': 'rest', 'probe': 'input.fontFamily'},
    'md.comp.outlined-select.text-field.input-text.line-height': {'row': 'text-field/m3/outlined-text-field/input-text/line-height', 'variant': 'outlined', 'state': 'rest', 'probe': 'input.lineHeight'},
    'md.comp.outlined-select.text-field.input-text.size': {'row': 'text-field/m3/outlined-text-field/input-text/size', 'variant': 'outlined', 'state': 'rest', 'probe': 'input.fontSize'},
    'md.comp.outlined-select.text-field.input-text.tracking': {'row': 'text-field/m3/outlined-text-field/input-text/tracking', 'variant': 'outlined', 'state': 'rest', 'probe': 'input.letterSpacing'},
    'md.comp.outlined-select.text-field.input-text.weight': {'row': 'text-field/m3/outlined-text-field/input-text/weight', 'variant': 'outlined', 'state': 'rest', 'probe': 'input.fontWeight'},
    'md.comp.outlined-select.text-field.label-text.color': {'row': 'text-field/label-colour/outlined/rest', 'variant': 'outlined', 'state': 'rest', 'probe': 'label.color'},
    'md.comp.outlined-select.text-field.label-text.font': {'row': 'text-field/m3/outlined-text-field/label-text/font', 'variant': 'outlined', 'state': 'rest', 'probe': 'label.fontFamily'},
    'md.comp.outlined-select.text-field.label-text.line-height': {'row': 'text-field/m3/outlined-text-field/label-text/line-height', 'variant': 'outlined', 'state': 'rest', 'probe': 'label.lineHeight'},
    'md.comp.outlined-select.text-field.label-text.populated.line-height': {'row': 'text-field/m3/outlined-text-field/label-text/populated/line-height', 'variant': 'outlined', 'state': 'populated', 'probe': '3.16 compat label.paintedLineHeight via transformScale'},
    'md.comp.outlined-select.text-field.label-text.populated.size': {'row': 'text-field/m3/outlined-text-field/label-text/populated/size', 'variant': 'outlined', 'state': 'populated', 'probe': '3.16 compat label.paintedFontSize via transformScale'},
    'md.comp.outlined-select.text-field.label-text.size': {'row': 'text-field/m3/outlined-text-field/label-text/size', 'variant': 'outlined', 'state': 'rest', 'probe': 'label.fontSize'},
    'md.comp.outlined-select.text-field.label-text.tracking': {'row': 'text-field/m3/outlined-text-field/label-text/tracking', 'variant': 'outlined', 'state': 'rest', 'probe': 'label.letterSpacing'},
    'md.comp.outlined-select.text-field.label-text.weight': {'row': 'text-field/m3/outlined-text-field/label-text/weight', 'variant': 'outlined', 'state': 'rest', 'probe': 'label.fontWeight'},
    'md.comp.outlined-select.text-field.outline.color': {'row': 'text-field/outline-colour/outlined/rest', 'variant': 'outlined baseline-3.16', 'state': 'rest', 'probe': '3.16 compat outline.leadingBorderTopColor'},
    'md.comp.outlined-select.text-field.outline.width': {'row': 'text-field/outline-width/outlined/rest', 'variant': 'outlined', 'state': 'rest', 'probe': 'outline.notchBorderTopWidth'},
    'md.comp.outlined-select.text-field.supporting-text.color': {'row': 'text-field/supporting-colour/outlined/rest', 'variant': 'outlined', 'state': 'rest', 'probe': 'supporting.color'},
    'md.comp.outlined-select.text-field.supporting-text.font': {'row': 'text-field/m3/outlined-text-field/supporting-text/font', 'variant': 'outlined', 'state': 'rest', 'probe': 'supporting.fontFamily'},
    'md.comp.outlined-select.text-field.supporting-text.line-height': {'row': 'text-field/m3/outlined-text-field/supporting-text/line-height', 'variant': 'outlined baseline-3.16', 'state': 'rest', 'probe': 'supporting.lineHeight (3.16 outlined)'},
    'md.comp.outlined-select.text-field.supporting-text.size': {'row': 'text-field/m3/outlined-text-field/supporting-text/size', 'variant': 'outlined baseline-3.16', 'state': 'rest', 'probe': '3.16 compat supporting.fontSize'},
    'md.comp.outlined-select.text-field.supporting-text.tracking': {'row': 'text-field/m3/outlined-text-field/supporting-text/tracking', 'variant': 'outlined baseline-3.16', 'state': 'rest', 'probe': '3.16 compat supporting.letterSpacing'},
    'md.comp.outlined-select.text-field.supporting-text.weight': {'row': 'text-field/m3/outlined-text-field/supporting-text/weight', 'variant': 'outlined baseline-3.16', 'state': 'rest', 'probe': '3.16 compat supporting.fontWeight'},
    'md.comp.outlined-select.text-field.trailing-icon.color': {'row': 'text-field/trailing-icon-colour/outlined/rest', 'variant': 'outlined', 'state': 'rest', 'probe': 'trailing.color'},
    'md.comp.outlined-select.text-field.trailing-icon.size': {'row': 'text-field/trailing-icon-size/outlined/rest', 'variant': 'outlined', 'state': 'rest', 'probe': 'trailing.width/height'},
}

PARITY_UNCOVERED = {
    'md.comp.filled-select.menu.list-item.with-trailing-icon.trailing-icon.color': 'select-field-parity:check opens the baseline popup but SelectOption has no trailing icon option, so no menu item with a trailing icon is measured',
    'md.comp.filled-select.menu.list-item.with-trailing-icon.trailing-icon.size': 'select-field-parity:check opens the baseline popup but SelectOption has no trailing icon option, so no menu item with a trailing icon is measured',
    'md.comp.outlined-select.menu.list-item.with-trailing-icon.trailing-icon.color': 'select-field-parity:check opens the baseline popup but SelectOption has no trailing icon option, so no menu item with a trailing icon is measured',
    'md.comp.outlined-select.menu.list-item.with-trailing-icon.trailing-icon.size': 'select-field-parity:check opens the baseline popup but SelectOption has no trailing icon option, so no menu item with a trailing icon is measured',
    'md.comp.outlined-select.text-field.container.color': 'no analogous text-field matrix row exists for this outlined select token and select-field-parity:check does not read the outlined field container background colour; left uncounted',
    'md.comp.text-fields.supporting-text.type': "select-field-parity:check compares Select's supporting metrics against Text field's rendered metrics; it does not compare this text-fields composite supporting-text.type reference (text-field row text-field/m3/text-fields/supporting-text/type is no-value); left uncounted",
}

PARITY_DIRECT = {
    'md.comp.filled-select.menu.list-item.selected.container.color': {'value': 'SurfaceContainerHighest', 'resolved': {'light': '#E6E0E9', 'dark': '#36343B', 'seed': '#DEE4DE'}, 'reason': 'select-field-parity:check: baseline popup asserts the selected row background equals surface-container-highest (M3 select value; the menu baseline row is SecondaryContainer, a different token)'},
    'md.comp.filled-select.text-field.focus.trailing-icon.color': {'value': 'Primary', 'resolved': {'light': '#6750A4', 'dark': '#D0BCFF', 'seed': '#1F6A4E'}, 'reason': 'select-field-parity:check: baseline variant focus asserts the select trailing icon color equals primary (M3 select value; default Expressive matches text-field OnSurfaceVariant)'},
    'md.comp.filled-select.text-field.hover.label-text.color': {'value': 'OnSurface', 'resolved': {'light': '#1D1B20', 'dark': '#E6E0E9', 'seed': '#171D1A'}, 'reason': 'select-field-parity:check: baseline variant hover asserts the select label color equals on-surface (M3 select value; default Expressive matches text-field OnSurfaceVariant)'},
    'md.comp.outlined-select.menu.list-item.selected.container.color': {'value': 'SurfaceContainerHighest', 'resolved': {'light': '#E6E0E9', 'dark': '#36343B', 'seed': '#DEE4DE'}, 'reason': 'select-field-parity:check: baseline popup asserts the selected row background equals surface-container-highest (M3 select value; the menu baseline row is SecondaryContainer, a different token)'},
    'md.comp.outlined-select.text-field.focus.trailing-icon.color': {'value': 'Primary', 'resolved': {'light': '#6750A4', 'dark': '#D0BCFF', 'seed': '#1F6A4E'}, 'reason': 'select-field-parity:check: baseline variant focus asserts the select trailing icon color equals primary (M3 select value; default Expressive matches text-field OnSurfaceVariant)'},
}

PARITY_DIFFERS = {
    'md.comp.outlined-select.text-field.error.hover.state-layer.color': "M3 text-fields specs baseline token set Text field - Select, outlined (m3.material.io/components/text-fields/specs, read 2026-12-27) specifies md.comp.outlined-select.text-field.error.hover.state-layer.color = md.sys.color.on-surface; select-field-parity:check measured outlined error-hover input background-image none in chromium, firefox, and webkit, so the component paints no error-hover state layer (normal outlined hover does paint on-surface 0.08); tracked as #2311 (fix planned for 3.23.17)",
    'md.comp.outlined-select.text-field.error.hover.state-layer.opacity': "M3 text-fields specs baseline token set Text field - Select, outlined (m3.material.io/components/text-fields/specs, read 2026-12-27) specifies md.comp.outlined-select.text-field.error.hover.state-layer.opacity = md.sys.state.hover.state-layer-opacity (0.08); select-field-parity:check measured outlined error-hover input background-image none in chromium, firefox, and webkit, so the component paints no error-hover state layer (normal outlined hover does paint on-surface 0.08); tracked as #2311 (fix planned for 3.23.17)",
}

PARITY_NOT_IMPLEMENTED = {
    'md.comp.filled-select.text-field.disabled.leading-icon.color': 'SelectConfig does not offer a leading icon option; the select field has no leading-icon slot',
    'md.comp.filled-select.text-field.disabled.leading-icon.opacity': 'SelectConfig does not offer a leading icon option; the select field has no leading-icon slot',
    'md.comp.filled-select.text-field.error.focus.leading-icon.color': 'SelectConfig does not offer a leading icon option; the select field has no leading-icon slot',
    'md.comp.filled-select.text-field.error.hover.leading-icon.color': 'SelectConfig does not offer a leading icon option; the select field has no leading-icon slot',
    'md.comp.filled-select.text-field.error.leading-icon.color': 'SelectConfig does not offer a leading icon option; the select field has no leading-icon slot',
    'md.comp.filled-select.text-field.focus.leading-icon.color': 'SelectConfig does not offer a leading icon option; the select field has no leading-icon slot',
    'md.comp.filled-select.text-field.hover.leading-icon.color': 'SelectConfig does not offer a leading icon option; the select field has no leading-icon slot',
    'md.comp.filled-select.text-field.leading-icon.color': 'SelectConfig does not offer a leading icon option; the select field has no leading-icon slot',
    'md.comp.filled-select.text-field.leading-icon.size': 'SelectConfig does not offer a leading icon option; the select field has no leading-icon slot',
    'md.comp.outlined-select.text-field.disabled.leading-icon.color': 'SelectConfig does not offer a leading icon option; the select field has no leading-icon slot',
    'md.comp.outlined-select.text-field.disabled.leading-icon.opacity': 'SelectConfig does not offer a leading icon option; the select field has no leading-icon slot',
    'md.comp.outlined-select.text-field.error.focus.leading-icon.color': 'SelectConfig does not offer a leading icon option; the select field has no leading-icon slot',
    'md.comp.outlined-select.text-field.error.hover.leading-icon.color': 'SelectConfig does not offer a leading icon option; the select field has no leading-icon slot',
    'md.comp.outlined-select.text-field.error.leading-icon.color': 'SelectConfig does not offer a leading icon option; the select field has no leading-icon slot',
    'md.comp.outlined-select.text-field.focus.leading-icon.color': 'SelectConfig does not offer a leading icon option; the select field has no leading-icon slot',
    'md.comp.outlined-select.text-field.hover.leading-icon.color': 'SelectConfig does not offer a leading icon option; the select field has no leading-icon slot',
    'md.comp.outlined-select.text-field.leading-icon.color': 'SelectConfig does not offer a leading icon option; the select field has no leading-icon slot',
    'md.comp.outlined-select.text-field.leading-icon.size': 'SelectConfig does not offer a leading icon option; the select field has no leading-icon slot',
}

PARITY_NOT_APPLICABLE = {
    'md.comp.filled-select.text-field.caret.color': 'Select is a non-editable combobox/listbox trigger with no text-entry caret (readonly input; no text caret)',
    'md.comp.filled-select.text-field.error.focus.caret.color': 'Select is a non-editable combobox/listbox trigger with no text-entry caret (readonly input; no text caret)',
    'md.comp.outlined-select.text-field.caret.color': 'Select is a non-editable combobox/listbox trigger with no text-entry caret (readonly input; no text caret)',
    'md.comp.outlined-select.text-field.error.focus.caret.color': 'Select is a non-editable combobox/listbox trigger with no text-entry caret (readonly input; no text caret)',
}

PARITY_SPEC_MARKERS = (
    'engines("chromium", "firefox", "webkit");',
    'const variants: readonly Variant[] = ["filled", "outlined", "baseline"];',
    'const states: readonly State[] = ["rest", "populated", "hover", "focus", "disabled", "error", "error-hover", "error-focus"];',
    'for (const group of ["input", "indicator", "outline", "label", "supporting", "trailing"] as const)',
    'backgroundImage: inputStyle.backgroundImage',
    'backgroundColor: inputStyle.backgroundColor',
    'borderTopLeftRadius: inputStyle.borderTopLeftRadius',
    'borderTopRightRadius: inputStyle.borderTopRightRadius',
    'borderBottomRightRadius: inputStyle.borderBottomRightRadius',
    'borderBottomLeftRadius: inputStyle.borderBottomLeftRadius',
    'borderBottomWidth: inputStyle.borderBottomWidth',
    'borderBottomColor: inputStyle.borderBottomColor',
    'color: inputStyle.color',
    'fontSize: inputStyle.fontSize',
    'fontWeight: inputStyle.fontWeight',
    'lineHeight: inputStyle.lineHeight',
    'letterSpacing: inputStyle.letterSpacing',
    'fontFamily: inputStyle.fontFamily',
    'height: Math.round(input.getBoundingClientRect().height)',
    'height: indicatorStyle.height',
    'opacity: indicatorStyle.opacity',
    'backgroundColor: indicatorStyle.backgroundColor',
    'leadingDisplay:',
    'trailingDisplay:',
    'leadingBorderTopWidth: leadingStyle?.borderTopWidth ?? null',
    'leadingBorderTopColor: leadingStyle?.borderTopColor ?? null',
    'leadingRadius: leadingStyle?.borderTopLeftRadius ?? null',
    'notchBorderTopWidth: notchStyle?.borderTopWidth ?? null',
    'notchBorderTopColor: notchStyle?.borderTopColor ?? null',
    'notchRadius: notchStyle?.borderTopLeftRadius ?? null',
    'color: labelStyle.color',
    'opacity: labelStyle.opacity',
    'fontSize: labelStyle.fontSize',
    'fontWeight: labelStyle.fontWeight',
    'lineHeight: labelStyle.lineHeight',
    'letterSpacing: labelStyle.letterSpacing',
    'fontFamily: labelStyle.fontFamily',
    'transformScale: Math.round(labelScale * 1000) / 1000',
    'paintedFontSize: painted(labelStyle.fontSize)',
    'paintedLineHeight: painted(labelStyle.lineHeight)',
    'color: supportingStyle.color',
    'opacity: supportingStyle.opacity',
    'fontSize: supportingStyle.fontSize',
    'fontWeight: supportingStyle.fontWeight',
    'lineHeight: supportingStyle.lineHeight',
    'letterSpacing: supportingStyle.letterSpacing',
    'fontFamily: supportingStyle.fontFamily',
    'color: trailingStyle.color',
    'opacity: trailingStyle.opacity',
    'width: Math.round((trailing.querySelector("svg") ?? trailing).getBoundingClientRect().width)',
    'height: Math.round((trailing.querySelector("svg") ?? trailing).getBoundingClientRect().height)',
    'data-material-compat", "3.16"',
    'dist/compat/3.16.css',
    'sel.input.backgroundImage !== hoverLayer',
    'hover state-layer backgroundImage',
    'error-hover state-layer backgroundImage',
    'for (const state of ["rest", "populated", "hover", "focus", "error-hover"] as const) {',
    'populated painted label',
    'baseline focus trailing.color',
    'baseline hover label.color',
    'selectedBg: getComputedStyle(selected).backgroundColor',
    'selRead.snapshot.selectedBg !== selRead.surfaceContainerHighest',
    'containerShadow: ms.boxShadow',
    'subArrowColor: subAfter.backgroundColor',
    'leadIconColor: getComputedStyle(leadIcon).color',
    'menu ${key}: select=',
    '3.16 supporting lineHeight=',
    '3.16 outline corner=',
    '3.16 outline=',
    '3.16 hover outline=',
    '3.16 hover label=',
    '3.16 focus outline width=',
    '3.16 focus outline=',
    '3.16 focus label=',
    '3.16 supporting size=',
)

def parity_gate(worktree):
    """Return {"ok": bool, "reason": str} for the committed parity check registration and source."""
    failures = []

    def read(rel):
        path = os.path.join(worktree, rel)
        if not os.path.isfile(path):
            failures.append(f"missing {rel}")
            return None
        with open(path, encoding="utf-8") as handle:
            return handle.read()

    package_raw = read("package.json")
    if package_raw is not None:
        try:
            scripts = (json.loads(package_raw) or {}).get("scripts") or {}
            if scripts.get(PARITY_CHECK) != PARITY_COMMAND:
                failures.append(f"{PARITY_CHECK} is not registered to run {PARITY_SCRIPT}")
        except Exception as exc:  # noqa: BLE001
            failures.append(f"invalid package.json: {exc}")

    manifest_raw = read("scripts/ci-checks/select.json")
    if manifest_raw is not None:
        try:
            checks = (json.loads(manifest_raw) or {}).get("checks") or []
            if PARITY_CHECK not in checks:
                failures.append(f"{PARITY_CHECK} is missing from scripts/ci-checks/select.json")
        except Exception as exc:  # noqa: BLE001
            failures.append(f"invalid scripts/ci-checks/select.json: {exc}")

    ci_checks = read("scripts/ci-checks.ts")
    if ci_checks is not None:
        grouped = any(
            PARITY_CHECK in line and PARITY_GROUP_BROWSERS in line
            for line in ci_checks.splitlines()
        )
        if not grouped:
            failures.append(f"{PARITY_CHECK} is missing from a three-engine GROUP in scripts/ci-checks.ts")

    spec = read(PARITY_SCRIPT)
    if spec is not None:
        if re.search(r"test\.(?:fail|skip|fixme)\b|\.only\(", spec):
            failures.append(f"{PARITY_SCRIPT} is disabled or skipped")
        for marker in PARITY_SPEC_MARKERS:
            if marker not in spec:
                failures.append(f"{PARITY_SCRIPT} no longer compares {marker!r}")
    return {"ok": not failures, "reason": "; ".join(failures)}


def parity_decision(token, gate, row_for):
    """Map one token, or return None when it was not in the audited 203.

    row_for(row_id) must return the committed conformance matrix row or None.
    Fail-closed: any red, missing, or unavailable parity source returns
    not-yet-measured with an explicit reason.
    """
    if token in PARITY_NOT_IMPLEMENTED:
        return {"status": "not-implemented", "reason": PARITY_NOT_IMPLEMENTED[token]}
    if token in PARITY_NOT_APPLICABLE:
        return {"status": "not-applicable", "reason": PARITY_NOT_APPLICABLE[token]}
    differs = PARITY_DIFFERS.get(token)
    if differs is not None:
        if not gate.get("ok"):
            return {
                "status": "not-yet-measured",
                "reason": f"select-field-parity:check unavailable ({gate.get('reason') or 'not registered'}); measured differs row left uncounted",
            }
        return {"status": "differs", "method": "measured", "value": None, "reason": differs}
    direct = PARITY_DIRECT.get(token)
    if direct is not None:
        if not gate.get("ok"):
            return {
                "status": "not-yet-measured",
                "reason": f"select-field-parity:check unavailable ({gate.get('reason') or 'not registered'}); direct parity row left uncounted",
            }
        return {
            "status": "match",
            "method": "parity",
            "value": direct["value"],
            "resolved": None,
            "reason": direct["reason"],
        }
    entry = PARITY_MAPPED.get(token)
    if entry is None:
        reason = PARITY_UNCOVERED.get(token)
        if reason is None:
            return None
        return {"status": "not-yet-measured", "reason": reason}
    if not gate.get("ok"):
        return {
            "status": "not-yet-measured",
            "reason": f"select-field-parity:check unavailable ({gate.get('reason') or 'not registered'}); parity row left uncounted",
        }
    row_id = entry["row"]
    row = row_for(row_id)
    if row is None:
        return {
            "status": "not-yet-measured",
            "reason": f"parity source row {row_id} is missing from the conformance matrix; fail-closed left uncounted",
        }
    spec_status = (row.get("status") or {}).get("spec")
    if spec_status != "match":
        return {
            "status": "not-yet-measured",
            "reason": f"parity source row {row_id} is red (spec {spec_status}); fail-closed left uncounted",
        }
    material = row.get("material") or {}
    if material.get("value") is None:
        return {
            "status": "not-yet-measured",
            "reason": f"parity source row {row_id} has no material value; fail-closed left uncounted",
        }
    resolved = material.get("resolved") or {}
    return {
        "status": "match",
        "method": "parity",
        "value": material.get("value"),
        "resolved": resolved.get("radius") if isinstance(resolved, dict) else None,
        "reason": f"select-field-parity:check: matches text-field row {row_id} ({entry['variant']} {entry['state']}, {entry['probe']})",
    }
