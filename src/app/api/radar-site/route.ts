import { NextResponse } from 'next/server';
import { executeWithTimeout, isTursoConfigured, parseJsonField, rowsToObjects } from '../../../lib/turso';
import { getSiteCountryRankings } from '../../../lib/getCountrySites';
import { deriveTopGeographiesFromRankings, type CountryRankInput } from '../../../lib/geoDerivation';
import { COUNTRY_HUB } from '../../top-sites/data/countries';

export const revalidate = 3600; // Cache per-site geography derivations for 1 hour

const CACHE_HEADERS = {
  'Cache-Control': 'public, s-maxage=3600, stale-while-revalidate=300',
};

const COUNTRY_BY_CODE = new Map(
  COUNTRY_HUB.map((country) => [
    country.cfCode.toUpperCase(),
    { name: country.name, internetUsers: country.internetUsers },
  ])
);

/**
 * GET /api/radar-site?siteId=x
 *
 * Derives top visitor geographies from real multi-country domain rankings stored
 * in Turso `country_rankings` (115 countries powered by Cloudflare Radar Top Domains)
 * weighted by country internet population and rank prominence.
 *
 * Legacy `?asn=` requests return empty overrides because Cloudflare Radar's `asn=`
 * HTTP filter measures outbound datacenter/bot traffic rather than human visitors.
 */
export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const siteId = searchParams.get('siteId')?.trim().toLowerCase() ?? '';

  if (!siteId) {
    return NextResponse.json(
      {
        source: 'deprecated',
        geoSource: 'model',
        geographies: null,
        deviceType: null,
        trafficHistory: null,
      },
      { headers: CACHE_HEADERS }
    );
  }

  const matchedByCode = new Map<string, CountryRankInput>();
  let hasLiveRadarMatch = false;

  if (isTursoConfigured()) {
    try {
      const rs = await executeWithTimeout(
        `SELECT cf_code, site_ids
         FROM country_rankings
         WHERE EXISTS (
           SELECT 1 FROM json_each(country_rankings.site_ids) WHERE value = ?
         )`,
        [siteId],
        3000
      );

      if (rs) {
        const rows = rowsToObjects<{ cf_code: string; site_ids: unknown }>(rs);
        for (const row of rows) {
          const code = row.cf_code?.trim().toUpperCase();
          if (!code) continue;
          const siteIds = parseJsonField<string[]>(row.site_ids, []);
          const idx = siteIds.indexOf(siteId);
          if (idx >= 0 && idx < 20) {
            const meta = COUNTRY_BY_CODE.get(code);
            if (meta) {
              matchedByCode.set(code, {
                cfCode: code,
                name: meta.name,
                rank: idx + 1,
                internetUsers: meta.internetUsers,
              });
              hasLiveRadarMatch = true;
            }
          }
        }
      }
    } catch (err) {
      console.warn(`[radar-site] Turso country_rankings lookup failed for ${siteId}:`, err);
    }
  }

  // Merge regional/pinned fallback rankings across curated countries when not present in live rows
  try {
    const rankings = await getSiteCountryRankings(siteId);
    for (const r of rankings) {
      const code = r.cfCode.trim().toUpperCase();
      if (!matchedByCode.has(code)) {
        const meta = COUNTRY_BY_CODE.get(code);
        matchedByCode.set(code, {
          cfCode: code,
          name: r.name,
          rank: r.rank,
          internetUsers: meta?.internetUsers,
        });
      }
    }
  } catch (err) {
    console.warn(`[radar-site] Fallback country ranking lookup failed for ${siteId}:`, err);
  }

  const geographies = deriveTopGeographiesFromRankings(Array.from(matchedByCode.values()), 5);
  const geoSource: 'cloudflare' | 'model' = hasLiveRadarMatch ? 'cloudflare' : 'model';

  return NextResponse.json(
    {
      source: geoSource,
      geoSource,
      siteId,
      geographies: geographies.length > 0 ? geographies : null,
      deviceType: null,
      trafficHistory: null,
    },
    { headers: CACHE_HEADERS }
  );
}
