import { ALL_COUNTRIES } from '../app/top-sites/data/countries';
import { assignConfidenceBand } from '../app/report/data/telemetryCalculators';
import { normalizeBotStatus } from './aiPolicyMetrics';
import {
  computeCohortBenchmark,
  parseBenchmarkSiteIds,
  type CohortSiteItem,
} from './benchmarkCohort';
import { getAiPolicyIndex } from './getAiPolicyIndex';
import { getOrAuditDomainProfile } from './auditDomainLive';
import { getAttributedMovers } from './getMoveAttribution';
import { cleanDomain, isValidPublicHostname } from './domainAudit';
import { getSiteCountryRankings, resolveCountrySites } from './getCountrySites';
import { getBatchSiteEnrichment, getSiteEnrichment } from './getSiteEnrichment';
import { getSites } from './getSites';
import { getTrendingData, type Timeframe } from './getTrendingData';

export interface McpToolDefinition {
  name: string;
  description: string;
  inputSchema: {
    type: 'object';
    properties: Record<string, unknown>;
    required?: string[];
  };
}

export const MCP_TOOLS: McpToolDefinition[] = [
  {
    name: 'get_top_sites',
    description:
      'Retrieve top ranked global websites from Pulse with monthly visits, request velocity (req/s), and confidence tiers.',
    inputSchema: {
      type: 'object',
      properties: {
        category: {
          type: 'string',
          description: 'Category filter (all, search, social, ai, reference, ecommerce, entertainment, news, finance, dev)',
        },
        search: {
          type: 'string',
          description: 'Optional substring filter by name, ID, or domain',
        },
        limit: {
          type: 'integer',
          minimum: 1,
          maximum: 100,
          description: 'Maximum results to return (default 20, max 100)',
        },
      },
    },
  },
  {
    name: 'get_site_profile',
    description:
      'Get full intelligence profile for a website (rank, monthly visits, CrUX Web Vitals, Wikipedia mindshare, Security grade, AI crawler robots.txt policy, edge CDN stack, and top country rankings).',
    inputSchema: {
      type: 'object',
      properties: {
        siteId: {
          type: 'string',
          description: 'Pulse site ID or domain (e.g. "chatgpt", "github", "stripe.com")',
        },
      },
      required: ['siteId'],
    },
  },
  {
    name: 'benchmark_cohort',
    description:
      'Compare 2 to 8 websites side-by-side across traffic share, CrUX speed, Edge CDN, and AI crawler openness.',
    inputSchema: {
      type: 'object',
      properties: {
        sites: {
          type: 'array',
          items: { type: 'string' },
          minItems: 2,
          maxItems: 8,
          description: 'Array of 2-8 Pulse site IDs (e.g. ["chatgpt", "claude", "gemini", "perplexity"])',
        },
      },
      required: ['sites'],
    },
  },
  {
    name: 'get_ai_crawler_index',
    description:
      'Inspect how Top 200 websites regulate AI bots (GPTBot, ClaudeBot, PerplexityBot, OAI-SearchBot, etc.) in robots.txt, /llms.txt adoption, and edge CDN market share.',
    inputSchema: {
      type: 'object',
      properties: {
        bot: {
          type: 'string',
          description: 'Optional bot ID to filter sites blocking this crawler (e.g. "ClaudeBot", "GPTBot")',
        },
        tier: {
          type: 'string',
          enum: ['all', 'Open', 'Selective', 'Restrictive', 'Unknown'],
          description: 'Policy tier filter',
        },
        llmsOnly: {
          type: 'boolean',
          description: 'When true, return only sites publishing /llms.txt',
        },
        limit: {
          type: 'integer',
          minimum: 1,
          maximum: 50,
          description: 'Max sites in response list (default 20)',
        },
      },
    },
  },
  {
    name: 'get_trending_movers',
    description:
      'Get biggest rising and falling platforms and category momentum over 24h, 7d, or 30d snapshots.',
    inputSchema: {
      type: 'object',
      properties: {
        timeframe: {
          type: 'string',
          enum: ['24h', '7d', '30d'],
          description: 'Rolling snapshot window (default "7d")',
        },
      },
    },
  },
  {
    name: 'get_country_top_sites',
    description:
      'Get the top 20 most visited websites and internet adoption stats for a specific country.',
    inputSchema: {
      type: 'object',
      properties: {
        country: {
          type: 'string',
          description: 'ISO-2 country code or slug (e.g. "US", "JP", "united-kingdom", "brazil")',
        },
      },
      required: ['country'],
    },
  },
  {
    name: 'audit_domain',
    description:
      'Run or retrieve a persistent multi-signal audit for any public domain worldwide (Tranco/OpenPageRank rank, Zipf traffic estimate, live RFC 9309 robots.txt AI bot policy, /llms.txt check, and Edge CDN/HTTP/3 stack).',
    inputSchema: {
      type: 'object',
      properties: {
        domain: {
          type: 'string',
          description: 'Public domain or URL to audit (e.g. "linear.app", "mistral.ai", "bbc.co.uk")',
        },
        refresh: {
          type: 'boolean',
          description: 'When true, bypass the 24h audit cache and re-probe live endpoints.',
        },
      },
      required: ['domain'],
    },
  },
  {
    name: 'get_movement_attributions',
    description:
      'Retrieve automated "Why It Moved" event attributions explaining recent rank swings via Wikipedia mindshare spikes, AI robots.txt policy shifts, and Radar telemetry.',
    inputSchema: {
      type: 'object',
      properties: {
        site: {
          type: 'string',
          description: 'Optional Pulse site ID filter (e.g. "chatgpt", "github")',
        },
        limit: {
          type: 'integer',
          minimum: 1,
          maximum: 50,
          description: 'Max attributed events to return (default 20)',
        },
      },
    },
  },
];

interface JsonRpcRequest {
  jsonrpc: '2.0';
  id?: string | number | null;
  method: string;
  params?: Record<string, unknown>;
}

function jsonRpcResult(id: string | number | null, result: unknown) {
  return {
    status: 200,
    body: {
      jsonrpc: '2.0',
      id,
      result,
    },
  };
}

function jsonRpcError(
  id: string | number | null,
  code: number,
  message: string,
  httpStatus = 200
) {
  return {
    status: httpStatus,
    body: {
      jsonrpc: '2.0',
      id,
      error: {
        code,
        message,
      },
    },
  };
}

async function executeTool(
  name: string,
  args: Record<string, unknown>
): Promise<unknown> {
  switch (name) {
    case 'get_top_sites': {
      const category = typeof args.category === 'string' ? args.category.trim().toLowerCase() : 'all';
      const search = typeof args.search === 'string' ? args.search.trim().toLowerCase() : '';
      const rawLimit = typeof args.limit === 'number' ? args.limit : 20;
      const limit = Math.min(Math.max(Math.round(rawLimit), 1), 100);

      const sites = await getSites();
      const filtered = sites.filter((s) => {
        if (category !== 'all' && s.category !== category) return false;
        if (
          search &&
          !s.name.toLowerCase().includes(search) &&
          !s.id.toLowerCase().includes(search) &&
          !s.url.toLowerCase().includes(search)
        ) {
          return false;
        }
        return true;
      });

      return {
        totalMatching: filtered.length,
        sites: filtered.slice(0, limit).map((s) => ({
          id: s.id,
          name: s.name,
          url: s.url,
          rank: s.rank,
          category: s.category,
          baseline: s.baseline,
          ratePerSec: s.rate,
          confidence: assignConfidenceBand(s.rank).label,
        })),
      };
    }

    case 'get_site_profile': {
      const rawId = typeof args.siteId === 'string' ? args.siteId.trim().toLowerCase() : '';
      if (!rawId) {
        throw new InvalidParamsError('Missing required string argument: siteId');
      }

      const sites = await getSites();
      const site =
        sites.find((s) => s.id === rawId) ??
        sites.find(
          (s) =>
            s.url.replace(/^https?:\/\/(www\.)?/i, '').split('/')[0].toLowerCase() === rawId
        );

      if (!site) {
        return { found: false, message: `Site '${rawId}' is not in the Top ${sites.length} catalog.` };
      }

      const [enrichment, countryRanks] = await Promise.all([
        getSiteEnrichment(site.id),
        getSiteCountryRankings(site.id),
      ]);

      return {
        found: true,
        site: {
          id: site.id,
          name: site.name,
          url: site.url,
          rank: site.rank,
          category: site.category,
          baseline: site.baseline,
          baselineRaw: site.baselineRaw,
          ratePerSec: site.rate,
          confidence: assignConfidenceBand(site.rank),
        },
        enrichment,
        topCountries: countryRanks.slice(0, 15),
      };
    }

    case 'benchmark_cohort': {
      const rawSites = Array.isArray(args.sites)
        ? args.sites.filter((x): x is string => typeof x === 'string')
        : [];
      if (rawSites.length < 2) {
        throw new InvalidParamsError('Provide at least 2 site IDs in the sites array.');
      }

      const [allSites, aiIndex, vitalsMap] = await Promise.all([
        getSites(),
        getAiPolicyIndex(),
        getBatchSiteEnrichment(),
      ]);

      const validIds = new Set(allSites.map((s) => s.id));
      const selectedIds = parseBenchmarkSiteIds(rawSites.join(','), validIds);
      const aiById = new Map(aiIndex.rows.map((r) => [r.id, r]));
      const siteById = new Map(allSites.map((s) => [s.id, s]));

      const items: CohortSiteItem[] = selectedIds
        .map((id) => {
          const site = siteById.get(id);
          if (!site) return null;
          const aiRow = aiById.get(id);
          const vitals = vitalsMap.get(id)?.webVitals;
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
        .filter((x): x is CohortSiteItem => x !== null);

      return {
        shareUrl: `https://www.pulstraffic.com/benchmark?sites=${selectedIds.join(',')}`,
        benchmark: computeCohortBenchmark(items),
      };
    }

    case 'get_ai_crawler_index': {
      const bot = typeof args.bot === 'string' ? args.bot.trim() : '';
      const tier = typeof args.tier === 'string' ? args.tier.trim() : 'all';
      const llmsOnly = args.llmsOnly === true;
      const rawLimit = typeof args.limit === 'number' ? args.limit : 20;
      const limit = Math.min(Math.max(Math.round(rawLimit), 1), 50);

      const indexData = await getAiPolicyIndex();
      const filtered = indexData.rows.filter((row) => {
        if (tier !== 'all' && (row.aiPolicy?.policy_tier ?? 'Unknown').toLowerCase() !== tier.toLowerCase()) {
          return false;
        }
        if (llmsOnly && !row.aiPolicy?.llms_txt_present) {
          return false;
        }
        if (bot) {
          if (!row.aiPolicy || row.aiPolicy.policy_tier === 'Unknown') return false;
          if (normalizeBotStatus(row.aiPolicy.bot_rules[bot]) !== 'blocked') return false;
        }
        return true;
      });

      return {
        updatedAt: indexData.updatedAt,
        summary: indexData.summary,
        recentChanges: indexData.changes.slice(0, 10),
        matchingCount: filtered.length,
        sites: filtered.slice(0, limit).map((r) => ({
          id: r.id,
          name: r.name,
          rank: r.rank,
          category: r.category,
          policyTier: r.aiPolicy?.policy_tier ?? 'Unknown',
          aiOpennessScore: r.aiPolicy?.ai_openness_score ?? 0,
          llmsTxtPresent: Boolean(r.aiPolicy?.llms_txt_present),
          cdnProvider: r.edgeStack?.cdn_provider ?? 'Unknown',
          http3Supported: Boolean(r.edgeStack?.http3_supported),
        })),
      };
    }

    case 'get_trending_movers': {
      const tfRaw = typeof args.timeframe === 'string' ? args.timeframe.trim().toLowerCase() : '7d';
      const timeframe: Timeframe =
        tfRaw === '24h' || tfRaw === '7d' || tfRaw === '30d' ? tfRaw : '7d';
      const data = await getTrendingData();
      return data[timeframe];
    }

    case 'get_country_top_sites': {
      const rawCountry = typeof args.country === 'string' ? args.country.trim().toLowerCase() : '';
      if (!rawCountry) {
        throw new InvalidParamsError('Missing required string argument: country');
      }

      const country =
        ALL_COUNTRIES.find((c) => c.cfCode.toLowerCase() === rawCountry) ??
        ALL_COUNTRIES.find((c) => c.slug.toLowerCase() === rawCountry);

      if (!country) {
        return { found: false, message: `Country '${rawCountry}' not found.` };
      }

      const allSites = await getSites();
      const siteMap = new Map(allSites.map((s) => [s.id, s]));
      let ids: string[];
      let source: string;

      if (country.pinnedSiteIds && country.pinnedSiteIds.length > 0) {
        ids = country.pinnedSiteIds.slice(0, 20);
        source = 'pinned';
      } else {
        const res = await resolveCountrySites(country.cfCode, allSites);
        ids = res.siteIds.slice(0, 20);
        source = res.source;
      }

      return {
        found: true,
        country: {
          name: country.name,
          slug: country.slug,
          cfCode: country.cfCode,
          internetUsers: country.internetUsers,
          internetPenetration: country.internetPenetration,
        },
        source,
        topSites: ids
          .map((id, i) => {
            const s = siteMap.get(id);
            return s
              ? {
                  localRank: i + 1,
                  id: s.id,
                  name: s.name,
                  globalRank: s.rank,
                  category: s.category,
                  baseline: s.baseline,
                }
              : null;
          })
          .filter(Boolean),
      };
    }

    case 'audit_domain': {
      const rawDomain = typeof args.domain === 'string' ? args.domain.trim() : '';
      if (!rawDomain) {
        throw new InvalidParamsError('Missing required string argument: domain');
      }
      if (!isValidPublicHostname(rawDomain)) {
        throw new InvalidParamsError(`Invalid or non-public domain hostname: '${rawDomain}'`);
      }

      const cleaned = cleanDomain(rawDomain);
      const profile = await getOrAuditDomainProfile(cleaned, {
        forceRefresh: args.refresh === true,
      });

      if (!profile) {
        throw new InvalidParamsError(`Unable to audit domain: '${cleaned}'`);
      }

      return {
        profileUrl: `https://www.pulstraffic.com/domain/${profile.domain}`,
        profile,
      };
    }

    case 'get_movement_attributions': {
      const siteFilter = typeof args.site === 'string' ? args.site.trim().toLowerCase() : '';
      const rawLimit = typeof args.limit === 'number' ? args.limit : 20;
      const limit = Math.min(Math.max(Math.round(rawLimit), 1), 50);
      const { events } = await getAttributedMovers(60);
      const filtered = siteFilter ? events.filter((e) => e.siteId === siteFilter) : events;
      return {
        totalMatching: filtered.length,
        events: filtered.slice(0, limit),
      };
    }

    default:
      throw new MethodNotFoundError(`Unknown MCP tool: ${name}`);
  }
}

class InvalidParamsError extends Error {}
class MethodNotFoundError extends Error {}

export async function handleMcpJsonRpc(
  payload: unknown
): Promise<{ status: number; body: Record<string, unknown> | null }> {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    return jsonRpcError(null, -32600, 'Invalid JSON-RPC request object', 400);
  }

  const req = payload as Partial<JsonRpcRequest>;
  const id = req.id !== undefined ? req.id : null;

  if (req.jsonrpc !== '2.0' || typeof req.method !== 'string') {
    return jsonRpcError(id, -32600, 'Invalid JSON-RPC 2.0 envelope', 400);
  }

  if (req.method === 'notifications/initialized' || req.method.startsWith('notifications/')) {
    return { status: 202, body: null };
  }

  const params = req.params && typeof req.params === 'object' ? req.params : {};

  if (req.method === 'initialize') {
    const requestedVersion =
      typeof params.protocolVersion === 'string' ? params.protocolVersion : '2025-03-26';
    const protocolVersion =
      requestedVersion === '2024-11-05' || requestedVersion === '2025-03-26'
        ? requestedVersion
        : '2025-03-26';

    return jsonRpcResult(id, {
      protocolVersion,
      capabilities: {
        tools: {
          listChanged: false,
        },
      },
      serverInfo: {
        name: 'pulse-traffic-index',
        version: '1.0.0',
      },
    });
  }

  if (req.method === 'ping') {
    return jsonRpcResult(id, {});
  }

  if (req.method === 'tools/list') {
    return jsonRpcResult(id, {
      tools: MCP_TOOLS,
    });
  }

  if (req.method === 'tools/call') {
    const toolName = typeof params.name === 'string' ? params.name : '';
    if (!toolName) {
      return jsonRpcError(id, -32602, 'tools/call requires params.name');
    }
    const toolArgs =
      params.arguments && typeof params.arguments === 'object' && !Array.isArray(params.arguments)
        ? (params.arguments as Record<string, unknown>)
        : {};

    try {
      const data = await executeTool(toolName, toolArgs);
      return jsonRpcResult(id, {
        content: [
          {
            type: 'text',
            text: JSON.stringify(data, null, 2),
          },
        ],
        structuredContent: data,
      });
    } catch (err) {
      if (err instanceof InvalidParamsError) {
        return jsonRpcError(id, -32602, err.message);
      }
      if (err instanceof MethodNotFoundError) {
        return jsonRpcError(id, -32601, err.message);
      }
      return jsonRpcError(id, -32603, err instanceof Error ? err.message : 'Internal tool error');
    }
  }

  return jsonRpcError(id, -32601, `Method not found: ${req.method}`);
}

