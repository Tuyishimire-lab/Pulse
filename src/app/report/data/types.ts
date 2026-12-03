/* ── Weekly Report Types & Shared Category Metadata ───────────────────────── */

export interface IntraweekDomainMetric {
  volatility: number;      // Sample standard deviation (req/s)
  cv: number;              // Coefficient of variation (percentage, e.g. 1.48)
  peakVelocity: number;    // Peak request rate (req/s)
  peakTimestamp: string;   // ISO-8601 timestamp of peak
}

export interface IntraweekMetrics {
  samplePointsCount: number;
  macroMeanRate: number;
  macroSigma: number;
  macroCvPercent: number;
  peakTimestamp: string;
  peakRate: number;
  peakDayFormatted: string;
  troughTimestamp: string;
  troughRate: number;
  sites?: Record<string, IntraweekDomainMetric>;
  [domain: string]: IntraweekDomainMetric | number | string | Record<string, IntraweekDomainMetric> | undefined;
}

export interface MultiPeriodBaselines {
  wowDeltaPct: number | null;
  momDeltaPct: number | null;
  qoqDeltaPct: number | null;
  yoyDeltaPct: number | null;
  wowSlug?: string | null;
  momSlug?: string | null;
  qoqSlug?: string | null;
  yoySlug?: string | null;
}

export interface SovereignPlatformShift {
  siteId: string;
  name: string;
  countryCount: number;
  sampleCountries: string[];
  topRank: number;
}

export interface SovereignTelemetrySummary {
  monitoredCountriesCount: number;
  regionalBreakouts: {
    regionKey: string;
    regionName: string;
    leadingPlatform: string;
    sovereignShare: string;
    summary: string;
  }[];
  topSovereignPlatforms: SovereignPlatformShift[];
  provenance: 'radar' | 'regional_profile_fallback' | 'keyword_cluster';
}

export interface CountryRankingRow {
  cf_code: string;
  site_ids: string[];
  source: string;
  updated_at: string;
}

export interface WIHIPenalties {
  criticalOutages: number;
  regionalOutages: number;
  latencyDeltaMs: number;
  dnsDegradationPct: number;
}

export interface ConfidenceBand {
  tier: 'High' | 'Moderate' | 'Modeled';
  marginPercent: number;
  label: string;
}

export interface HealthContext {
  score: number;
  statusBand: 'Nominal' | 'Localized Disruptions' | 'Elevated Volatility' | 'Severe Degradation';
  statusColor: string;
  historicalAverage: number;
  varianceVsAverage: number;
  incidentBreakdown: string;
  penalties?: WIHIPenalties & { totalPenalty: number };
}

export interface SiteWebVitalsRow {
  site_id?: string;
  site_domain?: string;
  lcp_p75: number | null;
  inp_p75: number | null;
  cls_p75: number | null;
  lcp_rating?: 'good' | 'needs-improvement' | 'poor' | null;
  inp_rating?: 'good' | 'needs-improvement' | 'poor' | null;
  cls_rating?: 'good' | 'needs-improvement' | 'poor' | null;
  cwv_grade?: string | null;
  fetched_at?: string;
}

export interface FastestPlatformMetric {
  siteId: string;
  siteName: string;
  rank: number;
  category: string;
  lcpP75: number;
  inpP75: number;
  clsP75: number;
  cwvGrade: string;
  lcpRating: string;
}

export interface WebVitalsTelemetrySummary {
  fastestPlatforms: FastestPlatformMetric[];
  slowestInpPlatforms: {
    siteId: string;
    siteName: string;
    rank: number;
    inpP75: number;
  }[];
  macroAverageLcp: number;
  macroAverageInp: number;
  macroAverageCls: number;
  goodLcpPercentage: number;
  totalAudited: number;
}

export interface SiteWikiViewsRow {
  site_id?: string;
  site_domain?: string;
  article_title?: string;
  daily_views?: { date: string; views: number }[] | null;
  monthly_avg: number | null;
  trend_pct: number | null;
  fetched_at?: string;
}

export interface MindshareSpike {
  siteId: string;
  siteName: string;
  rank: number;
  category: string;
  articleTitle: string;
  monthlyAvgViews: number;
  wikiTrendPct: number;
  trafficGrowthPct: number;
  divergenceFactor: number;
  isViral: boolean;
  highlight: string;
}

export interface WikiMindshareSummary {
  viralSpikes: MindshareSpike[];
  topMindsharePlatforms: {
    siteId: string;
    siteName: string;
    rank: number;
    articleTitle: string;
    monthlyAvgViews: number;
    wikiTrendPct: number;
  }[];
  mindshareNarrative: string;
}

export interface AiSearchConvergence {
  aiTotalRate: number;
  searchTotalRate: number;
  ratioPercent: number;
  aiGrowthPercent: number;
  searchGrowthPercent: number;
  convergenceNarrative: string;
}

export interface RegionalSpotlight {
  region: string;
  keyDriver: string;
  growthRate: string;
  detail: string;
}

export interface SiteSummary {
  id: string;
  name: string;
  url: string;
  rank: number;
  rate: number;
  baseline: string;
  category: string;
  color: string;
  logo: string;
  keywords?: string[] | null;
  confidence?: ConfidenceBand;
  webVitals?: {
    lcp_p75: number | null;
    inp_p75: number | null;
    cls_p75: number | null;
    cwv_grade: string;
    lcp_rating?: 'good' | 'needs-improvement' | 'poor' | null;
  } | null;
  wiki?: {
    monthly_avg: number | null;
    trend_pct: number | null;
    article_title?: string;
  } | null;
}

export interface TopMover {
  site: SiteSummary;
  highlight: string;
  rankChange: number;      // positive = improved (moved up)
  trafficDelta: number;    // percentage change vs last week
  confidence: ConfidenceBand;
  runRateImpact?: number;  // Net Monthly Run-Rate Impact in requests
}

export interface BreakoutPlatform {
  site: SiteSummary;
  rank: number;
  prevRank: number;
  rate: number;
  prevRate: number;
  velocityGrowthPct: number;
  runRateImpact: number;
}

export interface TrajectoryPoint {
  weekSlug: string;
  label: string;
  totalRate: number;
  healthScore: number;
  date: string;
}

export interface ReportArchiveItem {
  slug: string;
  weekNumber: number;
  year: number;
  publishedDate: string;
  headline: string;
  subheadline: string;
  totalRate: number;
  healthScore: number;
  leadStoryTitle?: string;
  outageCount: number;
  isLive: boolean;
}

export interface AiAccessReportSummary {
  knownPolicyCount: number;
  trainingBlockRatePct: number;
  searchAllowRatePct: number;
  llmsTxtCount: number;
  llmsTxtAdoptionPct: number;
  topBlockedBot: { name: string; blockRatePct: number } | null;
  topCdn: { provider: string; sharePct: number } | null;
  recentChangesCount: number;
}

export interface WeeklyReport {
  weekNumber: number;
  year: number;
  slug: string;
  publishedDate: string;
  headline: string;
  subheadline: string;
  internetHealthScore: number;
  healthContext: HealthContext;
  aiSearchConvergence: AiSearchConvergence;
  regionalSpotlight: RegionalSpotlight;
  trajectory: TrajectoryPoint[];
  totalTopSitesVisitsPerSec: number;
  trafficChangePercent: number;
  outageCount: number;
  topMovers: TopMover[];
  breakoutRadar?: BreakoutPlatform[];
  sites: SiteSummary[];
  categoryBreakdown: {
    category: string;
    label: string;
    count: number;
    totalBaseline: string;
    color: string;
    weekOverWeekChange?: number;
    sharePercent?: number;
    runRateImpact?: number;
  }[];
  stories: { title: string; summary: string; tag: string; tagColor: string }[];
  quickStats: { label: string; value: string; note: string }[];
  isLive: boolean;
  hasRealMovers: boolean; // true when at least one site moved >= 2 positions
  intraweek_metrics?: IntraweekMetrics | null;
  multiPeriodBaselines?: MultiPeriodBaselines;
  sovereignTelemetry?: SovereignTelemetrySummary;
  webVitalsTelemetry?: WebVitalsTelemetrySummary;
  wikiMindshare?: WikiMindshareSummary;
  aiAccessSummary?: AiAccessReportSummary | null;
}

export interface WeeklySnapshot {
  week_slug: string;
  snapshot_date: string;
  sites_data: SiteSummary[];
  category_totals: Record<string, { count: number; totalRate: number }>;
  total_rate: number;
  outage_count: number;
  ai_stories?: { title: string; summary: string; tag: string; tagColor: string }[] | null;
  intraweek_metrics?: IntraweekMetrics | null;
}

export interface MultiHorizonSnapshots {
  current: WeeklySnapshot | null;
  wow: WeeklySnapshot | null;
  mom: WeeklySnapshot | null;
  qoq: WeeklySnapshot | null;
  yoy: WeeklySnapshot | null;
}

/* ── Constants ──────────────────────────────────────────────────────────── */

export const CATEGORY_META: Record<string, { label: string; color: string }> = {
  search:        { label: 'Search',          color: '#4285F4' },
  social:        { label: 'Social Media',    color: '#E1306C' },
  ai:            { label: 'AI Assistants',   color: '#10a37f' },
  reference:     { label: 'Reference',       color: '#72777D' },
  ecommerce:     { label: 'E-Commerce',      color: '#ff9900' },
  entertainment: { label: 'Entertainment',   color: '#e50914' },
  news:          { label: 'News & Media',    color: '#ae251f' },
  finance:       { label: 'Finance',         color: '#f3ba2f' },
  dev:           { label: 'Developer Tools', color: '#24292f' },
};

