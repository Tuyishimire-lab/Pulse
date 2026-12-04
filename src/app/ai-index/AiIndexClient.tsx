'use client';

import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import NavHeader from '../components/NavHeader';
import FaviconImage from '../components/ui/FaviconImage';
import Pagination from '../components/ui/Pagination';
import WatchToggleButton from '../components/ui/WatchToggleButton';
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

const ITEMS_PER_PAGE = 25;

const TIER_BADGE: Record<PolicyTier, string> = {
  Open: 'bg-emerald-500/10 text-emerald-300 border-emerald-500/30',
  Selective: 'bg-amber-500/10 text-amber-300 border-amber-500/30',
  Restrictive: 'bg-rose-500/10 text-rose-300 border-rose-500/30',
  Unknown: 'bg-slate-500/10 text-slate-300 border-slate-400/25',
};

const BOT_CELL: Record<'allowed' | 'partial' | 'blocked', { text: string; cls: string }> = {
  allowed: { text: 'Allow', cls: 'bg-emerald-500/10 text-emerald-300 border-emerald-500/25' },
  partial: { text: 'Part', cls: 'bg-amber-500/10 text-amber-300 border-amber-500/25' },
  blocked: { text: 'Block', cls: 'bg-rose-500/10 text-rose-300 border-rose-500/25' },
};

const CDN_COLORS = ['#82c8e5', '#f59e0b', '#10b981', '#6366f1', '#ec4899', '#94a3b8'];

export default function AiIndexClient({ rows, changes, summary, updatedAt }: Props) {
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [tierFilter, setTierFilter] = useState<'all' | PolicyTier>('all');
  const [cdnFilter, setCdnFilter] = useState('all');
  const [llmsOnly, setLlmsOnly] = useState(false);
  const [focusedBot, setFocusedBot] = useState<string>('all');
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [copiedSummary, setCopiedSummary] = useState(false);
  const [digestEmail, setDigestEmail] = useState('');
  const [digestSubmitting, setDigestSubmitting] = useState(false);
  const [digestStatus, setDigestStatus] = useState<{ ok: boolean; msg: string } | null>(null);

  const topCdn = summary.cdnShare[0];
  const cdnOptions = useMemo(() => summary.cdnShare.map((c) => c.provider), [summary.cdnShare]);

  const handleCopySummary = async () => {
    const shareText = `Pulse AI Crawler Index audit across ${summary.knownPolicyCount} major websites: ${summary.trainingBlockRatePct.toFixed(1)}% block AI training bots, ${summary.searchAllowRatePct.toFixed(1)}% allow AI search crawlers, and ${summary.llmsTxtAdoptionPct.toFixed(1)}% publish /llms.txt. Explore live data: https://www.pulstraffic.com/ai-index`;
    try {
      await navigator.clipboard.writeText(shareText);
      setCopiedSummary(true);
      setTimeout(() => setCopiedSummary(false), 2000);
    } catch {
      // Clipboard API unavailable
    }
  };

  const handleDigestSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = digestEmail.trim();
    if (!cleaned || digestSubmitting) return;
    setDigestSubmitting(true);
    setDigestStatus(null);
    try {
      const res = await fetch('/api/newsletter/subscribe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: cleaned, source: 'ai_index' }),
      });
      const payload = (await res.json()) as { success?: boolean; message?: string };
      if (res.ok && payload.success) {
        setDigestStatus({
          ok: true,
          msg: payload.message || 'Subscribed to Weekly AI Policy & Traffic Digest.',
        });
        setDigestEmail('');
      } else {
        setDigestStatus({
          ok: false,
          msg: payload.message || 'Could not complete subscription. Please try again.',
        });
      }
    } catch {
      setDigestStatus({ ok: false, msg: 'Network error. Please try again shortly.' });
    } finally {
      setDigestSubmitting(false);
    }
  };

  // Filter handlers that reset currentPage cleanly
  const handleSearchChange = (value: string) => {
    setSearch(value);
    setCurrentPage(1);
  };

  const handleCategoryChange = (category: string) => {
    setCategoryFilter(category);
    setCurrentPage(1);
  };

  const handleTierChange = (tier: 'all' | PolicyTier) => {
    setTierFilter(tier);
    setCurrentPage(1);
  };

  const handleCdnChange = (cdn: string) => {
    setCdnFilter(cdn);
    setCurrentPage(1);
  };

  const handleToggleLlms = () => {
    setLlmsOnly((prev) => !prev);
    setCurrentPage(1);
  };

  const handleFocusedBotToggle = (botId: string) => {
    setFocusedBot((prev) => (prev === botId ? 'all' : botId));
    setCurrentPage(1);
  };

  const handleResetFilters = () => {
    setSearch('');
    setCategoryFilter('all');
    setTierFilter('all');
    setCdnFilter('all');
    setLlmsOnly(false);
    setFocusedBot('all');
    setCurrentPage(1);
  };

  const hasActiveFilters =
    search.trim() !== '' ||
    categoryFilter !== 'all' ||
    tierFilter !== 'all' ||
    cdnFilter !== 'all' ||
    llmsOnly ||
    focusedBot !== 'all';

  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rows.filter((row) => {
      if (
        q &&
        !row.name.toLowerCase().includes(q) &&
        !row.url.toLowerCase().includes(q) &&
        !row.id.toLowerCase().includes(q)
      ) {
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

  // Pagination calculation
  const totalItems = filteredRows.length;
  const totalPages = Math.max(1, Math.ceil(totalItems / ITEMS_PER_PAGE));
  const validPage = Math.min(Math.max(1, currentPage), totalPages);
  const startIndex = (validPage - 1) * ITEMS_PER_PAGE;
  const endIndex = startIndex + ITEMS_PER_PAGE;
  const displayedRows = useMemo(
    () => filteredRows.slice(startIndex, endIndex),
    [filteredRows, startIndex, endIndex]
  );

  const handlePageChange = (page: number) => {
    setCurrentPage(page);
    if (typeof window !== 'undefined') {
      const el = document.getElementById('ai-matrix-heading');
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    }
  };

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

  const tierTabs: { id: 'all' | PolicyTier; label: string; count: number; activeCls: string }[] = [
    {
      id: 'all',
      label: 'All',
      count: rows.length,
      activeCls: 'bg-[#82c8e5]/20 text-[#82c8e5] border border-[#82c8e5]/40',
    },
    {
      id: 'Open',
      label: 'Open',
      count: summary.tierCounts.Open,
      activeCls: 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40',
    },
    {
      id: 'Selective',
      label: 'Selective',
      count: summary.tierCounts.Selective,
      activeCls: 'bg-amber-500/20 text-amber-300 border border-amber-500/40',
    },
    {
      id: 'Restrictive',
      label: 'Restrictive',
      count: summary.tierCounts.Restrictive,
      activeCls: 'bg-rose-500/20 text-rose-300 border border-rose-500/40',
    },
    {
      id: 'Unknown',
      label: 'WAF / Unknown',
      count: summary.tierCounts.Unknown,
      activeCls: 'bg-slate-500/20 text-slate-200 border border-slate-400/40',
    },
  ];

  return (
    <div className="min-h-screen bg-[#02020a] text-white font-sans pb-16 overflow-x-hidden">
      <div className="mesh-gradient fixed inset-0 pointer-events-none z-0 opacity-60" />

      <NavHeader />

      <main className="relative z-10 max-w-5xl mx-auto px-4 sm:px-6 pt-8">
        {/* Breadcrumb */}
        <nav className="flex items-center gap-2 text-xs text-[#6d8196] mb-5" aria-label="Breadcrumb">
          <Link href="/" className="hover:text-white transition-colors">
            Pulse
          </Link>
          <span>/</span>
          <span className="text-[#82c8e5]">AI Crawler &amp; Edge Index</span>
        </nav>

        {/* Hero Banner + Nested 4-Card KPI Strip (matches /status design language) */}
        <header className="p-6 sm:p-8 rounded-3xl border border-white/10 bg-gradient-to-br from-white/[0.04] via-[#070b16] to-[#04040c] mb-6 shadow-2xl">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div>
              <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full text-xs font-bold bg-[#82c8e5]/10 border border-[#82c8e5]/25 text-[#82c8e5] mb-3">
                <span className="w-2 h-2 rounded-full bg-[#82c8e5] animate-pulse" />
                <span>Open Web AI Observatory · Daily RFC 9309 Audit</span>
              </div>
              <h1 className="text-2xl sm:text-4xl font-extrabold tracking-tight m-0 bg-gradient-to-r from-white via-white to-[#82c8e5] bg-clip-text text-transparent">
                AI Crawler Policy &amp; Edge Stack Index
              </h1>
              <p className="text-xs sm:text-sm text-[#94a3b8] mt-2 max-w-2xl leading-relaxed m-0">
                Live audit of <code className="text-[#82c8e5]">robots.txt</code> rules across 9 major AI training and search bots,{' '}
                <code className="text-[#82c8e5]">/llms.txt</code> specification adoption, and edge CDN / protocol telemetry across the top{' '}
                {summary.totalCatalogCount} global websites.
              </p>
            </div>

            <div className="flex flex-col items-start md:items-end gap-2 flex-shrink-0">
              <div className="flex items-center gap-2 flex-wrap">
                <button
                  type="button"
                  onClick={handleCopySummary}
                  className="px-3 py-1.5 rounded-xl text-xs font-semibold bg-[#82c8e5]/15 border border-[#82c8e5]/30 hover:bg-[#82c8e5]/25 text-[#82c8e5] transition-all cursor-pointer"
                >
                  {copiedSummary ? 'Copied Summary ✓' : 'Copy Shareable Summary'}
                </button>
                <a
                  href="/api/ai-index"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-3 py-1.5 rounded-xl text-xs font-mono font-semibold bg-white/[0.03] border border-white/10 hover:bg-white/[0.07] hover:border-white/20 text-[#82c8e5] transition-all"
                >
                  JSON API ↗
                </a>
                <button
                  type="button"
                  onClick={handleExportCsv}
                  className="px-3 py-1.5 rounded-xl text-xs font-semibold bg-white/[0.03] border border-white/10 hover:bg-white/[0.07] hover:border-white/20 text-white transition-all cursor-pointer"
                >
                  Export CSV
                </button>
              </div>
              <span className="text-[11px] text-[#6d8196] font-mono">
                {updatedAt
                  ? `Audited ${new Date(updatedAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}`
                  : 'Daily automated scan'}
              </span>
            </div>
          </div>

          {/* Nested 4 Global KPI Cards */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mt-6 pt-6 border-t border-white/[0.06]">
            <div className="p-3.5 rounded-2xl bg-white/[0.02] border border-white/[0.06]">
              <span className="text-[10px] font-bold uppercase tracking-wider text-[#6d8196] block">
                Training Bot Block Rate
              </span>
              <div className="text-xl sm:text-2xl font-black text-rose-400 mt-1 tabular-nums">
                {summary.trainingBlockRatePct.toFixed(1)}%
              </div>
              <span className="text-[11px] text-[#94a3b8] mt-0.5 block truncate">
                {summary.knownPolicyCount} resolved policies
              </span>
            </div>

            <div className="p-3.5 rounded-2xl bg-white/[0.02] border border-white/[0.06]">
              <span className="text-[10px] font-bold uppercase tracking-wider text-[#6d8196] block">
                Search Bot Allow Rate
              </span>
              <div className="text-xl sm:text-2xl font-black text-emerald-400 mt-1 tabular-nums">
                {summary.searchAllowRatePct.toFixed(1)}%
              </div>
              <span className="text-[11px] text-[#94a3b8] mt-0.5 block truncate">
                OAI-SearchBot &amp; PerplexityBot
              </span>
            </div>

            <div className="p-3.5 rounded-2xl bg-white/[0.02] border border-white/[0.06]">
              <span className="text-[10px] font-bold uppercase tracking-wider text-[#6d8196] block">
                /llms.txt Adoption
              </span>
              <div className="text-xl sm:text-2xl font-black text-[#82c8e5] mt-1 tabular-nums">
                {summary.llmsTxtCount} sites
              </div>
              <span className="text-[11px] text-[#94a3b8] mt-0.5 block truncate">
                {summary.llmsTxtAdoptionPct.toFixed(1)}% · {summary.llmsFullCount} full spec
              </span>
            </div>

            <div className="p-3.5 rounded-2xl bg-white/[0.02] border border-white/[0.06]">
              <span className="text-[10px] font-bold uppercase tracking-wider text-[#6d8196] block">
                Leading Edge CDN
              </span>
              <div className="text-xl sm:text-2xl font-black text-white mt-1 truncate">
                {topCdn ? topCdn.provider : '-'}
              </div>
              <span className="text-[11px] text-[#94a3b8] mt-0.5 block truncate">
                {topCdn ? `${topCdn.sharePct.toFixed(1)}% share · ${summary.http3AdoptionPct.toFixed(0)}% HTTP/3` : 'Pending scan'}
              </span>
            </div>
          </div>
        </header>

        {/* Crawler Block Rate Leaderboard */}
        <section className="p-5 sm:p-6 rounded-2xl bg-white/[0.02] border border-white/[0.08] mb-6" aria-label="Crawler Block Rates">
          <div className="flex items-center justify-between gap-3 flex-wrap mb-4">
            <div>
              <h2 className="text-base sm:text-lg font-extrabold text-white m-0">
                Crawler Block Rate Leaderboard
              </h2>
              <p className="text-xs text-[#6d8196] mt-0.5 m-0">
                Click any crawler card to filter the matrix below to websites blocking it.
              </p>
            </div>
            {focusedBot !== 'all' && (
              <button
                type="button"
                onClick={() => handleFocusedBotToggle(focusedBot)}
                className="text-xs font-mono px-2.5 py-1 rounded-xl bg-[#82c8e5]/15 text-[#82c8e5] border border-[#82c8e5]/35 cursor-pointer"
              >
                Blockers of {focusedBot} ×
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {summary.botStats.map((bot) => {
              const active = focusedBot === bot.botId;
              return (
                <button
                  key={bot.botId}
                  type="button"
                  onClick={() => handleFocusedBotToggle(bot.botId)}
                  className={`text-left p-3.5 rounded-2xl border transition-all cursor-pointer ${
                    active
                      ? 'bg-[#82c8e5]/10 border-[#82c8e5]/45'
                      : 'bg-white/[0.02] border-white/[0.06] hover:border-white/20 hover:bg-white/[0.04]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-white truncate">{bot.name}</div>
                      <div className="text-[11px] text-[#6d8196] mt-0.5">
                        {bot.operator} ·{' '}
                        <span className={bot.category === 'search' ? 'text-emerald-400' : 'text-amber-300'}>
                          {bot.category === 'search' ? 'Search' : 'Training'}
                        </span>
                      </div>
                    </div>
                    <div className="text-right flex-shrink-0">
                      <div className="text-base font-extrabold font-mono text-rose-300 tabular-nums">
                        {bot.blockRatePct.toFixed(1)}%
                      </div>
                      <div className="text-[10px] text-[#6d8196] font-mono">
                        {bot.blockedCount} blocked
                      </div>
                    </div>
                  </div>
                  <div className="mt-2.5 h-1.5 rounded-full bg-white/[0.06] overflow-hidden">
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

        {/* Edge CDN Stack & Recent Changelog */}
        <section className="grid grid-cols-1 lg:grid-cols-12 gap-5 mb-6">
          <div className="lg:col-span-6 p-5 sm:p-6 rounded-2xl bg-white/[0.02] border border-white/[0.08]">
            <h2 className="text-base sm:text-lg font-extrabold text-white m-0">
              Edge CDN &amp; Protocol Stack
            </h2>
            <p className="text-xs text-[#6d8196] mt-0.5 mb-4">
              HTTP edge headers &amp; DNS AAAA reachability across {summary.cdnResolvedCount} resolved sites
            </p>

            <div className="space-y-3">
              {summary.cdnShare.slice(0, 6).map((cdn, idx) => (
                <div key={cdn.provider} className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-white">{cdn.provider}</span>
                    <span className="font-mono text-[#94a3b8] tabular-nums">
                      {cdn.count} sites ({cdn.sharePct.toFixed(1)}%)
                    </span>
                  </div>
                  <div className="h-1.5 rounded-full bg-white/[0.06] overflow-hidden">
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

            <div className="grid grid-cols-3 gap-3 mt-5 pt-4 border-t border-white/[0.06]">
              <div>
                <div className="text-[10px] uppercase tracking-wider text-[#6d8196] font-mono">HTTP/3</div>
                <div className="text-base font-bold font-mono text-[#82c8e5] mt-0.5 tabular-nums">
                  {summary.http3AdoptionPct.toFixed(1)}%
                </div>
              </div>
              <div>
                <div className="text-[10px] uppercase tracking-wider text-[#6d8196] font-mono">HSTS</div>
                <div className="text-base font-bold font-mono text-indigo-300 mt-0.5 tabular-nums">
                  {summary.hstsAdoptionPct.toFixed(1)}%
                </div>
              </div>
              <div>
                <div className="text-[10px] uppercase tracking-wider text-[#6d8196] font-mono">IPv6</div>
                <div className="text-base font-bold font-mono text-emerald-300 mt-0.5 tabular-nums">
                  {summary.ipv6AdoptionPct.toFixed(1)}%
                </div>
              </div>
            </div>
          </div>

          <div className="lg:col-span-6 p-5 sm:p-6 rounded-2xl bg-white/[0.02] border border-white/[0.08] flex flex-col">
            <h2 className="text-base sm:text-lg font-extrabold text-white m-0">
              Recent AI Policy Changelog
            </h2>
            <p className="text-xs text-[#6d8196] mt-0.5 mb-4">
              Automated SHA-256 diff log of robots.txt &amp; /llms.txt policy shifts
            </p>

            {changes.length > 0 ? (
              <div className="space-y-2 overflow-y-auto max-h-64 pr-1">
                {changes.slice(0, 12).map((ch) => (
                  <Link
                    key={ch.id}
                    href={`/sites/${ch.site_id}`}
                    className="block p-3 rounded-xl bg-white/[0.02] border border-white/[0.06] hover:border-[#82c8e5]/30 transition"
                  >
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-bold text-white">{ch.site_name}</span>
                      <span className="font-mono text-[10px] text-[#6d8196]">
                        {new Date(ch.changed_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}
                      </span>
                    </div>
                    <p className="text-xs text-[#94a3b8] mt-1 m-0">{ch.summary}</p>
                  </Link>
                ))}
              </div>
            ) : (
              <div className="flex-1 flex flex-col justify-center p-4 rounded-xl bg-white/[0.02] border border-dashed border-white/10 text-xs text-[#94a3b8] space-y-2">
                <div className="font-semibold text-white">Baseline Policy Snapshot Recorded</div>
                <p className="leading-relaxed m-0">
                  All {summary.auditedCount} origins now have SHA-256 policy hashes indexed. Future changes to <code className="text-[#82c8e5]">robots.txt</code> or <code className="text-[#82c8e5]">/llms.txt</code> will appear here automatically.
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

        {/* Weekly AI Policy & Traffic Digest Subscribe Strip */}
        <section className="p-4 sm:p-5 rounded-2xl bg-white/[0.02] border border-white/[0.08] flex flex-col md:flex-row md:items-center justify-between gap-4 mb-6">
          <div className="space-y-1 max-w-xl">
            <div className="text-[10px] font-mono font-bold uppercase tracking-wider text-[#82c8e5]">
              Monday Intelligence Briefing
            </div>
            <h3 className="text-sm sm:text-base font-extrabold text-white m-0">
              Weekly AI Policy &amp; Traffic Digest
            </h3>
            <p className="text-xs text-[#94a3b8] m-0">
              Get top global movers, robots.txt AI crawler shifts, and /llms.txt adoption stats delivered every Monday.
            </p>
            {digestStatus && (
              <p className={`text-xs m-0 pt-1 ${digestStatus.ok ? 'text-emerald-400' : 'text-rose-400'}`}>
                {digestStatus.msg}
              </p>
            )}
          </div>

          <form onSubmit={handleDigestSubmit} className="flex items-center gap-2 w-full md:max-w-sm flex-shrink-0">
            <input
              type="email"
              required
              value={digestEmail}
              onChange={(e) => setDigestEmail(e.target.value)}
              placeholder="you@company.com"
              className="flex-1 px-3.5 py-2 rounded-xl bg-[#040712] border border-white/15 focus:border-[#82c8e5]/60 focus:outline-none text-xs text-white"
            />
            <button
              type="submit"
              disabled={digestSubmitting}
              className="px-4 py-2 rounded-xl bg-white hover:bg-slate-200 disabled:opacity-50 text-[#02020a] text-xs font-bold transition-all cursor-pointer whitespace-nowrap"
            >
              {digestSubmitting ? 'Joining...' : 'Subscribe'}
            </button>
          </form>
        </section>

        {/* Contextual CiteRoute GEO Strip */}
        <section className="p-4 sm:p-5 rounded-2xl bg-gradient-to-r from-[#05AD98]/10 via-white/[0.02] to-[#82c8e5]/10 border border-[#05AD98]/25 flex items-center justify-between gap-4 flex-wrap mb-8">
          <div className="space-y-0.5">
            <div className="text-[10px] font-mono font-bold uppercase tracking-wider text-[#05AD98]">
              Deep Per-Domain AEO &amp; GEO Auditing
            </div>
            <p className="text-xs sm:text-sm text-[#cbd5e1] m-0">
              Need to inspect how AI answer engines crawl, cite, and retrieve your own domain outside the Global Top {summary.totalCatalogCount}?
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

        {/* Filterable & Paginated 200-Site Matrix */}
        <section aria-labelledby="ai-matrix-heading">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 mb-4">
            <div>
              <h2 id="ai-matrix-heading" className="text-lg sm:text-xl font-extrabold text-white m-0">
                Global Top {summary.totalCatalogCount} AI &amp; Edge Matrix
              </h2>
              <p className="text-xs text-[#6d8196] m-0 mt-0.5">
                Showing {totalItems} matching platform{totalItems !== 1 ? 's' : ''} · {ITEMS_PER_PAGE} per page
              </p>
            </div>
            {hasActiveFilters && (
              <button
                type="button"
                onClick={handleResetFilters}
                className="self-start sm:self-auto px-3 py-1.5 rounded-xl bg-white/[0.04] border border-white/10 text-xs font-semibold text-[#82c8e5] hover:bg-white/[0.08] transition-colors cursor-pointer"
              >
                Reset Filters ×
              </button>
            )}
          </div>

          {/* Filter Console (matches /status & homepage console styling) */}
          <div className="p-4 sm:p-5 rounded-2xl bg-white/[0.02] border border-white/[0.08] mb-4 space-y-3">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
              {/* Search input */}
              <div className="relative flex-1 max-w-xs">
                <input
                  type="text"
                  value={search}
                  onChange={(e) => handleSearchChange(e.target.value)}
                  placeholder={`Search ${rows.length} platforms...`}
                  aria-label="Filter matrix platforms"
                  className="w-full px-3.5 py-2 pl-9 rounded-xl bg-white/[0.04] border border-white/10 text-xs text-white placeholder-[#6d8196] focus:outline-none focus:border-[#82c8e5]/50"
                />
                <svg
                  className="w-3.5 h-3.5 text-[#82c8e5] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                  fill="none"
                  viewBox="0 0 24 24"
                  stroke="currentColor"
                >
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
                </svg>
              </div>

              {/* Policy Tier Pills + llms.txt + CDN Select */}
              <div className="flex items-center gap-1.5 flex-wrap" role="tablist" aria-label="Policy tiers">
                {tierTabs.map((tab) => {
                  const active = tierFilter === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => handleTierChange(tab.id)}
                      role="tab"
                      aria-selected={active}
                      className={`px-2.5 py-1.5 rounded-xl text-xs font-semibold transition-all cursor-pointer ${
                        active
                          ? tab.activeCls
                          : 'bg-white/[0.03] text-[#6d8196] border border-white/10 hover:bg-white/[0.06] hover:text-white'
                      }`}
                    >
                      {tab.label} ({tab.count})
                    </button>
                  );
                })}

                <button
                  type="button"
                  onClick={handleToggleLlms}
                  className={`px-2.5 py-1.5 rounded-xl text-xs font-semibold border transition-all cursor-pointer ${
                    llmsOnly
                      ? 'bg-[#82c8e5]/20 border-[#82c8e5]/40 text-[#82c8e5]'
                      : 'bg-white/[0.03] border-white/10 text-[#6d8196] hover:bg-white/[0.06] hover:text-white'
                  }`}
                >
                  /llms.txt ({summary.llmsTxtCount})
                </button>

                <select
                  value={cdnFilter}
                  onChange={(e) => handleCdnChange(e.target.value)}
                  aria-label="Filter by edge CDN"
                  className="px-2.5 py-1.5 rounded-xl bg-[#070b16] border border-white/10 text-xs text-white focus:outline-none focus:border-[#82c8e5]/40"
                >
                  <option value="all">All CDNs</option>
                  {cdnOptions.map((cdn) => (
                    <option key={cdn} value={cdn}>
                      {cdn}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Category Pills (matches Homepage & Status category bar) */}
            <div
              className="flex items-center gap-1.5 flex-wrap pt-3 border-t border-white/[0.06]"
              role="tablist"
              aria-label="Catalog categories"
            >
              {CATEGORIES.map((cat) => {
                const isActive = categoryFilter === cat.id;
                return (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => handleCategoryChange(cat.id)}
                    role="tab"
                    aria-selected={isActive}
                    className={`px-3 py-1.5 rounded-full text-xs font-semibold transition-all cursor-pointer ${
                      isActive
                        ? 'bg-[#0047ab] text-white border border-[#82c8e5]/40 shadow-[0_0_12px_rgba(0,71,171,0.35)]'
                        : 'bg-white/[0.03] text-[#6d8196] border border-white/10 hover:bg-white/[0.06] hover:text-white'
                    }`}
                  >
                    {cat.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Paginated Table or Empty State */}
          {displayedRows.length === 0 ? (
            <div className="p-10 rounded-2xl bg-white/[0.02] border border-white/[0.08] text-center">
              <p className="text-sm text-[#94a3b8] mb-3 m-0">
                No platforms match the current filter combination.
              </p>
              <button
                type="button"
                onClick={handleResetFilters}
                className="px-4 py-2 rounded-xl bg-[#82c8e5]/15 border border-[#82c8e5]/30 text-xs font-semibold text-[#82c8e5] hover:bg-[#82c8e5]/25 transition-colors cursor-pointer"
              >
                Clear all filters
              </button>
            </div>
          ) : (
            <div className="rounded-2xl bg-white/[0.02] border border-white/[0.08] overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-white/[0.06] text-[10px] font-mono uppercase tracking-wider text-[#6d8196] bg-white/[0.02]">
                      <th className="px-3.5 py-3">#</th>
                      <th className="px-3.5 py-3">Platform</th>
                      <th className="px-3 py-3">Policy</th>
                      <th className="px-2.5 py-3 text-center">llms.txt</th>
                      <th className="px-3 py-3">Edge CDN</th>
                      {AI_BOT_CATALOG.slice(0, 6).map((bot) => (
                        <th key={bot.id} className="px-2 py-3 text-center whitespace-nowrap">
                          {bot.name.replace('-Extended', '').replace('-ExternalAgent', '')}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {displayedRows.map((row) => {
                      const tier = row.aiPolicy?.policy_tier ?? 'Unknown';
                      const tierBadge = TIER_BADGE[tier];
                      return (
                        <tr
                          key={row.id}
                          className="border-b border-white/[0.04] last:border-0 hover:bg-white/[0.03] transition-colors"
                        >
                          <td className="px-3.5 py-2.5">
                            <span className="text-[10px] font-mono font-bold text-[#82c8e5] bg-[#82c8e5]/10 px-1.5 py-0.5 rounded tabular-nums">
                              #{row.rank}
                            </span>
                          </td>
                          <td className="px-3.5 py-2.5">
                            <Link href={`/sites/${row.id}`} className="flex items-center gap-2.5 group">
                              <div
                                className="w-8 h-8 rounded-xl flex items-center justify-center flex-shrink-0"
                                style={{
                                  backgroundColor: row.color === '#ffffff' ? '#18181b' : `${row.color}22`,
                                  border: `1px solid ${row.color}44`,
                                }}
                              >
                                <FaviconImage
                                  url={row.url}
                                  logo={row.logo}
                                  color={row.color}
                                  size={20}
                                  className="w-5 h-5 rounded object-contain"
                                />
                              </div>
                              <div className="min-w-0">
                                <div className="flex items-center gap-1.5">
                                  <div className="text-xs font-bold text-white group-hover:text-[#82c8e5] transition-colors truncate">
                                    {row.name}
                                  </div>
                                </div>
                                <div className="text-[10px] text-[#6d8196] font-mono truncate">
                                  {row.url.replace(/^https?:\/\//, '')}
                                </div>
                              </div>
                            </Link>
                            <div className="mt-1 pl-[42px]">
                              <WatchToggleButton targetId={row.id} compact />
                            </div>
                          </td>
                          <td className="px-3 py-2.5 whitespace-nowrap">
                            <span className={`inline-block text-[10px] font-mono font-bold px-2 py-0.5 rounded-full border ${tierBadge}`}>
                              {tier}
                            </span>
                          </td>
                          <td className="px-2.5 py-2.5 text-center text-xs font-mono">
                            {row.aiPolicy?.llms_txt_present ? (
                              <span className="text-emerald-400 font-bold">Yes</span>
                            ) : (
                              <span className="text-white/25">-</span>
                            )}
                          </td>
                          <td className="px-3 py-2.5 text-xs text-[#cbd5e1] whitespace-nowrap">
                            {row.edgeStack?.cdn_provider ?? 'Unknown'}
                          </td>
                          {AI_BOT_CATALOG.slice(0, 6).map((bot) => {
                            if (!row.aiPolicy || tier === 'Unknown') {
                              return (
                                <td key={bot.id} className="px-2 py-2.5 text-center text-[10px] font-mono text-white/25">
                                  ?
                                </td>
                              );
                            }
                            const st = normalizeBotStatus(row.aiPolicy.bot_rules[bot.id]);
                            const cell = BOT_CELL[st];
                            return (
                              <td key={bot.id} className="px-2 py-2.5 text-center">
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
            </div>
          )}

          {/* Shared Pagination Component (matches Homepage & /status) */}
          {totalPages > 1 && (
            <Pagination
              currentPage={validPage}
              totalPages={totalPages}
              onPageChange={handlePageChange}
              totalItems={totalItems}
              startIndex={startIndex}
              endIndex={endIndex}
            />
          )}
        </section>
      </main>
    </div>
  );
}
