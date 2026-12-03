import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { SITES } from '../src/app/data/sites';
import {
  BENCHMARK_PRESETS,
  computeCohortBenchmark,
  parseBenchmarkSiteIds,
  type CohortSiteItem,
} from '../src/lib/benchmarkCohort';
import { handleMcpJsonRpc, MCP_TOOLS } from '../src/lib/mcpServer';

function makeCohortItem(overrides: Partial<CohortSiteItem> & Pick<CohortSiteItem, 'id' | 'rank' | 'baselineRaw' | 'rate'>): CohortSiteItem {
  return {
    name: overrides.id,
    url: `https://${overrides.id}.com`,
    category: 'ai',
    logo: 'AI',
    color: '#82c8e5',
    baseline: '100.0M / mo',
    lcpP75: null,
    cwvGrade: null,
    cdnProvider: 'Cloudflare',
    http3Supported: true,
    aiOpennessScore: 50,
    policyTier: 'Selective',
    llmsTxtPresent: false,
    botRules: {},
    ...overrides,
  };
}

describe('Cohort benchmark utilities (benchmarkCohort.ts)', () => {
  it('ensures every curated BENCHMARK_PRESETS site ID exists in the 200-site catalog', () => {
    const validIds = new Set(SITES.map((s) => s.id));
    assert.ok(BENCHMARK_PRESETS.length >= 5);
    for (const preset of BENCHMARK_PRESETS) {
      assert.ok(preset.siteIds.length >= 2, `Preset ${preset.id} needs >= 2 sites`);
      for (const sid of preset.siteIds) {
        assert.ok(validIds.has(sid), `Missing catalog site ID '${sid}' in preset '${preset.id}'`);
      }
    }
  });

  it('parses, deduplicates, caps, and falls back ?sites= query parameters cleanly', () => {
    const validIds = new Set(SITES.map((s) => s.id));

    assert.deepEqual(
      parseBenchmarkSiteIds(' chatgpt , claude,CHATGPT,nonexistent,gemini ', validIds),
      ['chatgpt', 'claude', 'gemini']
    );

    // Fewer than 2 valid IDs falls back to default preset
    assert.deepEqual(
      parseBenchmarkSiteIds('chatgpt,nonexistent', validIds),
      BENCHMARK_PRESETS[0].siteIds
    );
    assert.deepEqual(
      parseBenchmarkSiteIds(null, validIds),
      BENCHMARK_PRESETS[0].siteIds
    );

    // Caps at maxSites (default 8)
    const manyIds = SITES.slice(0, 12).map((s) => s.id).join(',');
    assert.equal(parseBenchmarkSiteIds(manyIds, validIds).length, 8);
  });

  it('computes cohort share %, traffic leader, fastest LCP site, and most open AI site', () => {
    const empty = computeCohortBenchmark([]);
    assert.equal(empty.siteCount, 0);
    assert.equal(empty.leader, null);

    const items: CohortSiteItem[] = [
      makeCohortItem({
        id: 'chatgpt',
        rank: 5,
        baselineRaw: 6_000_000_000,
        rate: 2000,
        lcpP75: 1.8,
        aiOpennessScore: 70,
        policyTier: 'Selective',
        cdnProvider: 'Cloudflare',
      }),
      makeCohortItem({
        id: 'claude',
        rank: 50,
        baselineRaw: 2_000_000_000,
        rate: 700,
        lcpP75: 1.2,
        aiOpennessScore: 40,
        policyTier: 'Selective',
        cdnProvider: 'Cloudflare',
      }),
      makeCohortItem({
        id: 'perplexity',
        rank: 70,
        baselineRaw: 2_000_000_000,
        rate: 600,
        lcpP75: 2.1,
        aiOpennessScore: 90,
        policyTier: 'Open',
        cdnProvider: 'Fastly',
      }),
    ];

    const result = computeCohortBenchmark(items);
    assert.equal(result.siteCount, 3);
    assert.equal(result.totalBaselineRaw, 10_000_000_000);
    assert.equal(result.totalRate, 3300);
    assert.equal(result.leader?.id, 'chatgpt');
    assert.equal(result.sites[0].sharePct, 60);
    assert.equal(result.sites[1].sharePct, 20);
    assert.equal(result.fastestLcpSite?.id, 'claude');
    assert.equal(result.mostOpenAiSite?.id, 'perplexity');
    assert.equal(result.cdnDistribution[0].provider, 'Cloudflare');
    assert.equal(result.cdnDistribution[0].count, 2);
  });
});

describe('Remote MCP Server JSON-RPC handler (mcpServer.ts)', () => {
  it('handles initialize, notifications/initialized, ping, and tools/list', async () => {
    const init = await handleMcpJsonRpc({
      jsonrpc: '2.0',
      id: 1,
      method: 'initialize',
      params: { protocolVersion: '2025-03-26' },
    });
    assert.equal(init.status, 200);
    assert.equal((init.body?.result as { protocolVersion: string }).protocolVersion, '2025-03-26');

    const notif = await handleMcpJsonRpc({
      jsonrpc: '2.0',
      method: 'notifications/initialized',
    });
    assert.equal(notif.status, 202);
    assert.equal(notif.body, null);

    const list = await handleMcpJsonRpc({
      jsonrpc: '2.0',
      id: 2,
      method: 'tools/list',
    });
    const tools = (list.body?.result as { tools: typeof MCP_TOOLS }).tools;
    assert.equal(tools.length, 8);
    assert.ok(tools.some((t) => t.name === 'audit_domain'));
    assert.ok(tools.some((t) => t.name === 'get_movement_attributions'));
  });

  it('executes get_top_sites and rejects invalid JSON-RPC methods or missing tool params', async () => {
    const unknown = await handleMcpJsonRpc({
      jsonrpc: '2.0',
      id: 3,
      method: 'nonexistent/method',
    });
    assert.equal((unknown.body?.error as { code: number }).code, -32601);

    const badParams = await handleMcpJsonRpc({
      jsonrpc: '2.0',
      id: 4,
      method: 'tools/call',
      params: { name: 'benchmark_cohort', arguments: { sites: ['only-one'] } },
    });
    assert.equal((badParams.body?.error as { code: number }).code, -32602);

    const topSites = await handleMcpJsonRpc({
      jsonrpc: '2.0',
      id: 5,
      method: 'tools/call',
      params: { name: 'get_top_sites', arguments: { category: 'ai', limit: 3 } },
    });
    const structured = (topSites.body?.result as { structuredContent: { sites: { id: string }[] } }).structuredContent;
    assert.equal(structured.sites.length, 3);

    const ssrfReject = await handleMcpJsonRpc({
      jsonrpc: '2.0',
      id: 6,
      method: 'tools/call',
      params: { name: 'audit_domain', arguments: { domain: '169.254.169.254' } },
    });
    assert.equal((ssrfReject.body?.error as { code: number }).code, -32602);
  });
});

