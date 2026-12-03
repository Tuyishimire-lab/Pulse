import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  AI_BOT_CATALOG,
  computeAiIndexSummary,
  type AiIndexSiteRow,
  type BotStatus,
  type PolicyTier,
} from '../src/lib/aiPolicyMetrics';

function makeRow(opts: {
  id: string;
  rank: number;
  category: string;
  tier: PolicyTier;
  score: number;
  llms?: boolean;
  blockedBots?: string[];
  cdn?: string;
  http3?: boolean;
  hsts?: boolean;
  ipv6?: boolean;
}): AiIndexSiteRow {
  const botRules: Record<string, BotStatus> = {};
  const blocked = new Set(opts.blockedBots ?? []);
  for (const bot of AI_BOT_CATALOG) {
    botRules[bot.id] = blocked.has(bot.id) ? 'blocked' : 'allowed';
  }

  return {
    id: opts.id,
    name: opts.id,
    url: `https://${opts.id}.com`,
    rank: opts.rank,
    category: opts.category,
    logo: 'TS',
    color: '#82c8e5',
    baseline: '100.0M / mo',
    rate: 100,
    aiPolicy: {
      site_id: opts.id,
      robots_status: opts.tier === 'Unknown' ? 403 : 200,
      robots_url: `https://${opts.id}.com/robots.txt`,
      llms_txt_present: Boolean(opts.llms),
      llms_txt_url: `https://${opts.id}.com/llms.txt`,
      llms_full_present: false,
      ai_openness_score: opts.score,
      policy_tier: opts.tier,
      bot_rules: opts.tier === 'Unknown' ? {} : botRules,
      rules_hash: 'hash',
      fetched_at: '2026-12-03T00:00:00Z',
    },
    edgeStack: {
      site_id: opts.id,
      cdn_provider: opts.cdn ?? 'Cloudflare',
      server_header: 'cloudflare',
      http3_supported: Boolean(opts.http3),
      hsts_enabled: Boolean(opts.hsts),
      ipv6_supported: Boolean(opts.ipv6),
      ttfb_probe_ms: 45,
      fetched_at: '2026-12-03T00:00:00Z',
    },
  };
}

describe('AI Crawler Policy & Edge Stack aggregation (aiPolicyMetrics.ts)', () => {
  it('handles empty inputs safely with zeroed metrics', () => {
    const empty = computeAiIndexSummary([]);
    assert.equal(empty.totalCatalogCount, 0);
    assert.equal(empty.auditedCount, 0);
    assert.equal(empty.knownPolicyCount, 0);
    assert.equal(empty.trainingBlockRatePct, 0);
    assert.equal(empty.searchAllowRatePct, 0);
    assert.equal(empty.llmsTxtAdoptionPct, 0);
    assert.equal(empty.botStats.length, AI_BOT_CATALOG.length);
  });

  it('excludes Unknown WAF probes from block-rate denominators while counting llms.txt & CDN share', () => {
    const allBotIds = AI_BOT_CATALOG.map((b) => b.id);
    const trainingIds = AI_BOT_CATALOG.filter((b) => b.category === 'training').map((b) => b.id);

    const rows: AiIndexSiteRow[] = [
      // Site 1: blocks all bots, no llms.txt, Cloudflare + HTTP/3 + HSTS + IPv6
      makeRow({
        id: 'nytimes',
        rank: 1,
        category: 'news',
        tier: 'Restrictive',
        score: 0,
        blockedBots: allBotIds,
        cdn: 'Fastly',
        http3: true,
        hsts: true,
        ipv6: true,
      }),
      // Site 2: blocks only training bots, allows search bots, Cloudflare
      makeRow({
        id: 'reddit',
        rank: 2,
        category: 'social',
        tier: 'Selective',
        score: 20,
        blockedBots: trainingIds,
        cdn: 'Cloudflare',
        http3: true,
        hsts: true,
        ipv6: false,
      }),
      // Site 3: open + llms.txt present, Vercel + HSTS
      makeRow({
        id: 'stripe',
        rank: 3,
        category: 'dev',
        tier: 'Open',
        score: 100,
        llms: true,
        blockedBots: [],
        cdn: 'Vercel',
        http3: false,
        hsts: true,
        ipv6: false,
      }),
      // Site 4: Open, Cloudflare
      makeRow({
        id: 'github',
        rank: 4,
        category: 'dev',
        tier: 'Open',
        score: 90,
        llms: false,
        blockedBots: [],
        cdn: 'Cloudflare',
        http3: true,
        hsts: true,
        ipv6: true,
      }),
      // Site 5: Unknown WAF 403 -> must be excluded from knownPolicyCount & bot block denominator
      makeRow({
        id: 'wafsite',
        rank: 5,
        category: 'ecommerce',
        tier: 'Unknown',
        score: 0,
        cdn: 'Unknown',
      }),
    ];

    const summary = computeAiIndexSummary(rows);
    assert.equal(summary.totalCatalogCount, 5);
    assert.equal(summary.auditedCount, 5);
    assert.equal(summary.knownPolicyCount, 4);
    assert.equal(summary.tierCounts.Open, 2);
    assert.equal(summary.tierCounts.Selective, 1);
    assert.equal(summary.tierCounts.Restrictive, 1);
    assert.equal(summary.tierCounts.Unknown, 1);

    // 2 out of 4 known sites block training bots -> 50.0%
    assert.equal(summary.trainingBlockRatePct, 50);
    // Out of 4 known sites: nytimes blocks both search bots, other 3 allow -> 75.0%
    assert.equal(summary.searchAllowRatePct, 75);
    // 1 / 5 audited = 20.0%
    assert.equal(summary.llmsTxtCount, 1);
    assert.equal(summary.llmsTxtAdoptionPct, 20);
    // avgOpennessScore = round((0 + 20 + 100 + 90) / 4) = 53
    assert.equal(summary.avgOpennessScore, 53);

    // CDN resolved: 4 sites (2 Cloudflare = 50%, 1 Fastly = 25%, 1 Vercel = 25%)
    assert.equal(summary.cdnResolvedCount, 4);
    assert.equal(summary.cdnShare[0].provider, 'Cloudflare');
    assert.equal(summary.cdnShare[0].count, 2);
    assert.equal(summary.cdnShare[0].sharePct, 50);
    assert.equal(summary.http3AdoptionPct, 75);
    assert.equal(summary.hstsAdoptionPct, 100);
    assert.equal(summary.ipv6AdoptionPct, 50);
  });
});

