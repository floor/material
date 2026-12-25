import type { MeasuredEnvironment, SchemaCallerFixture } from "./types";

/**
 * Environment versions against which every DOM snapshot below was replayed and
 * measured in jsdom. Layout and number-field sources at `4f4186695` are
 * identical to `5da199d70`.
 */
export const MEASURED_ENV: MeasuredEnvironment = {
  materialVersion: "3.22.0",
  addonsCommit: "4f41866953e1bc6b823c16682c5e1b47d624fdf9",
  runtime: "jsdom",
};

/**
 * Caller fixtures measured against `material-addons`'s `createLayout`
 * (`src/core/layout/schema.ts`, `src/core/layout/jsx.ts`,
 * `src/components/form/features/layout.ts`, `fields.ts`, `controller.ts`,
 * `api.ts`, and `test/core/layout/layout.test.ts` / `test/skeleton.test.ts`).
 *
 * Each entry captures one call shape as pure data:
 * - Real factories are represented as `{ $factory: "<name>" }`; test stubs are
 *   explicitly marked `{ $factory: "<name>", $stub: true }`.
 * - `expectedDom`: exact tag, classes, attributes, and nesting produced today
 *   (with `leafBoundary: true` where a real component's internal subtree begins).
 * - `expectedInstances`: named entries exposed by `get()` / `getAll()` / `component`.
 * - `expectedTeardown`: exact `layoutResult.destroy()` contract (`null` when the
 *   entry returns a bare `HTMLElement`, e.g. `h()`).
 * - `expectedFormTeardown`: separate `form.destroy()` contract where applicable.
 * - `expectedReveal`: for skeleton mode, the `reveal()` transition contract.
 */
export const SCHEMA_CALLER_FIXTURES: readonly SchemaCallerFixture[] = [
  {
    id: "plain-boxes-array",
    source: [
      "material-addons/src/core/layout/schema.ts (processArraySchema)",
      "material-addons/test/core/layout/layout.test.ts",
    ],
    measuredWith: MEASURED_ENV,
    description:
      "Nested array schema of plain elements with explicit tag, verbatim classes (class, className, rawClass), attributes (id, role, aria-*, data-*), and textContent/text.",
    coverage: "partial",
    coverageNote:
      "Structural boxes (section, header, div) with class, id, role, aria-*, data-*, text children, and named lookup via get() are covered. Deprecated className/rawClass aliases and non-structural inline tags (span, p) are outside the closed structural box list unless widened.",
    call: {
      entry: "createLayout",
      schema: [
        "root",
        {
          tag: "section",
          class: "page-shell",
          attributes: {
            id: "main-shell",
            role: "region",
            "aria-label": "Overview",
            "data-section": "overview",
          },
        },
        [
          "heading",
          { tag: "header", className: "shell-header", rawClass: ["sticky"] },
          ["title", { tag: "span", textContent: "Overview" }],
        ],
        [
          "body",
          { class: "shell-body" },
          [{ tag: "p", text: "Content" }],
        ],
      ],
    },
    expectedDom: {
      tag: "section",
      classes: ["page-shell"],
      attrs: {
        id: "main-shell",
        role: "region",
        "aria-label": "Overview",
        "data-section": "overview",
      },
      children: [
        {
          tag: "header",
          classes: ["shell-header", "sticky"],
          children: [{ tag: "span", children: ["Overview"] }],
        },
        {
          tag: "div",
          classes: ["shell-body"],
          children: [{ tag: "p", children: ["Content"] }],
        },
      ],
    },
    expectedInstances: [
      { name: "element", kind: "element", tag: "section", role: "root" },
      { name: "root", kind: "element", tag: "section", role: "root" },
      { name: "heading", kind: "element", tag: "header", role: "container" },
      { name: "title", kind: "element", tag: "span", role: "leaf" },
      { name: "body", kind: "element", tag: "div", role: "container" },
    ],
    expectedTeardown: {
      destroysComponents: [],
      skipsPlainElements: true,
      removesRoot: true,
      clearsLayoutKeys: true,
      swallowsDestroyErrors: true,
    },
  },

  {
    id: "layout-vocabulary",
    source: [
      "material-addons/src/core/layout/schema.ts (applyLayoutClasses, applyLayoutItemClasses)",
      "material-addons/src/core/layout/index.ts (stack, row, grid, layout)",
    ],
    measuredWith: MEASURED_ENV,
    description:
      "Structural boxes configured with layout (grid, stack, row, columns, gap, align, justify, dense, wrap, mobileStack) and layoutItem (width, responsive md, span, align) options.",
    coverage: "partial",
    coverageNote:
      "The resulting DOM is plain structural boxes (div, aside, main) carrying CSS classes, which the schema surface covers directly via class. The layout/layoutItem option-object shorthand and mtrl-layout--* class generator belong to the layout vocabulary / add-ons layer.",
    call: {
      entry: "createLayout",
      schema: [
        "page",
        {
          layout: {
            type: "grid",
            columns: 12,
            gap: 4,
            align: "start",
            dense: true,
          },
        },
        [
          "sidebar",
          { tag: "aside", layoutItem: { width: 4, md: 3, span: 4 } },
        ],
        [
          "content",
          {
            tag: "main",
            layout: { type: "stack", gap: 2 },
            layoutItem: { width: 8, md: 9, align: "stretch" },
          },
          [
            "actions",
            {
              layout: {
                type: "row",
                gap: 2,
                justify: "end",
                wrap: "nowrap",
                mobileStack: true,
              },
            },
          ],
        ],
      ],
    },
    expectedDom: {
      tag: "div",
      classes: [
        "mtrl-layout--grid",
        "mtrl-layout--grid-gap-4",
        "mtrl-layout--grid-start",
        "mtrl-layout--grid-cols-12",
        "mtrl-layout--grid-dense",
      ],
      children: [
        {
          tag: "aside",
          classes: [
            "mtrl-layout__item",
            "mtrl-layout__item--4",
            "mtrl-layout__item--md-3",
            "mtrl-layout__item--span-4",
          ],
        },
        {
          tag: "main",
          classes: [
            "mtrl-layout--stack",
            "mtrl-layout--stack-gap-2",
            "mtrl-layout__item",
            "mtrl-layout__item--8",
            "mtrl-layout__item--md-9",
            "mtrl-layout__item--self-stretch",
          ],
          children: [
            {
              tag: "div",
              classes: [
                "mtrl-layout--row",
                "mtrl-layout--row-gap-2",
                "mtrl-layout--row-justify-end",
                "mtrl-layout--row-nowrap",
                "mtrl-layout--row-mobile-stack",
              ],
            },
          ],
        },
      ],
    },
    expectedInstances: [
      { name: "element", kind: "element", tag: "div", role: "root" },
      { name: "page", kind: "element", tag: "div", role: "root" },
      { name: "sidebar", kind: "element", tag: "aside", role: "leaf" },
      { name: "content", kind: "element", tag: "main", role: "container" },
      { name: "actions", kind: "element", tag: "div", role: "leaf" },
    ],
    expectedTeardown: {
      destroysComponents: [],
      skipsPlainElements: true,
      removesRoot: true,
      clearsLayoutKeys: true,
      swallowsDestroyErrors: true,
    },
  },

  {
    id: "object-schema-creators",
    source: [
      "material-addons/src/core/layout/schema.ts (processObjectSchema)",
      "material-addons/test/core/layout/layout.test.ts",
    ],
    measuredWith: MEASURED_ENV,
    description:
      "Object-map schema using stub factory creators and nested children maps; root result.element is the component wrapper rather than a bare HTMLElement.",
    coverage: "out-of-scope",
    coverageNote:
      "Both the object-map schema syntax and the factory creator bridge stay outside material's schema surface. A factory in place of a named material element breaks typed get(), SSR, and ownership of destroy().",
    call: {
      entry: "createLayout",
      schema: {
        element: {
          creator: { $factory: "stubBoxCreator", $stub: true },
          options: { class: "card", rawClass: "elevated", name: "card" },
          children: {
            header: {
              creator: { $factory: "stubBoxCreator", $stub: true },
              options: { tag: "header", class: "card-head", text: "Title" },
            },
            body: {
              creator: { $factory: "stubBoxCreator", $stub: true },
              options: { class: "card-body" },
            },
          },
        },
      },
    },
    expectedDom: {
      tag: "div",
      classes: ["card", "elevated"],
      children: [
        { tag: "header", classes: ["card-head"], children: ["Title"] },
        { tag: "div", classes: ["card-body"] },
      ],
    },
    expectedInstances: [
      {
        name: "element",
        kind: "component",
        tag: "div",
        role: "root",
        factory: "stubBoxCreator",
      },
      {
        name: "header",
        kind: "component",
        tag: "header",
        role: "leaf",
        factory: "stubBoxCreator",
      },
      {
        name: "body",
        kind: "component",
        tag: "div",
        role: "leaf",
        factory: "stubBoxCreator",
      },
    ],
    expectedTeardown: {
      destroysComponents: ["header", "body"],
      skipsPlainElements: true,
      removesRoot: false,
      clearsLayoutKeys: true,
      swallowsDestroyErrors: true,
      note: "processObjectSchema stores the root component only under layout.element, which destroy() skips when iterating component keys; child components (header, body) are destroyed.",
    },
  },

  {
    id: "form-layout-with-factories",
    source: [
      "material-addons/src/components/form/features/layout.ts (withLayout)",
      "material-addons/src/components/form/features/fields.ts (extractFields)",
      "material-addons/src/components/form/features/controller.ts (getControlButtons)",
      "material-addons/src/components/form/features/api.ts (destroy)",
      "material-addons/test/number-field.test.ts",
    ],
    measuredWith: MEASURED_ENV,
    description:
      "Form component mounts a multi-root array schema into its <form> element using real createTextField, createNumberField, and createButton factories with dotted field names (info.*) and control names (cancel, submit).",
    coverage: "partial",
    coverageNote:
      "The structural box tree mounted into <form> (div.mtrl-body, div.user-section, footer.form-actions) is covered by material's schema surface. The factory bridge (createTextField, createNumberField, createButton), dotted-name extraction into form.ui / fields / controls, and separate layout.destroy() vs form.destroy() lifecycles stay in the add-ons adapter.",
    call: {
      entry: "createForm",
      delegatesTo: "createLayout",
      parentTag: "form",
      options: { skeleton: false },
      schema: [
        [
          "body",
          { class: "mtrl-body" },
          [
            "section",
            { class: "user-section" },
            [
              { $factory: "createTextField" },
              "info.username",
              { label: "Username" },
            ],
            [
              { $factory: "createNumberField" },
              "info.weight",
              { label: "Weight", step: 0.1 },
            ],
          ],
        ],
        [
          "actions",
          { tag: "footer", class: "form-actions" },
          [{ $factory: "createButton" }, "cancel", { text: "Cancel" }],
          [{ $factory: "createButton" }, "submit", { text: "Save" }],
        ],
      ],
    },
    expectedDom: {
      tag: "form",
      attrs: { method: "POST", autocomplete: "off" },
      children: [
        {
          tag: "div",
          classes: ["mtrl-body"],
          children: [
            {
              tag: "div",
              classes: ["user-section"],
              children: [
                {
                  tag: "div",
                  classes: [
                    "mtrl-text-field",
                    "mtrl-text-field--filled",
                    "mtrl-text-field--empty",
                    "mtrl-text-field--label-start",
                  ],
                  attrs: { "data-density": "default" },
                  leafBoundary: true,
                  children: [
                    {
                      tag: "div",
                      classes: ["mtrl-text-field__field"],
                      leafBoundary: true,
                    },
                  ],
                },
                {
                  tag: "div",
                  classes: ["mtrl-number-field"],
                  leafBoundary: true,
                  children: [
                    {
                      tag: "div",
                      classes: [
                        "mtrl-text-field",
                        "mtrl-number-field__field",
                        "mtrl-text-field--filled",
                        "mtrl-text-field--empty",
                        "mtrl-text-field--label-start",
                      ],
                      attrs: { "data-density": "default" },
                      leafBoundary: true,
                    },
                    {
                      tag: "div",
                      classes: ["mtrl-number-field__controls"],
                      leafBoundary: true,
                    },
                  ],
                },
              ],
            },
          ],
        },
        {
          tag: "footer",
          classes: ["form-actions"],
          children: [
            {
              tag: "button",
              classes: [
                "mtrl-button",
                "mtrl-button--filled",
                "mtrl-button--s",
                "mtrl-button--round",
                "mtrl-button--disabled",
              ],
              attrs: { name: "cancel", type: "button", disabled: "true" },
              leafBoundary: true,
              children: [
                {
                  tag: "span",
                  classes: ["mtrl-button__text"],
                  children: ["Cancel"],
                },
                { tag: "div", classes: ["mtrl-ripple"] },
              ],
            },
            {
              tag: "button",
              classes: [
                "mtrl-button",
                "mtrl-button--filled",
                "mtrl-button--s",
                "mtrl-button--round",
                "mtrl-button--disabled",
              ],
              attrs: { name: "submit", type: "button", disabled: "true" },
              leafBoundary: true,
              children: [
                {
                  tag: "span",
                  classes: ["mtrl-button__text"],
                  children: ["Save"],
                },
                { tag: "div", classes: ["mtrl-ripple"] },
              ],
            },
          ],
        },
      ],
    },
    expectedInstances: [
      { name: "body", kind: "element", tag: "div", role: "container" },
      { name: "section", kind: "element", tag: "div", role: "container" },
      {
        name: "info.username",
        kind: "component",
        tag: "div",
        role: "form-field",
        factory: "createTextField",
      },
      {
        name: "info.weight",
        kind: "component",
        tag: "div",
        role: "form-field",
        factory: "createNumberField",
      },
      { name: "actions", kind: "element", tag: "footer", role: "container" },
      {
        name: "cancel",
        kind: "component",
        tag: "button",
        role: "form-control",
        factory: "createButton",
      },
      {
        name: "submit",
        kind: "component",
        tag: "button",
        role: "form-control",
        factory: "createButton",
      },
    ],
    expectedTeardown: {
      destroysComponents: ["info.username", "info.weight", "cancel", "submit"],
      skipsPlainElements: true,
      removesRoot: false,
      clearsLayoutKeys: true,
      swallowsDestroyErrors: true,
      remainingParentChildren: 2,
      note: "layoutResult.destroy() alone: because the schema has two sibling top-level arrays, createLayout leaves layout.element unset; destroy() tears down the 4 factory components while leaving div.mtrl-body and footer.form-actions inside <form>.",
    },
    expectedFormTeardown: {
      destroysFields: ["username", "weight"],
      destroysControls: ["submit", "cancel"],
      removesFormContainer: true,
      remainingHostChildren: 0,
      note: "form.destroy() iterates component.fields and component.controls (in FORM_DEFAULTS.controls order: submit, cancel), runs lifecycle.destroy(), removes component.element from its host container, and emits FORM_EVENTS.RESET.",
    },
  },

  {
    id: "skeleton-and-reveal",
    source: [
      "material-addons/src/core/layout/schema.ts (createSkeletonHost, reveal)",
      "material-addons/src/core/layout/index.ts (skeleton)",
      "material-addons/src/components/form/features/api.ts (reveal)",
      "material-addons/test/skeleton.test.ts",
    ],
    measuredWith: MEASURED_ENV,
    description:
      "Skeleton mode with a plain structural root (div.panel): plain boxes stay real, createButton is deferred behind mtrl-skeleton-host carrying layoutItem classes, the region carries aria-busy='true', and reveal() swaps only save.element while panel stays identical.",
    coverage: "out-of-scope",
    coverageNote:
      "pending / reveal skeleton placeholders and deferred factory instantiation are explicitly excluded from material's schema surface and stay in the add-ons adapter.",
    call: {
      entry: "createLayout",
      parentTag: "div",
      options: { skeleton: true },
      schema: [
        "panel",
        { class: "panel" },
        [
          { $factory: "createButton" },
          "save",
          { text: "Save", layoutItem: { span: 6 } },
        ],
      ],
    },
    expectedDom: {
      tag: "div",
      attrs: {
        "aria-busy": "true",
        "data-mtrl-skeleton-wave": "",
      },
      children: [
        {
          tag: "div",
          classes: ["panel"],
          children: [
            {
              tag: "div",
              classes: [
                "mtrl-skeleton-host",
                "mtrl-layout__item",
                "mtrl-layout__item--span-6",
              ],
              children: [
                {
                  tag: "div",
                  classes: ["mtrl-skeleton"],
                  attrs: {
                    part: "skeleton",
                    "data-variant": "rect",
                    "data-size": "medium",
                    "data-motion": "wave",
                    style: "--mtrl-skeleton-line-count: 1;",
                  },
                  children: [
                    {
                      tag: "span",
                      classes: ["mtrl-skeleton__shape"],
                      attrs: {
                        "aria-hidden": "true",
                        part: "shape",
                      },
                    },
                  ],
                },
              ],
            },
          ],
        },
      ],
    },
    expectedInstances: [
      { name: "element", kind: "element", tag: "div", role: "root" },
      { name: "panel", kind: "element", tag: "div", role: "root" },
      {
        name: "save",
        kind: "skeleton-slot",
        tag: "div",
        role: "leaf",
        factory: "createButton",
      },
    ],
    expectedReveal: {
      creatorCallsBeforeReveal: 0,
      creatorCallsAfterReveal: 1,
      domAfterReveal: {
        tag: "div",
        attrs: {
          "data-mtrl-skeleton-wave": "",
        },
        children: [
          {
            tag: "div",
            classes: ["panel"],
            children: [
              {
                tag: "button",
                classes: [
                  "mtrl-button",
                  "mtrl-button--filled",
                  "mtrl-button--s",
                  "mtrl-button--round",
                  "mtrl-layout__item",
                  "mtrl-layout__item--span-6",
                ],
                attrs: { name: "save", type: "button" },
                leafBoundary: true,
                children: [
                  {
                    tag: "span",
                    classes: ["mtrl-button__text"],
                    children: ["Save"],
                  },
                  { tag: "div", classes: ["mtrl-ripple"] },
                ],
              },
            ],
          },
        ],
      },
      preservesSlotIdentity: true,
      clearsAriaBusy: true,
      updatesRootReference: false,
    },
    expectedTeardown: {
      destroysComponents: ["save"],
      skipsPlainElements: true,
      removesRoot: true,
      clearsLayoutKeys: true,
      swallowsDestroyErrors: true,
      remainingParentChildren: 0,
    },
  },

  {
    id: "skeleton-root-creator",
    source: [
      "material-addons/src/core/layout/schema.ts (processArraySchema level === 1 reveal hook)",
      "material-addons/test/skeleton.test.ts",
    ],
    measuredWith: MEASURED_ENV,
    description:
      "Single-component skeleton layout where the factory creator itself is the root: result.element and result.layout.element initially point to mtrl-skeleton-host and retarget to the real <button> on reveal().",
    coverage: "out-of-scope",
    coverageNote:
      "Root retargeting on reveal() is specific to material-addons' skeleton slot lifecycle and stays outside material's schema surface.",
    call: {
      entry: "createLayout",
      parentTag: "div",
      options: { skeleton: true },
      schema: [{ $factory: "createButton" }, "save", { text: "Save" }],
    },
    expectedDom: {
      tag: "div",
      attrs: {
        "aria-busy": "true",
        "data-mtrl-skeleton-wave": "",
      },
      children: [
        {
          tag: "div",
          classes: ["mtrl-skeleton-host"],
          children: [
            {
              tag: "div",
              classes: ["mtrl-skeleton"],
              attrs: {
                part: "skeleton",
                "data-variant": "rect",
                "data-size": "medium",
                "data-motion": "wave",
                style: "--mtrl-skeleton-line-count: 1;",
              },
              children: [
                {
                  tag: "span",
                  classes: ["mtrl-skeleton__shape"],
                  attrs: {
                    "aria-hidden": "true",
                    part: "shape",
                  },
                },
              ],
            },
          ],
        },
      ],
    },
    expectedInstances: [
      { name: "element", kind: "element", tag: "div", role: "root" },
      {
        name: "save",
        kind: "skeleton-slot",
        tag: "div",
        role: "root",
        factory: "createButton",
      },
    ],
    expectedReveal: {
      creatorCallsBeforeReveal: 0,
      creatorCallsAfterReveal: 1,
      domAfterReveal: {
        tag: "div",
        attrs: {
          "data-mtrl-skeleton-wave": "",
        },
        children: [
          {
            tag: "button",
            classes: [
              "mtrl-button",
              "mtrl-button--filled",
              "mtrl-button--s",
              "mtrl-button--round",
            ],
            attrs: { name: "save", type: "button" },
            leafBoundary: true,
            children: [
              {
                tag: "span",
                classes: ["mtrl-button__text"],
                children: ["Save"],
              },
              { tag: "div", classes: ["mtrl-ripple"] },
            ],
          },
        ],
      },
      preservesSlotIdentity: true,
      clearsAriaBusy: true,
      updatesRootReference: true,
    },
    expectedTeardown: {
      destroysComponents: ["save"],
      skipsPlainElements: true,
      removesRoot: true,
      clearsLayoutKeys: true,
      swallowsDestroyErrors: true,
      remainingParentChildren: 0,
    },
  },

  {
    id: "jsx-h-element",
    source: [
      "material-addons/src/core/layout/jsx.ts (h, Fragment)",
      "material-addons/test/skeleton.test.ts",
    ],
    measuredWith: MEASURED_ENV,
    description:
      "Direct JSX h() factory call with className, inline style object, onClick handler, and nested span text; returns a bare HTMLElement rather than a LayoutResult.",
    coverage: "out-of-scope",
    coverageNote:
      "JSX h() / Fragment, inline style objects, and on* event props stay outside material's declarative schema surface.",
    call: {
      entry: "h",
      tag: "div",
      props: {
        className: "jsx-box",
        style: { display: "flex" },
        onClick: { $handler: "onClick" },
      },
      children: [{ entry: "h", tag: "span", props: null, children: ["Hi"] }],
    },
    expectedDom: {
      tag: "div",
      classes: ["jsx-box"],
      attrs: { style: "display: flex;" },
      children: [{ tag: "span", children: ["Hi"] }],
    },
    expectedInstances: [
      { name: "return", kind: "element", tag: "div", role: "root" },
    ],
    expectedTeardown: null,
  },

  {
    id: "html-string-template",
    source: [
      "material-addons/src/core/layout/schema.ts (createLayout string branch)",
    ],
    measuredWith: MEASURED_ENV,
    description:
      "Raw HTML string passed to createLayout(); parsed via template.innerHTML and exposed only as result.element with no named child registry.",
    coverage: "out-of-scope",
    coverageNote:
      "Raw HTML string schemas are excluded from material's schema surface; schemas are structured data only.",
    call: {
      entry: "createLayout",
      schema: '<div class="tpl-root"><span>From HTML</span></div>',
    },
    expectedDom: {
      tag: "div",
      classes: ["tpl-root"],
      children: [{ tag: "span", children: ["From HTML"] }],
    },
    expectedInstances: [
      { name: "element", kind: "element", tag: "div", role: "root" },
    ],
    expectedTeardown: {
      destroysComponents: [],
      skipsPlainElements: true,
      removesRoot: true,
      clearsLayoutKeys: true,
      swallowsDestroyErrors: true,
    },
  },

  {
    id: "template-function-schema",
    source: [
      "material-addons/src/core/layout/schema.ts (createLayout function branch)",
    ],
    measuredWith: MEASURED_ENV,
    description:
      "Callback function passed to createLayout() returning an array schema; evaluated immediately and exposes both element and the named root fromFn.",
    coverage: "out-of-scope",
    coverageNote:
      "Function-valued schemas stay outside material's data-only defineSchema surface; callers pass plain data.",
    call: {
      entry: "createLayout",
      schema: {
        $templateFn: ["fromFn", { class: "fn-root", textContent: "Dynamic" }],
      },
    },
    expectedDom: {
      tag: "div",
      classes: ["fn-root"],
      children: ["Dynamic"],
    },
    expectedInstances: [
      { name: "element", kind: "element", tag: "div", role: "root" },
      { name: "fromFn", kind: "element", tag: "div", role: "root" },
    ],
    expectedTeardown: {
      destroysComponents: [],
      skipsPlainElements: true,
      removesRoot: true,
      clearsLayoutKeys: true,
      swallowsDestroyErrors: true,
    },
  },

  {
    id: "inline-style-and-events",
    source: [
      "material-addons/src/core/layout/schema.ts (createComponentInstance style/events)",
    ],
    measuredWith: MEASURED_ENV,
    description:
      "Array schema node attaching an inline style object and an events map directly on the created element.",
    coverage: "out-of-scope",
    coverageNote:
      "Material's schema disallows inline style and event attributes; callers style via classes/tokens and attach listeners via get(name).addEventListener().",
    call: {
      entry: "createLayout",
      schema: [
        "btn",
        {
          tag: "button",
          class: "inline-evt",
          style: { color: "red" },
          events: { click: { $handler: "onTap" } },
          textContent: "Tap",
        },
      ],
    },
    expectedDom: {
      tag: "button",
      classes: ["inline-evt"],
      attrs: { style: "color: red;" },
      children: ["Tap"],
    },
    expectedInstances: [
      { name: "element", kind: "element", tag: "button", role: "root" },
      { name: "btn", kind: "element", tag: "button", role: "root" },
    ],
    expectedTeardown: {
      destroysComponents: [],
      skipsPlainElements: true,
      removesRoot: true,
      clearsLayoutKeys: true,
      swallowsDestroyErrors: true,
      note: "Inline event listeners attached by createComponentInstance are not automatically removed by destroy(); the root element is detached from its parent.",
    },
  },

  {
    id: "teardown-and-dedup",
    source: [
      "material-addons/src/core/layout/schema.ts (createLayoutResult.destroy)",
      "material-addons/test/core/layout/layout.test.ts",
    ],
    measuredWith: MEASURED_ENV,
    description:
      "Teardown deduplicates stub component objects appearing in both layout[name] and layout.components, invokes destroy() once per component while swallowing errors, skips plain HTMLElements, removes the root from its parent, and clears layout keys.",
    coverage: "partial",
    coverageNote:
      "Removing the mounted root/boundary and leaving plain elements un-invoked aligns with mountSchema().destroy(). Calling .destroy() on arbitrary factory component wrappers belongs to the add-ons adapter.",
    call: {
      entry: "createLayout",
      parentTag: "div",
      schema: [
        "wrap",
        { class: "wrap" },
        [{ $factory: "stubWidgetCreator", $stub: true }, "w1", {}],
        [{ $factory: "stubThrowingWidgetCreator", $stub: true }, "w2", {}],
      ],
    },
    expectedDom: {
      tag: "div",
      classes: ["wrap"],
      children: [
        { tag: "div", classes: ["widget"] },
        { tag: "div", classes: ["throwing"] },
      ],
    },
    expectedInstances: [
      { name: "element", kind: "element", tag: "div", role: "root" },
      { name: "wrap", kind: "element", tag: "div", role: "root" },
      {
        name: "w1",
        kind: "component",
        tag: "div",
        role: "leaf",
        factory: "stubWidgetCreator",
      },
      {
        name: "w2",
        kind: "component",
        tag: "div",
        role: "leaf",
        factory: "stubThrowingWidgetCreator",
      },
    ],
    expectedTeardown: {
      destroysComponents: ["w1", "w2"],
      skipsPlainElements: true,
      removesRoot: true,
      clearsLayoutKeys: true,
      swallowsDestroyErrors: true,
      remainingParentChildren: 0,
      note: "w1.destroy() runs exactly once despite being referenced in both layout.w1 and layout.components; w2.destroy() throwing does not abort root removal or key cleanup.",
    },
  },
];
