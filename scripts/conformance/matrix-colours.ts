export const colourThemes = ["light", "dark", "seed"] as const;
export const matrixSeed = "#006C4C";

export type ColourTheme = typeof colourThemes[number];
export type ResolvedColours = Record<ColourTheme, string>;
export type ThemePalettes = Record<ColourTheme, Record<string, string>>;

const byteHex = (value: number) => Math.round(value).toString(16).padStart(2, "0").toUpperCase();

/** Extract the first colour stop from a CSS linear-gradient() layer (e.g. a painted state layer). */
export function unwrapGradientColour(value: string): string {
  const trimmed = value.trim();
  if (!/^linear-gradient\(/i.test(trimmed)) return value;
  const open = trimmed.indexOf("(");
  let depth = 0;
  let close = -1;
  for (let i = open; i < trimmed.length; i++) {
    if (trimmed[i] === "(") depth++;
    else if (trimmed[i] === ")" && --depth === 0) { close = i; break; }
  }
  if (close === -1) return value;
  const args: string[] = [];
  let start = open + 1;
  depth = 0;
  for (let i = open + 1; i < close; i++) {
    if (trimmed[i] === "(") depth++;
    else if (trimmed[i] === ")") depth--;
    else if (trimmed[i] === "," && depth === 0) {
      args.push(trimmed.slice(start, i).trim());
      start = i + 1;
    }
  }
  args.push(trimmed.slice(start, close).trim());
  const first = args.find(arg => !/^(?:to\s|in\s|-?[\d.]+(?:deg|rad|grad|turn)\b)/i.test(arg));
  if (!first) return value;
  // Strip trailing stop positions (e.g. "0%", "100%", "12px") while keeping function calls intact.
  const call = /^(?:rgba?|color)\([^)]*\)/i.exec(first);
  if (call) return call[0];
  return first.split(/\s+/)[0]!;
}

export function parseColour(value: string): { hex: string; opacity: number } {
  const unwrapped = unwrapGradientColour(value).trim();
  if (unwrapped.toLowerCase() === "transparent") return { hex: "#000000", opacity: 0 };
  if (/^#[\da-f]{6}$/i.test(unwrapped)) return { hex: unwrapped.toUpperCase(), opacity: 1 };
  const rgb = /^rgba?\(([\d.]+),\s*([\d.]+),\s*([\d.]+)(?:,\s*([\d.]+))?\)$/.exec(unwrapped);
  const srgb = /^color\(srgb ([\d.]+) ([\d.]+) ([\d.]+)(?: \/ ([\d.]+))?\)$/.exec(unwrapped);
  const channels = rgb ?? srgb;
  if (!channels) throw new Error(`Cannot read colour "${value}"`);
  const hex = "#" + channels.slice(1, 4).map(channel => byteHex(Number(channel) * (rgb ? 1 : 255))).join("");
  return { hex, opacity: Number(channels[4] ?? 1) };
}

export function readColourRoles(readings: ResolvedColours[], palettes: ThemePalettes) {
  const colours = readings.map(reading => colourThemes.map(theme => parseColour(reading[theme])));
  const transparent = colours.every(reading => reading.every(value => value.opacity === 0));
  const matches = Object.keys(palettes.light).filter(role => colours.every(reading =>
    colourThemes.every((theme, index) => {
      const colour = reading[index]!;
      return colour.opacity > 0 && colour.hex === palettes[theme][role];
    }),
  ));
  // Surface tint is a named alias of primary. They are one matching role
  // when both resolve to the measured colours in every theme.
  const roles = matches.includes("Primary") ? matches.filter(role => role !== "SurfaceTint") : matches;
  const role = roles.length === 1 ? roles[0]! : null;
  const resolved = colours.map(reading => {
    const hex = (index: number) => {
      const { hex, opacity } = reading[index]!;
      if (role || opacity === 1) return hex;
      return opacity === 0 ? "#00000000" : hex + byteHex(opacity * 255);
    };
    return { light: hex(0), dark: hex(1), seed: hex(2) };
  });
  return { role, transparent, resolved };
}
