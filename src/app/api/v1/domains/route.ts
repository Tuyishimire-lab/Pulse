import { NextRequest } from 'next/server';
import { getGlobalDomainDirectory } from '../../../../lib/auditDomainLive';
import { apiV1Json, apiV1Options } from '../../../../lib/apiV1';

export const revalidate = 21600;

export function OPTIONS() {
  return apiV1Options();
}

export async function GET(request: NextRequest) {
  const { searchParams } = request.nextUrl;
  const q = (searchParams.get('q') ?? '').trim();
  const pageRaw = Number(searchParams.get('page') ?? '1');
  const limitRaw = Number(searchParams.get('limit') ?? '25');
  const flagshipOnly = searchParams.get('flagship_only') === 'true' || searchParams.get('flagship_only') === '1';

  const page = Number.isFinite(pageRaw) && pageRaw > 0 ? Math.round(pageRaw) : 1;
  const limit = Number.isFinite(limitRaw) && limitRaw > 0 ? Math.min(Math.round(limitRaw), 100) : 25;

  const result = await getGlobalDomainDirectory({
    q,
    page,
    limit,
    flagshipOnly,
  });

  return apiV1Json(
    {
      domains: result.items.map((item) => ({
        domain: item.domain,
        trancoRank: item.trancoRank,
        estimatedMonthly: item.estimatedMonthly,
        estimatedRate: item.estimatedRate,
        baseline: item.baseline,
        flagshipSiteId: item.catalogSiteId,
        policyTier: item.policyTier ?? null,
        cdnProvider: item.cdnProvider ?? null,
        profileUrl: `/domain/${item.domain}`,
        flagshipUrl: item.catalogSiteId ? `/sites/${item.catalogSiteId}` : null,
      })),
    },
    {
      total: result.total,
      page: result.page,
      limit: result.limit,
      totalPages: result.totalPages,
      listDate: result.listDate,
      source: result.source,
    },
    21600
  );
}

