import type { SchemaCallerFixture } from "./types";

/**
 * Caller fixtures measured against `material-addons`'s `createLayout`
 * (`src/core/layout/schema.ts`, `src/core/layout/jsx.ts`,
 * `src/components/form/features/layout.ts`, `fields.ts`, `controller.ts`,
 * `api.ts`, and `test/core/layout/layout.test.ts` / `test/skeleton.test.ts`).
 *
 * Each entry records:
 * - `call`: the real call shape as pure data (factory functions represented by
 *   symbolic `{ $factory }` descriptors so the fixture stays serialisable).
 * - `expectedDom`: exact tag, class list, attributes, and nesting produced today.
 * - `expectedInstances`: named entries exposed by `get()` / `getAll()` / `component`.
 * - `expectedTeardown`: exact `destroy()` contract.
 * - `expectedReveal`: for skeleton mode, the `reveal()` transition contract.
 */
export const SCHEMA_CALLER_FIXTURES: readonly SchemaCallerFixture[] = [
  {
    id: "plain-boxes-array",
    source: [
      "material-addons/src/core/layout/schema.ts (processArraySchema)",
      "material-addons/test/core/layout/layout.test.ts",
    ],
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
    description:
      "Object-map schema using custom factory creators and nested children maps; root result.element is the component wrapper rather than a bare HTMLElement.",
    coverage: "out-of-scope",
    coverageNote:
      "Both the object-map schema syntax and the factory creator bridge stay outside material's schema surface. A factory in place of a named material element breaks typed get(), SSR, and ownership of destroy().",
    call: {
      entry: "createLayout",
      schema: {
        element: {
          creator: { $factory: "boxCreator" },
          options: { class: "card", rawClass: "elevated", name: "card" },
          children: {
            header: {
              creator: { $factory: "boxCreator" },
              options: { tag: "header", class: "card-head", text: "Title" },
            },
            body: {
              creator: { $factory: "boxCreator" },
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
      { name: "element", kind: "component", tag: "div", role: "root" },
      { name: "header", kind: "component", tag: "header", role: "leaf" },
      { name: "body", kind: "component", tag: "div", role: "leaf" },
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
    description:
      "Form component mounts a multi-root array schema into an existing <form> parent: structural boxes (div.mtrl-body, div.user-section, footer.form-actions) wrap factory component leaves named with dotted field prefixes (info.*, data.*, file.*) and control names (submit, cancel).",
    coverage: "partial",
    coverageNote:
      "The structural box tree mounted into <form> is covered by material's schema surface. The factory bridge (createTextField, createNumberField, createButton), dotted-name extraction into form.ui / fields / controls, and form-managed destroy() stay in the add-ons adapter.",
    call: {
      entry: "createLayout",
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
              { label: "Weight" },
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
                  classes: ["mtrl-textfield"],
                  attrs: { "data-label": "Username" },
                },
                {
                  tag: "div",
                  classes: ["mtrl-number-field"],
                  attrs: { "data-label": "Weight" },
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
              classes: ["mtrl-button"],
              children: ["Cancel"],
            },
            {
              tag: "button",
              classes: ["mtrl-button"],
              children: ["Save"],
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
      },
      {
        name: "info.weight",
        kind: "component",
        tag: "div",
        role: "form-field",
      },
      { name: "actions", kind: "element", tag: "footer", role: "container" },
      {
        name: "cancel",
        kind: "component",
        tag: "button",
        role: "form-control",
      },
      {
        name: "submit",
        kind: "component",
        tag: "button",
        role: "form-control",
      },
    ],
    expectedTeardown: {
      destroysComponents: ["info.username", "info.weight", "cancel", "submit"],
      skipsPlainElements: true,
      removesRoot: false,
      clearsLayoutKeys: true,
      swallowsDestroyErrors: true,
      remainingParentChildren: 2,
      note: "Because the schema has two sibling top-level arrays, createLayout does not assign layout.element; layoutResult.destroy() destroys the 4 factory components while leaving the 2 plain wrapper boxes in <form>. Form's own destroy() removes <form>.",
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
    description:
      "Skeleton mode keeps plain structural boxes real, defers factory creators behind mtrl-skeleton-host carrying layoutItem classes, marks the region aria-busy='true', and swaps in real components on reveal() while mutating the named slot object in place.",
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
          { label: "Save", layoutItem: { span: 6 } },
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
      { name: "save", kind: "skeleton-slot", tag: "div", role: "leaf" },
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
                  "real-button",
                  "mtrl-layout__item",
                  "mtrl-layout__item--span-6",
                ],
                children: ["Save"],
              },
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
    id: "jsx-html-and-template-overloads",
    source: [
      "material-addons/src/core/layout/jsx.ts (h, Fragment, createJsxLayout)",
      "material-addons/src/core/layout/schema.ts (createLayout string/function/events/style branches)",
    ],
    description:
      "Non-data overloads and inline DOM escape hatches: h() JSX factory, raw HTML string templates, callback-returning schema functions, inline style objects, and inline events / onClick handlers.",
    coverage: "out-of-scope",
    coverageNote:
      "Material's schema accepts structured data only (no JSX h(), no HTML strings, no template functions, no inline style, and no event attributes; callers attach listeners via get(name).addEventListener()).",
    call: {
      entries: [
        {
          entry: "h",
          tag: "div",
          props: {
            className: "jsx-box",
            style: { display: "flex" },
            onClick: { $handler: "onClick" },
          },
          children: [{ entry: "h", tag: "span", props: null, children: ["Hi"] }],
        },
        {
          entry: "createLayout",
          schema: '<div class="tpl-root"><span>From HTML</span></div>',
        },
        {
          entry: "createLayout",
          schema: {
            $templateFn: ["fromFn", { class: "fn-root", textContent: "Dynamic" }],
          },
        },
        {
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
    description:
      "Teardown deduplicates component objects appearing in both layout[name] and layout.components, invokes destroy() once per component while swallowing errors, skips plain HTMLElements, removes the root from its parent, and clears layout keys.",
    coverage: "partial",
    coverageNote:
      "Removing the mounted root/boundary and leaving plain elements un-invoked aligns with mountSchema().destroy(). Calling .destroy() on arbitrary factory component wrappers belongs to the add-ons adapter.",
    call: {
      entry: "createLayout",
      parentTag: "div",
      schema: [
        "wrap",
        { class: "wrap" },
        [{ $factory: "widgetCreator" }, "w1", {}],
        [{ $factory: "throwingWidgetCreator" }, "w2", {}],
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
      { name: "w1", kind: "component", tag: "div", role: "leaf" },
      { name: "w2", kind: "component", tag: "div", role: "leaf" },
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
