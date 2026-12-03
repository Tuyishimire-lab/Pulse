import type { Metadata } from 'next';
import Link from 'next/link';
import NavHeader from '../components/NavHeader';
import FaviconImage from '../components/ui/FaviconImage';
import { SITE_COUNT } from '../data/sites';
import { computeCalibrationAccuracy, formatBaseline } from '../../lib/domainAudit';

export const revalidate = 86400;

export const metadata: Metadata = {
  title: 'Data, Methodology & Model Calibration Backtest | Pulse Traffic Index (PTI v2.1)',
  description:
    'Explore Pulse Traffic Index (PTI v2.1): multi-signal telemetry combining Cloudflare Radar, Tranco Top 2,500, Google CrUX, Open PageRank, RFC 9309 AI crawler audits, and empirical calibration backtests.',
  alternates: {
    canonical: 'https://www.pulstraffic.com/methodology',
  },
};

export default function MethodologyPage() {
  const backtest = computeCalibrationAccuracy();
  const jsonLd = {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'WebPage',
        name: 'Data, Methodology & Model Calibration Backtest | Pulse Traffic Index (PTI v2.1)',
        description:
          'Empirical model calibration backtests, confidence bounds, and multi-signal methodology behind Pulse.',
        url: 'https://www.pulstraffic.com/methodology',
      },
      {
        '@type': 'BreadcrumbList',
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: 'Pulse', item: 'https://www.pulstraffic.com' },
          { '@type': 'ListItem', position: 2, name: 'Data & Methodology', item: 'https://www.pulstraffic.com/methodology' },
        ],
      },
    ],
  };

  return (
    <div className="min-h-screen bg-[#02020a] text-white font-sans pb-16 overflow-x-hidden">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
      />
      <div className="mesh-gradient fixed inset-0 pointer-events-none z-0 opacity-60" />

      <NavHeader />

      <main className="relative z-10 max-w-5xl mx-auto px-4 sm:px-6 pt-8">
        {/* Breadcrumb */}
        <nav className="flex items-center gap-2 text-xs text-[#6d8196] mb-5" aria-label="Breadcrumb">
          <Link href="/" className="hover:text-white transition-colors">
            Pulse
          </Link>
          <span>/</span>
          <span className="text-[#82c8e5]">Data &amp; Methodology</span>
        </nav>

        {/* Hero Header */}
        <header className="p-6 sm:p-8 rounded-3xl border border-white/10 bg-gradient-to-br from-white/[0.04] via-[#070b16] to-[#04040c] mb-6 shadow-2xl">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div>
              <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full text-xs font-bold bg-[#82c8e5]/10 border border-[#82c8e5]/25 text-[#82c8e5] mb-3">
                <span className="w-2 h-2 rounded-full bg-[#82c8e5]" />
                <span>Pulse Traffic Index (PTI v2.1) · Open Telemetry Spec</span>
              </div>
              <h1 className="text-2xl sm:text-4xl font-extrabold tracking-tight m-0 bg-gradient-to-r from-white via-white to-[#82c8e5] bg-clip-text text-transparent">
                Data, Methodology &amp; Calibration
              </h1>
              <p className="text-xs sm:text-sm text-[#94a3b8] mt-2 max-w-2xl leading-relaxed m-0">
                Reproducible web-scale estimation fusing verified disclosures across {SITE_COUNT} flagship platforms, a 2,500-domain Tranco Tier-2 index, on-demand live audits, and empirical accuracy backtests.
              </p>
            </div>

            <div className="flex items-center gap-2 flex-shrink-0">
              <Link
                href="/developers"
                className="px-3.5 py-2 rounded-xl text-xs font-semibold bg-white/[0.04] border border-white/10 hover:bg-white/[0.08] text-white transition-all"
              >
                API &amp; MCP Docs
              </Link>
              <Link
                href="/domain"
                className="px-3.5 py-2 rounded-xl text-xs font-bold bg-[#0047ab] hover:bg-[#0056d2] border border-[#82c8e5]/30 text-white transition-all"
              >
                Domain Explorer →
              </Link>
            </div>
          </div>

          {/* 4-Card Summary KPIs */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mt-6 pt-6 border-t border-white/[0.06]">
            <div className="p-3.5 rounded-2xl bg-white/[0.02] border border-white/[0.06]">
              <span className="text-[10px] font-bold uppercase tracking-wider text-[#6d8196] block">
                Flagship Catalog
              </span>
              <div className="text-xl sm:text-2xl font-black text-white mt-1 tabular-nums">
                {SITE_COUNT} Sites
              </div>
              <span className="text-[11px] text-[#94a3b8] mt-0.5 block truncate">
                Daily Radar, CrUX &amp; AI policy
              </span>
            </div>

            <div className="p-3.5 rounded-2xl bg-white/[0.02] border border-white/[0.06]">
              <span className="text-[10px] font-bold uppercase tracking-wider text-[#6d8196] block">
                Tier 2 Global Index
              </span>
              <div className="text-xl sm:text-2xl font-black text-[#82c8e5] mt-1 tabular-nums">
                2,500+
              </div>
              <span className="text-[11px] text-[#94a3b8] mt-0.5 block truncate">
                Tranco composite + /domain audits
              </span>
            </div>

            <div className="p-3.5 rounded-2xl bg-white/[0.02] border border-white/[0.06]">
              <span className="text-[10px] font-bold uppercase tracking-wider text-[#6d8196] block">
                Median Abs Error
              </span>
              <div className="text-xl sm:text-2xl font-black text-emerald-400 mt-1 tabular-nums">
                ±{backtest.medianAbsPctError.toFixed(1)}%
              </div>
              <span className="text-[11px] text-[#94a3b8] mt-0.5 block truncate">
                Across {backtest.sampleSize} disclosed anchors
              </span>
            </div>

            <div className="p-3.5 rounded-2xl bg-white/[0.02] border border-white/[0.06]">
              <span className="text-[10px] font-bold uppercase tracking-wider text-[#6d8196] block">
                Band Hit Rate
              </span>
              <div className="text-xl sm:text-2xl font-black text-white mt-1 tabular-nums">
                {backtest.bandHitRatePct.toFixed(0)}%
              </div>
              <span className="text-[11px] text-[#94a3b8] mt-0.5 block truncate">
                Within declared confidence bounds
              </span>
            </div>
          </div>
        </header>

        {/* Empirical Calibration Backtest Table */}
        <section
          className="p-5 sm:p-6 rounded-2xl bg-white/[0.02] border border-white/[0.08] mb-6"
          aria-label="Empirical Model Calibration Backtest"
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-4">
            <div>
              <h2 className="text-base sm:text-lg font-extrabold text-white m-0">
                1. Empirical Calibration &amp; Backtest Verification
              </h2>
              <p className="text-xs text-[#94a3b8] mt-1 mb-0">
                Every model anchor in PTI v2.1 is audited against public server telemetry, SEC filings, and Wikimedia disclosures. Mean absolute error: <span className="text-white font-semibold">{backtest.meanAbsPctError.toFixed(1)}%</span>.
              </p>
            </div>
            <span className="text-[11px] font-mono text-[#82c8e5] px-2.5 py-1 rounded-full bg-[#82c8e5]/10 border border-[#82c8e5]/25 self-start sm:self-auto">
              {backtest.sampleSize} Ground-Truth Anchors
            </span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-white/[0.08] text-[10px] uppercase tracking-wider text-[#6d8196]">
                  <th className="py-2.5 pr-3 font-bold">Anchor Platform</th>
                  <th className="py-2.5 pr-3 font-bold">Rank</th>
                  <th className="py-2.5 pr-3 font-bold">Public Reference</th>
                  <th className="py-2.5 pr-3 font-bold">Pulse PTI Model</th>
                  <th className="py-2.5 pr-3 font-bold">Variance</th>
                  <th className="py-2.5 pr-3 font-bold">Band Status</th>
                  <th className="py-2.5 font-bold">Disclosure Source</th>
                </tr>
              </thead>
              <tbody>
                {backtest.rows.map((row) => (
                  <tr
                    key={row.siteId}
                    className="border-b border-white/[0.04] hover:bg-white/[0.025] transition-colors"
                  >
                    <td className="py-2.5 pr-3">
                      <Link href={`/sites/${row.siteId}`} className="flex items-center gap-2.5 group">
                        <div className="w-8 h-8 rounded-xl bg-white/[0.04] border border-white/10 flex items-center justify-center flex-shrink-0">
                          <FaviconImage
                            url={`https://${row.domain}`}
                            logo={row.name.slice(0, 2).toUpperCase()}
                            color="#82c8e5"
                            size={20}
                            className="w-5 h-5 rounded object-contain"
                          />
                        </div>
                        <span className="text-xs font-bold text-white group-hover:text-[#82c8e5] transition-colors">
                          {row.name}
                        </span>
                      </Link>
                    </td>
                    <td className="py-2.5 pr-3 font-mono text-xs text-[#94a3b8]">#{row.rank}</td>
                    <td className="py-2.5 pr-3 font-mono text-xs text-white/80">
                      {formatBaseline(row.referenceMonthly)}
                    </td>
                    <td className="py-2.5 pr-3 font-mono text-xs text-[#82c8e5]">
                      {formatBaseline(row.ptiEstimateMonthly)}
                    </td>
                    <td className="py-2.5 pr-3 font-mono text-xs text-white/90">
                      {row.signedPctError >= 0 ? `+${row.signedPctError.toFixed(1)}%` : `${row.signedPctError.toFixed(1)}%`}
                    </td>
                    <td className="py-2.5 pr-3">
                      <span
                        className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                          row.withinConfidenceBand
                            ? 'bg-emerald-500/10 text-emerald-300 border-emerald-500/30'
                            : 'bg-amber-500/10 text-amber-300 border-amber-500/30'
                        }`}
                      >
                        {row.withinConfidenceBand ? `Within ±${row.marginPercent}%` : `Outside ±${row.marginPercent}%`}
                      </span>
                    </td>
                    <td className="py-2.5 text-[11px] text-[#94a3b8] max-w-xs">{row.sourceLabel}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        {/* Architecture & Multi-Signal Pipeline */}
        <section className="p-5 sm:p-6 rounded-2xl bg-white/[0.02] border border-white/[0.08] mb-6 space-y-4">
          <h2 className="text-base sm:text-lg font-extrabold text-white m-0">
            2. Multi-Signal Ingestion &amp; Tiered Architecture
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="p-4 rounded-xl bg-white/[0.03] border border-white/10">
              <div className="text-xs font-bold text-[#82c8e5] uppercase mb-1">Signal 1a · Cloudflare Radar</div>
              <div className="text-xs text-[#cbd5e1] leading-relaxed">
                Real-time DNS query mass analytics across Cloudflare&apos;s global 1.1.1.1 resolver network, modulating daily platform velocity within clamped ±15% bounds.
              </div>
            </div>
            <div className="p-4 rounded-xl bg-white/[0.03] border border-white/10">
              <div className="text-xs font-bold text-[#82c8e5] uppercase mb-1">Signal 1b · Tranco 30-Day Index</div>
              <div className="text-xs text-[#cbd5e1] leading-relaxed">
                Research-grade composite ranking (Cloudflare Radar, Cisco Umbrella, Majestic, Farsight &amp; CrUX) powering both our {SITE_COUNT} flagship anchors and our Tier-2 Top 2,500 directory.
              </div>
            </div>
            <div className="p-4 rounded-xl bg-white/[0.03] border border-white/10">
              <div className="text-xs font-bold text-[#82c8e5] uppercase mb-1">Signal 2 · Google CrUX &amp; Edge Stack</div>
              <div className="text-xs text-[#cbd5e1] leading-relaxed">
                28-day field Core Web Vitals (LCP, INP, CLS, TTFB) combined with HTTP/3 Alt-Svc, HSTS, IPv6, and CDN provider header fingerprinting.
              </div>
            </div>
            <div className="p-4 rounded-xl bg-white/[0.03] border border-white/10">
              <div className="text-xs font-bold text-[#82c8e5] uppercase mb-1">Signal 3 · RFC 9309 AI Crawler &amp; OpenPageRank</div>
              <div className="text-xs text-[#cbd5e1] leading-relaxed">
                Daily <code className="text-[#82c8e5]">robots.txt</code> evaluation across 9 AI bots, <code className="text-[#82c8e5]">/llms.txt</code> validation, plus OpenPageRank authority fallback for long-tail <code className="text-[#82c8e5]">/domain/[hostname]</code> audits.
              </div>
            </div>
          </div>

          <div className="p-4 rounded-xl bg-[#040712] border border-white/10 text-xs font-mono text-[#82c8e5] space-y-1">
            <div>Tier 1 (Ranks 1-{SITE_COUNT}): Base Rate = Calibrated Baseline / 2,628,000 sec × Clamped Radar Modulator [0.85, 1.15]</div>
            <div>Tier 2 &amp; On-Demand (Ranks 201+): Monthly = 85,000,000,000 / Rank^(0.92 + 0.012 × log10(max(10, Rank)))</div>
          </div>
        </section>

        {/* Confidence Bands & Open Data */}
        <section className="grid grid-cols-1 md:grid-cols-2 gap-6 mb-6">
          <div className="p-5 sm:p-6 rounded-2xl bg-white/[0.02] border border-white/[0.08] space-y-3">
            <h2 className="text-base font-extrabold text-white m-0">
              3. Tiered Confidence Bounds
            </h2>
            <p className="text-xs text-[#94a3b8] m-0 leading-relaxed">
              Pulse reports explicit rank-tiered uncertainty intervals instead of pretending single-point estimates are exact server logs:
            </p>
            <div className="space-y-2.5">
              <div className="p-3 rounded-xl bg-white/[0.03] border border-emerald-500/20">
                <div className="text-xs font-bold text-emerald-400">High Confidence (±9%) · Ranks #1–#15</div>
                <div className="text-[11px] text-white/75 mt-0.5">Backed by high-density Cloudflare Radar DNS volume and public filings.</div>
              </div>
              <div className="p-3 rounded-xl bg-white/[0.03] border border-blue-500/20">
                <div className="text-xs font-bold text-blue-400">Moderate Confidence (±21%) · Ranks #16–#50</div>
                <div className="text-[11px] text-white/75 mt-0.5">Stabilized by Tranco consensus and OpenPageRank authority anchors.</div>
              </div>
              <div className="p-3 rounded-xl bg-white/[0.03] border border-white/10">
                <div className="text-xs font-bold text-slate-300">Modeled Velocity (±34%) · Ranks #51+</div>
                <div className="text-[11px] text-white/75 mt-0.5">Zipf extrapolation with CrUX &amp; Tranco rank convergence checks.</div>
              </div>
            </div>
          </div>

          <div className="p-5 sm:p-6 rounded-2xl bg-white/[0.02] border border-white/[0.08] space-y-3 flex flex-col justify-between">
            <div className="space-y-3">
              <h2 className="text-base font-extrabold text-white m-0">
                4. Open Data, REST API &amp; Agent Access
              </h2>
              <p className="text-xs text-[#94a3b8] m-0 leading-relaxed">
                Every dataset on Pulse is openly queryable without API keys via CORS-enabled REST v1 JSON endpoints, OpenAPI 3.1, and our Streamable-HTTP MCP server for AI agents.
              </p>
              <ul className="space-y-1.5 text-xs text-[#cbd5e1] pl-4 m-0">
                <li>
                  <a href="/api/v1/openapi.json" className="text-[#82c8e5] hover:underline font-mono">
                    /api/v1/openapi.json
                  </a>{' '}
                  — OpenAPI 3.1.0 machine specification
                </li>
                <li>
                  <Link href="/developers" className="text-[#82c8e5] hover:underline font-mono">
                    /api/mcp
                  </Link>{' '}
                  — Remote Streamable-HTTP MCP endpoint (7 tools)
                </li>
                <li>
                  <Link href="/ai-index" className="text-[#82c8e5] hover:underline font-mono">
                    /ai-index
                  </Link>{' '}
                  — Daily RFC 9309 AI crawler &amp; Edge CDN observatory
                </li>
                <li>
                  <Link href="/domain" className="text-[#82c8e5] hover:underline font-mono">
                    /domain
                  </Link>{' '}
                  — Top 2,500 Tranco directory &amp; on-demand audits
                </li>
              </ul>
            </div>

            <div className="pt-3 border-t border-white/[0.06] text-[11px] text-[#6d8196]">
              Last calibrated: December 2026 · Pulse Traffic Index v2.1 · www.pulstraffic.com
            </div>
          </div>
        </section>
      </main>
    </div>
  );
}
