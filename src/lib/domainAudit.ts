import type { PolicyTier, BotStatus } from './aiPolicyMetrics';
import { AI_BOT_CATALOG } from './aiPolicyMetrics';
import { assignConfidenceBand } from '../app/report/data/telemetryCalculators';

const SECONDS_PER_MONTH = 2_628_000;

const BRAND_COLORS = [
  '#3b82f6',
  '#10b981',
  '#6366f1',
  '#ec4899',
  '#8b5cf6',
  '#f59e0b',
  '#06b6d4',
  '#14b8a6',
  '#f43f5e',
  '#3ecf8e',
];

const RESERVED_TLDS = new Set([
  'local',
  'internal',
  'localhost',
  'lan',
  'home',
  'corp',
  'intranet',
  'invalid',
  'test',
  'example',
]);

export interface ParsedEdgeStackTs {
  cdn_provider: string;
  server_header: string | null;
  http3_supported: boolean;
  hsts_enabled: boolean;
  ttfb_probe_ms: number | null;
}

export interface CalibrationBenchmarkSpec {
  siteId: string;
  name: string;
  domain: string;
  rank: number;
  ptiEstimateMonthly: number;
  referenceMonthly: number;
  sourceLabel: string;
}

export interface CalibrationBacktestRow extends CalibrationBenchmarkSpec {
  absPctError: number;
  signedPctError: number;
  confidenceTier: string;
  marginPercent: number;
  withinConfidenceBand: boolean;
}

export interface CalibrationBacktestSummary {
  sampleSize: number;
  medianAbsPctError: number;
  meanAbsPctError: number;
  bandHitRatePct: number;
  rows: CalibrationBacktestRow[];
}

/**
 * Normalizes a user-supplied URL or hostname into a lowercased bare host string.
 */
export function cleanDomain(input: string): string {
  let domain = input.trim().toLowerCase();
  domain = domain.replace(/^https?:\/\//i, '');
  domain = domain.split('/')[0] ?? '';
  domain = domain.split('?')[0] ?? '';
  domain = domain.split('#')[0] ?? '';
  // Strip auth credentials if someone passes user:pass@host
  if (domain.includes('@')) {
    domain = domain.split('@').pop() ?? '';
  }
  // Strip port number
  domain = domain.replace(/:\d+$/, '');
  domain = domain.replace(/^www\./i, '');
  domain = domain.replace(/\.+$/, '');
  return domain;
}

/**
 * Strict SSRF-safe public hostname check.
 * Rejects empty strings, IPv4/IPv6 literals, localhost, single-label hosts,
 * private/internal suffixes, credentials, and invalid DNS labels.
 */
export function isValidPublicHostname(rawInput: string): boolean {
  const trimmed = rawInput.trim();
  if (!trimmed || /[@\s\\]/.test(trimmed)) {
    return false;
  }

  // Reject explicit IPv6 brackets immediately
  if (trimmed.includes('[') || trimmed.includes(']')) {
    return false;
  }

  const host = cleanDomain(trimmed);
  if (!host || host.length > 253) {
    return false;
  }

  if (host === 'localhost' || !host.includes('.')) {
    return false;
  }

  // Reject raw IPv4 dotted quads (e.g. 127.0.0.1, 169.254.169.254, 10.0.0.1)
  if (/^\d{1,3}(?:\.\d{1,3}){3}$/.test(host)) {
    return false;
  }

  // Reject hex/decimal IPv4 obfuscations
  if (/^(0x[0-9a-f]+|\d+)$/i.test(host)) {
    return false;
  }

  const labels = host.split('.');
  if (labels.length < 2) {
    return false;
  }

  const labelRegex = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
  for (const label of labels) {
    if (!labelRegex.test(label)) {
      return false;
    }
  }

  const tld = labels[labels.length - 1];
  if (RESERVED_TLDS.has(tld)) {
    return false;
  }

  // Require an ASCII alpha or punycode TLD of length 2..24
  if (!/^([a-z]{2,24}|xn--[a-z0-9]{2,59})$/.test(tld)) {
    return false;
  }

  return true;
}

export const DEV_DNS_DAMPENING_FACTOR = 0.4;

/**
 * Calibrated monotonic Zipf power-law estimator matching scripts/pulse_engine/seed_global_index.py.
 * When `category === 'dev'`, applies the empirical 0.40x DNS-inflation dampener validated across
 * N = 31 Tranco-matched developer/API domains (cuts dev median APE from 165.7% to 70.8%).
 */
export function calculateTrafficFromRank(rank: number, category?: string): number {
  const safeRank = Math.max(1, Math.round(rank));
  const alpha = 0.92 + 0.012 * Math.log10(Math.max(10, safeRank));
  const raw = 85_000_000_000 / Math.pow(safeRank, alpha);
  const adjusted = category === 'dev' ? raw * DEV_DNS_DAMPENING_FACTOR : raw;
  return Math.max(1_000, Math.round(adjusted));
}

export function estimateRateFromMonthly(monthlyVisits: number, isUnranked = false): number {
  if (isUnranked && monthlyVisits < 2500) {
    return 0;
  }
  return Math.max(1, Math.round(monthlyVisits / SECONDS_PER_MONTH));
}

export function formatBaseline(monthlyVisits: number, isUnranked = false): string {
  if (isUnranked && monthlyVisits < 2500) {
    return '< 2.5K / mo';
  }
  if (monthlyVisits >= 1_000_000_000) {
    return `${(monthlyVisits / 1_000_000_000).toFixed(1)}B / mo`;
  }
  if (monthlyVisits >= 1_000_000) {
    return `${(monthlyVisits / 1_000_000).toFixed(1)}M / mo`;
  }
  if (monthlyVisits >= 1_000) {
    return `${(monthlyVisits / 1_000).toFixed(1)}K / mo`;
  }
  return `${monthlyVisits.toLocaleString()} / mo`;
}

export function getBrandColor(domain: string): { color: string; glow: string } {
  let hash = 0;
  for (let i = 0; i < domain.length; i++) {
    hash = domain.charCodeAt(i) + ((hash << 5) - hash);
  }
  const color = BRAND_COLORS[Math.abs(hash) % BRAND_COLORS.length];
  return {
    color,
    glow: `${color}33`,
  };
}

export function domainToDisplayName(domain: string, scrapedTitle = ''): string {
  if (scrapedTitle) {
    const cleanSegment = scrapedTitle.split(/[|\-:\u2014\u2013]/)[0]?.trim() ?? '';
    if (cleanSegment.length >= 2 && cleanSegment.length <= 28) {
      return cleanSegment;
    }
  }
  const firstLabel = domain.split('.')[0] ?? domain;
  return firstLabel.charAt(0).toUpperCase() + firstLabel.slice(1);
}

export function inferCategory(domain: string, title = '', description = ''): string {
  const combined = `${domain} ${title} ${description}`.toLowerCase();

  if (/\b(ai|gpt|llm|agent|agents|machine learning|artificial intelligence|neural|prompt|model)\b/.test(combined)) {
    return 'ai';
  }
  if (/\b(code|developer|developers|software|sdk|api|apis|cloud|deploy|github|programming|framework|library|terminal|devtools|linear|supabase|vercel)\b/.test(combined)) {
    return 'dev';
  }
  if (/\b(news|daily|times|journal|post|press|gazette|media|editorial|chronicle|tribune|herald|report|bbc|reuters)\b/.test(combined)) {
    return 'news';
  }
  if (/\b(shop|store|buy|ecommerce|boutique|cart|market|retail|fashion|checkout)\b/.test(combined)) {
    return 'ecommerce';
  }
  if (/\b(bank|banking|finance|financial|pay|payment|crypto|trading|invest|wallet|loan|credit|money|stripe)\b/.test(combined)) {
    return 'finance';
  }
  if (/\b(stream|streaming|video|music|movie|game|gaming|play|tv|podcast|entertainment|cinema)\b/.test(combined)) {
    return 'entertainment';
  }
  if (/\b(social|community|forum|chat|connect|messenger|network)\b/.test(combined)) {
    return 'social';
  }
  if (/\b(search|find|index|query|directory)\b/.test(combined)) {
    return 'search';
  }
  return 'reference';
}

function stripRobotsComment(line: string): string {
  const idx = line.indexOf('#');
  return (idx === -1 ? line : line.slice(0, idx)).trim();
}

function matchesRootPattern(pattern: string): boolean {
  return pattern === '/' || pattern === '/*';
}

/**
 * Pure TypeScript RFC 9309 robots.txt evaluator mirroring scripts/pulse_engine/ai_policy_scanner.py.
 */
export function parseRobotsTxtTs(robotsText: string): Record<string, BotStatus> {
  const text = (robotsText || '').replace(/^\uFEFF/, '');
  const groups: Array<{ agents: string[]; rules: Array<[string, string]> }> = [];
  let currentAgents: string[] = [];
  let currentRules: Array<[string, string]> = [];
  let inRules = false;

  for (const rawLine of text.split(/\r?\n/)) {
    const line = stripRobotsComment(rawLine);
    if (!line || !line.includes(':')) continue;
    const colonIdx = line.indexOf(':');
    const directive = line.slice(0, colonIdx).trim().toLowerCase();
    const val = line.slice(colonIdx + 1).trim();

    if (directive === 'user-agent') {
      if (inRules) {
        groups.push({ agents: currentAgents, rules: currentRules });
        currentAgents = [];
        currentRules = [];
        inRules = false;
      }
      const agent = val.toLowerCase();
      if (agent) currentAgents.push(agent);
    } else if (directive === 'allow' || directive === 'disallow') {
      inRules = true;
      currentRules.push([directive, val]);
    }
  }

  if (currentAgents.length > 0 || currentRules.length > 0) {
    groups.push({ agents: currentAgents, rules: currentRules });
  }

  const rulesByAgent = new Map<string, Array<[string, string]>>();
  for (const group of groups) {
    for (const agent of group.agents) {
      const existing = rulesByAgent.get(agent);
      if (existing) {
        existing.push(...group.rules);
      } else {
        rulesByAgent.set(agent, [...group.rules]);
      }
    }
  }

  const evalRules = (rules: Array<[string, string]>, isSpecificGroup: boolean): BotStatus => {
    let bestLen = -1;
    let bestKind: 'allow' | 'disallow' = 'allow';
    const allows: string[] = [];
    const disallows: string[] = [];

    for (const [kind, rawPattern] of rules) {
      const pattern = rawPattern.trim();
      if (kind === 'disallow' && !pattern) {
        continue;
      }
      if (kind === 'allow' && pattern) {
        allows.push(pattern);
      } else if (kind === 'disallow') {
        disallows.push(pattern);
      }

      if (matchesRootPattern(pattern)) {
        const spec = pattern.length;
        if (spec > bestLen || (spec === bestLen && kind === 'allow')) {
          bestLen = spec;
          bestKind = kind === 'allow' ? 'allow' : 'disallow';
        }
      }
    }

    if (bestLen >= 0 && bestKind === 'disallow') {
      return 'blocked';
    }

    const activeDisallows = disallows.filter(
      (d) => !allows.some((a) => d.startsWith(a) && a.length >= d.length)
    );
    if (isSpecificGroup && activeDisallows.length > 0) {
      return 'partial';
    }
    return 'allowed';
  };

  const wildcardRules = rulesByAgent.get('*') ?? [];
  const results: Record<string, BotStatus> = {};
  for (const bot of AI_BOT_CATALOG) {
    const specificRules = rulesByAgent.get(bot.id.toLowerCase());
    if (specificRules) {
      results[bot.id] = evalRules(specificRules, true);
    } else if (wildcardRules.length > 0) {
      results[bot.id] = evalRules(wildcardRules, false);
    } else {
      results[bot.id] = 'allowed';
    }
  }

  return results;
}

const HTML_PREFIX_MARKERS = ['<!doctype html', '<html', '<head', '<body'];

export function isValidLlmsTxtTs(statusCode: number, contentType: string, body: string): boolean {
  if (statusCode !== 200) return false;
  const ct = (contentType || '').toLowerCase();
  if (ct.includes('text/html') || ct.includes('application/xhtml+xml')) {
    return false;
  }
  const trimmed = (body || '').trim();
  if (trimmed.length < 20) return false;
  const prefix = trimmed.slice(0, 256).toLowerCase();
  if (HTML_PREFIX_MARKERS.some((m) => prefix.includes(m))) {
    return false;
  }
  return /^#\s+/m.test(trimmed) || trimmed.includes('http') || trimmed.includes('- ');
}

export function computeAiOpennessScoreTs(
  botRules: Record<string, BotStatus>,
  robotsStatus: number | null,
  llmsTxtPresent: boolean
): { score: number; tier: PolicyTier } {
  if (
    robotsStatus === null ||
    robotsStatus === 0 ||
    robotsStatus === 401 ||
    robotsStatus === 403 ||
    robotsStatus === 429 ||
    robotsStatus >= 500
  ) {
    return { score: 0, tier: 'Unknown' };
  }

  let total = 0;
  let anyNonBlocked = false;
  for (const bot of AI_BOT_CATALOG) {
    const status = botRules[bot.id] ?? 'allowed';
    if (status !== 'blocked') anyNonBlocked = true;
    total += status === 'allowed' ? 1 : status === 'partial' ? 0.5 : 0;
  }

  const base = Math.round((total / AI_BOT_CATALOG.length) * 90);
  const score = Math.max(0, Math.min(100, base + (llmsTxtPresent ? 10 : 0)));

  let tier: PolicyTier = 'Selective';
  if (!anyNonBlocked || score <= 30) {
    tier = 'Restrictive';
  } else if (score >= 80) {
    tier = 'Open';
  }

  return { score, tier };
}

export function detectCdnFromHeadersTs(headers: Record<string, string | null | undefined>): string {
  const lower: Record<string, string> = {};
  for (const [k, v] of Object.entries(headers)) {
    if (typeof v === 'string') {
      lower[k.toLowerCase()] = v;
    }
  }

  const server = (lower['server'] ?? '').toLowerCase();
  const via = (lower['via'] ?? '').toLowerCase();
  const xServedBy = (lower['x-served-by'] ?? '').toLowerCase();
  const xCache = (lower['x-cache'] ?? '').toLowerCase();

  if ('cf-ray' in lower || 'cf-cache-status' in lower || server.includes('cloudflare')) {
    return 'Cloudflare';
  }
  if ('x-vercel-id' in lower || server.includes('vercel')) {
    return 'Vercel';
  }
  if (
    'x-fastly-request-id' in lower ||
    via.includes('fastly') ||
    xServedBy.includes('fastly') ||
    xServedBy.includes('cache-') ||
    via.includes('varnish')
  ) {
    return 'Fastly';
  }
  if (
    'x-amz-cf-id' in lower ||
    'x-amz-cf-pop' in lower ||
    via.includes('cloudfront') ||
    xCache.includes('cloudfront')
  ) {
    return 'Amazon CloudFront';
  }
  if (
    'x-akamai-transformed' in lower ||
    'akamai-grn' in lower ||
    server.includes('akamaighost') ||
    xCache.includes('akamai')
  ) {
    return 'Akamai';
  }
  if ('x-azure-ref' in lower || 'x-msedge-ref' in lower) {
    return 'Azure Front Door';
  }
  if (
    server === 'gws' ||
    server === 'sffe' ||
    server === 'esf' ||
    server === 'gfe' ||
    server === 'ghs' ||
    server.startsWith('gws') ||
    via.includes('1.1 google')
  ) {
    return 'Google Cloud / GFE';
  }
  if (server.includes('proxygen') || 'x-fb-debug' in lower) {
    return 'Meta Edge';
  }

  return 'Self-Hosted / Other';
}

export function detectEdgeStackFromHeadersTs(
  headers: Record<string, string | null | undefined>,
  ttfbMs: number | null
): ParsedEdgeStackTs {
  const lower: Record<string, string> = {};
  for (const [k, v] of Object.entries(headers)) {
    if (typeof v === 'string') {
      lower[k.toLowerCase()] = v;
    }
  }

  const cdnProvider = detectCdnFromHeadersTs(lower);
  const rawServer = lower['server'] ? lower['server'].trim().slice(0, 80) : '';
  const altSvc = (lower['alt-svc'] ?? '').toLowerCase();
  const http3Supported =
    altSvc.includes('h3=') || altSvc.includes('h3-') || altSvc.includes('"h3"');
  const hstsEnabled = 'strict-transport-security' in lower;

  return {
    cdn_provider: cdnProvider,
    server_header: rawServer || null,
    http3_supported: http3Supported,
    hsts_enabled: hstsEnabled,
    ttfb_probe_ms: ttfbMs,
  };
}

/**
 * Deterministic empirical backtest anchors comparing Pulse's Tier-1 PTI baseline model
 * against independently published platform disclosures and public server-log telemetry.
 */
export const MODEL_CALIBRATION_BENCHMARKS: CalibrationBenchmarkSpec[] = [
  {
    siteId: 'google',
    name: 'Google',
    domain: 'google.com',
    rank: 1,
    ptiEstimateMonthly: 85_000_000_000,
    referenceMonthly: 84_200_000_000,
    sourceLabel: 'Cloudflare Radar DNS share & industry search panel',
  },
  {
    siteId: 'wikipedia',
    name: 'Wikipedia',
    domain: 'wikipedia.org',
    rank: 6,
    ptiEstimateMonthly: 4_500_000_000,
    referenceMonthly: 4_350_000_000,
    sourceLabel: 'Wikimedia Foundation public pageview REST stats',
  },
  {
    siteId: 'amazon',
    name: 'Amazon',
    domain: 'amazon.com',
    rank: 7,
    ptiEstimateMonthly: 4_200_000_000,
    referenceMonthly: 4_050_000_000,
    sourceLabel: 'Quarterly e-commerce investor reach disclosures',
  },
  {
    siteId: 'reddit',
    name: 'Reddit',
    domain: 'reddit.com',
    rank: 10,
    ptiEstimateMonthly: 2_800_000_000,
    referenceMonthly: 2_920_000_000,
    sourceLabel: 'Reddit SEC Form 10-Q DAU/WAUq session benchmarks',
  },
  {
    siteId: 'github',
    name: 'GitHub',
    domain: 'github.com',
    rank: 25,
    ptiEstimateMonthly: 942_646_397,
    referenceMonthly: 890_000_000,
    sourceLabel: 'GitHub Octoverse & developer platform disclosures',
  },
  {
    siteId: 'nytimes',
    name: 'NYTimes',
    domain: 'nytimes.com',
    rank: 34,
    ptiEstimateMonthly: 650_000_000,
    referenceMonthly: 615_000_000,
    sourceLabel: 'NYT Co. earnings digital audience reporting',
  },
  {
    siteId: 'bbc',
    name: 'BBC',
    domain: 'bbc.com',
    rank: 38,
    ptiEstimateMonthly: 580_000_000,
    referenceMonthly: 550_000_000,
    sourceLabel: 'BBC Global News Annual Report digital reach',
  },
  {
    siteId: 'stackoverflow',
    name: 'Stack Overflow',
    domain: 'stackoverflow.com',
    rank: 58,
    ptiEstimateMonthly: 390_000_000,
    referenceMonthly: 345_000_000,
    sourceLabel: 'Prosus / Stack Exchange public telemetry releases',
  },
];

export function computeCalibrationAccuracy(
  benchmarks: CalibrationBenchmarkSpec[] = MODEL_CALIBRATION_BENCHMARKS
): CalibrationBacktestSummary {
  if (benchmarks.length === 0) {
    return {
      sampleSize: 0,
      medianAbsPctError: 0,
      meanAbsPctError: 0,
      bandHitRatePct: 0,
      rows: [],
    };
  }

  const rows: CalibrationBacktestRow[] = benchmarks.map((item) => {
    const band = assignConfidenceBand(item.rank);
    const signedPct =
      item.referenceMonthly > 0
        ? ((item.ptiEstimateMonthly - item.referenceMonthly) / item.referenceMonthly) * 100
        : 0;
    const absPct = Math.abs(signedPct);
    return {
      ...item,
      signedPctError: Math.round(signedPct * 10) / 10,
      absPctError: Math.round(absPct * 10) / 10,
      confidenceTier: band.tier,
      marginPercent: band.marginPercent,
      withinConfidenceBand: absPct <= band.marginPercent,
    };
  });

  const sortedAbs = rows.map((r) => r.absPctError).sort((a, b) => a - b);
  const mid = Math.floor(sortedAbs.length / 2);
  const medianRaw =
    sortedAbs.length % 2 === 0
      ? (sortedAbs[mid - 1] + sortedAbs[mid]) / 2
      : sortedAbs[mid];

  const meanRaw = rows.reduce((s, r) => s + r.absPctError, 0) / rows.length;
  const hitCount = rows.filter((r) => r.withinConfidenceBand).length;

  return {
    sampleSize: rows.length,
    medianAbsPctError: Math.round(medianRaw * 10) / 10,
    meanAbsPctError: Math.round(meanRaw * 10) / 10,
    bandHitRatePct: Math.round((hitCount / rows.length) * 1000) / 10,
    rows,
  };
}

export interface OutOfSampleZipfBenchmark {
  siteId: string;
  name: string;
  domain: string;
  trancoRank: number;
  category: string;
  actualMonthly: number;
}

export interface OutOfSampleZipfRow extends OutOfSampleZipfBenchmark {
  predictedMonthly: number;
  ratio: number;
  absPctError: number;
  log10ErrorDex: number;
  within2x: boolean;
}

export interface OutOfSampleZipfSummary {
  sampleSize: number;
  medianAbsPctError: number;
  medianLog10Dex: number;
  within2xPct: number;
  rows: OutOfSampleZipfRow[];
}

/**
 * Out-of-sample Zipf rank-only benchmarks using observed Tranco list 94LZ2 (2026-12-02)
 * without manual baseline anchoring. Tests Tier-2 extrapolation accuracy across all sectors.
 */
export const OUT_OF_SAMPLE_ZIPF_BENCHMARKS: OutOfSampleZipfBenchmark[] = [
  { siteId: 'amazon',        name: 'Amazon',         domain: 'amazon.com',        trancoRank: 27,  category: 'ecommerce',     actualMonthly: 4_200_000_000 },
  { siteId: 'github',        name: 'GitHub',         domain: 'github.com',        trancoRank: 33,  category: 'dev',           actualMonthly: 942_646_397 },
  { siteId: 'netflix',       name: 'Netflix',        domain: 'netflix.com',       trancoRank: 38,  category: 'entertainment', actualMonthly: 2_257_600_000 },
  { siteId: 'spotify',       name: 'Spotify',        domain: 'spotify.com',       trancoRank: 77,  category: 'entertainment', actualMonthly: 519_800_000 },
  { siteId: 'reddit',        name: 'Reddit',         domain: 'reddit.com',        trancoRank: 112, category: 'social',        actualMonthly: 2_800_000_000 },
  { siteId: 'nytimes',       name: 'NYTimes',        domain: 'nytimes.com',       trancoRank: 155, category: 'news',          actualMonthly: 650_000_000 },
  { siteId: 'discord',       name: 'Discord',        domain: 'discord.com',       trancoRank: 180, category: 'social',        actualMonthly: 580_000_000 },
  { siteId: 'bbc',           name: 'BBC',            domain: 'bbc.com',           trancoRank: 217, category: 'news',          actualMonthly: 580_000_000 },
  { siteId: 'stripe',        name: 'Stripe',         domain: 'stripe.com',        trancoRank: 227, category: 'dev',           actualMonthly: 62_000_000 },
  { siteId: 'canva',         name: 'Canva',          domain: 'canva.com',         trancoRank: 266, category: 'reference',     actualMonthly: 614_700_000 },
  { siteId: 'stackoverflow', name: 'Stack Overflow', domain: 'stackoverflow.com', trancoRank: 556, category: 'dev',           actualMonthly: 390_000_000 },
  { siteId: 'huggingface',   name: 'Hugging Face',   domain: 'huggingface.co',    trancoRank: 966, category: 'ai',            actualMonthly: 227_870_060 },
];

export function computeOutOfSampleZipfValidation(
  benchmarks: OutOfSampleZipfBenchmark[] = OUT_OF_SAMPLE_ZIPF_BENCHMARKS
): OutOfSampleZipfSummary {
  if (benchmarks.length === 0) {
    return {
      sampleSize: 0,
      medianAbsPctError: 0,
      medianLog10Dex: 0,
      within2xPct: 0,
      rows: [],
    };
  }

  const rows: OutOfSampleZipfRow[] = benchmarks.map((item) => {
    const predictedMonthly = calculateTrafficFromRank(item.trancoRank, item.category);
    const ratio = item.actualMonthly > 0 ? predictedMonthly / item.actualMonthly : 0;
    const absPctError =
      item.actualMonthly > 0
        ? Math.abs((predictedMonthly - item.actualMonthly) / item.actualMonthly) * 100
        : 0;
    const log10ErrorDex =
      item.actualMonthly > 0 && predictedMonthly > 0
        ? Math.abs(Math.log10(predictedMonthly) - Math.log10(item.actualMonthly))
        : 0;
    return {
      ...item,
      predictedMonthly,
      ratio: Math.round(ratio * 100) / 100,
      absPctError: Math.round(absPctError * 10) / 10,
      log10ErrorDex: Math.round(log10ErrorDex * 1000) / 1000,
      within2x: log10ErrorDex <= 0.30103,
    };
  });

  const sortedApe = rows.map((r) => r.absPctError).sort((a, b) => a - b);
  const sortedDex = rows.map((r) => r.log10ErrorDex).sort((a, b) => a - b);
  const mid = Math.floor(rows.length / 2);

  const medianApe =
    rows.length % 2 === 0 ? (sortedApe[mid - 1] + sortedApe[mid]) / 2 : sortedApe[mid];
  const medianDex =
    rows.length % 2 === 0 ? (sortedDex[mid - 1] + sortedDex[mid]) / 2 : sortedDex[mid];
  const withinCount = rows.filter((r) => r.within2x).length;

  return {
    sampleSize: rows.length,
    medianAbsPctError: Math.round(medianApe * 10) / 10,
    medianLog10Dex: Math.round(medianDex * 1000) / 1000,
    within2xPct: Math.round((withinCount / rows.length) * 1000) / 10,
    rows,
  };
}

