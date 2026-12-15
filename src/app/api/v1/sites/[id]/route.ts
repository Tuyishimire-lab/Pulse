import { NextRequest } from 'next/server';
import { getSites } from '../../../../../lib/getSites';
import { getSiteEnrichment } from '../../../../../lib/getSiteEnrichment';
import { getSiteCountryRankings } from '../../../../../lib/getCountrySites';
import { assignConfidenceBand } from '../../../../../app/report/data/telemetryCalculators';
import { apiV1Error, apiV1Json, apiV1Options } from '../../../../../lib/apiV1';

export const revalidate = 21600;

export function OPTIONS() {
  return apiV1Options();
}

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const key = id.trim().toLowerCase();
  const allSites = await getSites();

  const site =
    allSites.find((s) => s.id === key) ??
    allSites.find((s) =>
      s.url.replace(/^https?:\/\/(www\.)?/i, '').split('/')[0].toLowerCase() === key
    );

  if (!site) {
    return apiV1Error(`Site '${id}' not found in catalog`, 404);
  }

  const [enrichment, topCountries] = await Promise.all([
    getSiteEnrichment(site.id),
    getSiteCountryRankings(site.id),
  ]);

  return apiV1Json(
    {
      site: {
        id: site.id,
        name: site.name,
        url: site.url,
        rank: site.rank,
        category: site.category,
        baseline: site.baseline,
        baselineRaw: site.baselineRaw,
        rate: site.rate,
        progress: site.progress,
        confidence: assignConfidenceBand(site.rank),
      },
      enrichment,
      topCountries: topCountries.slice(0, 20),
    },
    undefined,
    21600
  );
}

