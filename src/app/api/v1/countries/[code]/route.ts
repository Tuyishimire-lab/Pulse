import { NextRequest } from 'next/server';
import { ALL_COUNTRIES } from '../../../../../app/top-sites/data/countries';
import { getSites } from '../../../../../lib/getSites';
import { resolveCountrySites } from '../../../../../lib/getCountrySites';
import { apiV1Error, apiV1Json, apiV1Options } from '../../../../../lib/apiV1';

export const revalidate = 21600;

export function OPTIONS() {
  return apiV1Options();
}

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ code: string }> }
) {
  const { code } = await context.params;
  const normalized = code.trim().toLowerCase();

  const country =
    ALL_COUNTRIES.find((c) => c.cfCode.toLowerCase() === normalized) ??
    ALL_COUNTRIES.find((c) => c.slug.toLowerCase() === normalized);

  if (!country) {
    return apiV1Error(`Country '${code}' not found`, 404);
  }

  const allSites = await getSites();
  const siteMap = new Map(allSites.map((s) => [s.id, s]));

  let orderedIds: string[] = [];
  let source: string = 'pinned';

  if (country.pinnedSiteIds && country.pinnedSiteIds.length > 0) {
    orderedIds = country.pinnedSiteIds.slice(0, 20);
    source = 'pinned';
  } else {
    const resolved = await resolveCountrySites(country.cfCode, allSites);
    orderedIds = resolved.siteIds.slice(0, 20);
    source = resolved.source;
  }

  const topSites = orderedIds
    .map((id, idx) => {
      const s = siteMap.get(id);
      if (!s) return null;
      return {
        localRank: idx + 1,
        id: s.id,
        name: s.name,
        url: s.url,
        category: s.category,
        globalRank: s.rank,
        baseline: s.baseline,
        rate: s.rate,
      };
    })
    .filter((entry): entry is NonNullable<typeof entry> => entry !== null);

  return apiV1Json(
    {
      country: {
        name: country.name,
        slug: country.slug,
        cfCode: country.cfCode,
        internetUsers: country.internetUsers,
        internetPenetration: country.internetPenetration,
      },
      source,
      topSites,
    },
    undefined,
    21600
  );
}

