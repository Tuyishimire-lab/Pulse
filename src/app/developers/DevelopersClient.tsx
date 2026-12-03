'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import NavHeader from '../components/NavHeader';
import { MCP_TOOLS } from '../../lib/mcpServer';

interface ApiEndpointItem {
  id: string;
  method: 'GET';
  path: string;
  sampleQuery: string;
  summary: string;
}

const ENDPOINTS: ApiEndpointItem[] = [
  {
    id: 'sites',
    method: 'GET',
    path: '/api/v1/sites',
    sampleQuery: '/api/v1/sites?category=ai&limit=5',
    summary: 'List ranked global sites with optional category, search query, and pagination.',
  },
  {
    id: 'site-detail',
    method: 'GET',
    path: '/api/v1/sites/[id]',
    sampleQuery: '/api/v1/sites/chatgpt',
    summary: 'Complete site telemetry: rank, CrUX Web Vitals, Wiki mindshare, Security, AI Policy, Edge CDN & top countries.',
  },
  {
    id: 'benchmark',
    method: 'GET',
    path: '/api/v1/benchmark',
    sampleQuery: '/api/v1/benchmark?sites=chatgpt,claude,gemini,perplexity',
    summary: 'Side-by-side cohort intelligence comparison across 2–8 selected platforms.',
  },
  {
    id: 'ai-index',
    method: 'GET',
    path: '/api/v1/ai-index',
    sampleQuery: '/api/v1/ai-index?llms_only=true&limit=10',
    summary: 'Live robots.txt AI bot rules, /llms.txt adoption, changelog diffs, and edge CDN share.',
  },
  {
    id: 'trending',
    method: 'GET',
    path: '/api/v1/trending',
    sampleQuery: '/api/v1/trending?timeframe=7d',
    summary: 'Biggest rank risers, fallers, volatility, and category momentum over 24h, 7d, or 30d.',
  },
  {
    id: 'country',
    method: 'GET',
    path: '/api/v1/countries/[code]',
    sampleQuery: '/api/v1/countries/US',
    summary: 'Top 20 ranked platforms for any of 115 monitored nations by ISO-2 code or slug.',
  },
  {
    id: 'domains-directory',
    method: 'GET',
    path: '/api/v1/domains',
    sampleQuery: '/api/v1/domains?page=1&limit=25',
    summary: 'Search and paginate the Tier-2 Global Top 2,500 Tranco domain index.',
  },
  {
    id: 'domain-audit',
    method: 'GET',
    path: '/api/v1/domains/[hostname]',
    sampleQuery: '/api/v1/domains/mistral.ai',
    summary: 'Persistent live traffic, AI crawler policy, /llms.txt & edge stack audit for any public domain.',
  },
  {
    id: 'events',
    method: 'GET',
    path: '/api/v1/events',
    sampleQuery: '/api/v1/events?limit=10',
    summary: 'Automated "Why It Moved" movement attribution events combining rank velocity, Wikipedia spikes, and AI policy shifts.',
  },
  {
    id: 'openapi',
    method: 'GET',
    path: '/api/v1/openapi.json',
    sampleQuery: '/api/v1/openapi.json',
    summary: 'Machine-readable OpenAPI 3.1.0 schema covering all REST & MCP endpoints.',
  },
];

const MCP_SNIPPETS: Record<'claude-desktop' | 'cursor' | 'claude-code' | 'curl', string> = {
  'claude-desktop': `{
  "mcpServers": {
    "pulse-traffic": {
      "url": "https://www.pulstraffic.com/api/mcp"
    }
  }
}`,
  cursor: `{
  "mcpServers": {
    "pulse-traffic": {
      "type": "http",
      "url": "https://www.pulstraffic.com/api/mcp"
    }
  }
}`,
  'claude-code': `claude mcp add --transport http pulse-traffic https://www.pulstraffic.com/api/mcp`,
  curl: `curl -X POST https://www.pulstraffic.com/api/mcp \\
  -H "Content-Type: application/json" \\
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"benchmark_cohort","arguments":{"sites":["chatgpt","claude","perplexity"]}}}'`,
};

export default function DevelopersClient() {
  const [mcpTab, setMcpTab] = useState<'claude-desktop' | 'cursor' | 'claude-code' | 'curl'>('claude-desktop');
  const [selectedEndpoint, setSelectedEndpoint] = useState<ApiEndpointItem>(ENDPOINTS[2]);
  const [customPath, setCustomPath] = useState<string>(ENDPOINTS[2].sampleQuery);
  const [responseBody, setResponseBody] = useState<string>('');
  const [responseMeta, setResponseMeta] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const handleSelectEndpoint = (ep: ApiEndpointItem) => {
    setSelectedEndpoint(ep);
    setCustomPath(ep.sampleQuery);
    setResponseBody('');
    setResponseMeta(null);
  };

  const handleRunPlayground = async () => {
    setIsLoading(true);
    setResponseBody('');
    setResponseMeta(null);
    const start = performance.now();
    try {
      const res = await fetch(customPath);
      const elapsed = Math.round(performance.now() - start);
      const text = await res.text();
      setResponseMeta(`HTTP ${res.status} · ${elapsed} ms`);
      try {
        setResponseBody(JSON.stringify(JSON.parse(text), null, 2));
      } catch {
        setResponseBody(text);
      }
    } catch (err) {
      setResponseMeta('Network error');
      setResponseBody(err instanceof Error ? err.message : 'Request failed');
    } finally {
      setIsLoading(false);
    }
  };

  const handleCopy = async (key: string, text: string) => {
    if (typeof navigator === 'undefined' || !navigator.clipboard) return;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 1800);
    } catch {
      // Ignore clipboard failure
    }
  };

  return (
    <div className="min-h-screen bg-[#02020a] text-white font-sans pb-16 overflow-x-hidden">
      <div className="mesh-gradient fixed inset-0 pointer-events-none z-0 opacity-60" />

      <NavHeader />

      <main className="relative z-10 max-w-5xl mx-auto px-4 sm:px-6 pt-8 space-y-6">
        <nav className="flex items-center gap-2 text-xs text-[#6d8196]" aria-label="Breadcrumb">
          <Link href="/" className="hover:text-white transition-colors">
            Pulse
          </Link>
          <span>/</span>
          <span className="text-[#82c8e5]">API v1 &amp; Remote MCP Server</span>
        </nav>

        {/* Hero Banner */}
        <header className="p-6 sm:p-8 rounded-3xl border border-white/10 bg-gradient-to-br from-white/[0.04] via-[#070b16] to-[#04040c] shadow-2xl">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div>
              <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full text-xs font-bold bg-emerald-500/10 border border-emerald-500/25 text-emerald-300 mb-3">
                <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
                <span>Open Access · CORS Enabled · No API Key Required</span>
              </div>
              <h1 className="text-2xl sm:text-4xl font-extrabold tracking-tight m-0 bg-gradient-to-r from-white via-white to-[#82c8e5] bg-clip-text text-transparent">
                Pulse Developer &amp; Agent API
              </h1>
              <p className="text-xs sm:text-sm text-[#94a3b8] mt-2 max-w-2xl leading-relaxed m-0">
                Query global traffic rankings, multi-site benchmarks, country leaderboards, AI crawler <code className="text-[#82c8e5]">robots.txt</code> telemetry, and Edge CDN stack data via versioned REST (<code className="text-[#82c8e5]">/api/v1/*</code>) or connect AI agents directly to our remote MCP server (<code className="text-[#82c8e5]">/api/mcp</code>).
              </p>
            </div>

            <div className="flex items-center gap-2 flex-shrink-0">
              <a
                href="/api/v1/openapi.json"
                target="_blank"
                rel="noopener noreferrer"
                className="px-3 py-1.5 rounded-xl text-xs font-mono font-semibold bg-white/[0.03] border border-white/10 hover:bg-white/[0.07] text-[#82c8e5] transition"
              >
                OpenAPI 3.1 JSON ↗
              </a>
              <a
                href="/api/mcp"
                target="_blank"
                rel="noopener noreferrer"
                className="px-3 py-1.5 rounded-xl text-xs font-mono font-semibold bg-white/[0.03] border border-white/10 hover:bg-white/[0.07] text-white transition"
              >
                MCP Manifest ↗
              </a>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mt-6 pt-6 border-t border-white/[0.06]">
            <div className="p-3.5 rounded-2xl bg-white/[0.02] border border-white/[0.06]">
              <span className="text-[10px] font-bold uppercase tracking-wider text-[#6d8196] block">MCP Transport</span>
              <div className="text-lg sm:text-xl font-black text-[#82c8e5] mt-1">Streamable HTTP</div>
              <span className="text-[11px] text-[#94a3b8] mt-0.5 block">JSON-RPC 2.0</span>
            </div>
            <div className="p-3.5 rounded-2xl bg-white/[0.02] border border-white/[0.06]">
              <span className="text-[10px] font-bold uppercase tracking-wider text-[#6d8196] block">MCP Tools</span>
              <div className="text-lg sm:text-xl font-black text-white mt-1">{MCP_TOOLS.length} Live Tools</div>
              <span className="text-[11px] text-[#94a3b8] mt-0.5 block">Structured outputs</span>
            </div>
            <div className="p-3.5 rounded-2xl bg-white/[0.02] border border-white/[0.06]">
              <span className="text-[10px] font-bold uppercase tracking-wider text-[#6d8196] block">REST API</span>
              <div className="text-lg sm:text-xl font-black text-emerald-400 mt-1">7 Endpoints</div>
              <span className="text-[11px] text-[#94a3b8] mt-0.5 block">OpenAPI 3.1.0 spec</span>
            </div>
            <div className="p-3.5 rounded-2xl bg-white/[0.02] border border-white/[0.06]">
              <span className="text-[10px] font-bold uppercase tracking-wider text-[#6d8196] block">Edge Caching</span>
              <div className="text-lg sm:text-xl font-black text-white mt-1">1h CDN SWR</div>
              <span className="text-[11px] text-[#94a3b8] mt-0.5 block">Zero auth friction</span>
            </div>
          </div>
        </header>

        {/* Remote MCP Server Connect & Tool Catalog */}
        <section className="p-5 sm:p-6 rounded-2xl bg-white/[0.02] border border-white/[0.08] space-y-5">
          <div className="flex items-start justify-between gap-4 flex-wrap">
            <div>
              <h2 className="text-base sm:text-lg font-extrabold text-white m-0">
                Remote MCP Server (<code className="text-[#82c8e5]">https://www.pulstraffic.com/api/mcp</code>)
              </h2>
              <p className="text-xs text-[#6d8196] mt-0.5 m-0">
                Plug Pulse directly into Claude Desktop, Cursor, or Claude Code to give your AI assistant live traffic &amp; AI crawler intelligence.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 flex-wrap">
            {(
              [
                ['claude-desktop', 'Claude Desktop'],
                ['cursor', 'Cursor'],
                ['claude-code', 'Claude Code CLI'],
                ['curl', 'cURL JSON-RPC'],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setMcpTab(id)}
                className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition cursor-pointer ${
                  mcpTab === id
                    ? 'bg-[#82c8e5]/20 text-[#82c8e5] border border-[#82c8e5]/40'
                    : 'bg-white/[0.03] text-[#6d8196] border border-white/10 hover:text-white'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="relative rounded-xl bg-[#070b16] border border-white/10 p-4 font-mono text-xs text-[#cbd5e1] overflow-x-auto">
            <button
              type="button"
              onClick={() => handleCopy('mcp', MCP_SNIPPETS[mcpTab])}
              className="absolute right-3 top-3 px-2.5 py-1 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] text-[10px] font-sans font-semibold text-[#82c8e5] cursor-pointer"
            >
              {copiedKey === 'mcp' ? 'Copied ✓' : 'Copy'}
            </button>
            <pre className="m-0 whitespace-pre-wrap break-all pr-14">{MCP_SNIPPETS[mcpTab]}</pre>
          </div>

          <div>
            <div className="text-[10px] font-mono uppercase tracking-wider text-[#6d8196] mb-2.5">
              Exposed MCP Tools ({MCP_TOOLS.length})
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {MCP_TOOLS.map((tool) => (
                <div
                  key={tool.name}
                  className="p-3.5 rounded-xl bg-white/[0.02] border border-white/[0.06]"
                >
                  <div className="text-xs font-mono font-bold text-[#82c8e5]">{tool.name}</div>
                  <p className="text-[11px] text-[#94a3b8] mt-1 leading-relaxed m-0">
                    {tool.description}
                  </p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Live Open API v1 Explorer */}
        <section className="p-5 sm:p-6 rounded-2xl bg-white/[0.02] border border-white/[0.08] space-y-4">
          <div>
            <h2 className="text-base sm:text-lg font-extrabold text-white m-0">
              Interactive Open API v1 Explorer
            </h2>
            <p className="text-xs text-[#6d8196] mt-0.5 m-0">
              Select an endpoint, tweak query parameters, and execute a live browser request.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-12 gap-4">
            <div className="md:col-span-5 space-y-2">
              {ENDPOINTS.map((ep) => {
                const active = selectedEndpoint.id === ep.id;
                return (
                  <button
                    key={ep.id}
                    type="button"
                    onClick={() => handleSelectEndpoint(ep)}
                    className={`w-full text-left p-3 rounded-xl border transition cursor-pointer ${
                      active
                        ? 'bg-[#82c8e5]/10 border-[#82c8e5]/40'
                        : 'bg-white/[0.02] border-white/[0.06] hover:border-white/20'
                    }`}
                  >
                    <div className="flex items-center gap-2">
                      <span className="text-[10px] font-mono font-bold px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-300">
                        {ep.method}
                      </span>
                      <span className="text-xs font-mono font-semibold text-white truncate">
                        {ep.path}
                      </span>
                    </div>
                    <p className="text-[11px] text-[#94a3b8] mt-1 m-0">{ep.summary}</p>
                  </button>
                );
              })}
            </div>

            <div className="md:col-span-7 flex flex-col gap-3">
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={customPath}
                  onChange={(e) => setCustomPath(e.target.value)}
                  aria-label="API request path"
                  className="flex-1 px-3.5 py-2 rounded-xl bg-white/[0.04] border border-white/10 text-xs font-mono text-white focus:outline-none focus:border-[#82c8e5]/50"
                />
                <button
                  type="button"
                  onClick={handleRunPlayground}
                  disabled={isLoading}
                  className="px-4 py-2 rounded-xl bg-[#82c8e5] hover:bg-[#9ed6ed] text-[#02020a] text-xs font-extrabold transition cursor-pointer disabled:opacity-50 flex-shrink-0"
                >
                  {isLoading ? 'Running...' : 'Send Request'}
                </button>
              </div>

              <div className="rounded-xl bg-[#070b16] border border-white/10 p-3 flex items-center justify-between gap-2 text-[11px] font-mono text-[#94a3b8]">
                <span className="truncate">{`curl -s "https://www.pulstraffic.com${customPath}" | jq`}</span>
                <button
                  type="button"
                  onClick={() => handleCopy('curl-ep', `curl -s "https://www.pulstraffic.com${customPath}"`)}
                  className="text-[#82c8e5] hover:underline font-sans font-semibold flex-shrink-0 cursor-pointer"
                >
                  {copiedKey === 'curl-ep' ? 'Copied ✓' : 'Copy cURL'}
                </button>
              </div>

              <div className="flex-1 min-h-[280px] rounded-xl bg-[#070b16] border border-white/10 p-4 flex flex-col">
                <div className="flex items-center justify-between text-[11px] font-mono text-[#6d8196] mb-2 pb-2 border-b border-white/[0.06]">
                  <span>Response JSON</span>
                  {responseMeta && <span className="text-emerald-300">{responseMeta}</span>}
                </div>
                <pre className="m-0 text-xs font-mono text-[#cbd5e1] overflow-auto max-h-80 whitespace-pre-wrap">
                  {responseBody || '// Click "Send Request" to inspect live JSON response'}
                </pre>
              </div>
            </div>
          </div>
        </section>
      </main>
    </div>
  );
}

