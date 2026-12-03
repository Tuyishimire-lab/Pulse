import type { Metadata } from 'next';
import { getSites } from '../../lib/getSites';
import { getAiPolicyIndex } from '../../lib/getAiPolicyIndex';
import { getBatchSiteEnrichment } from '../../lib/getSiteEnrichment';
import {
  parseBenchmarkSiteIds,
  type CohortSiteItem,
} from '../../lib/benchmarkCohort';
import { CURRENT_YEAR } from '../../lib/currentYear';
import BenchmarkClient from './BenchmarkClient';

export const revalidate = 3600;

export const metadata: Metadata = {
  title: `Cohort Benchmark Builder — Multi-Site Intelligence (${CURRENT_YEAR}) | Pulse`,
  description:
    'Compare 2 to 8 major websites side-by-side across monthly traffic share, request velocity, Core Web Vitals, edge CDN infrastructure, and AI crawler policies.',
  alternates: {
    canonical: 'https://www.pulstraffic.com/benchmark',
  },
  openGraph: {
    title: `Cohort Benchmark Builder (${CURRENT_YEAR}) | Pulse`,
    description:
      'Build shareable side-by-side benchmarks across AI assistants, developer tools, streaming giants, and social networks.',
    url: 'https://www.pulstraffic.com/benchmark',
    type: 'website',
    images: [{ url: '/benchmark/opengraph-image', width: 1200, height: 630 }],
  },
  twitter: {
    card: 'summary_large_image',
    title: `Cohort Benchmark Builder (${CURRENT_YEAR}) | Pulse`,
    description:
      'Compare 2 to 8 top websites across traffic share, CrUX speed, Edge CDN, and AI crawler policies.',
    images: ['/benchmark/opengraph-image'],
  },
};

export default async function BenchmarkPage({
  searchParams,
}: {
  searchParams: Promise<{ sites?: string }>;
}) {
  const sp = await searchParams;
  const [allSites, aiIndex, vitalsMap] = await Promise.all([
    getSites(),
    getAiPolicyIndex(),
    getBatchSiteEnrichment(),
  ]);

  const aiById = new Map(aiIndex.rows.map((r) => [r.id, r]));
  const catalogItems: CohortSiteItem[] = allSites.map((site) => {
    const aiRow = aiById.get(site.id);
    const vitals = vitalsMap.get(site.id)?.webVitals;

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
    };
  });

  const validIds = new Set(catalogItems.map((s) => s.id));
  const initialSelectedIds = parseBenchmarkSiteIds(sp.sites, validIds);

  return <BenchmarkClient catalog={catalogItems} initialSelectedIds={initialSelectedIds} />;
}

