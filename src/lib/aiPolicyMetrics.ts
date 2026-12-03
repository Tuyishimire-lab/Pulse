export type BotStatus = 'allowed' | 'blocked' | 'partial';

export type PolicyTier = 'Open' | 'Selective' | 'Restrictive' | 'Unknown';

export type BotCategory = 'training' | 'search';

export interface AiBotMeta {
  id: string;
  name: string;
  operator: string;
  category: BotCategory;
}

export const AI_BOT_CATALOG: AiBotMeta[] = [
  { id: 'GPTBot',             name: 'GPTBot',             operator: 'OpenAI',     category: 'training' },
  { id: 'OAI-SearchBot',      name: 'OAI-SearchBot',      operator: 'OpenAI',     category: 'search' },
  { id: 'ClaudeBot',          name: 'ClaudeBot',          operator: 'Anthropic',  category: 'training' },
  { id: 'PerplexityBot',      name: 'PerplexityBot',      operator: 'Perplexity', category: 'search' },
  { id: 'Google-Extended',    name: 'Google-Extended',    operator: 'Google',     category: 'training' },
  { id: 'Meta-ExternalAgent', name: 'Meta-ExternalAgent', operator: 'Meta',       category: 'training' },
  { id: 'Applebot-Extended',  name: 'Applebot-Extended',  operator: 'Apple',      category: 'training' },
  { id: 'CCBot',              name: 'CCBot',              operator: 'Common Crawl', category: 'training' },
  { id: 'Amazonbot',          name: 'Amazonbot',          operator: 'Amazon',     category: 'training' },
];

export interface SiteAiPolicyRecord {
  site_id: string;
  robots_status: number | null;
  robots_url: string | null;
  llms_txt_present: boolean;
  llms_txt_url: string | null;
  llms_full_present: boolean;
  ai_openness_score: number;
  policy_tier: PolicyTier;
  bot_rules: Record<string, BotStatus>;
  rules_hash: string | null;
  fetched_at: string | null;
}

export interface AiPolicyChangeRecord {
  id: number;
  site_id: string;
  site_name: string;
  site_rank: number | null;
  changed_at: string;
  target: string;
  previous_status: string;
  new_status: string;
  summary: string;
}

export interface SiteEdgeStackRecord {
  site_id: string;
  cdn_provider: string;
  server_header: string | null;
  http3_supported: boolean;
  hsts_enabled: boolean;
  ipv6_supported: boolean;
  ttfb_probe_ms: number | null;
  fetched_at: string | null;
}

export interface AiIndexSiteRow {
  id: string;
  name: string;
  url: string;
  rank: number;
  category: string;
  logo: string;
  color: string;
  baseline: string;
  rate: number;
  aiPolicy: SiteAiPolicyRecord | null;
  edgeStack: SiteEdgeStackRecord | null;
}

export interface BotBlockStat {
  botId: string;
  name: string;
  operator: string;
  category: BotCategory;
  blockedCount: number;
  partialCount: number;
  allowedCount: number;
  blockRatePct: number;
}

export interface CdnShareStat {
  provider: string;
  count: number;
  sharePct: number;
}

export interface CategoryOpennessStat {
  category: string;
  siteCount: number;
  knownCount: number;
  avgOpennessScore: number;
  avgBlockedBotsPct: number;
  llmsTxtCount: number;
}

export interface AiIndexSummary {
  totalCatalogCount: number;
  auditedCount: number;
  knownPolicyCount: number;
  trainingBlockRatePct: number;
  searchAllowRatePct: number;
  llmsTxtCount: number;
  llmsFullCount: number;
  llmsTxtAdoptionPct: number;
  avgOpennessScore: number;
  tierCounts: Record<PolicyTier, number>;
  botStats: BotBlockStat[];
  cdnResolvedCount: number;
  cdnShare: CdnShareStat[];
  http3AdoptionPct: number;
  hstsAdoptionPct: number;
  ipv6AdoptionPct: number;
  categoryOpenness: CategoryOpennessStat[];
}

export function normalizePolicyTier(raw: unknown): PolicyTier {
  if (raw === 'Open' || raw === 'Selective' || raw === 'Restrictive' || raw === 'Unknown') {
    return raw;
  }
  return 'Unknown';
}

export function normalizeBotStatus(raw: unknown): BotStatus {
  if (raw === 'blocked' || raw === 'partial' || raw === 'allowed') {
    return raw;
  }
  return 'allowed';
}

/**
 * Pure aggregation engine for the AI Crawler Policy & Edge Stack Observatory.
 * Excludes 'Unknown' probes (e.g. WAF 403/timeout) from policy block-rate denominators
 * so macro metrics remain strictly empirical.
 */
export function computeAiIndexSummary(rows: AiIndexSiteRow[]): AiIndexSummary {
  const totalCatalogCount = rows.length;
  const auditedRows = rows.filter((r) => r.aiPolicy !== null);
  const auditedCount = auditedRows.length;

  const tierCounts: Record<PolicyTier, number> = {
    Open: 0,
    Selective: 0,
    Restrictive: 0,
    Unknown: 0,
  };

  let llmsTxtCount = 0;
  let llmsFullCount = 0;
  for (const r of auditedRows) {
    const p = r.aiPolicy!;
    tierCounts[p.policy_tier]++;
    if (p.llms_txt_present) llmsTxtCount++;
    if (p.llms_full_present) llmsFullCount++;
  }

  const knownRows = auditedRows.filter((r) => r.aiPolicy!.policy_tier !== 'Unknown');
  const knownPolicyCount = knownRows.length;

  const avgOpennessScore =
    knownPolicyCount > 0
      ? Math.round(
          knownRows.reduce((sum, r) => sum + r.aiPolicy!.ai_openness_score, 0) / knownPolicyCount
        )
      : 0;

  const llmsTxtAdoptionPct =
    auditedCount > 0 ? Math.round((llmsTxtCount / auditedCount) * 1000) / 10 : 0;

  // Per-bot stats over known-policy domains
  const botStats: BotBlockStat[] = AI_BOT_CATALOG.map((bot) => {
    let blockedCount = 0;
    let partialCount = 0;
    let allowedCount = 0;

    for (const r of knownRows) {
      const status = normalizeBotStatus(r.aiPolicy!.bot_rules[bot.id]);
      if (status === 'blocked') blockedCount++;
      else if (status === 'partial') partialCount++;
      else allowedCount++;
    }

    const blockRatePct =
      knownPolicyCount > 0 ? Math.round((blockedCount / knownPolicyCount) * 1000) / 10 : 0;

    return {
      botId: bot.id,
      name: bot.name,
      operator: bot.operator,
      category: bot.category,
      blockedCount,
      partialCount,
      allowedCount,
      blockRatePct,
    };
  }).sort((a, b) => b.blockRatePct - a.blockRatePct || a.name.localeCompare(b.name));

  const trainingBots = botStats.filter((b) => b.category === 'training');
  const searchBots = botStats.filter((b) => b.category === 'search');

  const trainingBlockRatePct =
    knownPolicyCount > 0 && trainingBots.length > 0
      ? Math.round(
          (trainingBots.reduce((sum, b) => sum + b.blockRatePct, 0) / trainingBots.length) * 10
        ) / 10
      : 0;

  const searchAllowRatePct =
    knownPolicyCount > 0 && searchBots.length > 0
      ? Math.round(
          (searchBots.reduce((sum, b) => sum + (b.allowedCount / knownPolicyCount) * 100, 0) /
            searchBots.length) *
            10
        ) / 10
      : 0;

  // Edge / CDN aggregation
  const edgeRows = rows.filter(
    (r) => r.edgeStack !== null && r.edgeStack.cdn_provider !== 'Unknown'
  );
  const cdnResolvedCount = edgeRows.length;
  const cdnCounts = new Map<string, number>();
  let http3Count = 0;
  let hstsCount = 0;
  let ipv6Count = 0;

  for (const r of edgeRows) {
    const e = r.edgeStack!;
    cdnCounts.set(e.cdn_provider, (cdnCounts.get(e.cdn_provider) ?? 0) + 1);
    if (e.http3_supported) http3Count++;
    if (e.hsts_enabled) hstsCount++;
    if (e.ipv6_supported) ipv6Count++;
  }

  const cdnShare: CdnShareStat[] = Array.from(cdnCounts.entries())
    .map(([provider, count]) => ({
      provider,
      count,
      sharePct: cdnResolvedCount > 0 ? Math.round((count / cdnResolvedCount) * 1000) / 10 : 0,
    }))
    .sort((a, b) => b.count - a.count || a.provider.localeCompare(b.provider));

  const http3AdoptionPct =
    cdnResolvedCount > 0 ? Math.round((http3Count / cdnResolvedCount) * 1000) / 10 : 0;
  const hstsAdoptionPct =
    cdnResolvedCount > 0 ? Math.round((hstsCount / cdnResolvedCount) * 1000) / 10 : 0;
  const ipv6AdoptionPct =
    cdnResolvedCount > 0 ? Math.round((ipv6Count / cdnResolvedCount) * 1000) / 10 : 0;

  // Per-category AI openness stats
  const catBuckets = new Map<
    string,
    { siteCount: number; knownCount: number; scoreSum: number; blockedPctSum: number; llmsTxtCount: number }
  >();

  for (const r of rows) {
    const bucket = catBuckets.get(r.category) ?? {
      siteCount: 0,
      knownCount: 0,
      scoreSum: 0,
      blockedPctSum: 0,
      llmsTxtCount: 0,
    };
    bucket.siteCount++;
    if (r.aiPolicy?.llms_txt_present) bucket.llmsTxtCount++;
    if (r.aiPolicy && r.aiPolicy.policy_tier !== 'Unknown') {
      bucket.knownCount++;
      bucket.scoreSum += r.aiPolicy.ai_openness_score;
      const blockedBots = AI_BOT_CATALOG.filter(
        (b) => normalizeBotStatus(r.aiPolicy!.bot_rules[b.id]) === 'blocked'
      ).length;
      bucket.blockedPctSum += (blockedBots / AI_BOT_CATALOG.length) * 100;
    }
    catBuckets.set(r.category, bucket);
  }

  const categoryOpenness: CategoryOpennessStat[] = Array.from(catBuckets.entries())
    .map(([category, b]) => ({
      category,
      siteCount: b.siteCount,
      knownCount: b.knownCount,
      avgOpennessScore: b.knownCount > 0 ? Math.round(b.scoreSum / b.knownCount) : 0,
      avgBlockedBotsPct:
        b.knownCount > 0 ? Math.round((b.blockedPctSum / b.knownCount) * 10) / 10 : 0,
      llmsTxtCount: b.llmsTxtCount,
    }))
    .sort((a, b) => b.avgBlockedBotsPct - a.avgBlockedBotsPct || b.siteCount - a.siteCount);

  return {
    totalCatalogCount,
    auditedCount,
    knownPolicyCount,
    trainingBlockRatePct,
    searchAllowRatePct,
    llmsTxtCount,
    llmsFullCount,
    llmsTxtAdoptionPct,
    avgOpennessScore,
    tierCounts,
    botStats,
    cdnResolvedCount,
    cdnShare,
    http3AdoptionPct,
    hstsAdoptionPct,
    ipv6AdoptionPct,
    categoryOpenness,
  };
}

