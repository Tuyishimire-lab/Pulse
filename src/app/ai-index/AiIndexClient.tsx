'use client';

import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import NavHeader from '../components/NavHeader';
import FaviconImage from '../components/ui/FaviconImage';
import { CATEGORIES } from '../data/sites';
import {
  AI_BOT_CATALOG,
  normalizeBotStatus,
  type AiIndexSiteRow,
  type AiIndexSummary,
  type AiPolicyChangeRecord,
  type PolicyTier,
} from '../../lib/aiPolicyMetrics';
import { sanitizeCsvCell } from '../../utils/exportCsv';

interface Props {
  rows: AiIndexSiteRow[];
  changes: AiPolicyChangeRecord[];
  summary: AiIndexSummary;
  updatedAt: string | null;
}

const TIER_BADGE: Record<PolicyTier, string> = {
  Open: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
  Selective: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
  Restrictive: 'bg-rose-500/15 text-rose-300 border-rose-500/30',
  Unknown: 'bg-slate-500/15 text-slate-300 border-slate-500/30',
};

const BOT_CELL: Record<'allowed' | 'partial' | 'blocked', { text: string; cls: string }> = {
  allowed: { text: 'Allow', cls: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/25' },
  partial: { text: 'Part', cls: 'bg-amber-500/15 text-amber-300 border-amber-500/25' },
  blocked: { text: 'Block', cls: 'bg-rose-500/15 text-rose-300 border-rose-500/25' },
};

const CDN_COLORS = ['#82c8e5', '#f59e0b', '#10b981', '#6366f1', '#ec4899', '#94a3b8'];

export default function AiIndexClient({ rows, changes, summary, updatedAt }: Props) {
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [tierFilter, setTierFilter] = useState<'all' | PolicyTier>('all');
  const [cdnFilter, setCdnFilter] = useState('all');
  const [llmsOnly, setLlmsOnly] = useState(false);
  const [focusedBot, setFocusedBot] = useState<string>('all');

  const topCdn = summary.cdnShare[0];

  const cdnOptions = useMemo(() => summary.cdnShare.map((c) => c.provider), [summary.cdnShare]);

  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rows.filter((row) => {
      if (q && !row.name.toLowerCase().includes(q) && !row.url.toLowerCase().includes(q) && !row.id.toLowerCase().includes(q)) {
        return false;
      }
      if (categoryFilter !== 'all' && row.category !== categoryFilter) {
        return false;
      }
      if (tierFilter !== 'all') {
        const tier = row.aiPolicy?.policy_tier ?? 'Unknown';
        if (tier !== tierFilter) return false;
      }
      if (cdnFilter !== 'all') {
        const cdn = row.edgeStack?.cdn_provider ?? 'Unknown';
        if (cdn !== cdnFilter) return false;
      }
      if (llmsOnly && !row.aiPolicy?.llms_txt_present) {
        return false;
      }
      if (focusedBot !== 'all') {
        if (!row.aiPolicy || row.aiPolicy.policy_tier === 'Unknown') return false;
        const status = normalizeBotStatus(row.aiPolicy.bot_rules[focusedBot]);
        if (status !== 'blocked') return false;
      }
      return true;
    });
  }, [rows, search, categoryFilter, tierFilter, cdnFilter, llmsOnly, focusedBot]);

  const handleExportCsv = () => {
    const headers = [
      'Rank',
      'Platform',
      'URL',
      'Category',
      'Policy Tier',
      'Openness Score',
      'llms.txt',
      'Edge CDN',
      'HTTP/3',
      'IPv6',
      'HSTS',
      ...AI_BOT_CATALOG.map((b) => b.name),
    ];

    const bodyRows = filteredRows.map((row) => {
      const tier = row.aiPolicy?.policy_tier ?? 'Unknown';
      const cells = [
        sanitizeCsvCell(row.rank),
        sanitizeCsvCell(row.name),
        sanitizeCsvCell(row.url),
        sanitizeCsvCell(row.category),
        sanitizeCsvCell(tier),
        sanitizeCsvCell(row.aiPolicy?.ai_openness_score ?? 0),
        sanitizeCsvCell(row.aiPolicy?.llms_txt_present ? 'Yes' : 'No'),
        sanitizeCsvCell(row.edgeStack?.cdn_provider ?? 'Unknown'),
        sanitizeCsvCell(row.edgeStack?.http3_supported ? 'Yes' : 'No'),
        sanitizeCsvCell(row.edgeStack?.ipv6_supported ? 'Yes' : 'No'),
        sanitizeCsvCell(row.edgeStack?.hsts_enabled ? 'Yes' : 'No'),
        ...AI_BOT_CATALOG.map((bot) =>
          sanitizeCsvCell(
            tier === 'Unknown' ? 'unknown' : normalizeBotStatus(row.aiPolicy?.bot_rules[bot.id])
          )
        ),
      ];
      return cells.join(',');
    });

    const csv = [headers.join(','), ...bodyRows].join('\r\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `pulse-ai-index-${new Date().toISOString().split('T')[0]}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  return (
    <div className="min-h-screen bg-[#02020a] text-white flex flex-col">
      <NavHeader />

      <main className="flex-1 w-full max-w-6xl mx-auto px-4 sm:px-6 py-10 space-y-8">
        {/* Hero */}
        <header className="space-y-4">
          <div className="flex items-center justify-between gap-4 flex-wrap">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#82c8e5]/10 border border-[#82c8e5]/25 text-[#82c8e5] text-xs font-mono font-bold uppercase tracking-wider">
              <span className="w-2 h-2 rounded-full bg-[#82c8e5] animate-pulse" />
              Open Web AI Observatory · Daily Scan
            </div>
            <div className="flex items-center gap-3 text-xs text-[#8ea1b4]">
              {updatedAt && (
                <span className="font-mono">
                  Last audited: {new Date(updatedAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}
                </span>
              )}
              <a
                href="/api/ai-index"
                target="_blank"
                rel="noopener noreferrer"
                className="px-2.5 py-1 rounded-lg bg-white/[0.04] border border-white/10 hover:border-white/25 text-[#82c8e5] font-mono transition"
              >
                JSON API
              </a>
              <button
                onClick={handleExportCsv}
                className="px-2.5 py-1 rounded-lg bg-white/[0.04] border border-white/10 hover:border-white/25 text-white font-semibold transition cursor-pointer"
              >
                Export CSV
              </button>
            </div>
          </div>

          <div>
            <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight font-outfit text-white">
              AI Crawler Policy &amp; Edge Stack Index
            </h1>
            <p className="text-sm sm:text-base text-[#94a3b8] mt-2 max-w-3xl leading-relaxed">
              Live audit of RFC 9309 <code className="text-[#82c8e5]">robots.txt</code> rules for 9 major AI training and search bots,{' '}
              <code className="text-[#82c8e5]">/llms.txt</code> specification adoption, and edge CDN infrastructure across the top{' '}
              {summary.totalCatalogCount} global websites.
            </p>
          </div>
        </header>

        {/* Executive KPI Cards */}
        <section className="grid grid-cols-2 lg:grid-cols-4 gap-4" aria-label="AI Index KPIs">
          <div className="p-5 rounded-2xl bg-[#0c1220] border border-rose-500/20">
            <div className="text-[11px] font-bold uppercase tracking-wider text-rose-300/80 font-mono">
              Training Bot Block Rate
            </div>
            <div className="text-3xl font-extrabold font-outfit text-white mt-2">
              {summary.trainingBlockRatePct.toFixed(1)}%
            </div>
            <p className="text-xs text-[#8ea1b4] mt-1">
              Avg across 7 training crawlers ({summary.knownPolicyCount} known policies)
            </p>
          </div>

          <div className="p-5 rounded-2xl bg-[#0c1220] border border-emerald-500/20">
            <div className="text-[11px] font-bold uppercase tracking-wider text-emerald-300/80 font-mono">
              Search Bot Allow Rate
            </div>
            <div className="text-3xl font-extrabold font-outfit text-white mt-2">
              {summary.searchAllowRatePct.toFixed(1)}%
            </div>
            <p className="text-xs text-[#8ea1b4] mt-1">
              OAI-SearchBot &amp; PerplexityBot retrieval access
            </p>
          </div>

          <div className="p-5 rounded-2xl bg-[#0c1220] border border-white/10">
            <div className="text-[11px] font-bold uppercase tracking-wider text-[#82c8e5] font-mono">
              /llms.txt Adoption
            </div>
            <div className="text-3xl font-extrabold font-outfit text-white mt-2">
              {summary.llmsTxtCount}{' '}
              <span className="text-base font-semibold text-[#8ea1b4]">
                ({summary.llmsTxtAdoptionPct.toFixed(1)}%)
              </span>
            </div>
            <p className="text-xs text-[#8ea1b4] mt-1">
              Validated non-HTML specs ({summary.llmsFullCount} with llms-full.txt)
            </p>
          </div>

          <div className="p-5 rounded-2xl bg-[#0c1220] border border-white/10">
            <div className="text-[11px] font-bold uppercase tracking-wider text-amber-300/80 font-mono">
              Leading Edge CDN
            </div>
            <div className="text-3xl font-extrabold font-outfit text-white mt-2 truncate">
              {topCdn ? topCdn.provider : '—'}
            </div>
            <p className="text-xs text-[#8ea1b4] mt-1">
              {topCdn ? `${topCdn.sharePct.toFixed(1)}% share · ${summary.http3AdoptionPct.toFixed(0)}% HTTP/3` : 'Pending telemetry'}
            </p>
          </div>
        </section>

        {/* Bot-by-Bot Block Rate Leaderboard */}
        <section className="p-6 rounded-2xl bg-[#0c1220] border border-white/[0.08]" aria-label="Crawler Block Rates">
          <div className="flex items-center justify-between gap-4 flex-wrap mb-5">
            <div>
              <h2 className="text-lg font-bold font-outfit text-white">
                Crawler Block Rate Leaderboard
              </h2>
              <p className="text-xs text-[#8ea1b4] mt-0.5">
                Click any crawler below to filter the 200-site matrix to domains blocking it.
              </p>
            </div>
            {focusedBot !== 'all' && (
              <button
                onClick={() => setFocusedBot('all')}
                className="text-xs font-mono px-2.5 py-1 rounded-lg bg-[#82c8e5]/15 text-[#82c8e5] border border-[#82c8e5]/30 cursor-pointer"
              >
                Filtering blockers of {focusedBot} ×
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            {summary.botStats.map((bot) => {
              const active = focusedBot === bot.botId;
              return (
                <button
                  key={bot.botId}
                  onClick={() => setFocusedBot(active ? 'all' : bot.botId)}
                  className={`text-left p-4 rounded-xl border transition-all cursor-pointer ${
                    active
                      ? 'bg-[#82c8e5]/10 border-[#82c8e5]/50'
                      : 'bg-white/[0.02] border-white/[0.06] hover:border-white/20'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <div className="text-sm font-bold text-white">{bot.name}</div>
                      <div className="text-[11px] text-[#8ea1b4]">
                        {bot.operator} ·{' '}
                        <span className={bot.category === 'search' ? 'text-emerald-400' : 'text-amber-300'}>
                          {bot.category === 'search' ? 'Search' : 'Training'}
                        </span>
                      </div>
                    </div>
                    <div className="text-right">
                      <div className="text-lg font-extrabold font-mono text-rose-300">
                        {bot.blockRatePct.toFixed(1)}%
                      </div>
                      <div className="text-[10px] text-[#8ea1b4] font-mono">
                        {bot.blockedCount} blocked
                      </div>
                    </div>
                  </div>
                  <div className="mt-3 h-1.5 rounded-full bg-white/[0.06] overflow-hidden">
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-rose-500 to-amber-400"
                      style={{ width: `${Math.min(100, bot.blockRatePct)}%` }}
                    />
                  </div>
                </button>
              );
            })}
          </div>
        </section>

        {/* Edge CDN Stack + Changelog */}
        <section className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-6 p-6 rounded-2xl bg-[#0c1220] border border-white/[0.08]">
            <h2 className="text-lg font-bold font-outfit text-white mb-1">
              Edge CDN &amp; Protocol Stack
            </h2>
            <p className="text-xs text-[#8ea1b4] mb-4">
              HTTP response header &amp; DNS AAAA probe across {summary.cdnResolvedCount} resolved domains
            </p>

            <div className="space-y-3">
              {summary.cdnShare.slice(0, 6).map((cdn, idx) => (
                <div key={cdn.provider} className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-white">{cdn.provider}</span>
                    <span className="font-mono text-[#94a3b8]">
                      {cdn.count} sites ({cdn.sharePct.toFixed(1)}%)
                    </span>
                  </div>
                  <div className="h-2 rounded-full bg-white/[0.06] overflow-hidden">
                    <div
                      className="h-full rounded-full"
                      style={{
                        width: `${Math.min(100, cdn.sharePct)}%`,
                        backgroundColor: CDN_COLORS[idx % CDN_COLORS.length],
                      }}
                    />
                  </div>
                </div>
              ))}
            </div>

            <div className="grid grid-cols-3 gap-3 mt-6 pt-4 border-t border-white/[0.06]">
              <div>
                <div className="text-[10px] uppercase tracking-wider text-[#8ea1b4] font-mono">HTTP/3 (QUIC)</div>
                <div className="text-lg font-bold font-mono text-cyan-300 mt-0.5">
                  {summary.http3AdoptionPct.toFixed(1)}%
                </div>
              </div>
              <div>
                <div className="text-[10px] uppercase tracking-wider text-[#8ea1b4] font-mono">HSTS Enforced</div>
                <div className="text-lg font-bold font-mono text-indigo-300 mt-0.5">
                  {summary.hstsAdoptionPct.toFixed(1)}%
                </div>
              </div>
              <div>
                <div className="text-[10px] uppercase tracking-wider text-[#8ea1b4] font-mono">IPv6 Ready</div>
                <div className="text-lg font-bold font-mono text-emerald-300 mt-0.5">
                  {summary.ipv6AdoptionPct.toFixed(1)}%
                </div>
              </div>
            </div>
          </div>

          <div className="lg:col-span-6 p-6 rounded-2xl bg-[#0c1220] border border-white/[0.08] flex flex-col">
            <h2 className="text-lg font-bold font-outfit text-white mb-1">
              Recent AI Policy Changelog
            </h2>
            <p className="text-xs text-[#8ea1b4] mb-4">
              Automated SHA-256 diff log tracking robots.txt and /llms.txt changes
            </p>

            {changes.length > 0 ? (
              <div className="space-y-2.5 overflow-y-auto max-h-72 pr-1">
                {changes.slice(0, 12).map((ch) => (
                  <Link
                    key={ch.id}
                    href={`/sites/${ch.site_id}`}
                    className="block p-3 rounded-xl bg-white/[0.02] border border-white/[0.05] hover:border-[#82c8e5]/30 transition"
                  >
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-bold text-white">{ch.site_name}</span>
                      <span className="font-mono text-[10px] text-[#8ea1b4]">
                        {new Date(ch.changed_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}
                      </span>
                    </div>
                    <p className="text-xs text-[#94a3b8] mt-1">{ch.summary}</p>
                  </Link>
                ))}
              </div>
            ) : (
              <div className="flex-1 flex flex-col justify-center p-5 rounded-xl bg-white/[0.02] border border-dashed border-white/10 text-xs text-[#94a3b8] space-y-2">
                <div className="font-semibold text-white">Baseline Policy Snapshot Recorded</div>
                <p className="leading-relaxed">
                  All {summary.auditedCount} catalog origins now have SHA-256 policy hashes indexed. As daily crawls run, any change to <code className="text-[#82c8e5]">robots.txt</code> AI directives or <code className="text-[#82c8e5]">/llms.txt</code> status will appear here automatically.
                </p>
                <div className="pt-2 flex items-center gap-3 flex-wrap text-[11px] font-mono">
                  <span className="text-emerald-300">Open: {summary.tierCounts.Open}</span>
                  <span className="text-amber-300">Selective: {summary.tierCounts.Selective}</span>
                  <span className="text-rose-300">Restrictive: {summary.tierCounts.Restrictive}</span>
                  <span className="text-slate-400">WAF/Unknown: {summary.tierCounts.Unknown}</span>
                </div>
              </div>
            )}
          </div>
        </section>

        {/* Contextual CiteRoute GEO CTA */}
        <section className="p-5 rounded-2xl bg-gradient-to-r from-[#05AD98]/10 via-[#0c1220] to-[#82c8e5]/10 border border-[#05AD98]/25 flex items-center justify-between gap-4 flex-wrap">
          <div className="space-y-1">
            <div className="text-xs font-mono font-bold uppercase tracking-wider text-[#05AD98]">
              Deep Per-Domain AEO &amp; GEO Auditing
            </div>
            <p className="text-sm text-[#cbd5e1]">
              Want to inspect how AI answer engines crawl, cite, and retrieve your own domain beyond the Global Top {summary.totalCatalogCount}?
            </p>
          </div>
          <a
            href="https://www.citeroute.com"
            target="_blank"
            rel="noopener noreferrer"
            className="px-4 py-2 rounded-xl bg-[#05AD98] hover:bg-[#06c4ab] text-[#02020a] text-xs font-extrabold transition flex-shrink-0"
          >
            Open CiteRoute GEO →
          </a>
        </section>

        {/* 200-Site Matrix */}
        <section className="rounded-2xl bg-[#0c1220] border border-white/[0.08] overflow-hidden" aria-label="200-Site AI Policy Matrix">
          <div className="p-5 border-b border-white/[0.08] space-y-4">
            <div className="flex items-center justify-between gap-3 flex-wrap">
              <h2 className="text-lg font-bold font-outfit text-white">
                Global Top {summary.totalCatalogCount} AI &amp; Edge Matrix ({filteredRows.length})
              </h2>
              <span className="text-xs font-mono text-[#8ea1b4]">
                Showing {filteredRows.length} of {rows.length} platforms
              </span>
            </div>

            <div className="flex flex-wrap gap-2.5 items-center">
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search site or domain..."
                className="px-3 py-1.5 rounded-xl bg-white/[0.04] border border-white/10 text-xs text-white placeholder:text-[#6d8196] focus:outline-none focus:border-[#82c8e5]/50 w-52"
              />

              <select
                value={categoryFilter}
                onChange={(e) => setCategoryFilter(e.target.value)}
                className="px-3 py-1.5 rounded-xl bg-[#090e1a] border border-white/10 text-xs text-white focus:outline-none"
                aria-label="Filter by category"
              >
                {CATEGORIES.map((c) => (
                  <option key={c.id} value={c.id}>{c.label}</option>
                ))}
              </select>

              <select
                value={tierFilter}
                onChange={(e) => setTierFilter(e.target.value as 'all' | PolicyTier)}
                className="px-3 py-1.5 rounded-xl bg-[#090e1a] border border-white/10 text-xs text-white focus:outline-none"
                aria-label="Filter by policy tier"
              >
                <option value="all">All Policy Tiers</option>
                <option value="Open">Open</option>
                <option value="Selective">Selective</option>
                <option value="Restrictive">Restrictive</option>
                <option value="Unknown">WAF / Unknown</option>
              </select>

              <select
                value={cdnFilter}
                onChange={(e) => setCdnFilter(e.target.value)}
                className="px-3 py-1.5 rounded-xl bg-[#090e1a] border border-white/10 text-xs text-white focus:outline-none"
                aria-label="Filter by edge CDN"
              >
                <option value="all">All Edge CDNs</option>
                {cdnOptions.map((cdn) => (
                  <option key={cdn} value={cdn}>{cdn}</option>
                ))}
              </select>

              <button
                onClick={() => setLlmsOnly((prev) => !prev)}
                className={`px-3 py-1.5 rounded-xl text-xs font-semibold border transition cursor-pointer ${
                  llmsOnly
                    ? 'bg-emerald-500/20 border-emerald-500/40 text-emerald-300'
                    : 'bg-white/[0.04] border-white/10 text-[#94a3b8] hover:text-white'
                }`}
              >
                Has /llms.txt ({summary.llmsTxtCount})
              </button>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-white/[0.06] text-[10px] font-mono uppercase tracking-wider text-[#8ea1b4] bg-white/[0.02]">
                  <th className="px-4 py-3">#</th>
                  <th className="px-4 py-3">Platform</th>
                  <th className="px-3 py-3">Tier</th>
                  <th className="px-3 py-3 text-center">llms.txt</th>
                  <th className="px-3 py-3">Edge CDN</th>
                  {AI_BOT_CATALOG.slice(0, 6).map((bot) => (
                    <th key={bot.id} className="px-2 py-3 text-center whitespace-nowrap">
                      {bot.name.replace('-Extended', '').replace('-ExternalAgent', '')}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {filteredRows.map((row) => {
                  const tier = row.aiPolicy?.policy_tier ?? 'Unknown';
                  const tierBadge = TIER_BADGE[tier];
                  return (
                    <tr
                      key={row.id}
                      className="border-b border-white/[0.04] last:border-0 hover:bg-white/[0.02] transition-colors"
                    >
                      <td className="px-4 py-3 text-xs font-mono text-[#8ea1b4]">{row.rank}</td>
                      <td className="px-4 py-3">
                        <Link href={`/sites/${row.id}`} className="flex items-center gap-2.5 group">
                          <FaviconImage
                            url={row.url}
                            logo={row.logo}
                            color={row.color}
                            size={24}
                          />
                          <div>
                            <div className="text-xs font-bold text-white group-hover:text-[#82c8e5] transition-colors">
                              {row.name}
                            </div>
                            <div className="text-[10px] text-[#6d8196] font-mono">
                              {row.url.replace(/^https?:\/\//, '')}
                            </div>
                          </div>
                        </Link>
                      </td>
                      <td className="px-3 py-3">
                        <span className={`text-[10px] font-mono font-bold px-2 py-0.5 rounded-full border ${tierBadge}`}>
                          {tier}
                        </span>
                      </td>
                      <td className="px-3 py-3 text-center text-xs font-mono">
                        {row.aiPolicy?.llms_txt_present ? (
                          <span className="text-emerald-400 font-bold">Yes</span>
                        ) : (
                          <span className="text-white/25">—</span>
                        )}
                      </td>
                      <td className="px-3 py-3 text-xs text-[#cbd5e1] whitespace-nowrap">
                        {row.edgeStack?.cdn_provider ?? 'Unknown'}
                      </td>
                      {AI_BOT_CATALOG.slice(0, 6).map((bot) => {
                        if (!row.aiPolicy || tier === 'Unknown') {
                          return (
                            <td key={bot.id} className="px-2 py-3 text-center text-[10px] font-mono text-white/25">
                              ?
                            </td>
                          );
                        }
                        const st = normalizeBotStatus(row.aiPolicy.bot_rules[bot.id]);
                        const cell = BOT_CELL[st];
                        return (
                          <td key={bot.id} className="px-2 py-3 text-center">
                            <span className={`inline-block text-[10px] font-mono font-bold px-1.5 py-0.5 rounded border ${cell.cls}`}>
                              {cell.text}
                            </span>
                          </td>
                        );
                      })}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      </main>
    </div>
  );
}
