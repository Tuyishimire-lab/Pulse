import catalog from '../../../data/catalog.json' with { type: 'json' };

export interface SiteConfig {
  id: string;
  name: string;
  url: string;
  category: string;
  logo: string;
  color: string;
  glow: string;
  rank: number;
  baseline: string;
  baselineRaw: number;
  rate: number;
  progress: number;
  asn?: number[];
  keywords?: string[] | null;
  rank_history?: { rank: number; date: string }[];
  updated_at?: string;
}

export type SiteMeta = Pick<SiteConfig, 'id' | 'name' | 'url' | 'category' | 'logo' | 'color' | 'glow' | 'asn'>;

interface CatalogSiteRecord {
  id: string;
  name: string;
  url: string;
  category: string;
  baselineRaw: number;
  logo: string;
  color: string;
  glow: string;
  asn?: number[];
}

const SECONDS_PER_MONTH = 2_628_000;

function formatBaseline(monthly: number): string {
  if (monthly >= 1_000_000_000) {
    return `${(monthly / 1_000_000_000).toFixed(1)}B / mo`;
  }
  if (monthly >= 1_000_000) {
    return `${(monthly / 1_000_000).toFixed(1)}M / mo`;
  }
  return `${(monthly / 1_000).toFixed(1)}K / mo`;
}

function computeRate(monthly: number): number {
  return Math.max(1, Math.floor(monthly / SECONDS_PER_MONTH));
}

export const CATEGORIES: { id: string; label: string }[] = catalog.categories;

const sortedCatalogSites = [...(catalog.sites as CatalogSiteRecord[])].sort(
  (a, b) => (b.baselineRaw - a.baselineRaw) || a.id.localeCompare(b.id)
);
const maxBaselineRaw = sortedCatalogSites[0]?.baselineRaw ?? 1;

export const SITES: SiteConfig[] = sortedCatalogSites.map((s, idx) => ({
  id: s.id,
  name: s.name,
  url: s.url,
  rank: idx + 1,
  category: s.category,
  baseline: formatBaseline(s.baselineRaw),
  baselineRaw: s.baselineRaw,
  rate: computeRate(s.baselineRaw),
  logo: s.logo,
  color: s.color,
  glow: s.glow,
  progress: Math.max(0.1, Math.round((s.baselineRaw / maxBaselineRaw) * 1000) / 10),
  ...(s.asn ? { asn: s.asn } : {}),
}));

export const SITE_META: Record<string, SiteMeta> = Object.fromEntries(
  SITES.map((s) => [
    s.id,
    {
      id: s.id,
      name: s.name,
      url: s.url,
      category: s.category,
      logo: s.logo,
      color: s.color,
      glow: s.glow,
      asn: s.asn,
    },
  ])
);

/**
 * Authoritative catalog size - decoupled as a scalar constant for bundler tree-shaking isolation.
 * Re-exported from siteCount.ts for backward compatibility.
 */
export { SITE_COUNT } from './siteCount';
