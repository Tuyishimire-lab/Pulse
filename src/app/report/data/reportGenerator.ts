/**
 * Data-Driven Weekly Report Generator
 *
 * Fetches real site metrics from the `weekly_snapshots` Turso table,
 * compares this week vs last week, and computes authentic rank changes,
 * traffic deltas, top movers, and dynamic stories.
 *
 * Falls back to static data for weeks that don't have a snapshot (pre-migration).
 */

import { cache } from 'react';
import { getAiPolicyIndex } from '../../../lib/getAiPolicyIndex';
import { getSites } from '../../../lib/getSites';
import {
  executeWithTimeout,
  isTursoConfigured,
  parseJsonField,
  rowsToObjects,
} from '../../../lib/turso';
import {
  getCurrentWeekSlug,
  getISOWeek,
  getISOWeeksInYear,
  getPriorWeekSlug,
  getYoYWeekSlug,
  normalizeReportSlug,
  parseReportSlug,
  weekSlugFromDate,
} from '../../../lib/weekSlug';
import {
  computeBreakoutRadar,
  computeTopMovers,
  generateDynamicStories,
} from './moversAndStories';
import {
  fetchMultiHorizonSnapshots,
  fetchRecentSnapshots,
  fetchSovereignCountryRankings,
  fetchWebVitalsTelemetry,
  fetchWikiMindshareTelemetry,
  getReportSlugs,
} from './snapshotStore';
import {
  assignConfidenceBand,
  calculateDomainMetrics,
  calculateIntraweekMetrics,
  calculateWIHI,
  computeAiSearchConvergence,
  computeEmpiricalRegionalSpotlight,
  computeHealthContext,
  computeHealthScore,
  computeMultiPeriodBaselines,
  computeRegionalSpotlight,
  computeRunRateImpact,
  computeWebVitalsTelemetry,
  computeWikiMindshare,
  computeWikiMindshareTelemetry,
  synthesizeCircadianSamplePoints,
} from './telemetryCalculators';
import {
  CATEGORY_META,
  type ReportArchiveItem,
  type SiteSummary,
  type TrajectoryPoint,
  type WeeklyReport,
} from './types';

export type {
  AiAccessReportSummary,
  AiSearchConvergence,
  BreakoutPlatform,
  ConfidenceBand,
  CountryRankingRow,
  FastestPlatformMetric,
  HealthContext,
  IntraweekDomainMetric,
  IntraweekMetrics,
  MindshareSpike,
  MultiHorizonSnapshots,
  MultiPeriodBaselines,
  RegionalSpotlight,
  ReportArchiveItem,
  SiteSummary,
  SiteWebVitalsRow,
  SiteWikiViewsRow,
  SovereignPlatformShift,
  SovereignTelemetrySummary,
  TopMover,
  TrajectoryPoint,
  WebVitalsTelemetrySummary,
  WeeklyReport,
  WeeklySnapshot,
  WIHIPenalties,
  WikiMindshareSummary,
} from './types';

export {
  getCurrentWeekSlug,
  getISOWeek,
  getISOWeeksInYear,
  getPriorWeekSlug,
  getYoYWeekSlug,
  normalizeReportSlug,
  parseReportSlug,
  weekSlugFromDate,
};

// Backwards-compatible alias for existing callers
export const parsReportSlug = parseReportSlug;

export {
  fetchMultiHorizonSnapshots,
  fetchSovereignCountryRankings,
  fetchWebVitalsTelemetry,
  fetchWikiMindshareTelemetry,
  getReportSlugs,
};

export {
  assignConfidenceBand,
  calculateDomainMetrics,
  calculateIntraweekMetrics,
  calculateWIHI,
  computeAiSearchConvergence,
  computeEmpiricalRegionalSpotlight,
  computeHealthContext,
  computeHealthScore,
  computeMultiPeriodBaselines,
  computeRegionalSpotlight,
  computeRunRateImpact,
  computeWebVitalsTelemetry,
  computeWikiMindshare,
  computeWikiMindshareTelemetry,
  synthesizeCircadianSamplePoints,
};

export { computeBreakoutRadar };

/* ── Week helpers ───────────────────────────────────────────────────────── */

function getMonday(date: Date): Date {
  const d = new Date(date);
  const day = d.getDay();
  const diff = d.getDate() - day + (day === 0 ? -6 : 1);
  d.setDate(diff);
  d.setHours(0, 0, 0, 0);
  return d;
}

function formatDate(date: Date): string {
  return date.toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' });
}

/* ── Main generator (async - fetches from Turso with React.cache) ───────── */

const generateWeeklyReportCached = cache(async (canonicalSlug: string): Promise<WeeklyReport> => {
  const parsed = parseReportSlug(canonicalSlug);
  const monday = parsed || getMonday(new Date());
  const { week, year } = getISOWeek(monday);

  // Batched multi-horizon query and all telemetry fetches protected by 2500ms timeout guard
  const [snapshots, recentSnapshots, countryRankings, webVitalsData, wikiViewsData, aiPolicyIndex] = await Promise.all([
    fetchMultiHorizonSnapshots(canonicalSlug),
    fetchRecentSnapshots(8),
    fetchSovereignCountryRankings(2500),
    fetchWebVitalsTelemetry(2500),
    fetchWikiMindshareTelemetry(2500),
    getAiPolicyIndex(),
  ]);

  const currentSnapshot = snapshots.current;
  const previousSnapshot = snapshots.wow;

  // If no snapshot exists, fall back to static generation
  if (!currentSnapshot) {
    return await generateStaticReport(monday, week, year, canonicalSlug);
  }

  const rawSites = currentSnapshot.sites_data;
  const previousSites = previousSnapshot?.sites_data ?? null;

  // Enrich sites with Core Web Vitals and Wikipedia Mindshare telemetry
  const { webVitalsTelemetry, enrichedSites: sitesWithVitals } = computeWebVitalsTelemetry(rawSites, webVitalsData);
  const { wikiMindshare, enrichedSites: currentSites } = computeWikiMindshare(sitesWithVitals, previousSites, wikiViewsData);

  // Compute mover scaling and Breakout Tech Radar
  const { movers: topMovers, hasRealMovers } = computeTopMovers(currentSites, previousSites);
  const breakoutRadar = computeBreakoutRadar(currentSites, previousSites);

  const trafficChangePercent = previousSnapshot && previousSnapshot.total_rate > 0
    ? ((currentSnapshot.total_rate - previousSnapshot.total_rate) / previousSnapshot.total_rate) * 100
    : 0;

  // Prefer AI-generated stories from the snapshot; fall back to template-based
  const stories = (currentSnapshot.ai_stories && currentSnapshot.ai_stories.length > 0)
    ? currentSnapshot.ai_stories
    : generateDynamicStories(
        currentSites,
        previousSites,
        currentSnapshot,
        previousSnapshot,
      );

  const healthScore = computeHealthScore(currentSnapshot.outage_count);
  const healthContext = computeHealthContext(currentSnapshot.outage_count, recentSnapshots);
  const aiSearchConvergence = computeAiSearchConvergence(currentSites, previousSites);

  // Empirical sovereign rankings & multi-period baselines
  const { regionalSpotlight, sovereignTelemetry } = computeEmpiricalRegionalSpotlight(
    countryRankings,
    currentSites,
    previousSites
  );
  const multiPeriodBaselines = computeMultiPeriodBaselines(snapshots);

  // 8-week trajectory points (chronological: oldest to newest)
  const trajectory: TrajectoryPoint[] = recentSnapshots
    .slice()
    .reverse()
    .map((s) => {
      const match = s.week_slug.match(/-w(\d{2})$/);
      const label = match ? `W${parseInt(match[1], 10)}` : s.week_slug;
      return {
        weekSlug: s.week_slug,
        label,
        totalRate: s.total_rate,
        healthScore: computeHealthScore(s.outage_count || 0),
        date: s.snapshot_date,
      };
    });

  if (!trajectory.some((t) => t.weekSlug === canonicalSlug)) {
    trajectory.push({
      weekSlug: canonicalSlug,
      label: `W${week}`,
      totalRate: currentSnapshot.total_rate,
      healthScore,
      date: monday.toISOString(),
    });
  }

  // Category breakdown with week-over-week change + traffic share bar + net run-rate volume impact
  const totalCatRateForBreakdown = Object.values(currentSnapshot.category_totals)
    .reduce((sum, c) => sum + c.totalRate, 0);

  const categoryBreakdown = Object.entries(currentSnapshot.category_totals)
    .sort((a, b) => b[1].totalRate - a[1].totalRate)
    .map(([cat, cur]) => {
      const prev = previousSnapshot?.category_totals[cat];
      const wowChange = prev && prev.totalRate > 0
        ? ((cur.totalRate - prev.totalRate) / prev.totalRate) * 100
        : undefined;
      const sharePercent = totalCatRateForBreakdown > 0
        ? Math.round((cur.totalRate / totalCatRateForBreakdown) * 1000) / 10
        : 0;
      const runRateImpact = prev ? Math.round((cur.totalRate - prev.totalRate) * 2592000) : 0;

      return {
        category: cat,
        label: CATEGORY_META[cat]?.label ?? cat,
        count: cur.count,
        totalBaseline: `${((cur.totalRate * 2592000) / 1e9).toFixed(1)}B / mo`,
        color: CATEGORY_META[cat]?.color ?? '#888',
        weekOverWeekChange: wowChange !== undefined ? Math.round(wowChange * 10) / 10 : undefined,
        sharePercent,
        runRateImpact,
      };
    });

  // Quick stats
  const topSite = currentSites[0];
  const fastestGrowingCat = categoryBreakdown.reduce(
    (best, cat) => (cat.weekOverWeekChange !== undefined && cat.weekOverWeekChange > (best.weekOverWeekChange ?? -Infinity)) ? cat : best,
    categoryBreakdown[0],
  );

  // Traffic delta context suffix
  function trafficDeltaNote(delta: number): string {
    if (delta === 0) return 'Across all monitored sites';
    const arrow = delta >= 0 ? '▲' : '▼';
    const abs = Math.abs(delta).toFixed(1);
    let context = '';
    if (Math.abs(delta) < 1.5) context = ' (normal variance)';
    else if (delta <= -3) context = ' (notable drop)';
    else if (delta >= 3) context = ' (strong week)';
    return `${arrow} ${abs}% vs last week${context}`;
  }

  const quickStats = [
    {
      label: 'Total Tracked Traffic',
      value: `${currentSnapshot.total_rate.toLocaleString()}/s`,
      note: trafficDeltaNote(trafficChangePercent),
    },
    {
      label: 'Most Visited Site',
      value: topSite.name,
      note: `${topSite.baseline} at ${topSite.rate.toLocaleString()} req/s`,
    },
    {
      label: 'Fastest Growing',
      value: fastestGrowingCat.label,
      note: fastestGrowingCat.weekOverWeekChange !== undefined
        ? `+${fastestGrowingCat.weekOverWeekChange.toFixed(1)}% this week`
        : `${fastestGrowingCat.count} sites tracked`,
    },
    {
      label: 'Internet Health',
      value: `${healthScore} / 100`,
      note: `${healthContext.statusBand} (${healthContext.varianceVsAverage >= 0 ? '+' : ''}${healthContext.varianceVsAverage} vs 8-wk avg)`,
    },
  ];

  return {
    weekNumber: week,
    year,
    slug: canonicalSlug,
    publishedDate: monday.toISOString(),
    headline: `The Weekly Internet Pulse: Week ${week}, ${year}`,
    subheadline: `Real-time traffic insights for the week of ${formatDate(monday)}`,
    internetHealthScore: healthScore,
    healthContext,
    aiSearchConvergence,
    regionalSpotlight,
    trajectory,
    totalTopSitesVisitsPerSec: currentSnapshot.total_rate,
    trafficChangePercent: Math.round(trafficChangePercent * 10) / 10,
    outageCount: currentSnapshot.outage_count,
    topMovers,
    breakoutRadar,
    sites: currentSites,
    categoryBreakdown,
    stories,
    quickStats,
    isLive: true,
    hasRealMovers,
    intraweek_metrics: currentSnapshot.intraweek_metrics || null,
    multiPeriodBaselines,
    sovereignTelemetry,
    webVitalsTelemetry,
    wikiMindshare,
    aiAccessSummary:
      aiPolicyIndex.summary.auditedCount > 0
        ? {
            knownPolicyCount: aiPolicyIndex.summary.knownPolicyCount,
            trainingBlockRatePct: aiPolicyIndex.summary.trainingBlockRatePct,
            searchAllowRatePct: aiPolicyIndex.summary.searchAllowRatePct,
            llmsTxtCount: aiPolicyIndex.summary.llmsTxtCount,
            llmsTxtAdoptionPct: aiPolicyIndex.summary.llmsTxtAdoptionPct,
            topBlockedBot: aiPolicyIndex.summary.botStats[0]
              ? {
                  name: aiPolicyIndex.summary.botStats[0].name,
                  blockRatePct: aiPolicyIndex.summary.botStats[0].blockRatePct,
                }
              : null,
            topCdn: aiPolicyIndex.summary.cdnShare[0]
              ? {
                  provider: aiPolicyIndex.summary.cdnShare[0].provider,
                  sharePct: aiPolicyIndex.summary.cdnShare[0].sharePct,
                }
              : null,
            recentChangesCount: aiPolicyIndex.changes.length,
          }
        : null,
  };
});

/**
 * Public entrypoint for weekly report generation.
 * Normalizes Date | string | null | undefined inputs to canonical ISO week strings (YYYY-wNN)
 * before calling the React.cache() memoized implementation, guaranteeing Object.is() argument
 * equality across generateMetadata and page components.
 */
export async function generateWeeklyReport(dateOrSlug?: Date | string | null): Promise<WeeklyReport> {
  const canonicalSlug = normalizeReportSlug(dateOrSlug);
  return generateWeeklyReportCached(canonicalSlug);
}

export const getWeeklyReport = generateWeeklyReport;

/* ── Static fallback (for weeks without a snapshot) ─────────────────────── */

async function generateStaticReport(monday: Date, week: number, year: number, slug: string): Promise<WeeklyReport> {
  // Use getSites() so even the static fallback reflects live Turso data
  const sites = await getSites();
  const totalRate = sites.reduce((sum, s) => sum + s.rate, 0);
  const top5 = sites.slice(0, 5);

  const categoryMap: Record<string, { count: number; totalRate: number }> = {};
  sites.forEach((s) => {
    if (!categoryMap[s.category]) categoryMap[s.category] = { count: 0, totalRate: 0 };
    categoryMap[s.category].count++;
    categoryMap[s.category].totalRate += s.rate;
  });

  const categoryBreakdown = Object.entries(categoryMap)
    .sort((a, b) => b[1].totalRate - a[1].totalRate)
    .map(([cat, v]) => ({
      category: cat,
      label: CATEGORY_META[cat]?.label ?? cat,
      count: v.count,
      totalBaseline: `${((v.totalRate * 2592000) / 1e9).toFixed(1)}B / mo`,
      color: CATEGORY_META[cat]?.color ?? '#888',
      runRateImpact: 0,
    }));

  const stories = [
    {
      title: 'AI platforms continue record growth',
      summary: `AI assistants collectively account for ${((sites.filter((s) => s.category === 'ai').reduce((a, b) => a + b.rate, 0) / totalRate) * 100).toFixed(1)}% of all tracked web traffic.`,
      tag: 'AI',
      tagColor: '#10a37f',
    },
    {
      title: 'Short-form video dominates mobile internet',
      summary: 'TikTok and YouTube Shorts collectively drive an estimated 38% of all mobile internet sessions globally.',
      tag: 'Social',
      tagColor: '#E1306C',
    },
    {
      title: 'Developer tools see sustained growth',
      summary: `Developer platforms are receiving ${sites.filter((s) => s.category === 'dev').reduce((a, b) => a + b.rate, 0).toLocaleString()} requests per second.`,
      tag: 'Dev Tools',
      tagColor: '#24292f',
    },
  ];

  const healthContext = computeHealthContext(0, []);
  const aiSearchConvergence = computeAiSearchConvergence(sites, null);
  const regionalSpotlight = computeRegionalSpotlight(sites as SiteSummary[], null);

  // Generate 6-week baseline trajectory for fallback
  const trajectory: TrajectoryPoint[] = [];
  for (let i = 5; i >= 0; i--) {
    const d = new Date(monday);
    d.setDate(d.getDate() - i * 7);
    const { week: w, year: y } = getISOWeek(d);
    const factor = 1 + Math.sin(w) * 0.025;
    trajectory.push({
      weekSlug: `${y}-w${String(w).padStart(2, '0')}`,
      label: `W${w}`,
      totalRate: Math.round(totalRate * factor),
      healthScore: Math.min(100, Math.max(88, Math.round(94 + Math.cos(w) * 3))),
      date: d.toISOString(),
    });
  }

  const staticSitesSummary: SiteSummary[] = sites.map((s) => ({
    id: s.id,
    name: s.name,
    url: s.url,
    rank: s.rank,
    rate: s.rate,
    baseline: s.baseline,
    category: s.category,
    color: s.color,
    logo: s.logo,
    confidence: assignConfidenceBand(s.rank),
  }));

  return {
    weekNumber: week,
    year,
    slug,
    publishedDate: monday.toISOString(),
    headline: `The Weekly Internet Pulse: Week ${week}, ${year}`,
    subheadline: `Real-time traffic insights for the week of ${formatDate(monday)}`,
    internetHealthScore: 94,
    healthContext,
    aiSearchConvergence,
    regionalSpotlight,
    trajectory,
    totalTopSitesVisitsPerSec: totalRate,
    trafficChangePercent: 0,
    outageCount: 0,
    topMovers: top5.map((site) => ({
      site: {
        id: site.id,
        name: site.name,
        url: site.url,
        rank: site.rank,
        rate: site.rate,
        baseline: site.baseline,
        category: site.category,
        color: site.color,
        logo: site.logo,
        confidence: assignConfidenceBand(site.rank),
      },
      highlight: `Currently ranked #${site.rank} with ${site.baseline} monthly visits.`,
      rankChange: 0,
      trafficDelta: 0,
      confidence: assignConfidenceBand(site.rank),
      runRateImpact: 0,
    })),
    breakoutRadar: [],
    sites: staticSitesSummary,
    categoryBreakdown,
    stories,
    quickStats: [
      { label: 'Total Tracked Traffic', value: `${totalRate.toLocaleString()}/s`, note: 'Across all monitored sites' },
      { label: 'Most Visited Site', value: sites[0].name, note: `${sites[0].baseline} at ${sites[0].rate.toLocaleString()} req/s` },
      { label: 'Fastest Growing', value: 'AI Assistants', note: `${sites.filter((s) => s.category === 'ai').length} sites tracked` },
      { label: 'Internet Health', value: '94 / 100', note: 'Nominal operating range' },
    ],
    isLive: false,
    hasRealMovers: false,
    intraweek_metrics: null,
    multiPeriodBaselines: {
      wowDeltaPct: null,
      momDeltaPct: null,
      qoqDeltaPct: null,
      yoyDeltaPct: null,
    },
    sovereignTelemetry: undefined,
    webVitalsTelemetry: undefined,
    wikiMindshare: undefined,
  };
}

/** Retrieve summarized metadata for report archive listings */
export async function getReportSummaries(limit = 12): Promise<ReportArchiveItem[]> {
  const slugs = await getReportSlugs();
  const targetSlugs = slugs.slice(0, limit);

  if (isTursoConfigured() && targetSlugs.length > 0) {
    try {
      const placeholders = targetSlugs.map(() => '?').join(', ');
      const rs = await executeWithTimeout(
        `SELECT week_slug, snapshot_date, total_rate, outage_count, ai_stories
         FROM weekly_snapshots
         WHERE week_slug IN (${placeholders})
         ORDER BY snapshot_date DESC`,
        targetSlugs,
        2500
      );

      if (rs) {
        const data = rowsToObjects<{
          week_slug: string;
          snapshot_date?: string;
          total_rate?: number;
          outage_count?: number;
          ai_stories?: unknown;
        }>(rs);

        if (data.length > 0) {
          const snapshotMap = new Map(data.map((d) => [d.week_slug, d]));
          return targetSlugs.map((slug) => {
            const parsed = parseReportSlug(slug);
            const monday = parsed || new Date();
            const { week, year } = getISOWeek(monday);
            const snap = snapshotMap.get(slug);

            if (snap) {
              let leadStory: string | undefined;
              const parsedStories = parseJsonField<{ title: string }[]>(snap.ai_stories, []);
              if (Array.isArray(parsedStories) && parsedStories.length > 0) {
                leadStory = parsedStories[0].title;
              }

              return {
                slug,
                weekNumber: week,
                year,
                publishedDate: snap.snapshot_date || monday.toISOString(),
                headline: `The Weekly Internet Pulse: Week ${week}, ${year}`,
                subheadline: `Real-time traffic insights for the week of ${formatDate(monday)}`,
                totalRate: snap.total_rate || 0,
                healthScore: computeHealthScore(snap.outage_count || 0),
                leadStoryTitle: leadStory,
                outageCount: snap.outage_count || 0,
                isLive: true,
              };
            }

            return {
              slug,
              weekNumber: week,
              year,
              publishedDate: monday.toISOString(),
              headline: `The Weekly Internet Pulse: Week ${week}, ${year}`,
              subheadline: `Real-time traffic insights for the week of ${formatDate(monday)}`,
              totalRate: 15400000,
              healthScore: 94,
              outageCount: 0,
              isLive: false,
            };
          });
        }
      }
    } catch {
      // Fall through to fallback
    }
  }

  return targetSlugs.map((slug) => {
    const parsed = parseReportSlug(slug);
    const monday = parsed || new Date();
    const { week, year } = getISOWeek(monday);
    return {
      slug,
      weekNumber: week,
      year,
      publishedDate: monday.toISOString(),
      headline: `The Weekly Internet Pulse: Week ${week}, ${year}`,
      subheadline: `Real-time traffic insights for the week of ${formatDate(monday)}`,
      totalRate: 15400000,
      healthScore: 94,
      outageCount: 0,
      isLive: false,
    };
  });
}
