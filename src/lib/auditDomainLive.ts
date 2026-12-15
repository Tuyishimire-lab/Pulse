import {
  calculateTrafficFromRank,
  cleanDomain,
  computeAiOpennessScoreTs,
  detectEdgeStackFromHeadersTs,
  domainToDisplayName,
  estimateRateFromMonthly,
  formatBaseline,
  getBrandColor,
  inferCategory,
  isValidLlmsTxtTs,
  isValidPublicHostname,
  parseRobotsTxtTs,
} from './domainAudit';
import type { BotStatus, PolicyTier } from './aiPolicyMetrics';
import { normalizeBotStatus, normalizePolicyTier } from './aiPolicyMetrics';
import { cachedQuery } from './cachedQuery';
import { getSiteEnrichment } from './getSiteEnrichment';
import { getSites } from './getSites';
import { submitToIndexNow } from './indexnow';
import { safePublicFetch } from './safeFetch';
import {
  executeWithTimeout,
  isTursoConfigured,
  parseJsonField,
  rowToObject,
  rowsToObjects,
} from './turso';

const PROFILE_CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const REFRESH_COOLDOWN_MS = 10 * 60 * 1000;
const PROBE_USER_AGENT = 'PulseBot/1.0 (+https://www.pulstraffic.com)';

export interface DomainAuditProfile {
  domain: string;
  name: string;
  category: string;
  description: string | null;
  trancoRank: number | null;
  oprRank: number | null;
  pageRankScore: number | null;
  estimatedMonthly: number;
  estimatedRate: number;
  baseline: string;
  isUnranked: boolean;
  flagshipSiteId: string | null;
  flagshipRank: number | null;
  cdnProvider: string;
  serverHeader: string | null;
  http3Supported: boolean;
  hstsEnabled: boolean;
  ttfbProbeMs: number | null;
  robotsStatus: number | null;
  llmsTxtPresent: boolean;
  llmsFullPresent: boolean;
  aiOpennessScore: number;
  policyTier: PolicyTier;
  botRules: Record<string, BotStatus>;
  color: string;
  glow: string;
  logo: string;
  auditCount: number;
  auditedAt: string;
  cached: boolean;
  source: 'flagship-catalog' | 'tranco-tier2' | 'openpagerank-calibrated' | 'live-unranked';
}

export interface GlobalDomainDirectoryRow {
  domain: string;
  trancoRank: number;
  estimatedMonthly: number;
  estimatedRate: number;
  baseline: string;
  catalogSiteId: string | null;
  listDate: string;
  policyTier?: PolicyTier | null;
  cdnProvider?: string | null;
}

export interface GlobalDomainDirectoryResult {
  items: GlobalDomainDirectoryRow[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
  listDate: string | null;
  source: 'turso' | 'catalog-fallback';
}

export interface RecentAuditedDomainSummary {
  domain: string;
  name: string;
  category: string;
  baseline: string;
  trancoRank: number | null;
  policyTier: PolicyTier;
  cdnProvider: string;
  color: string;
  auditedAt: string;
}

function decodeBasicHtmlEntities(text: string): string {
  return text
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/\s+/g, ' ')
    .trim();
}

function headersToRecord(headers: Headers): Record<string, string> {
  const rec: Record<string, string> = {};
  headers.forEach((value, key) => {
    rec[key.toLowerCase()] = value;
  });
  return rec;
}

async function fetchRootTelemetry(domain: string): Promise<{
  headers: Record<string, string>;
  ttfbMs: number | null;
  title: string;
  description: string;
}> {
  const candidates = [`https://${domain}/`, `https://www.${domain}/`];

  for (const url of candidates) {
    const start = Date.now();
    try {
      const res = await safePublicFetch(
        url,
        {
          method: 'GET',
          headers: {
            'User-Agent': PROBE_USER_AGENT,
            Accept: 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.8',
          },
        },
        { maxRedirects: 3, timeoutMs: 4000 }
      );
      const ttfbMs = Date.now() - start;
      const headers = headersToRecord(res.headers);
      let title = '';
      let description = '';

      const ct = (res.headers.get('content-type') ?? '').toLowerCase();
      if (res.ok && (ct.includes('text/html') || ct.includes('xhtml') || !ct)) {
        const htmlSlice = (await res.text()).slice(0, 32_768);
        const titleMatch = htmlSlice.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
        if (titleMatch?.[1]) {
          title = decodeBasicHtmlEntities(titleMatch[1]);
        }
        const descMatch =
          htmlSlice.match(/<meta[^>]*name=["']description["'][^>]*content=["']([\s\S]*?)["']/i) ??
          htmlSlice.match(/<meta[^>]*content=["']([\s\S]*?)["'][^>]*name=["']description["']/i);
        if (descMatch?.[1]) {
          description = decodeBasicHtmlEntities(descMatch[1]).slice(0, 240);
        }
      }

      return { headers, ttfbMs, title, description };
    } catch {
      // Try next candidate
    }
  }

  return { headers: {}, ttfbMs: null, title: '', description: '' };
}

async function fetchTextEndpoint(url: string, maxChars = 65_536): Promise<{
  status: number | null;
  contentType: string;
  body: string;
}> {
  try {
    const res = await safePublicFetch(
      url,
      {
        method: 'GET',
        headers: {
          'User-Agent': PROBE_USER_AGENT,
          Accept: 'text/plain,text/markdown,*/*;q=0.8',
        },
      },
      { maxRedirects: 3, timeoutMs: 4000 }
    );
    const contentType = res.headers.get('content-type') ?? '';
    const body = res.status === 200 ? (await res.text()).slice(0, maxChars) : '';
    return { status: res.status, contentType, body };
  } catch {
    return { status: null, contentType: '', body: '' };
  }
}

async function fetchOpenPageRank(domain: string): Promise<{
  oprRank: number | null;
  pageRankScore: number | null;
}> {
  const apiKey = (process.env.OPENPAGERANK_API_KEY ?? '').trim();
  if (!apiKey) {
    return { oprRank: null, pageRankScore: null };
  }

  try {
    const res = await fetch('https://openpagerank.keywordseverywhere.com/v1/domains/bulk', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ domains: [domain] }),
      signal: AbortSignal.timeout(4000),
    });
    if (!res.ok) return { oprRank: null, pageRankScore: null };
    const json = (await res.json()) as {
      results?: Array<{ found?: boolean; rank?: number; open_page_rank?: number }>;
    };
    const item = json.results?.[0];
    if (item?.found && typeof item.rank === 'number' && item.rank > 0) {
      return {
        oprRank: item.rank,
        pageRankScore: typeof item.open_page_rank === 'number' ? item.open_page_rank : null,
      };
    }
  } catch {
    // Non-fatal OPR fallback failure
  }

  return { oprRank: null, pageRankScore: null };
}

function rowToAuditProfile(row: Record<string, unknown>, cached: boolean): DomainAuditProfile {
  const domain = String(row.domain ?? '');
  const { glow } = getBrandColor(domain);
  const rawRules = parseJsonField<Record<string, unknown>>(row.bot_rules, {});
  const botRules: Record<string, BotStatus> = {};
  for (const [k, v] of Object.entries(rawRules)) {
    botRules[k] = normalizeBotStatus(v);
  }
  const trancoRank = typeof row.tranco_rank === 'number' ? row.tranco_rank : null;
  const oprRank = typeof row.opr_rank === 'number' ? row.opr_rank : null;
  const isUnranked = row.is_unranked === 1 || row.is_unranked === true;

  return {
    domain,
    name: String(row.name ?? domain),
    category: String(row.category ?? 'reference'),
    description: typeof row.description === 'string' && row.description ? row.description : null,
    trancoRank,
    oprRank,
    pageRankScore: typeof row.page_rank_score === 'number' ? row.page_rank_score : null,
    estimatedMonthly: Number(row.estimated_monthly ?? 1200),
    estimatedRate: Number(row.estimated_rate ?? 0),
    baseline: String(row.baseline ?? '< 2.5K / mo'),
    isUnranked,
    flagshipSiteId: null,
    flagshipRank: null,
    cdnProvider: String(row.cdn_provider ?? 'Unknown'),
    serverHeader: typeof row.server_header === 'string' ? row.server_header : null,
    http3Supported: row.http3_supported === 1 || row.http3_supported === true,
    hstsEnabled: row.hsts_enabled === 1 || row.hsts_enabled === true,
    ttfbProbeMs: typeof row.ttfb_probe_ms === 'number' ? row.ttfb_probe_ms : null,
    robotsStatus: typeof row.robots_status === 'number' ? row.robots_status : null,
    llmsTxtPresent: row.llms_txt_present === 1 || row.llms_txt_present === true,
    llmsFullPresent: row.llms_full_present === 1 || row.llms_full_present === true,
    aiOpennessScore: Number(row.ai_openness_score ?? 0),
    policyTier: normalizePolicyTier(row.policy_tier),
    botRules,
    color: String(row.color ?? '#82c8e5'),
    glow,
    logo: String(row.logo ?? domain.slice(0, 2).toUpperCase()),
    auditCount: Number(row.audit_count ?? 1),
    auditedAt: String(row.audited_at ?? new Date().toISOString()),
    cached,
    source: trancoRank
      ? 'tranco-tier2'
      : oprRank
      ? 'openpagerank-calibrated'
      : 'live-unranked',
  };
}

/**
 * Fetches or executes a persistent live multi-signal audit for any valid public domain.
 */
export async function getOrAuditDomainProfile(
  rawDomain: string,
  opts?: { forceRefresh?: boolean }
): Promise<DomainAuditProfile | null> {
  const domain = cleanDomain(rawDomain);
  if (!isValidPublicHostname(domain)) {
    return null;
  }

  const forceRefresh = Boolean(opts?.forceRefresh);
  const allSites = await getSites();
  const flagship = allSites.find((s) => cleanDomain(s.url) === domain);

  if (flagship) {
    const [enrichment, trancoRs] = await Promise.all([
      getSiteEnrichment(flagship.id),
      isTursoConfigured()
        ? executeWithTimeout(
            'SELECT tranco_rank FROM global_domains WHERE domain = ? LIMIT 1',
            [domain],
            1500
          )
        : Promise.resolve(null),
    ]);

    const trancoRow = trancoRs ? rowToObject<{ tranco_rank?: number }>(trancoRs) : null;
    const trancoRank = typeof trancoRow?.tranco_rank === 'number' ? trancoRow.tranco_rank : null;
    const ai = enrichment.aiPolicy;
    const edge = enrichment.edgeStack;
    const rawBotRules = parseJsonField<Record<string, unknown>>(ai?.bot_rules, {});
    const botRules: Record<string, BotStatus> = {};
    for (const [k, v] of Object.entries(rawBotRules)) {
      botRules[k] = normalizeBotStatus(v);
    }

    return {
      domain,
      name: flagship.name,
      category: flagship.category,
      description: `${flagship.name} is indexed in Pulse's Tier-1 Flagship Top ${allSites.length} Global Telemetry Catalog.`,
      trancoRank,
      oprRank: null,
      pageRankScore: null,
      estimatedMonthly: flagship.baselineRaw,
      estimatedRate: flagship.rate,
      baseline: flagship.baseline,
      isUnranked: false,
      flagshipSiteId: flagship.id,
      flagshipRank: flagship.rank,
      cdnProvider: typeof edge?.cdn_provider === 'string' ? edge.cdn_provider : 'Unknown',
      serverHeader: typeof edge?.server_header === 'string' ? edge.server_header : null,
      http3Supported: edge?.http3_supported === 1 || edge?.http3_supported === true,
      hstsEnabled: edge?.hsts_enabled === 1 || edge?.hsts_enabled === true,
      ttfbProbeMs: typeof edge?.ttfb_probe_ms === 'number' ? edge.ttfb_probe_ms : null,
      robotsStatus: typeof ai?.robots_status === 'number' ? ai.robots_status : null,
      llmsTxtPresent: ai?.llms_txt_present === 1 || ai?.llms_txt_present === true,
      llmsFullPresent: ai?.llms_full_present === 1 || ai?.llms_full_present === true,
      aiOpennessScore: typeof ai?.ai_openness_score === 'number' ? ai.ai_openness_score : 0,
      policyTier: normalizePolicyTier(ai?.policy_tier),
      botRules,
      color: flagship.color,
      glow: flagship.glow,
      logo: flagship.logo,
      auditCount: 1,
      auditedAt:
        typeof ai?.fetched_at === 'string'
          ? ai.fetched_at
          : flagship.updated_at ?? new Date().toISOString(),
      cached: true,
      source: 'flagship-catalog',
    };
  }

  // Parallel Turso lookup: persistent cache + Tier-2 Tranco rank
  let trancoRank: number | null = null;
  if (isTursoConfigured()) {
    const [cachedRs, trancoRs] = await Promise.all([
      executeWithTimeout('SELECT * FROM domain_profiles WHERE domain = ? LIMIT 1', [domain], 2000),
      executeWithTimeout('SELECT tranco_rank FROM global_domains WHERE domain = ? LIMIT 1', [domain], 1800),
    ]);

    const trancoRow = trancoRs ? rowToObject<{ tranco_rank?: number }>(trancoRs) : null;
    if (typeof trancoRow?.tranco_rank === 'number' && trancoRow.tranco_rank > 0) {
      trancoRank = trancoRow.tranco_rank;
    }

    const cachedRow = cachedRs ? rowToObject<Record<string, unknown>>(cachedRs) : null;
    if (cachedRow && typeof cachedRow.audited_at === 'string') {
      const ageMs = Date.now() - Date.parse(cachedRow.audited_at);
      const underCooldown = !Number.isNaN(ageMs) && ageMs < REFRESH_COOLDOWN_MS;
      const withinTtl = !Number.isNaN(ageMs) && ageMs < PROFILE_CACHE_TTL_MS;
      if (underCooldown || (!forceRefresh && withinTtl)) {
        void executeWithTimeout(
          'UPDATE domain_profiles SET audit_count = audit_count + 1 WHERE domain = ?',
          [domain],
          1500
        );
        return rowToAuditProfile(cachedRow, true);
      }
    }
  }

  // Parallel live audit probes
  const [rootRes, robotsRes, llmsRes, llmsFullRes, oprRes] = await Promise.all([
    fetchRootTelemetry(domain),
    fetchTextEndpoint(`https://${domain}/robots.txt`),
    fetchTextEndpoint(`https://${domain}/llms.txt`, 32_768),
    fetchTextEndpoint(`https://${domain}/llms-full.txt`, 32_768),
    trancoRank === null ? fetchOpenPageRank(domain) : Promise.resolve({ oprRank: null, pageRankScore: null }),
  ]);

  const edge = detectEdgeStackFromHeadersTs(rootRes.headers, rootRes.ttfbMs);
  const llmsTxtPresent = isValidLlmsTxtTs(llmsRes.status ?? 0, llmsRes.contentType, llmsRes.body);
  const llmsFullPresent = isValidLlmsTxtTs(
    llmsFullRes.status ?? 0,
    llmsFullRes.contentType,
    llmsFullRes.body
  );

  const botRules =
    robotsRes.status === 200
      ? parseRobotsTxtTs(robotsRes.body)
      : robotsRes.status === 404
      ? parseRobotsTxtTs('')
      : {};

  const { score: aiOpennessScore, tier: policyTier } = computeAiOpennessScoreTs(
    botRules,
    robotsRes.status,
    llmsTxtPresent
  );

  const effectiveRank = trancoRank ?? oprRes.oprRank;
  const isUnranked = effectiveRank === null || effectiveRank <= 0;
  const category = inferCategory(domain, rootRes.title, rootRes.description);
  const estimatedMonthly = isUnranked ? 1200 : calculateTrafficFromRank(effectiveRank, category);
  const estimatedRate = estimateRateFromMonthly(estimatedMonthly, isUnranked);
  const baseline = formatBaseline(estimatedMonthly, isUnranked);
  const name = domainToDisplayName(domain, rootRes.title);
  const { color, glow } = getBrandColor(domain);
  const logo = name.slice(0, 2).toUpperCase();
  const auditedAt = new Date().toISOString();

  let auditCount = 1;
  if (isTursoConfigured()) {
    const upsertRs = await executeWithTimeout(
      `INSERT INTO domain_profiles (
        domain, name, category, description, tranco_rank, opr_rank, page_rank_score,
        estimated_monthly, estimated_rate, baseline, is_unranked,
        cdn_provider, server_header, http3_supported, hsts_enabled, ttfb_probe_ms,
        robots_status, llms_txt_present, llms_full_present, ai_openness_score, policy_tier,
        bot_rules, color, logo, audit_count, audited_at
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)
      ON CONFLICT(domain) DO UPDATE SET
        name = excluded.name,
        category = excluded.category,
        description = excluded.description,
        tranco_rank = excluded.tranco_rank,
        opr_rank = excluded.opr_rank,
        page_rank_score = excluded.page_rank_score,
        estimated_monthly = excluded.estimated_monthly,
        estimated_rate = excluded.estimated_rate,
        baseline = excluded.baseline,
        is_unranked = excluded.is_unranked,
        cdn_provider = excluded.cdn_provider,
        server_header = excluded.server_header,
        http3_supported = excluded.http3_supported,
        hsts_enabled = excluded.hsts_enabled,
        ttfb_probe_ms = excluded.ttfb_probe_ms,
        robots_status = excluded.robots_status,
        llms_txt_present = excluded.llms_txt_present,
        llms_full_present = excluded.llms_full_present,
        ai_openness_score = excluded.ai_openness_score,
        policy_tier = excluded.policy_tier,
        bot_rules = excluded.bot_rules,
        color = excluded.color,
        logo = excluded.logo,
        audit_count = domain_profiles.audit_count + 1,
        audited_at = excluded.audited_at
      RETURNING audit_count`,
      [
        domain,
        name,
        category,
        rootRes.description || null,
        trancoRank,
        oprRes.oprRank,
        oprRes.pageRankScore,
        estimatedMonthly,
        estimatedRate,
        baseline,
        isUnranked ? 1 : 0,
        edge.cdn_provider,
        edge.server_header,
        edge.http3_supported ? 1 : 0,
        edge.hsts_enabled ? 1 : 0,
        edge.ttfb_probe_ms,
        robotsRes.status,
        llmsTxtPresent ? 1 : 0,
        llmsFullPresent ? 1 : 0,
        aiOpennessScore,
        policyTier,
        JSON.stringify(botRules),
        color,
        logo,
        auditedAt,
      ],
      2500
    );
    const saved = upsertRs ? rowToObject<{ audit_count?: number }>(upsertRs) : null;
    if (typeof saved?.audit_count === 'number') {
      auditCount = saved.audit_count;
    }
    if (auditCount === 1 && process.env.NODE_ENV === 'production') {
      void submitToIndexNow([`https://www.pulstraffic.com/domain/${domain}`]).catch(() => {});
    }
  }

  return {
    domain,
    name,
    category,
    description: rootRes.description || null,
    trancoRank,
    oprRank: oprRes.oprRank,
    pageRankScore: oprRes.pageRankScore,
    estimatedMonthly,
    estimatedRate,
    baseline,
    isUnranked,
    flagshipSiteId: null,
    flagshipRank: null,
    cdnProvider: edge.cdn_provider,
    serverHeader: edge.server_header,
    http3Supported: edge.http3_supported,
    hstsEnabled: edge.hsts_enabled,
    ttfbProbeMs: edge.ttfb_probe_ms,
    robotsStatus: robotsRes.status,
    llmsTxtPresent,
    llmsFullPresent,
    aiOpennessScore,
    policyTier,
    botRules,
    color,
    glow,
    logo,
    auditCount,
    auditedAt,
    cached: false,
    source: trancoRank
      ? 'tranco-tier2'
      : oprRes.oprRank
      ? 'openpagerank-calibrated'
      : 'live-unranked',
  };
}

const getCachedGlobalDomainTotalCount = cachedQuery(
  async function fetchGlobalDomainTotalCount(): Promise<number> {
    if (!isTursoConfigured()) return 0;
    const rs = await executeWithTimeout('SELECT COUNT(*) AS cnt FROM global_domains', [], 2500);
    const row = rs ? rowToObject<{ cnt?: number }>(rs) : null;
    return Number(row?.cnt ?? 0);
  },
  ['pulse-global-domains-count-v1'],
  { revalidate: 21600, tags: ['pulse-domains'] }
);

const getCachedDefaultGlobalDirectory = cachedQuery(
  async function fetchDefaultGlobalDirectory(): Promise<GlobalDomainDirectoryResult> {
    const limit = 25;
    if (isTursoConfigured()) {
      const [total, rowsRs] = await Promise.all([
        getCachedGlobalDomainTotalCount(),
        executeWithTimeout(
          `SELECT gd.domain, gd.tranco_rank, gd.estimated_monthly, gd.estimated_rate, gd.baseline,
                  gd.catalog_site_id, gd.list_date, dp.policy_tier, dp.cdn_provider
           FROM global_domains gd
           LEFT JOIN domain_profiles dp ON dp.domain = gd.domain
           ORDER BY gd.tranco_rank ASC
           LIMIT ? OFFSET 0`,
          [limit],
          2500
        ),
      ]);

      if (rowsRs && total > 0) {
        const items = rowsToObjects<Record<string, unknown>>(rowsRs).map((r) => ({
          domain: String(r.domain),
          trancoRank: Number(r.tranco_rank),
          estimatedMonthly: Number(r.estimated_monthly),
          estimatedRate: Number(r.estimated_rate),
          baseline: String(r.baseline),
          catalogSiteId: typeof r.catalog_site_id === 'string' ? r.catalog_site_id : null,
          listDate: String(r.list_date ?? ''),
          policyTier: typeof r.policy_tier === 'string' ? normalizePolicyTier(r.policy_tier) : null,
          cdnProvider: typeof r.cdn_provider === 'string' ? r.cdn_provider : null,
        }));

        return {
          items,
          total,
          page: 1,
          limit,
          totalPages: Math.max(1, Math.ceil(total / limit)),
          listDate: items[0]?.listDate ?? null,
          source: 'turso',
        };
      }
    }

    const sites = await getSites();
    const slice = sites.slice(0, limit);
    return {
      items: slice.map((s) => ({
        domain: cleanDomain(s.url),
        trancoRank: s.rank,
        estimatedMonthly: s.baselineRaw,
        estimatedRate: s.rate,
        baseline: s.baseline,
        catalogSiteId: s.id,
        listDate: 'flagship',
      })),
      total: sites.length,
      page: 1,
      limit,
      totalPages: Math.max(1, Math.ceil(sites.length / limit)),
      listDate: null,
      source: 'catalog-fallback',
    };
  },
  ['pulse-global-domains-page1-v1'],
  { revalidate: 21600, tags: ['pulse-domains'] }
);

export async function getGlobalDomainDirectory(params: {
  q?: string;
  page?: number;
  limit?: number;
  flagshipOnly?: boolean;
}): Promise<GlobalDomainDirectoryResult> {
  const q = (params.q ?? '').trim().toLowerCase();
  const page = Math.max(1, Math.round(params.page ?? 1));
  const limit = Math.min(Math.max(Math.round(params.limit ?? 25), 1), 100);
  const flagshipOnly = Boolean(params.flagshipOnly);

  if (!q && !flagshipOnly && page === 1 && limit === 25) {
    return getCachedDefaultGlobalDirectory();
  }

  if (isTursoConfigured()) {
    const clauses: string[] = [];
    const args: (string | number)[] = [];

    if (q) {
      clauses.push('gd.domain LIKE ?');
      args.push(`%${q}%`);
    }
    if (flagshipOnly) {
      clauses.push('gd.catalog_site_id IS NOT NULL');
    }

    const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
    const offset = (page - 1) * limit;

    const [total, rowsRs] = await Promise.all([
      clauses.length === 0
        ? getCachedGlobalDomainTotalCount()
        : executeWithTimeout(`SELECT COUNT(*) AS cnt FROM global_domains gd ${whereSql}`, args, 2500).then(
            (rs) => Number((rs ? rowToObject<{ cnt?: number }>(rs)?.cnt : 0) ?? 0)
          ),
      executeWithTimeout(
        `SELECT gd.domain, gd.tranco_rank, gd.estimated_monthly, gd.estimated_rate, gd.baseline,
                gd.catalog_site_id, gd.list_date, dp.policy_tier, dp.cdn_provider
         FROM global_domains gd
         LEFT JOIN domain_profiles dp ON dp.domain = gd.domain
         ${whereSql}
         ORDER BY gd.tranco_rank ASC
         LIMIT ? OFFSET ?`,
        [...args, limit, offset],
        2500
      ),
    ]);

    if (rowsRs && total > 0) {
      const items = rowsToObjects<Record<string, unknown>>(rowsRs).map((r) => ({
        domain: String(r.domain),
        trancoRank: Number(r.tranco_rank),
        estimatedMonthly: Number(r.estimated_monthly),
        estimatedRate: Number(r.estimated_rate),
        baseline: String(r.baseline),
        catalogSiteId: typeof r.catalog_site_id === 'string' ? r.catalog_site_id : null,
        listDate: String(r.list_date ?? ''),
        policyTier: typeof r.policy_tier === 'string' ? normalizePolicyTier(r.policy_tier) : null,
        cdnProvider: typeof r.cdn_provider === 'string' ? r.cdn_provider : null,
      }));

      return {
        items,
        total,
        page,
        limit,
        totalPages: Math.max(1, Math.ceil(total / limit)),
        listDate: items[0]?.listDate ?? null,
        source: 'turso',
      };
    }

    // If query returned zero matching rows in Turso while table itself is populated, return empty page honestly
    if (rowsRs && (q || flagshipOnly)) {
      return {
        items: [],
        total: 0,
        page: 1,
        limit,
        totalPages: 1,
        listDate: null,
        source: 'turso',
      };
    }
  }

  // Graceful fallback to Top 200 Flagship catalog
  const sites = await getSites();
  const filtered = sites.filter((s) => {
    const dom = cleanDomain(s.url);
    return !q || dom.includes(q) || s.name.toLowerCase().includes(q);
  });
  const total = filtered.length;
  const totalPages = Math.max(1, Math.ceil(total / limit));
  const safePage = Math.min(page, totalPages);
  const start = (safePage - 1) * limit;
  const items: GlobalDomainDirectoryRow[] = filtered.slice(start, start + limit).map((s) => ({
    domain: cleanDomain(s.url),
    trancoRank: s.rank,
    estimatedMonthly: s.baselineRaw,
    estimatedRate: s.rate,
    baseline: s.baseline,
    catalogSiteId: s.id,
    listDate: 'flagship',
  }));

  return {
    items,
    total,
    page: safePage,
    limit,
    totalPages,
    listDate: null,
    source: 'catalog-fallback',
  };
}

const getCachedRecentlyAuditedDomains = cachedQuery(
  async function fetchRecentlyAuditedDomains(safeLimit: number): Promise<RecentAuditedDomainSummary[]> {
    if (!isTursoConfigured()) return [];
    const rs = await executeWithTimeout(
      `SELECT domain, name, category, baseline, tranco_rank, policy_tier, cdn_provider, color, audited_at
       FROM domain_profiles
       ORDER BY audited_at DESC
       LIMIT ?`,
      [safeLimit],
      2000
    );
    if (!rs) return [];
    return rowsToObjects<Record<string, unknown>>(rs).map((r) => ({
      domain: String(r.domain),
      name: String(r.name),
      category: String(r.category ?? 'reference'),
      baseline: String(r.baseline ?? ''),
      trancoRank: typeof r.tranco_rank === 'number' ? r.tranco_rank : null,
      policyTier: normalizePolicyTier(r.policy_tier),
      cdnProvider: String(r.cdn_provider ?? 'Unknown'),
      color: String(r.color ?? '#82c8e5'),
      auditedAt: String(r.audited_at ?? ''),
    }));
  },
  ['pulse-recent-domain-audits-v1'],
  { revalidate: 1800, tags: ['pulse-domains'] }
);

export async function getRecentlyAuditedDomains(limit = 12): Promise<RecentAuditedDomainSummary[]> {
  const safeLimit = Math.min(Math.max(Math.round(limit), 1), 200);
  return getCachedRecentlyAuditedDomains(safeLimit);
}

const getCachedAuditedProfileCount = cachedQuery(
  async function fetchAuditedProfileCount(): Promise<number> {
    if (!isTursoConfigured()) return 0;
    const rs = await executeWithTimeout('SELECT COUNT(*) AS cnt FROM domain_profiles', [], 1500);
    const row = rs ? rowToObject<{ cnt?: number }>(rs) : null;
    return Number(row?.cnt ?? 0);
  },
  ['pulse-audited-profile-count-v1'],
  { revalidate: 1800, tags: ['pulse-domains'] }
);

export async function getAuditedProfileCount(): Promise<number> {
  return getCachedAuditedProfileCount();
}

