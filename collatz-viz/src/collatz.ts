export interface CollatzParams {
  q: number
  w: number
}

export interface RangeStats {
  power: number
  lo: number
  hi: number
  count: number
  connections: number
  ratio: number
}

/** Reverse Collatz predecessors for generalized q·n + w (odd step). */
export function getPredecessors(n: number, { q, w }: CollatzParams): number[] {
  const preds: number[] = [2 * n]

  const diff = n - w
  if (diff > 0 && diff % q === 0) {
    const k = diff / q
    if (k > 0 && k % 2 === 1) {
      preds.push(k)
    }
  }

  return preds
}

export function rangeBounds(power: number): { lo: number; hi: number } {
  return { lo: 2 ** power, hi: 2 ** (power + 1) }
}

/** Inclusive range [2^power, 2^(power+1)] — boundary values belong to two adjacent ranges. */
export function rangeNumbers(power: number): number[] {
  const { lo, hi } = rangeBounds(power)
  const count = hi - lo + 1
  if (count > 4096) {
    throw new RangeError(`Range ${lo}–${hi} too large to enumerate (${count} values)`)
  }
  const nums: number[] = new Array(count)
  for (let i = 0; i < count; i++) nums[i] = lo + i
  return nums
}

export function rangeLabel(power: number): string {
  const { lo, hi } = rangeBounds(power)
  return `${lo}–${hi}`
}

export function computeRangeStats(power: number, params: CollatzParams): RangeStats {
  const { lo, hi } = rangeBounds(power)
  let connections = 0
  for (let n = lo; n <= hi; n++) {
    connections += getPredecessors(n, params).length
  }
  const count = hi - lo + 1
  return {
    power,
    lo,
    hi,
    count,
    connections,
    ratio: count > 0 ? connections / count : 0,
  }
}

export function maxPowerForViewport(
  width: number,
  height: number,
  paddingTop: number,
  bottomRowHeight: number,
  minRowHeight: number,
  minCellWidth = 6,
  hardCap = 18,
): number {
  const byHeight = maxPowerForHeight(height - paddingTop, bottomRowHeight, minRowHeight)
  const maxCells = Math.max(3, Math.floor((width - 48) / minCellWidth))
  const byWidth = Math.max(1, Math.floor(Math.log2(maxCells - 1)))
  return Math.max(1, Math.min(byHeight, byWidth, hardCap))
}

export function computeAllRangeStats(
  maxPower: number,
  params: CollatzParams,
): RangeStats[] {
  const stats: RangeStats[] = []
  for (let p = 1; p <= maxPower; p++) {
    stats.push(computeRangeStats(p, params))
  }
  return stats
}

export function averageRatio(stats: RangeStats[]): number {
  if (stats.length === 0) return 0
  const sum = stats.reduce((acc, s) => acc + s.ratio, 0)
  return sum / stats.length
}

export function maxPowerForHeight(
  availableHeight: number,
  bottomRowHeight: number,
  minRowHeight: number,
): number {
  const usable = availableHeight - bottomRowHeight
  if (usable <= 0) return 1
  return Math.max(1, Math.floor(usable / minRowHeight))
}
