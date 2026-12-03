'use client';

import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import NavHeader from '../components/NavHeader';
import FaviconImage from '../components/ui/FaviconImage';
import {
  BENCHMARK_PRESETS,
  computeCohortBenchmark,
  type CohortSiteItem,
} from '../../lib/benchmarkCohort';
import { AI_BOT_CATALOG, normalizeBotStatus, type PolicyTier } from '../../lib/aiPolicyMetrics';
import { sanitizeCsvCell } from '../../utils/exportCsv';

interface Props {
  catalog: CohortSiteItem[];
  initialSelectedIds: string[];
}

const MAX_COHORT = 8;

const TIER_CLS: Record<PolicyTier, string> = {
  Open: 'bg-emerald-500/10 text-emerald-300 border-emerald-500/30',
  Selective: 'bg-amber-500/10 text-amber-300 border-amber-500/30',
  Restrictive: 'bg-rose-500/10 text-rose-300 border-rose-500/30',
  Unknown: 'bg-slate-500/10 text-slate-300 border-slate-400/25',
};

const BOT_CELL: Record<'allowed' | 'partial' | 'blocked', { label: string; cls: string }> = {
  allowed: { label: 'Allow', cls: 'bg-emerald-500/10 text-emerald-300 border-emerald-500/25' },
  partial: { label: 'Part', cls: 'bg-amber-500/10 text-amber-300 border-amber-500/25' },
  blocked: { label: 'Block', cls: 'bg-rose-500/10 text-rose-300 border-rose-500/25' },
};

function formatCompactVisits(raw: number): string {
  if (raw >= 1_000_000_000) return `${(raw / 1_000_000_000).toFixed(1)}B / mo`;
  if (raw >= 1_000_000) return `${(raw / 1_000_000).toFixed(1)}M / mo`;
  return `${(raw / 1_000).toFixed(1)}K / mo`;
}

export default function BenchmarkClient({ catalog, initialSelectedIds }: Props) {
  const [selectedIds, setSelectedIds] = useState<string[]>(initialSelectedIds);
  const [query, setQuery] = useState('');
  const [copied, setCopied] = useState(false);

  const catalogById = useMemo(() => new Map(catalog.map((s) => [s.id, s])), [catalog]);

  const syncUrl = (nextIds: string[]) => {
    setSelectedIds(nextIds);
    if (typeof window !== 'undefined') {
      const url = new URL(window.location.href);
      url.searchParams.set('sites', nextIds.join(','));
      window.history.replaceState({}, '', url.toString());
    }
  };

  const selectedItems = useMemo(
    () =>
      selectedIds
        .map((id) => catalogById.get(id))
        .filter((s): s is CohortSiteItem => Boolean(s)),
    [selectedIds, catalogById]
  );

  const benchmark = useMemo(() => computeCohortBenchmark(selectedItems), [selectedItems]);

  const suggestions = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return [];
    const selectedSet = new Set(selectedIds);
    return catalog
      .filter(
        (s) =>
          !selectedSet.has(s.id) &&
          (s.name.toLowerCase().includes(q) ||
            s.id.toLowerCase().includes(q) ||
            s.url.toLowerCase().includes(q))
      )
      .slice(0, 6);
  }, [query, catalog, selectedIds]);

  const handleAddSite = (id: string) => {
    if (selectedIds.includes(id) || selectedIds.length >= MAX_COHORT) return;
    syncUrl([...selectedIds, id]);
    setQuery('');
  };

  const handleRemoveSite = (id: string) => {
    if (selectedIds.length <= 2) return;
    syncUrl(selectedIds.filter((x) => x !== id));
  };

  const handlePreset = (siteIds: string[]) => {
    const valid = siteIds.filter((id) => catalogById.has(id)).slice(0, MAX_COHORT);
    syncUrl(valid);
    setQuery('');
  };

  const handleCopyShareLink = async () => {
    if (typeof window === 'undefined' || !navigator.clipboard) return;
    const shareUrl = `${window.location.origin}/benchmark?sites=${selectedIds.join(',')}`;
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Ignore clipboard failures
    }
  };

  const handleExportCsv = () => {
    const headers = [
      'Rank',
      'Platform',
      'URL',
      'Category',
      'Monthly Baseline',
      'Requests/sec',
      'Cohort Share (%)',
      'LCP p75 (s)',
      'CWV Grade',
      'Edge CDN',
      'HTTP/3',
      'AI Policy Tier',
      'Openness Score',
      'llms.txt',
    ];
    const csvRows = benchmark.sites.map((s) =>
      [
        sanitizeCsvCell(s.rank),
        sanitizeCsvCell(s.name),
        sanitizeCsvCell(s.url),
        sanitizeCsvCell(s.category),
        sanitizeCsvCell(s.baseline),
        sanitizeCsvCell(s.rate),
        sanitizeCsvCell(s.sharePct.toFixed(1)),
        sanitizeCsvCell(s.lcpP75 ?? 'N/A'),
        sanitizeCsvCell(s.cwvGrade ?? 'N/A'),
        sanitizeCsvCell(s.cdnProvider),
        sanitizeCsvCell(s.http3Supported ? 'Yes' : 'No'),
        sanitizeCsvCell(s.policyTier),
        sanitizeCsvCell(s.policyTier === 'Unknown' ? 'N/A' : s.aiOpennessScore),
        sanitizeCsvCell(s.llmsTxtPresent ? 'Yes' : 'No'),
      ].join(',')
    );
    const csv = [headers.join(','), ...csvRows].join('\r\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `pulse-benchmark-${selectedIds.join('-')}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const activePresetId = useMemo(() => {
    const curKey = [...selectedIds].sort().join(',');
    return BENCHMARK_PRESETS.find((p) => [...p.siteIds].sort().join(',') === curKey)?.id ?? null;
  }, [selectedIds]);

  const previewBots = AI_BOT_CATALOG.slice(0, 4);

  return (
    <div className="min-h-screen bg-[#02020a] text-white font-sans pb-16 overflow-x-hidden">
      <div className="mesh-gradient fixed inset-0 pointer-events-none z-0 opacity-60" />

      <NavHeader />

      <main className="relative z-10 max-w-5xl mx-auto px-4 sm:px-6 pt-8">
        <nav className="flex items-center gap-2 text-xs text-[#6d8196] mb-5" aria-label="Breadcrumb">
          <Link href="/" className="hover:text-white transition-colors">
            Pulse
          </Link>
          <span>/</span>
          <span className="text-[#82c8e5]">Cohort Benchmark Builder</span>
        </nav>

        {/* Hero Banner + Nested 4 KPI Strip */}
        <header className="p-6 sm:p-8 rounded-3xl border border-white/10 bg-gradient-to-br from-white/[0.04] via-[#070b16] to-[#04040c] mb-6 shadow-2xl">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div>
              <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full text-xs font-bold bg-[#82c8e5]/10 border border-[#82c8e5]/25 text-[#82c8e5] mb-3">
                <span className="w-2 h-2 rounded-full bg-[#82c8e5] animate-pulse" />
                <span>Multi-Site Benchmark Terminal · Up to {MAX_COHORT} Domains</span>
              </div>
              <h1 className="text-2xl sm:text-4xl font-extrabold tracking-tight m-0 bg-gradient-to-r from-white via-white to-[#82c8e5] bg-clip-text text-transparent">
                Custom Cohort Benchmarks
              </h1>
              <p className="text-xs sm:text-sm text-[#94a3b8] mt-2 max-w-2xl leading-relaxed m-0">
                Assemble any 2 to {MAX_COHORT} platforms to compare monthly visit share, request velocity, Core Web Vitals speed, CDN infrastructure, and AI crawler openness side-by-side.
              </p>
            </div>

            <div className="flex items-center gap-2 flex-wrap flex-shrink-0">
              <button
                type="button"
                onClick={handleCopyShareLink}
                className="px-3 py-1.5 rounded-xl text-xs font-semibold bg-[#82c8e5]/15 border border-[#82c8e5]/35 text-[#82c8e5] hover:bg-[#82c8e5]/25 transition cursor-pointer"
              >
                {copied ? 'Link Copied ✓' : 'Copy Share Link'}
              </button>
              <a
                href={`/api/v1/benchmark?sites=${selectedIds.join(',')}`}
                target="_blank"
                rel="noopener noreferrer"
                className="px-3 py-1.5 rounded-xl text-xs font-mono font-semibold bg-white/[0.03] border border-white/10 hover:bg-white/[0.07] text-[#82c8e5] transition"
              >
                JSON API ↗
              </a>
              <button
                type="button"
                onClick={handleExportCsv}
                className="px-3 py-1.5 rounded-xl text-xs font-semibold bg-white/[0.03] border border-white/10 hover:bg-white/[0.07] text-white transition cursor-pointer"
              >
                Export CSV
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mt-6 pt-6 border-t border-white/[0.06]">
            <div className="p-3.5 rounded-2xl bg-white/[0.02] border border-white/[0.06]">
              <span className="text-[10px] font-bold uppercase tracking-wider text-[#6d8196] block">
                Cohort Volume
              </span>
              <div className="text-xl sm:text-2xl font-black text-white mt-1 tabular-nums">
                {formatCompactVisits(benchmark.totalBaselineRaw)}
              </div>
              <span className="text-[11px] text-[#94a3b8] mt-0.5 block truncate">
                {benchmark.totalRate.toLocaleString()} req/s combined
              </span>
            </div>

            <div className="p-3.5 rounded-2xl bg-white/[0.02] border border-white/[0.06]">
              <span className="text-[10px] font-bold uppercase tracking-wider text-[#6d8196] block">
                Traffic Leader
              </span>
              <div className="text-xl sm:text-2xl font-black text-[#82c8e5] mt-1 truncate">
                {benchmark.leader ? benchmark.leader.name : '—'}
              </div>
              <span className="text-[11px] text-[#94a3b8] mt-0.5 block truncate">
                {benchmark.leader ? `${benchmark.leader.sharePct.toFixed(1)}% of cohort` : '—'}
              </span>
            </div>

            <div className="p-3.5 rounded-2xl bg-white/[0.02] border border-white/[0.06]">
              <span className="text-[10px] font-bold uppercase tracking-wider text-[#6d8196] block">
                Fastest LCP (CrUX)
              </span>
              <div className="text-xl sm:text-2xl font-black text-emerald-400 mt-1 truncate">
                {benchmark.fastestLcpSite ? benchmark.fastestLcpSite.name : '—'}
              </div>
              <span className="text-[11px] text-[#94a3b8] mt-0.5 block truncate">
                {benchmark.fastestLcpSite ? `${benchmark.fastestLcpSite.lcpP75.toFixed(2)}s p75` : 'Pending CrUX data'}
              </span>
            </div>

            <div className="p-3.5 rounded-2xl bg-white/[0.02] border border-white/[0.06]">
              <span className="text-[10px] font-bold uppercase tracking-wider text-[#6d8196] block">
                Most AI-Open
              </span>
              <div className="text-xl sm:text-2xl font-black text-amber-300 mt-1 truncate">
                {benchmark.mostOpenAiSite ? benchmark.mostOpenAiSite.name : '—'}
              </div>
              <span className="text-[11px] text-[#94a3b8] mt-0.5 block truncate">
                {benchmark.mostOpenAiSite
                  ? `${benchmark.mostOpenAiSite.score}/100 (${benchmark.mostOpenAiSite.policyTier})`
                  : 'Pending AI scan'}
              </span>
            </div>
          </div>
        </header>

        {/* Interactive Cohort Builder Console */}
        <section className="p-4 sm:p-5 rounded-2xl bg-white/[0.02] border border-white/[0.08] mb-6 space-y-4">
          <div className="flex items-center gap-1.5 flex-wrap">
            <span className="text-[10px] font-mono uppercase tracking-wider text-[#6d8196] mr-1">
              Presets:
            </span>
            {BENCHMARK_PRESETS.map((preset) => {
              const active = activePresetId === preset.id;
              return (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => handlePreset(preset.siteIds)}
                  title={preset.description}
                  className={`px-3 py-1.5 rounded-full text-xs font-semibold transition-all cursor-pointer ${
                    active
                      ? 'bg-[#0047ab] text-white border border-[#82c8e5]/40 shadow-[0_0_12px_rgba(0,71,171,0.35)]'
                      : 'bg-white/[0.03] text-[#6d8196] border border-white/10 hover:bg-white/[0.06] hover:text-white'
                  }`}
                >
                  {preset.label}
                </button>
              );
            })}
          </div>

          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 pt-3 border-t border-white/[0.06]">
            {/* Selected Platform Chips */}
            <div className="flex items-center gap-2 flex-wrap flex-1">
              {selectedItems.map((site) => (
                <div
                  key={site.id}
                  className="inline-flex items-center gap-2 px-2.5 py-1 rounded-xl bg-white/[0.04] border border-white/10 text-xs"
                >
                  <div className="w-4 h-4 rounded flex items-center justify-center flex-shrink-0">
                    <FaviconImage
                      url={site.url}
                      logo={site.logo}
                      color={site.color}
                      size={16}
                      className="w-4 h-4 rounded object-contain"
                    />
                  </div>
                  <span className="font-semibold text-white">{site.name}</span>
                  {selectedItems.length > 2 && (
                    <button
                      type="button"
                      onClick={() => handleRemoveSite(site.id)}
                      aria-label={`Remove ${site.name}`}
                      className="text-[#6d8196] hover:text-rose-400 font-bold cursor-pointer"
                    >
                      ×
                    </button>
                  )}
                </div>
              ))}
            </div>

            {/* Add Platform Autocomplete */}
            <div className="relative w-full md:w-64 flex-shrink-0">
              <input
                type="text"
                value={query}
                disabled={selectedItems.length >= MAX_COHORT}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={
                  selectedItems.length >= MAX_COHORT
                    ? `Max ${MAX_COHORT} sites reached`
                    : '+ Add platform (e.g. grok)...'
                }
                aria-label="Add platform to benchmark"
                className="w-full px-3.5 py-2 rounded-xl bg-white/[0.04] border border-white/10 text-xs text-white placeholder-[#6d8196] focus:outline-none focus:border-[#82c8e5]/50 disabled:opacity-50"
              />
              {suggestions.length > 0 && (
                <div className="absolute left-0 right-0 top-full mt-1.5 z-40 rounded-xl border border-white/10 bg-[#070b16]/95 backdrop-blur-xl shadow-2xl p-1.5 space-y-0.5">
                  {suggestions.map((s) => (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => handleAddSite(s.id)}
                      className="w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg hover:bg-white/[0.06] text-left text-xs transition cursor-pointer"
                    >
                      <span className="font-semibold text-white">{s.name}</span>
                      <span className="text-[10px] font-mono text-[#82c8e5]">#{s.rank}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        </section>

        {/* Cohort Share Visualization */}
        <section className="p-5 sm:p-6 rounded-2xl bg-white/[0.02] border border-white/[0.08] mb-6">
          <h2 className="text-base sm:text-lg font-extrabold text-white m-0">
            Monthly Traffic Share Inside Cohort
          </h2>
          <p className="text-xs text-[#6d8196] mt-0.5 mb-4">
            Relative market share across the {benchmark.siteCount} selected platforms
          </p>

          <div className="space-y-3">
            {[...benchmark.sites]
              .sort((a, b) => b.baselineRaw - a.baselineRaw)
              .map((site) => (
                <div key={site.id} className="space-y-1">
                  <div className="flex items-center justify-between text-xs gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="text-[10px] font-mono font-bold text-[#82c8e5] bg-[#82c8e5]/10 px-1.5 py-0.5 rounded">
                        #{site.rank}
                      </span>
                      <span className="font-bold text-white truncate">{site.name}</span>
                    </div>
                    <div className="font-mono text-[#94a3b8] tabular-nums flex-shrink-0">
                      {site.baseline} ({site.sharePct.toFixed(1)}%)
                    </div>
                  </div>
                  <div className="h-2 rounded-full bg-white/[0.06] overflow-hidden">
                    <div
                      className="h-full rounded-full transition-all duration-300"
                      style={{
                        width: `${Math.max(1.5, Math.min(100, site.sharePct))}%`,
                        backgroundColor: site.color === '#ffffff' ? '#82c8e5' : site.color,
                      }}
                    />
                  </div>
                </div>
              ))}
          </div>
        </section>

        {/* Unified Multi-Signal Matrix Table */}
        <section className="rounded-2xl bg-white/[0.02] border border-white/[0.08] overflow-hidden">
          <div className="p-5 border-b border-white/[0.06] flex items-center justify-between gap-2 flex-wrap">
            <div>
              <h2 className="text-base sm:text-lg font-extrabold text-white m-0">
                Multi-Signal Intelligence Comparison
              </h2>
              <p className="text-xs text-[#6d8196] m-0 mt-0.5">
                Traffic velocity + CrUX Web Vitals + Edge CDN + AI crawler policies
              </p>
            </div>
            <Link href="/ai-index" className="text-xs font-semibold text-[#82c8e5] hover:underline">
              Open Full AI Index →
            </Link>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-white/[0.06] text-[10px] font-mono uppercase tracking-wider text-[#6d8196] bg-white/[0.02]">
                  <th className="px-3.5 py-3">Platform</th>
                  <th className="px-3 py-3 text-right">Rank</th>
                  <th className="px-3 py-3 text-right">Est. Monthly</th>
                  <th className="px-3 py-3 text-right">Rate</th>
                  <th className="px-3 py-3 text-right">CrUX LCP</th>
                  <th className="px-3 py-3">Edge CDN</th>
                  <th className="px-3 py-3">AI Policy</th>
                  {previewBots.map((b) => (
                    <th key={b.id} className="px-2 py-3 text-center whitespace-nowrap">
                      {b.name}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {benchmark.sites.map((site) => (
                  <tr
                    key={site.id}
                    className="border-b border-white/[0.04] last:border-0 hover:bg-white/[0.03] transition-colors"
                  >
                    <td className="px-3.5 py-3">
                      <Link href={`/sites/${site.id}`} className="flex items-center gap-2.5 group">
                        <div
                          className="w-8 h-8 rounded-xl flex items-center justify-center flex-shrink-0"
                          style={{
                            backgroundColor: site.color === '#ffffff' ? '#18181b' : `${site.color}22`,
                            border: `1px solid ${site.color}44`,
                          }}
                        >
                          <FaviconImage
                            url={site.url}
                            logo={site.logo}
                            color={site.color}
                            size={20}
                            className="w-5 h-5 rounded object-contain"
                          />
                        </div>
                        <div className="min-w-0">
                          <div className="text-xs font-bold text-white group-hover:text-[#82c8e5] transition-colors truncate">
                            {site.name}
                          </div>
                          <div className="text-[10px] text-[#6d8196] font-mono truncate">
                            {site.url.replace(/^https?:\/\//, '')}
                          </div>
                        </div>
                      </Link>
                    </td>
                    <td className="px-3 py-3 text-right font-mono text-xs text-[#82c8e5] font-bold">
                      #{site.rank}
                    </td>
                    <td className="px-3 py-3 text-right font-mono text-xs text-white whitespace-nowrap">
                      {site.baseline}
                    </td>
                    <td className="px-3 py-3 text-right font-mono text-xs text-[#94a3b8] whitespace-nowrap">
                      {site.rate.toLocaleString()}/s
                    </td>
                    <td className="px-3 py-3 text-right font-mono text-xs whitespace-nowrap">
                      {site.lcpP75 !== null ? (
                        <span className={site.lcpP75 <= 2.5 ? 'text-emerald-400' : 'text-amber-300'}>
                          {site.lcpP75.toFixed(2)}s
                        </span>
                      ) : (
                        <span className="text-white/25">—</span>
                      )}
                    </td>
                    <td className="px-3 py-3 text-xs text-[#cbd5e1] whitespace-nowrap">
                      {site.cdnProvider}
                      {site.http3Supported && (
                        <span className="ml-1.5 text-[9px] font-mono px-1 py-0.5 rounded bg-cyan-500/15 text-cyan-300">
                          H3
                        </span>
                      )}
                    </td>
                    <td className="px-3 py-3 whitespace-nowrap">
                      <span className={`inline-block text-[10px] font-mono font-bold px-2 py-0.5 rounded-full border ${TIER_CLS[site.policyTier]}`}>
                        {site.policyTier}
                      </span>
                    </td>
                    {previewBots.map((bot) => {
                      if (site.policyTier === 'Unknown') {
                        return (
                          <td key={bot.id} className="px-2 py-3 text-center text-[10px] font-mono text-white/25">
                            ?
                          </td>
                        );
                      }
                      const st = normalizeBotStatus(site.botRules[bot.id]);
                      const cell = BOT_CELL[st];
                      return (
                        <td key={bot.id} className="px-2 py-3 text-center">
                          <span className={`inline-block text-[10px] font-mono font-bold px-1.5 py-0.5 rounded border ${cell.cls}`}>
                            {cell.label}
                          </span>
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </main>
    </div>
  );
}

