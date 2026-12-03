'use client';

import React, { useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import NavHeader from '../components/NavHeader';
import FaviconImage from '../components/ui/FaviconImage';
import Pagination from '../components/ui/Pagination';
import { cleanDomain, isValidPublicHostname } from '../../lib/domainAudit';
import type {
  GlobalDomainDirectoryRow,
  RecentAuditedDomainSummary,
} from '../../lib/auditDomainLive';
import type { PolicyTier } from '../../lib/aiPolicyMetrics';

interface Props {
  initialItems: GlobalDomainDirectoryRow[];
  initialTotal: number;
  initialTotalPages: number;
  listDate: string | null;
  auditedCount: number;
  recentAudits: RecentAuditedDomainSummary[];
}

const ITEMS_PER_PAGE = 25;

const SAMPLE_AUDIT_DOMAINS = ['mistral.ai', 'supabase.com', 'bbc.co.uk', 'vercel.com'];

const TIER_BADGE: Record<PolicyTier, string> = {
  Open: 'bg-emerald-500/10 text-emerald-300 border-emerald-500/30',
  Selective: 'bg-amber-500/10 text-amber-300 border-amber-500/30',
  Restrictive: 'bg-rose-500/10 text-rose-300 border-rose-500/30',
  Unknown: 'bg-slate-500/10 text-slate-300 border-slate-400/25',
};

export default function DomainHubClient({
  initialItems,
  initialTotal,
  initialTotalPages,
  listDate,
  auditedCount,
  recentAudits,
}: Props) {
  const router = useRouter();
  const [auditInput, setAuditInput] = useState('');
  const [auditError, setAuditError] = useState<string | null>(null);
  const [isNavigatingAudit, setIsNavigatingAudit] = useState(false);

  const [items, setItems] = useState<GlobalDomainDirectoryRow[]>(initialItems);
  const [total, setTotal] = useState<number>(initialTotal);
  const [totalPages, setTotalPages] = useState<number>(initialTotalPages);
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [searchQuery, setSearchQuery] = useState('');
  const [flagshipOnly, setFlagshipOnly] = useState(false);
  const [isLoadingTable, setIsLoadingTable] = useState(false);

  const abortRef = useRef<AbortController | null>(null);
  const searchDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const fetchDirectoryPage = async (nextQ: string, nextPage: number, nextFlagshipOnly: boolean) => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setIsLoadingTable(true);
    try {
      const qs = new URLSearchParams({
        page: String(nextPage),
        limit: String(ITEMS_PER_PAGE),
      });
      if (nextQ.trim()) qs.set('q', nextQ.trim());
      if (nextFlagshipOnly) qs.set('flagship_only', 'true');

      const res = await fetch(`/api/v1/domains?${qs.toString()}`, {
        signal: controller.signal,
      });
      if (!res.ok) return;
      const json = (await res.json()) as {
        data?: { domains?: GlobalDomainDirectoryRow[] };
        meta?: { total?: number; page?: number; totalPages?: number };
      };
      if (json.data?.domains) {
        setItems(json.data.domains);
        setTotal(Number(json.meta?.total ?? json.data.domains.length));
        setCurrentPage(Number(json.meta?.page ?? nextPage));
        setTotalPages(Number(json.meta?.totalPages ?? 1));
      }
    } catch (err) {
      if ((err as { name?: string })?.name !== 'AbortError') {
        // Keep current list on transient failure
      }
    } finally {
      if (abortRef.current === controller) {
        setIsLoadingTable(false);
      }
    }
  };

  const handleAuditSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = cleanDomain(auditInput);
    if (!isValidPublicHostname(auditInput)) {
      setAuditError('Enter a valid public domain (e.g. mistral.ai, bbc.co.uk). Private/localhost targets are blocked.');
      return;
    }
    setAuditError(null);
    setIsNavigatingAudit(true);
    router.push(`/domain/${encodeURIComponent(cleaned)}`);
  };

  const handleSearchChange = (value: string) => {
    setSearchQuery(value);
    setCurrentPage(1);
    if (searchDebounceRef.current) {
      clearTimeout(searchDebounceRef.current);
    }
    searchDebounceRef.current = setTimeout(() => {
      void fetchDirectoryPage(value, 1, flagshipOnly);
    }, 220);
  };

  const handleToggleFlagship = () => {
    const next = !flagshipOnly;
    setFlagshipOnly(next);
    setCurrentPage(1);
    void fetchDirectoryPage(searchQuery, 1, next);
  };

  const handlePageChange = (page: number) => {
    setCurrentPage(page);
    void fetchDirectoryPage(searchQuery, page, flagshipOnly);
  };

  const startIndex = (currentPage - 1) * ITEMS_PER_PAGE;
  const endIndex = startIndex + items.length;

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
          <span className="text-[#82c8e5]">Global Domain Explorer</span>
        </nav>

        {/* Hero Banner + On-Demand Live Audit Bar + 4 KPI Cards */}
        <header className="p-6 sm:p-8 rounded-3xl border border-white/10 bg-gradient-to-br from-white/[0.04] via-[#070b16] to-[#04040c] mb-6 shadow-2xl">
          <div className="flex flex-col md:flex-row md:items-start justify-between gap-4">
            <div>
              <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full text-xs font-bold bg-[#82c8e5]/10 border border-[#82c8e5]/25 text-[#82c8e5] mb-3">
                <span className="w-2 h-2 rounded-full bg-[#82c8e5] animate-pulse" />
                <span>Tier 2 Global Index · 2,500+ Domains + Live Audits</span>
              </div>
              <h1 className="text-2xl sm:text-4xl font-extrabold tracking-tight m-0 bg-gradient-to-r from-white via-white to-[#82c8e5] bg-clip-text text-transparent">
                Global Domain Explorer &amp; Live Audit
              </h1>
              <p className="text-xs sm:text-sm text-[#94a3b8] mt-2 max-w-2xl leading-relaxed m-0">
                Browse the top {initialTotal.toLocaleString()} Tranco-ranked domains worldwide or run a persistent, shareable traffic,{' '}
                <code className="text-[#82c8e5]">robots.txt</code> AI crawler policy, <code className="text-[#82c8e5]">/llms.txt</code>, and edge CDN audit for any public hostname.
              </p>
            </div>

            <div className="flex flex-col items-start md:items-end gap-2 flex-shrink-0">
              <div className="flex items-center gap-2">
                <a
                  href="/api/v1/domains?page=1&limit=25"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-3 py-1.5 rounded-xl text-xs font-mono font-semibold bg-white/[0.03] border border-white/10 hover:bg-white/[0.07] hover:border-white/20 text-[#82c8e5] transition-all"
                >
                  JSON API ↗
                </a>
                <Link
                  href="/developers"
                  className="px-3 py-1.5 rounded-xl text-xs font-semibold bg-white/[0.03] border border-white/10 hover:bg-white/[0.07] hover:border-white/20 text-white transition-all"
                >
                  MCP Tool
                </Link>
              </div>
              <span className="text-[11px] text-[#6d8196] font-mono">
                {listDate ? `Tranco snapshot ${listDate}` : 'Live Tier-2 Catalog'}
              </span>
            </div>
          </div>

          {/* Instant On-Demand Domain Audit Bar */}
          <form onSubmit={handleAuditSubmit} className="mt-6">
            <label htmlFor="audit-domain-input" className="sr-only">
              Audit any public domain
            </label>
            <div className="flex flex-col sm:flex-row gap-2.5">
              <div className="relative flex-1">
                <input
                  id="audit-domain-input"
                  type="text"
                  value={auditInput}
                  onChange={(e) => {
                    setAuditInput(e.target.value);
                    if (auditError) setAuditError(null);
                  }}
                  placeholder="Enter any domain to audit live (e.g. mistral.ai, supabase.com, bbc.co.uk)..."
                  className="w-full px-4 py-3 rounded-2xl bg-[#03050c]/90 border border-white/15 focus:border-[#82c8e5]/60 focus:outline-none text-sm text-white placeholder-[#6d8196] font-mono"
                />
              </div>
              <button
                type="submit"
                disabled={isNavigatingAudit || !auditInput.trim()}
                className="px-5 py-3 rounded-2xl text-xs sm:text-sm font-bold bg-[#0047ab] hover:bg-[#0056d2] border border-[#82c8e5]/30 text-white transition-all cursor-pointer disabled:opacity-50 whitespace-nowrap"
              >
                {isNavigatingAudit ? 'Running Live Audit...' : 'Audit Domain Live →'}
              </button>
            </div>
            {auditError && (
              <p className="text-xs text-rose-400 mt-2 mb-0">{auditError}</p>
            )}
            <div className="flex items-center gap-2 flex-wrap mt-3">
              <span className="text-[11px] text-[#6d8196]">Try live audit:</span>
              {SAMPLE_AUDIT_DOMAINS.map((sample) => (
                <Link
                  key={sample}
                  href={`/domain/${sample}`}
                  className="px-2.5 py-1 rounded-full text-[11px] font-mono bg-white/[0.03] border border-white/10 text-[#82c8e5] hover:bg-white/[0.08] hover:border-[#82c8e5]/40 transition-all"
                >
                  {sample}
                </Link>
              ))}
            </div>
          </form>

          {/* Nested 4 KPI Cards */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mt-6 pt-6 border-t border-white/[0.06]">
            <div className="p-3.5 rounded-2xl bg-white/[0.02] border border-white/[0.06]">
              <span className="text-[10px] font-bold uppercase tracking-wider text-[#6d8196] block">
                Tier 1 Flagship
              </span>
              <div className="text-xl sm:text-2xl font-black text-white mt-1 tabular-nums">
                200
              </div>
              <span className="text-[11px] text-[#94a3b8] mt-0.5 block truncate">
                Full daily CrUX &amp; Radar
              </span>
            </div>

            <div className="p-3.5 rounded-2xl bg-white/[0.02] border border-white/[0.06]">
              <span className="text-[10px] font-bold uppercase tracking-wider text-[#6d8196] block">
                Tier 2 Global Index
              </span>
              <div className="text-xl sm:text-2xl font-black text-[#82c8e5] mt-1 tabular-nums">
                {initialTotal.toLocaleString()}
              </div>
              <span className="text-[11px] text-[#94a3b8] mt-0.5 block truncate">
                Tranco 30d calibrated ranks
              </span>
            </div>

            <div className="p-3.5 rounded-2xl bg-white/[0.02] border border-white/[0.06]">
              <span className="text-[10px] font-bold uppercase tracking-wider text-[#6d8196] block">
                Live Audits Saved
              </span>
              <div className="text-xl sm:text-2xl font-black text-emerald-400 mt-1 tabular-nums">
                {auditedCount.toLocaleString()}
              </div>
              <span className="text-[11px] text-[#94a3b8] mt-0.5 block truncate">
                Persistent /domain dossiers
              </span>
            </div>

            <div className="p-3.5 rounded-2xl bg-white/[0.02] border border-white/[0.06]">
              <span className="text-[10px] font-bold uppercase tracking-wider text-[#6d8196] block">
                Probe Vectors
              </span>
              <div className="text-base sm:text-lg font-black text-white mt-1.5 leading-snug">
                Traffic · AI · CDN
              </div>
              <span className="text-[11px] text-[#94a3b8] mt-0.5 block truncate">
                RFC 9309, HTTP/3 &amp; Zipf
              </span>
            </div>
          </div>
        </header>

        {/* Recently Audited Domains Strip */}
        {recentAudits.length > 0 && (
          <section className="p-5 sm:p-6 rounded-2xl bg-white/[0.02] border border-white/[0.08] mb-6" aria-label="Recently Audited Domains">
            <div className="flex items-center justify-between gap-2 mb-3">
              <h2 className="text-sm sm:text-base font-extrabold text-white m-0">
                Recently Audited Dossiers
              </h2>
              <span className="text-[11px] text-[#6d8196]">Cached 24h · Shareable permalinks</span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
              {recentAudits.map((item) => (
                <Link
                  key={item.domain}
                  href={`/domain/${encodeURIComponent(item.domain)}`}
                  className="flex items-center justify-between gap-3 p-3 rounded-xl bg-white/[0.02] border border-white/[0.06] hover:bg-white/[0.05] hover:border-white/15 transition-all"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div
                      className="w-8 h-8 rounded-xl flex items-center justify-center border border-white/10 flex-shrink-0"
                      style={{ backgroundColor: `${item.color}18` }}
                    >
                      <FaviconImage
                        url={`https://${item.domain}`}
                        logo={item.name.slice(0, 2).toUpperCase()}
                        color={item.color}
                        size={20}
                        className="w-5 h-5 rounded object-contain"
                      />
                    </div>
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-white truncate">{item.domain}</div>
                      <div className="text-[11px] text-[#6d8196] truncate">
                        {item.baseline} · {item.cdnProvider}
                      </div>
                    </div>
                  </div>
                  <span
                    className={`px-2 py-0.5 rounded-full text-[10px] font-bold border flex-shrink-0 ${
                      TIER_BADGE[item.policyTier]
                    }`}
                  >
                    {item.policyTier}
                  </span>
                </Link>
              ))}
            </div>
          </section>
        )}

        {/* Paginated Global Top 2,500 Tranco Index */}
        <section className="p-5 sm:p-6 rounded-2xl bg-white/[0.02] border border-white/[0.08]" aria-label="Global Top 2,500 Directory">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
            <div>
              <h2 className="text-base sm:text-lg font-extrabold text-white m-0">
                Global Top {initialTotal.toLocaleString()} Tranco Directory
              </h2>
              <p className="text-xs text-[#94a3b8] mt-0.5 mb-0">
                Ranked 30-day multi-source web footprint with instant deep audit links.
              </p>
            </div>

            <div className="flex items-center gap-2 flex-wrap">
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => handleSearchChange(e.target.value)}
                placeholder="Filter domains (e.g. shopify, openai)..."
                aria-label="Filter Global Domain Index"
                className="px-3.5 py-2 rounded-xl bg-white/[0.03] border border-white/10 focus:border-[#82c8e5]/50 focus:outline-none text-xs text-white placeholder-[#6d8196] w-56"
              />
              <button
                type="button"
                onClick={handleToggleFlagship}
                className={`px-3 py-2 rounded-xl text-xs font-semibold border transition-all cursor-pointer ${
                  flagshipOnly
                    ? 'bg-[#0047ab] text-white border-[#82c8e5]/40'
                    : 'bg-white/[0.03] text-[#94a3b8] border-white/10 hover:text-white hover:bg-white/[0.06]'
                }`}
              >
                Flagship Top 200 Only
              </button>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-white/[0.08] text-[10px] uppercase tracking-wider text-[#6d8196]">
                  <th className="py-2.5 pr-3 font-bold">Tranco #</th>
                  <th className="py-2.5 pr-3 font-bold">Domain</th>
                  <th className="py-2.5 pr-3 font-bold">Est. Monthly Visits</th>
                  <th className="py-2.5 pr-3 font-bold">Velocity</th>
                  <th className="py-2.5 pr-3 font-bold">Coverage Tier</th>
                  <th className="py-2.5 text-right font-bold">Inspect</th>
                </tr>
              </thead>
              <tbody className={isLoadingTable ? 'opacity-60 transition-opacity' : ''}>
                {items.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-10 text-center text-xs text-[#6d8196]">
                      No domains matched &ldquo;{searchQuery}&rdquo; in the Tier-2 index.{' '}
                      {isValidPublicHostname(searchQuery) && (
                        <Link
                          href={`/domain/${encodeURIComponent(cleanDomain(searchQuery))}`}
                          className="text-[#82c8e5] hover:underline font-semibold ml-1"
                        >
                          Audit {cleanDomain(searchQuery)} live →
                        </Link>
                      )}
                    </td>
                  </tr>
                ) : (
                  items.map((row) => (
                    <tr
                      key={row.domain}
                      className="border-b border-white/[0.04] hover:bg-white/[0.025] transition-colors"
                    >
                      <td className="py-2.5 pr-3 font-mono text-xs text-[#94a3b8] tabular-nums">
                        #{row.trancoRank.toLocaleString()}
                      </td>
                      <td className="py-2.5 pr-3">
                        <Link
                          href={
                            row.catalogSiteId
                              ? `/sites/${row.catalogSiteId}`
                              : `/domain/${encodeURIComponent(row.domain)}`
                          }
                          className="flex items-center gap-2.5 group"
                        >
                          <div className="w-8 h-8 rounded-xl bg-white/[0.04] border border-white/10 flex items-center justify-center flex-shrink-0">
                            <FaviconImage
                              url={`https://${row.domain}`}
                              logo={row.domain.slice(0, 2).toUpperCase()}
                              color="#82c8e5"
                              size={20}
                              className="w-5 h-5 rounded object-contain"
                            />
                          </div>
                          <span className="text-xs sm:text-sm font-bold text-white group-hover:text-[#82c8e5] transition-colors truncate">
                            {row.domain}
                          </span>
                        </Link>
                      </td>
                      <td className="py-2.5 pr-3 text-xs font-mono text-white/90 tabular-nums">
                        {row.baseline}
                      </td>
                      <td className="py-2.5 pr-3 text-xs font-mono text-[#82c8e5] tabular-nums">
                        {row.estimatedRate.toLocaleString()} req/s
                      </td>
                      <td className="py-2.5 pr-3">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          {row.catalogSiteId ? (
                            <Link
                              href={`/sites/${row.catalogSiteId}`}
                              className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/10 text-emerald-300 border border-emerald-500/30 hover:bg-emerald-500/20"
                            >
                              Tier 1 · Flagship
                            </Link>
                          ) : (
                            <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold bg-white/[0.04] text-[#94a3b8] border border-white/10">
                              Tier 2 · Tranco
                            </span>
                          )}
                          {row.policyTier && row.policyTier !== 'Unknown' && (
                            <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold border ${TIER_BADGE[row.policyTier]}`}>
                              AI: {row.policyTier}
                            </span>
                          )}
                          {row.cdnProvider && row.cdnProvider !== 'Unknown' && (
                            <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-mono bg-white/[0.03] text-[#82c8e5] border border-white/10">
                              {row.cdnProvider}
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="py-2.5 text-right">
                        <Link
                          href={`/domain/${encodeURIComponent(row.domain)}`}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-white/[0.04] hover:bg-[#0047ab] border border-white/10 hover:border-[#82c8e5]/40 text-white transition-all"
                        >
                          Audit →
                        </Link>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          <Pagination
            currentPage={currentPage}
            totalPages={totalPages}
            onPageChange={handlePageChange}
            totalItems={total}
            startIndex={startIndex}
            endIndex={endIndex}
          />
        </section>
      </main>
    </div>
  );
}
