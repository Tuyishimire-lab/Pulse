import { NextRequest } from 'next/server';
import { getSites } from '../../../../lib/getSites';
import { getAiPolicyIndex } from '../../../../lib/getAiPolicyIndex';
import { getBatchSiteEnrichment } from '../../../../lib/getSiteEnrichment';
import {
  computeCohortBenchmark,
  parseBenchmarkSiteIds,
  type CohortSiteItem,
} from '../../../../lib/benchmarkCohort';
import { apiV1Json, apiV1Options } from '../../../../lib/apiV1';

export const revalidate = 21600;

export function OPTIONS() {
  return apiV1Options();
}

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const rawSites = searchParams.get('sites');

  const [allSites, aiIndex, vitalsMap] = await Promise.all([
    getSites(),
    getAiPolicyIndex(),
    getBatchSiteEnrichment(),
  ]);

  const validIds = new Set(allSites.map((s) => s.id));
  const selectedIds = parseBenchmarkSiteIds(rawSites, validIds);
  const aiById = new Map(aiIndex.rows.map((r) => [r.id, r]));
  const siteById = new Map(allSites.map((s) => [s.id, s]));

  const cohortItems: CohortSiteItem[] = selectedIds
    .map((id) => {
      const site = siteById.get(id);
      if (!site) return null;
      const aiRow = aiById.get(id);
      const enrich = vitalsMap.get(id);
      const vitals = enrich?.webVitals;

      let lcpP75: number | null = null;
      if (vitals && typeof vitals.lcp_p75 === 'number') {
        lcpP75 = vitals.lcp_p75 > 100 ? Number((vitals.lcp_p75 / 1000).toFixed(2)) : vitals.lcp_p75;
      }

      return {
        id: site.id,
        name: site.name,
        url: site.url,
        rank: site.rank,
        category: site.category,
        logo: site.logo,
        color: site.color,
        baseline: site.baseline,
        baselineRaw: site.baselineRaw,
        rate: site.rate,
        lcpP75,
        cwvGrade: typeof vitals?.cwv_grade === 'string' ? vitals.cwv_grade : null,
        cdnProvider: aiRow?.edgeStack?.cdn_provider ?? 'Unknown',
        http3Supported: Boolean(aiRow?.edgeStack?.http3_supported),
        aiOpennessScore: aiRow?.aiPolicy?.ai_openness_score ?? 0,
        policyTier: aiRow?.aiPolicy?.policy_tier ?? 'Unknown',
        llmsTxtPresent: Boolean(aiRow?.aiPolicy?.llms_txt_present),
        botRules: aiRow?.aiPolicy?.bot_rules ?? {},
      } satisfies CohortSiteItem;
    })
    .filter((item): item is CohortSiteItem => item !== null);

  const result = computeCohortBenchmark(cohortItems);

  return apiV1Json(
    result,
    {
      selectedIds,
      shareUrl: `https://www.pulstraffic.com/benchmark?sites=${selectedIds.join(',')}`,
    },
    21600
  );
}

