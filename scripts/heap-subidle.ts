/** Factory sub-idle uses JS data plus code so a usedSize jump is not a red. */
export const FACTORY_SUB_DELTA_MAX_B = 160;

export interface HeapSplitReading {
  jsDataBytes: number;
  codeBytes: number;
}

export function splitHeapBytes(split: HeapSplitReading): number {
  return split.jsDataBytes + split.codeBytes;
}

const median = (values: number[]): number => {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)]!;
};

/** Median subscribed reading minus median idle reading, both already per instance. */
export function factorySubIdleDelta(idlePerInst: readonly number[], subPerInst: readonly number[]): number {
  return median([...subPerInst]) - median([...idlePerInst]);
}

export function factorySubIdleOverLimit(delta: number, maxB = FACTORY_SUB_DELTA_MAX_B): boolean {
  return delta > maxB;
}
