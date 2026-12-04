export interface CountryRankInput {
  cfCode: string;
  name: string;
  rank: number;
  internetUsers?: string;
}

export interface DerivedGeography {
  country: string;
  percentage: number;
}

/**
 * Parses human-readable internet user strings (e.g. "311 million", "1.09 billion", "67M")
 * into numeric millions. Defaults to 15M if missing or unparseable.
 */
export function parseInternetUsersMillions(label?: string): number {
  if (!label) return 15;
  const trimmed = label.trim().toLowerCase();
  if (!trimmed) return 15;

  const match = trimmed.match(/([\d,.]+)\s*(billion|bn|b|million|mn|m|thousand|k)?/i);
  if (!match) return 15;

  const rawNum = Number.parseFloat(match[1].replace(/,/g, ''));
  if (!Number.isFinite(rawNum) || rawNum <= 0) return 15;

  const unit = (match[2] ?? '').toLowerCase();
  if (unit === 'billion' || unit === 'bn' || unit === 'b') {
    return rawNum * 1000;
  }
  if (unit === 'million' || unit === 'mn' || unit === 'm') {
    return rawNum;
  }
  if (unit === 'thousand' || unit === 'k') {
    return Math.max(0.1, rawNum / 1000);
  }
  if (rawNum >= 1_000_000) {
    return rawNum / 1_000_000;
  }
  return rawNum;
}

/**
 * Derives realistic top geographic traffic shares from cross-country Top-20 domain rankings
 * weighted by country internet population and inverse Zipf rank prominence.
 */
export function deriveTopGeographiesFromRankings(
  entries: CountryRankInput[],
  limit = 5
): DerivedGeography[] {
  if (!Array.isArray(entries) || entries.length === 0 || limit <= 0) {
    return [];
  }

  const deduped = new Map<string, CountryRankInput>();
  for (const entry of entries) {
    const code = entry.cfCode?.trim().toUpperCase();
    if (!code || !entry.name) continue;
    const rank = Math.max(1, Math.round(entry.rank));
    const existing = deduped.get(code);
    if (!existing || rank < existing.rank) {
      deduped.set(code, { ...entry, cfCode: code, rank });
    }
  }

  if (deduped.size === 0) return [];

  const weighted = Array.from(deduped.values())
    .map((entry) => {
      const usersMillions = Math.max(0.5, parseInternetUsersMillions(entry.internetUsers));
      const weight = Math.pow(usersMillions, 0.72) / Math.pow(entry.rank, 0.55);
      return { name: entry.name, weight };
    })
    .sort((a, b) => b.weight - a.weight);

  const totalWeight = weighted.reduce((sum, item) => sum + item.weight, 0);
  if (totalWeight <= 0) return [];

  const topSlice = weighted.slice(0, limit);
  const rawPercentages = topSlice.map((item) => (item.weight / totalWeight) * 100);

  // Single or sparse country appearances should not imply 100% exclusive global traffic.
  const maxAllowedSum = deduped.size === 1 ? 85 : deduped.size <= 3 ? 90 : 100;
  const rawSum = rawPercentages.reduce((sum, p) => sum + p, 0);
  const scaleFactor = rawSum > maxAllowedSum && rawSum > 0 ? maxAllowedSum / rawSum : 1;

  const formatted: DerivedGeography[] = topSlice
    .map((item, idx) => ({
      country: item.name,
      percentage: Math.round(rawPercentages[idx] * scaleFactor * 10) / 10,
    }))
    .filter((g) => g.percentage >= 1.0);

  let sum = formatted.reduce((acc, g) => acc + g.percentage, 0);
  if (sum > 100 && formatted.length > 0) {
    const excess = Math.round((sum - 100) * 10) / 10;
    formatted[0].percentage = Math.max(1.0, Math.round((formatted[0].percentage - excess) * 10) / 10);
    sum = formatted.reduce((acc, g) => acc + g.percentage, 0);
    if (sum > 100) {
      formatted[formatted.length - 1].percentage = Math.max(
        1.0,
        Math.round((formatted[formatted.length - 1].percentage - (sum - 100)) * 10) / 10
      );
    }
  }

  return formatted;
}

