export const colourThemes = ["light", "dark", "seed"] as const;
export const matrixSeed = "#006C4C";

export type ColourTheme = typeof colourThemes[number];
export type ResolvedColours = Record<ColourTheme, string>;
export type ThemePalettes = Record<ColourTheme, Record<string, string>>;

const byteHex = (value: number) => Math.round(value).toString(16).padStart(2, "0").toUpperCase();

export function parseColour(value: string): { hex: string; opacity: number } {
  if (/^#[\da-f]{6}$/i.test(value)) return { hex: value.toUpperCase(), opacity: 1 };
  const rgb = /^rgba?\(([\d.]+),\s*([\d.]+),\s*([\d.]+)(?:,\s*([\d.]+))?\)$/.exec(value);
  const srgb = /^color\(srgb ([\d.]+) ([\d.]+) ([\d.]+)(?: \/ ([\d.]+))?\)$/.exec(value);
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

function hexToRgb(hex: string): [number, number, number] {
  return [
    Number.parseInt(hex.slice(1, 3), 16),
    Number.parseInt(hex.slice(3, 5), 16),
    Number.parseInt(hex.slice(5, 7), 16),
  ];
}

function srgbOverClose(layerHex: string, opacity: number, baseHex: string, actualHex: string): boolean {
  const [lr, lg, lb] = hexToRgb(layerHex);
  const [br, bg, bb] = hexToRgb(baseHex);
  const [ar, ag, ab] = hexToRgb(actualHex);
  const er = lr * opacity + br * (1 - opacity);
  const eg = lg * opacity + bg * (1 - opacity);
  const eb = lb * opacity + bb * (1 - opacity);
  return Math.abs(ar - er) <= 1.5 && Math.abs(ag - eg) <= 1.5 && Math.abs(ab - eb) <= 1.5;
}

export function readBlendedColourRoles(
  readings: ResolvedColours[],
  restReadings: ResolvedColours[],
  opacity: number,
  palettes: ThemePalettes,
) {
  const colours = readings.map(reading => colourThemes.map(theme => parseColour(reading[theme])));
  const restColours = restReadings.map(reading => colourThemes.map(theme => parseColour(reading[theme])));
  const transparent = colours.every((reading, rIdx) => reading.every((value, tIdx) =>
    value.opacity === 0 || (value.opacity === restColours[rIdx]![tIdx]!.opacity && value.hex === restColours[rIdx]![tIdx]!.hex),
  ));
  const matches = transparent ? [] : Object.keys(palettes.light).filter(role => colours.every((reading, rIdx) =>
    colourThemes.every((theme, tIdx) => {
      const state = reading[tIdx]!;
      const rest = restColours[rIdx]![tIdx]!;
      if (rest.opacity === 0) return state.opacity > 0 && state.hex === palettes[theme][role];
      return srgbOverClose(palettes[theme][role]!, opacity, rest.hex, state.hex);
    }),
  ));
  const roles = matches.includes("Primary") ? matches.filter(role => role !== "SurfaceTint") : matches;
  const role = roles.length === 1 ? roles[0]! : null;
  const resolved = colours.map(reading => ({
    light: reading[0]!.hex,
    dark: reading[1]!.hex,
    seed: reading[2]!.hex,
  }));
  return { role, transparent, resolved };
}

export function solveBlendedOpacity(stateValue: string, restValue: string, layerHex: string): number {
  const state = parseColour(stateValue);
  const rest = parseColour(restValue);
  if (rest.opacity === 0) return Math.round(state.opacity * 100) / 100;
  if (state.hex === rest.hex) return 0;
  const s = hexToRgb(state.hex);
  const r = hexToRgb(rest.hex);
  const l = hexToRgb(layerHex);
  let num = 0;
  let den = 0;
  for (let i = 0; i < 3; i++) {
    const d = l[i]! - r[i]!;
    num += (s[i]! - r[i]!) * d;
    den += d * d;
  }
  if (den === 0) return 0;
  const alpha = Math.max(0, Math.min(1, num / den));
  return Math.round(alpha * 100) / 100;
}
