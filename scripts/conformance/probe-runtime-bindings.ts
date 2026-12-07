import type { BindingTarget, ProbeRole } from "./probe-bindings";
import type { ProbeSnapshot, ProbeStylesheet } from "./probe-snapshot-bindings";

const typographyProperties = {
  "font-size": "size", "line-height": "line-height", "letter-spacing": "tracking", "font-weight": "weight",
} as const;

export type RuntimeProbeManifest = {
  schema: 1;
  sourceHash: string;
  css: ProbeStylesheet;
  colour: Readonly<Record<string, string>>;
  shape: Readonly<Record<string, string>>;
  state: Readonly<Record<string, string>>;
  typography: Readonly<Record<string, Readonly<Record<keyof typeof typographyProperties, string>>>>;
  typographyCollisions: readonly (readonly string[])[];
};

export function runtimeProbeRoles(snapshot: ProbeSnapshot, manifest: RuntimeProbeManifest): ProbeRole[] {
  if (manifest.schema !== 1 || !snapshot.theme.source || snapshot.theme.source !== manifest.sourceHash ||
      !snapshot.theme.css.some(sheet => sheet.file === manifest.css.file && sheet.sha256 === manifest.css.sha256)) {
    throw new Error("Runtime probe manifest does not describe the captured stylesheet");
  }
  return [
    ...Object.entries(manifest.colour).map(([role, value]): ProbeRole => ({
      id: "md.sys.color." + role, kind: "colour", markers: [{ value, channel: "rgb" }],
    })),
    ...Object.entries(manifest.shape).map(([role, value]): ProbeRole => ({
      id: "md.sys.shape.corner." + role, kind: "shape", markers: [{ value }],
    })),
    ...Object.entries(manifest.state).flatMap(([key, value]): ProbeRole[] => {
      const match = /^(hover|focus|pressed|dragged)-state-layer-opacity$/.exec(key);
      return match ? [{
        id: "md.sys.state." + match[1] + ".state-layer-opacity",
        kind: "opacity", markers: [{ value, channel: "alpha" }],
      }] : [];
    }),
    ...Object.entries(manifest.typography).map(([role, values]): ProbeRole => {
      const id = "md.sys.typescale." + role;
      return {
        id, kind: "typography",
        markers: Object.entries(typographyProperties).map(([property, suffix]) => ({
          property, value: values[property as keyof typeof typographyProperties], witnessRole: id + "." + suffix,
        })),
      };
    }),
  ];
}

/** Keep the requested CSS metric while using the role's full typography tuple as corroboration. */
export function runtimeBindingTarget(target: BindingTarget): BindingTarget {
  const role = target.role;
  const type = /^(md\.sys\.typescale\.[a-z-]+)(?:\.(?:size|line-height|tracking|weight))?$/.exec(role ?? "");
  return type && Object.hasOwn(typographyProperties, target.property) ? { ...target, role: type[1] } : target;
}
