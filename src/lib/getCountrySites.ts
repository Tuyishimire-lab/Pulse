// Unified country site resolver - 4-tier fallback strategy:
//
//  Tier 1  Hand-crafted pinnedSiteIds (in countries.ts) - highest confidence, skip this lib
//  Tier 2  Turso country_rankings cache (written daily by cron) - stale if > 25h old
//  Tier 3  Live Cloudflare Radar lookup - used when cron hasn't run or data is stale
//  Tier 4  PTI Regional Profile - curated per-region 20-site lists, no Baidu/Yandex
//  Tier 5  Smart-filtered global fallback - global top-20 minus region-irrelevant sites

import { cache } from 'react';
import type { SiteConfig } from '../app/data/sites';
import { COUNTRIES } from '../app/top-sites/data/countries';
import { getRegionalProfile, GLOBALLY_IRRELEVANT } from '../app/top-sites/data/regionalProfiles';
import { cachedQuery } from './cachedQuery';
import {
  executeWithTimeout,
  getTurso,
  isTursoConfigured,
  parseJsonField,
  rowsToObjects,
} from './turso';

export interface CountryRankingCacheEntry {
  cfCode: string;
  siteIds: string[];
  source: string;
  updatedAt: string;
}

const getCachedCountryRankingsList = cachedQuery(
  async function fetchAllCountryRankings(): Promise<CountryRankingCacheEntry[]> {
    if (!isTursoConfigured()) return [];
    try {
      const rs = await executeWithTimeout(
        'SELECT cf_code, site_ids, source, updated_at FROM country_rankings',
        [],
        3000
      );
      if (!rs) return [];
      const rows = rowsToObjects<{
        cf_code: string;
        site_ids: unknown;
        source: string;
        updated_at: string;
      }>(rs);
      return rows
        .filter((r) => typeof r.cf_code === 'string' && r.cf_code.trim().length > 0)
        .map((r) => ({
          cfCode: r.cf_code.trim().toUpperCase(),
          siteIds: parseJsonField<string[]>(r.site_ids, []),
          source: r.source ?? 'radar',
          updatedAt: r.updated_at ?? '',
        }));
    } catch {
      return [];
    }
  },
  ['pulse-country-rankings-v1'],
  { revalidate: 21600, tags: ['pulse-countries'] }
);

/**
 * Returns all country rankings keyed by uppercase ISO alpha-2 country code.
 * Backed by a 6-hour cross-request cache + per-request memoization (115 rows once every 6h).
 */
export const getAllCountryRankings = cache(async function getAllCountryRankings(): Promise<
  Map<string, CountryRankingCacheEntry>
> {
  const entries = await getCachedCountryRankingsList();
  return new Map(entries.map((entry) => [entry.cfCode, entry]));
});

const STALE_THRESHOLD_MS = 25 * 60 * 60 * 1000; // 25 hours

export const RADAR_DOMAIN_ALIASES: Record<string, string> = {
  'twitter.com': 'x',
  't.co': 'x',
  'openai.com': 'chatgpt',
  'fb.com': 'facebook',
  'm.facebook.com': 'facebook',
  'youtu.be': 'youtube',
  'en.wikipedia.org': 'wikipedia',
  'characterai.com': 'characterai',
  'notion.site': 'notion',
  'us.temu.com': 'temu',
  'yahoo.co.jp': 'yahoo',
  'rakuten.co.jp': 'rakuten',
  'mercadolivre.com.br': 'mercadolibre',
  'mercadolibre.com.ar': 'mercadolibre',
  'mercadolibre.com.mx': 'mercadolibre',
  'mercadolibre.com.co': 'mercadolibre',
  'mercadolibre.cl': 'mercadolibre',
  'vkontakte.ru': 'vk',
  'line.me': 'line',
  'seznam.cz': 'seznam',
  'coupang.com': 'coupang',
  'flipkart.com': 'flipkart',
  'bbc.co.uk': 'bbc',
  'yandex.ru': 'yandex',
  'yandex.net': 'yandex',
  'ya.ru': 'yandex',
};

const MULTI_TLD_BRANDS: Record<string, string> = {
  google: 'google',
  amazon: 'amazon',
  ebay: 'ebay',
  yahoo: 'yahoo',
  mercadolibre: 'mercadolibre',
  mercadolivre: 'mercadolibre',
  rakuten: 'rakuten',
  pinterest: 'pinterest',
  shopify: 'shopify',
  indeed: 'indeed',
};

// ---------- Domain -> Site matching ------------------------------------------
export function matchRadarDomainToSiteId(domain: string, allSites: SiteConfig[]): string | undefined {
  const d = domain.toLowerCase().replace(/^www\./, '');

  // 1. Direct alias lookup
  if (RADAR_DOMAIN_ALIASES[d]) {
    return RADAR_DOMAIN_ALIASES[d];
  }

  // 2. Exact host match, or a subdomain of a catalog host (cdn.example.com -> example).
  for (const site of allSites) {
    const siteHost = site.url
      .replace(/https?:\/\/(www\.)?/, '')
      .split('/')[0]
      .toLowerCase();
    if (siteHost === d || d.endsWith('.' + siteHost)) {
      return site.id;
    }
  }

  // 3. Multi-country ccTLD match for global brands (e.g. amazon.co.jp, google.co.in, ebay.de)
  const firstLabel = d.split('.')[0];
  if (firstLabel && MULTI_TLD_BRANDS[firstLabel]) {
    return MULTI_TLD_BRANDS[firstLabel];
  }

  return undefined;
}

/** Backfills a list of siteIds up to 20 using the country's regional profile and global fallback. */
export function ensureTwentyCountrySites(
  siteIds: string[],
  cfCode: string,
  allSites: SiteConfig[]
): string[] {
  const validCatalogIds = new Set(allSites.map((s) => s.id));
  const result: string[] = [];

  for (const id of siteIds) {
    if (validCatalogIds.has(id) && !result.includes(id)) {
      result.push(id);
    }
    if (result.length >= 20) return result;
  }

  const regionalIds = getRegionalProfile(cfCode);
  for (const id of regionalIds) {
    if (validCatalogIds.has(id) && !result.includes(id)) {
      result.push(id);
    }
    if (result.length >= 20) return result;
  }

  const globalFallback = allSites
    .filter((s) => !GLOBALLY_IRRELEVANT.has(s.id))
    .sort((a, b) => a.rank - b.rank);

  for (const site of globalFallback) {
    if (!result.includes(site.id)) {
      result.push(site.id);
    }
    if (result.length >= 20) break;
  }

  return result;
}

// ---------- Tier 3: Live Cloudflare Radar lookup ----------------------------
async function fetchRadarForCountry(cfCode: string, allSites: SiteConfig[]): Promise<string[]> {
  const token = process.env.CLOUDFLARE_API_TOKEN;
  if (!token) return [];

  try {
    const res = await fetch(
      `https://api.cloudflare.com/client/v4/radar/ranking/top?limit=100&location=${cfCode}&format=json`,
      {
        headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
        signal: AbortSignal.timeout(8000),
      }
    );
    if (!res.ok) return [];
    const json = await res.json();
    if (!json.success || !json.result?.top_0) return [];

    const siteIds: string[] = [];
    for (const item of json.result.top_0 as { domain: string; rank: number }[]) {
      const matchedId = matchRadarDomainToSiteId(item.domain, allSites);
      if (matchedId && !siteIds.includes(matchedId)) siteIds.push(matchedId);
      if (siteIds.length >= 20) break;
    }
    return siteIds;
  } catch {
    return [];
  }
}

// ---------- Main resolver ----------------------------------------------------
export interface CountrySitesResult {
  siteIds: string[];
  source: 'pinned' | 'turso-cache' | 'live-radar' | 'regional-profile' | 'smart-filter';
  cronLastRan: string | null;
}

function withTimeout<T, F>(promise: PromiseLike<T>, ms: number, fallback: F): Promise<T | F> {
  return Promise.race([
    Promise.resolve(promise),
    new Promise<F>((resolve) => setTimeout(() => resolve(fallback), ms)),
  ]);
}

export async function resolveCountrySites(
  cfCode: string,
  allSites: SiteConfig[]
): Promise<CountrySitesResult> {
  // ── Tier 2: Cached Turso country_rankings map (written daily by cron) ─────
  let cronLastRan: string | null = null;
  const normalizedCode = cfCode.toUpperCase();

  try {
    const rankingsMap = await getAllCountryRankings();
    const cachedEntry = rankingsMap.get(normalizedCode);
    if (cachedEntry) {
      cronLastRan = cachedEntry.updatedAt;
      const age = Date.now() - new Date(cachedEntry.updatedAt).getTime();
      if (age < STALE_THRESHOLD_MS && Array.isArray(cachedEntry.siteIds) && cachedEntry.siteIds.length >= 10) {
        return {
          siteIds: ensureTwentyCountrySites(cachedEntry.siteIds, cfCode, allSites),
          source: 'turso-cache',
          cronLastRan,
        };
      }
    }
  } catch {
    // Fallback to live lookup below
  }

  // ── Tier 3: Live Cloudflare Radar lookup (cron missed or data stale) ─────
  const radarIds = await withTimeout(fetchRadarForCountry(cfCode, allSites), 3000, []);
  if (radarIds.length >= 10) {
    const fullIds = ensureTwentyCountrySites(radarIds, cfCode, allSites);
    const db = getTurso();
    if (db) {
      db.execute({
        sql: `INSERT INTO country_rankings (cf_code, site_ids, source, updated_at)
              VALUES (?, ?, ?, ?)
              ON CONFLICT(cf_code) DO UPDATE SET
                site_ids = excluded.site_ids,
                source = excluded.source,
                updated_at = excluded.updated_at`,
        args: [cfCode.toUpperCase(), JSON.stringify(fullIds), 'radar', new Date().toISOString()],
      }).catch(() => {});
    }
    return { siteIds: fullIds, source: 'live-radar', cronLastRan };
  }

  // ── Tier 4: PTI Regional Profile ─────────────────────────────────────────
  const regionalIds = getRegionalProfile(cfCode);
  if (regionalIds.length >= 10) {
    return {
      siteIds: ensureTwentyCountrySites(regionalIds, cfCode, allSites),
      source: 'regional-profile',
      cronLastRan,
    };
  }

  // ── Tier 5: Smart-filtered global fallback ────────────────────────────────
  return {
    siteIds: ensureTwentyCountrySites([], cfCode, allSites),
    source: 'smart-filter',
    cronLastRan,
  };
}

// ---------- Reverse Country Ranking Lookup (Site -> Countries) ----------------
export interface SiteCountryRank {
  slug: string;
  name: string;
  cfCode: string;
  flag: string;
  rank: number;
}

const COUNTRY_FLAGS: Record<string, string> = {
  US: '🇺🇸', IN: '🇮🇳', BR: '🇧🇷', GB: '🇬🇧', DE: '🇩🇪', JP: '🇯🇵', FR: '🇫🇷',
  CA: '🇨🇦', AU: '🇦🇺', MX: '🇲🇽', KR: '🇰🇷', ID: '🇮🇩', IT: '🇮🇹', ES: '🇪🇸',
  NL: '🇳🇱', TR: '🇹🇷', PL: '🇵🇱', AR: '🇦🇷', ZA: '🇿🇦', NG: '🇳🇬', PH: '🇵🇭',
  VN: '🇻🇳', SG: '🇸🇬', SE: '🇸🇪', CH: '🇨🇭', AE: '🇦🇪', SA: '🇸🇦', EG: '🇪🇬',
  CO: '🇨🇴', CL: '🇨🇱', PE: '🇵🇪', TH: '🇹🇭', MY: '🇲🇾', PK: '🇵🇰', BD: '🇧🇩',
  UA: '🇺🇦', RO: '🇷🇴', CZ: '🇨🇿', PT: '🇵🇹', BE: '🇧🇪', AT: '🇦🇹', IL: '🇮🇱',
  IE: '🇮🇪', NO: '🇳🇴', DK: '🇩🇰', FI: '🇫🇮', NZ: '🇳🇿', GR: '🇬🇷', HU: '🇭🇺',
  KE: '🇰🇪',
};

/**
 * Resolves all countries where `siteId` ranks in the Top 20.
 * Reads from the cached `country_rankings` map in memory (zero per-site SQL JSON scans)
 * and falls back to `pinnedSiteIds` and `getRegionalProfile` in `COUNTRIES`.
 */
export async function getSiteCountryRankings(siteId: string): Promise<SiteCountryRank[]> {
  const results = new Map<string, SiteCountryRank>();

  try {
    const rankingsMap = await getAllCountryRankings();
    for (const [code, row] of rankingsMap) {
      const idx = row.siteIds.indexOf(siteId);
      if (idx >= 0 && idx < 20) {
        const countryMeta = COUNTRIES.find(
          (c) => c.cfCode.toUpperCase() === code
        );
        if (countryMeta) {
          results.set(code, {
            slug: countryMeta.slug,
            name: countryMeta.name,
            cfCode: code,
            flag: countryMeta.flag || COUNTRY_FLAGS[code] || '🌐',
            rank: idx + 1,
          });
        }
      }
    }
  } catch {
    // Fallback to static evaluation below
  }

  for (const country of COUNTRIES) {
    const code = country.cfCode.toUpperCase();
    if (results.has(code)) continue;

    const list =
      country.pinnedSiteIds && country.pinnedSiteIds.length > 0
        ? country.pinnedSiteIds
        : getRegionalProfile(code);

    const idx = list.indexOf(siteId);
    if (idx >= 0 && idx < 20) {
      results.set(code, {
        slug: country.slug,
        name: country.name,
        cfCode: code,
        flag: country.flag || COUNTRY_FLAGS[code] || '🌐',
        rank: idx + 1,
      });
    }
  }

  return Array.from(results.values()).sort((a, b) => a.rank - b.rank || a.name.localeCompare(b.name));
}
