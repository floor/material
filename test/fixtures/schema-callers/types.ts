/**
 * Pure-data types for capturing real `material-addons` `createLayout` caller
 * shapes ahead of #2102 (declarative schema surface).
 *
 * No library code lives here: every fixture records a single real call shape as
 * data, the exact DOM tree (or measured leaf boundary) it produces today, the
 * named instances it exposes, and the teardown / reveal behaviour callers rely
 * on. Fixtures stay independent of `material-addons` at test time.
 */

export interface DomNodeSnapshot {
  readonly tag: string;
  readonly classes?: readonly string[];
  readonly attrs?: Readonly<Record<string, string>>;
  readonly children?: readonly (DomNodeSnapshot | string)[];
  /**
   * True when this node is a component leaf boundary whose internal subtree
   * belongs to the factory component rather than the layout schema.
   */
  readonly leafBoundary?: boolean;
}

export interface InstanceExpectation {
  readonly name: string;
  readonly kind: "element" | "component" | "skeleton-slot";
  readonly tag: string;
  readonly role?: "root" | "form-field" | "form-control" | "container" | "leaf";
  /** Symbolic factory name bound to this instance when created via a factory. */
  readonly factory?: string;
}

export interface TeardownExpectation {
  readonly destroysComponents: readonly string[];
  readonly skipsPlainElements: boolean;
  readonly removesRoot: boolean;
  readonly clearsLayoutKeys: boolean;
  readonly swallowsDestroyErrors: boolean;
  readonly remainingParentChildren?: number;
  readonly note?: string;
}

export interface FormTeardownExpectation {
  readonly destroysFields: readonly string[];
  readonly destroysControls: readonly string[];
  readonly removesFormContainer: boolean;
  readonly remainingHostChildren: number;
  readonly note?: string;
}

export interface RevealExpectation {
  readonly creatorCallsBeforeReveal: number;
  readonly creatorCallsAfterReveal: number;
  readonly domAfterReveal: DomNodeSnapshot;
  readonly preservesSlotIdentity: boolean;
  readonly clearsAriaBusy: boolean;
  readonly updatesRootReference: boolean;
}

export type SchemaCoverage = "covered" | "partial" | "out-of-scope";

export interface MeasuredEnvironment {
  readonly materialVersion: string;
  readonly addonsCommit: string;
  readonly runtime: string;
}

export interface SchemaCallerFixture {
  readonly id: string;
  readonly source: readonly string[];
  readonly measuredWith: MeasuredEnvironment;
  readonly description: string;
  readonly coverage: SchemaCoverage;
  readonly coverageNote: string;
  readonly call: Readonly<Record<string, unknown>>;
  readonly expectedDom: DomNodeSnapshot;
  readonly expectedInstances: readonly InstanceExpectation[];
  readonly expectedTeardown: TeardownExpectation | null;
  readonly expectedFormTeardown?: FormTeardownExpectation;
  readonly expectedReveal?: RevealExpectation;
}
