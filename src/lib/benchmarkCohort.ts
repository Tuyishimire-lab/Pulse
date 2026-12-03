import type { BotStatus, PolicyTier } from './aiPolicyMetrics';

export interface BenchmarkPreset {
  id: string;
  label: string;
  description: string;
  siteIds: string[];
}

export const BENCHMARK_PRESETS: BenchmarkPreset[] = [
  {
    id: 'ai-assistants',
    label: 'AI Assistants',
    description: 'Flagship conversational AI platforms & answer engines',
    siteIds: ['chatgpt', 'claude', 'gemini', 'perplexity', 'deepseek'],
  },
  {
    id: 'ai-coding',
    label: 'AI Coding Tools',
    description: 'Autonomous coding IDEs and AI app builders',
    siteIds: ['cursor', 'lovable', 'bolt', 'v0', 'replit'],
  },
  {
    id: 'social-giants',
    label: 'Social Giants',
    description: 'Top global consumer social networks',
    siteIds: ['facebook', 'instagram', 'tiktok', 'x', 'reddit'],
  },
  {
    id: 'streaming-wars',
    label: 'Streaming & Media',
    description: 'Video and audio streaming market leaders',
    siteIds: ['youtube', 'netflix', 'twitch', 'spotify', 'disneyplus'],
  },
  {
    id: 'dev-platforms',
    label: 'Cloud & Dev Platforms',
    description: 'Developer infrastructure, hosting & Q&A hubs',
    siteIds: ['github', 'stackoverflow', 'vercel', 'supabase', 'cloudflare'],
  },
];

export const DEFAULT_BENCHMARK_SITE_IDS = BENCHMARK_PRESETS[0].siteIds;

export interface CohortSiteItem {
  id: string;
  name: string;
  url: string;
  rank: number;
  category: string;
  logo: string;
  color: string;
  baseline: string;
  baselineRaw: number;
  rate: number;
  lcpP75: number | null;
  cwvGrade: string | null;
  cdnProvider: string;
  http3Supported: boolean;
  aiOpennessScore: number;
  policyTier: PolicyTier;
  llmsTxtPresent: boolean;
  botRules: Record<string, BotStatus>;
}

export interface CohortRankedSite extends CohortSiteItem {
  sharePct: number;
}

export interface CohortCdnStat {
  provider: string;
  count: number;
}

export interface CohortBenchmarkResult {
  siteCount: number;
  totalBaselineRaw: number;
  totalRate: number;
  leader: CohortRankedSite | null;
  fastestLcpSite: { id: string; name: string; lcpP75: number } | null;
  mostOpenAiSite: { id: string; name: string; score: number; policyTier: PolicyTier } | null;
  cdnDistribution: CohortCdnStat[];
  sites: CohortRankedSite[];
}

/**
 * Parses comma-separated `?sites=...` query parameters cleanly:
 * trims, lowercases, deduplicates, filters against valid catalog IDs,
 * caps at `maxSites` (default 8), and falls back to DEFAULT_BENCHMARK_SITE_IDS if < 2 valid sites remain.
 */
export function parseBenchmarkSiteIds(
  rawParam: string | null | undefined,
  validIds: Set<string>,
  maxSites = 8
): string[] {
  if (rawParam && typeof rawParam === 'string') {
    const seen = new Set<string>();
    const out: string[] = [];
    for (const part of rawParam.split(',')) {
      const id = part.trim().toLowerCase();
      if (!id || seen.has(id) || !validIds.has(id)) continue;
      seen.add(id);
      out.push(id);
      if (out.length >= maxSites) break;
    }
    if (out.length >= 2) {
      return out;
    }
  }

  const fallback = DEFAULT_BENCHMARK_SITE_IDS.filter((id) => validIds.has(id)).slice(0, maxSites);
  return fallback;
}

/**
 * Computes pure cohort share, infrastructure distribution, Web Vitals leader, and AI openness leader.
 */
export function computeCohortBenchmark(items: CohortSiteItem[]): CohortBenchmarkResult {
  if (items.length === 0) {
    return {
      siteCount: 0,
      totalBaselineRaw: 0,
      totalRate: 0,
      leader: null,
      fastestLcpSite: null,
      mostOpenAiSite: null,
      cdnDistribution: [],
      sites: [],
    };
  }

  const sorted = [...items].sort(
    (a, b) => a.rank - b.rank || b.baselineRaw - a.baselineRaw || a.name.localeCompare(b.name)
  );
  const totalBaselineRaw = sorted.reduce((sum, s) => sum + Math.max(0, s.baselineRaw), 0);
  const totalRate = sorted.reduce((sum, s) => sum + Math.max(0, s.rate), 0);

  const rankedSites: CohortRankedSite[] = sorted.map((item) => ({
    ...item,
    sharePct:
      totalBaselineRaw > 0
        ? Math.round((Math.max(0, item.baselineRaw) / totalBaselineRaw) * 1000) / 10
        : 0,
  }));

  const leader =
    [...rankedSites].sort((a, b) => b.baselineRaw - a.baselineRaw || a.rank - b.rank)[0] ?? null;

  const lcpCandidates = rankedSites.filter(
    (s) => typeof s.lcpP75 === 'number' && Number.isFinite(s.lcpP75) && s.lcpP75 > 0
  );
  const fastestLcpRaw = lcpCandidates.sort((a, b) => (a.lcpP75 ?? 999) - (b.lcpP75 ?? 999))[0];
  const fastestLcpSite = fastestLcpRaw
    ? { id: fastestLcpRaw.id, name: fastestLcpRaw.name, lcpP75: fastestLcpRaw.lcpP75 as number }
    : null;

  const aiCandidates = rankedSites.filter((s) => s.policyTier !== 'Unknown');
  const mostOpenRaw = aiCandidates.sort(
    (a, b) => b.aiOpennessScore - a.aiOpennessScore || a.rank - b.rank
  )[0];
  const mostOpenAiSite = mostOpenRaw
    ? {
        id: mostOpenRaw.id,
        name: mostOpenRaw.name,
        score: mostOpenRaw.aiOpennessScore,
        policyTier: mostOpenRaw.policyTier,
      }
    : null;

  const cdnMap = new Map<string, number>();
  for (const s of rankedSites) {
    const cdn = s.cdnProvider || 'Unknown';
    cdnMap.set(cdn, (cdnMap.get(cdn) ?? 0) + 1);
  }
  const cdnDistribution = Array.from(cdnMap.entries())
    .map(([provider, count]) => ({ provider, count }))
    .sort((a, b) => b.count - a.count || a.provider.localeCompare(b.provider));

  return {
    siteCount: rankedSites.length,
    totalBaselineRaw,
    totalRate,
    leader,
    fastestLcpSite,
    mostOpenAiSite,
    cdnDistribution,
    sites: rankedSites,
  };
}

