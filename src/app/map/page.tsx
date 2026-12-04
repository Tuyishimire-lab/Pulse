import { Metadata } from 'next';
import { ALL_COUNTRIES } from '../top-sites/data/countries';
import { getSites } from '../../lib/getSites';
import { executeWithTimeout, isTursoConfigured, parseJsonField, rowsToObjects } from '../../lib/turso';
import { fetchOutagesData } from '../../lib/radarOutages';
import MapClientWrapper from './MapClientWrapper';
import { CURRENT_YEAR } from '../../lib/currentYear';

const BASE_URL = 'https://www.pulstraffic.com';

export const metadata: Metadata = {
  title: `Global Web Traffic Map ${CURRENT_YEAR} | Pulse`,
  description:
    'Interactive world globe showing internet penetration, the distinctive local platform in each country (from Cloudflare Radar), and connected online population across 115+ countries.',
  alternates: { canonical: `${BASE_URL}/map` },
  openGraph: {
    title: `Global Web Traffic Map ${CURRENT_YEAR} | Pulse`,
    description:
      'Interactive world globe showing internet penetration, the distinctive local platform in each country (from Cloudflare Radar), and connected online population across 115+ countries.',
    url: `${BASE_URL}/map`,
    siteName: 'Pulse',
    type: 'website',
    locale: 'en_US',
    images: [{ url: `${BASE_URL}/map/opengraph-image`, width: 1200, height: 630 }],
  },
  twitter: {
    card: 'summary_large_image',
    title: `Global Web Traffic Map ${CURRENT_YEAR} | Pulse`,
    description:
      'Interactive world globe showing internet penetration, the distinctive local platform in each country (from Cloudflare Radar), and connected online population across 115+ countries.',
    images: [`${BASE_URL}/map/opengraph-image`],
  },
};

export const revalidate = 86400;

// Platforms that top almost every country's Radar list (search, OS/telemetry, CDN, Meta apps,
// ChatGPT). Always skipped so each country's distinctive platform shows through.
const GLOBAL_GIANTS = new Set([
  'google', 'youtube', 'facebook', 'instagram', 'whatsapp', 'apple', 'microsoft', 'office',
  'bing', 'copilot', 'cloudflare', 'chatgpt', 'openai', 'aws',
]);

// Radar ranks DNS lookups, so apps that phone home everywhere (Adobe, Spotify, Snapchat...) also
// rank highly worldwide. Any site in the top 15 of more than a third of countries is treated as
// global, so the exclusion list stays data-driven as rankings change.
const UBIQUITY_SHARE = 1 / 3;
const RADAR_HEAD = 15;
const MIN_ROWS_FOR_UBIQUITY = 20;

function ubiquitousSites(rankings: Map<string, RankingRow>): Set<string> {
  const out = new Set(GLOBAL_GIANTS);
  if (rankings.size < MIN_ROWS_FOR_UBIQUITY) return out;
  const freq = new Map<string, number>();
  for (const r of rankings.values()) {
    for (const id of new Set((r.site_ids ?? []).slice(0, RADAR_HEAD))) freq.set(id, (freq.get(id) ?? 0) + 1);
  }
  for (const [id, n] of freq) if (n / rankings.size > UBIQUITY_SHARE) out.add(id);
  return out;
}

interface RankingRow {
  cf_code: string;
  site_ids: string[] | null;
  updated_at: string;
}

async function getCountryRankings(): Promise<Map<string, RankingRow>> {
  if (!isTursoConfigured()) return new Map();
  try {
    const rs = await executeWithTimeout(
      'SELECT cf_code, site_ids, updated_at FROM country_rankings',
      [],
      3000
    );
    if (!rs) return new Map();
    const rows = rowsToObjects<{ cf_code: string; site_ids: unknown; updated_at: string }>(rs);
    return new Map(
      rows.map((r) => [
        r.cf_code.toUpperCase(),
        {
          cf_code: r.cf_code,
          site_ids: parseJsonField<string[]>(r.site_ids, []),
          updated_at: r.updated_at,
        },
      ])
    );
  } catch {
    return new Map();
  }
}

export default async function MapPage() {
  // Live site data, Cloudflare Radar country rankings, and active outages
  const [liveSites, rankings, outagePayload] = await Promise.all([
    getSites(),
    getCountryRankings(),
    fetchOutagesData().catch(() => ({ outages: [], source: 'fallback' })),
  ]);
  const siteById = Object.fromEntries(liveSites.map((s) => [s.id, s]));
  const globalSites = ubiquitousSites(rankings);

  // Build active outage count lookup keyed by ISO alpha-2 country code
  const outageCountsByCode = new Map<string, number>();
  const codeByNameLower = new Map(ALL_COUNTRIES.map((c) => [c.name.toLowerCase(), c.cfCode.toUpperCase()]));
  for (const outage of outagePayload.outages ?? []) {
    if (outage.status !== 'ongoing') continue;
    const seenForOutage = new Set<string>();
    for (const loc of outage.locations ?? []) {
      const trimmed = loc.trim();
      if (!trimmed) continue;
      const upper = trimmed.toUpperCase();
      const matchedCode =
        upper.length === 2
          ? upper
          : codeByNameLower.get(trimmed.toLowerCase()) ?? '';
      if (matchedCode && !seenForOutage.has(matchedCode)) {
        seenForOutage.add(matchedCode);
        outageCountsByCode.set(matchedCode, (outageCountsByCode.get(matchedCode) ?? 0) + 1);
      }
    }
  }

  // Build country lookup map - keyed by cfCode (ISO alpha-2)
  const countryMap = new Map(
    ALL_COUNTRIES.map((c) => {
      const code = c.cfCode.toUpperCase();
      const topSiteId = c.pinnedSiteIds?.[0] ?? 'google';
      const topSite = siteById[topSiteId];

      let usersRaw = 0;
      const lowerUsers = (c.internetUsers || '').toLowerCase();
      if (lowerUsers.includes('billion')) {
        usersRaw = (parseFloat(lowerUsers) || 1) * 1000;
      } else if (lowerUsers.includes('million')) {
        usersRaw = parseFloat(lowerUsers) || 1;
      } else if (lowerUsers.includes('k')) {
        usersRaw = (parseFloat(lowerUsers) || 1) / 1000;
      } else {
        usersRaw = parseFloat(lowerUsers) || 10;
      }

      // Distinctive platform: Cloudflare Radar ranking first, curated pinned list as fallback
      const ranking = rankings.get(code);
      const pickLocal = (ids: string[]) => ids.find((id) => siteById[id] && !globalSites.has(id));
      const radarIds = ranking?.site_ids ?? [];
      const radarLocal = pickLocal(radarIds.slice(0, RADAR_HEAD));
      const curatedLocal = radarLocal ? undefined : pickLocal(c.pinnedSiteIds ?? []);
      const localId = radarLocal ?? curatedLocal ?? null;
      const localSite = localId ? siteById[localId] : undefined;

      // Top 5 ranked platforms for Country Inspector (live Radar list or curated fallback)
      const sourceIds = radarIds.length > 0 ? radarIds : (c.pinnedSiteIds ?? []);
      const topSites = sourceIds
        .map((id) => siteById[id])
        .filter((s): s is NonNullable<typeof s> => Boolean(s))
        .slice(0, 5)
        .map((s) => ({
          id: s.id,
          name: s.name,
          color: s.color,
          url: s.url,
          logo: s.logo,
        }));

      return [
        code,
        {
          slug: c.slug,
          name: c.name,
          internetUsers: c.internetUsers,
          internetUsersMillions: usersRaw,
          internetPenetration: c.internetPenetration,
          topSiteName: topSite?.name ?? 'Google',
          topSiteId: topSiteId,
          topSiteColor: topSite?.color ?? '#4A9EFF',
          localPlatformId: localId,
          localPlatformName: localSite?.name ?? null,
          localPlatformSource: radarLocal ? ('radar' as const) : curatedLocal ? ('curated' as const) : null,
          radarUpdatedAt: radarLocal ? ranking?.updated_at ?? null : null,
          topSites,
          topSitesSource: radarIds.length > 0 ? ('radar' as const) : ('curated' as const),
          activeOutageCount: outageCountsByCode.get(code) ?? 0,
        },
      ];
    }),
  );

  const jsonLd = {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'WebApplication',
        name: 'Pulse Global Web Traffic Map',
        url: `${BASE_URL}/map`,
        description:
          'Interactive world map showing internet penetration rates and top websites in 115+ countries.',
        applicationCategory: 'DataVisualization',
        operatingSystem: 'All',
        creator: {
          '@type': 'Organization',
          name: 'Pulse',
          url: BASE_URL,
        },
      },
      {
        '@type': 'BreadcrumbList',
        itemListElement: [
          {
            '@type': 'ListItem',
            position: 1,
            name: 'Home',
            item: BASE_URL,
          },
          {
            '@type': 'ListItem',
            position: 2,
            name: 'Global Map',
            item: `${BASE_URL}/map`,
          },
        ],
      },
    ],
  };

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
      />
      <MapClientWrapper countryMap={Object.fromEntries(countryMap)} />
    </>
  );
}
