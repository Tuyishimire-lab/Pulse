import { NextRequest } from 'next/server';
import { getSites } from '../../../../lib/getSites';
import { assignConfidenceBand } from '../../../../app/report/data/telemetryCalculators';
import { apiV1Json, apiV1Options } from '../../../../lib/apiV1';

export const revalidate = 21600;

export function OPTIONS() {
  return apiV1Options();
}

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const category = (searchParams.get('category') || 'all').trim().toLowerCase();
  const q = (searchParams.get('q') || '').trim().toLowerCase();
  const limitRaw = parseInt(searchParams.get('limit') || '50', 10);
  const offsetRaw = parseInt(searchParams.get('offset') || '0', 10);

  const limit = Number.isFinite(limitRaw) ? Math.min(Math.max(limitRaw, 1), 200) : 50;
  const offset = Number.isFinite(offsetRaw) ? Math.max(offsetRaw, 0) : 0;

  const allSites = await getSites();
  const filtered = allSites.filter((site) => {
    if (category !== 'all' && site.category !== category) return false;
    if (
      q &&
      !site.name.toLowerCase().includes(q) &&
      !site.id.toLowerCase().includes(q) &&
      !site.url.toLowerCase().includes(q)
    ) {
      return false;
    }
    return true;
  });

  const sliced = filtered.slice(offset, offset + limit).map((site) => ({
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
    updatedAt: site.updated_at ?? null,
  }));

  return apiV1Json(
    sliced,
    {
      total: filtered.length,
      limit,
      offset,
      returned: sliced.length,
    },
    21600
  );
}

