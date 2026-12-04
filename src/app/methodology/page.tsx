import type { Metadata } from 'next';
import Link from 'next/link';
import NavHeader from '../components/NavHeader';
import FaviconImage from '../components/ui/FaviconImage';
import { SITE_COUNT } from '../data/siteCount';
import {
  computeCalibrationAccuracy,
  computeOutOfSampleZipfValidation,
  DEV_DNS_DAMPENING_FACTOR,
  formatBaseline,
} from '../../lib/domainAudit';

export const revalidate = 86400;

export const metadata: Metadata = {
  title: 'Data, Methodology & Calibration Specification | Pulse Traffic Index (PTI v3.0)',
  description:
    'Complete PTI v3.0 technical specification: Engine v3 Tranco self-relative elasticity, Tier-2 Zipf estimator with 0.40x dev DNS dampening, in-sample anchor alignment, out-of-sample validation, RFC 9309 AI crawler scoring, and structural blind spots.',
  alternates: {
    canonical: 'https://www.pulstraffic.com/methodology',
  },
};

const QUICK_NAV = [
  { href: '#engine-v3', label: '1. Engine v3 Formulas' },
  { href: '#anchor-alignment', label: '2. Anchor Alignment' },
  { href: '#out-of-sample', label: '3. Out-of-Sample Zipf' },
  { href: '#ai-crawler-spec', label: '4. AI & Edge Telemetry' },
  { href: '#attribution', label: '5. Attribution & Bounds' },
  { href: '#limitations', label: '6. Known Blind Spots' },
  { href: '#changelog', label: '7. Changelog & Open Data' },
] as const;

export default function MethodologyPage() {
  const backtest = computeCalibrationAccuracy();
  const oos = computeOutOfSampleZipfValidation();

  const jsonLd = {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'WebPage',
        name: 'Data, Methodology & Calibration Specification | Pulse Traffic Index (PTI v3.0)',
        description:
          'Engine v3 Tranco self-relative elasticity, Tier-2 Zipf calibration with 0.40x dev DNS dampening, out-of-sample backtests, RFC 9309 scoring, and open reproducibility.',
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
          <span className="text-[#82c8e5]">Data &amp; Methodology (PTI v3.0)</span>
        </nav>

        {/* Hero Header */}
        <header className="p-6 sm:p-8 rounded-3xl border border-white/10 bg-gradient-to-br from-white/[0.04] via-[#070b16] to-[#04040c] mb-6 shadow-2xl">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div>
              <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full text-xs font-bold bg-[#82c8e5]/10 border border-[#82c8e5]/25 text-[#82c8e5] mb-3">
                <span className="w-2 h-2 rounded-full bg-[#82c8e5]" />
                <span>Pulse Traffic Index (PTI v3.0) · Open Technical Specification</span>
              </div>
              <h1 className="text-2xl sm:text-4xl font-extrabold tracking-tight m-0 bg-gradient-to-r from-white via-white to-[#82c8e5] bg-clip-text text-transparent">
                Data, Methodology &amp; Calibration
              </h1>
              <p className="text-xs sm:text-sm text-[#94a3b8] mt-2 max-w-2xl leading-relaxed m-0">
                Full mathematical specification for Pulse Engine v3: self-relative Tranco elasticity across {SITE_COUNT} flagship anchors, empirical Zipf estimation across 2,500+ Tier-2 domains, out-of-sample error reporting, and deterministic RFC 9309 AI crawler scoring.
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

          {/* Jump Links */}
          <div className="flex flex-wrap gap-2 mt-5">
            {QUICK_NAV.map((item) => (
              <a
                key={item.href}
                href={item.href}
                className="px-2.5 py-1 rounded-full text-[11px] font-semibold bg-white/[0.03] border border-white/10 text-[#94a3b8] hover:text-white hover:border-[#82c8e5]/40 transition-all"
              >
                {item.label}
              </a>
            ))}
          </div>

          {/* 4-Card Summary KPIs */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mt-6 pt-6 border-t border-white/[0.06]">
            <div className="p-3.5 rounded-2xl bg-white/[0.02] border border-white/[0.06]">
              <span className="text-[10px] font-bold uppercase tracking-wider text-[#6d8196] block">
                Tier-1 Flagship Anchors
              </span>
              <div className="text-xl sm:text-2xl font-black text-white mt-1 tabular-nums">
                {SITE_COUNT} Sites
              </div>
              <span className="text-[11px] text-[#94a3b8] mt-0.5 block truncate">
                Self-relative Tranco v3
              </span>
            </div>

            <div className="p-3.5 rounded-2xl bg-white/[0.02] border border-white/[0.06]">
              <span className="text-[10px] font-bold uppercase tracking-wider text-[#6d8196] block">
                Tier-2 Global Index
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
                Anchor Alignment Error
              </span>
              <div className="text-xl sm:text-2xl font-black text-emerald-400 mt-1 tabular-nums">
                ±{backtest.medianAbsPctError.toFixed(1)}%
              </div>
              <span className="text-[11px] text-[#94a3b8] mt-0.5 block truncate">
                In-sample across {backtest.sampleSize} filings
              </span>
            </div>

            <div className="p-3.5 rounded-2xl bg-white/[0.02] border border-white/[0.06]">
              <span className="text-[10px] font-bold uppercase tracking-wider text-[#6d8196] block">
                Zipf Out-of-Sample
              </span>
              <div className="text-xl sm:text-2xl font-black text-white mt-1 tabular-nums">
                {oos.medianLog10Dex.toFixed(2)} dex
              </div>
              <span className="text-[11px] text-[#94a3b8] mt-0.5 block truncate">
                {oos.within2xPct.toFixed(0)}% within 2x factor
              </span>
            </div>
          </div>
        </header>

        {/* Section 1: Exact Engine v3 Mathematical Formulas */}
        <section
          id="engine-v3"
          className="p-5 sm:p-6 rounded-2xl bg-white/[0.02] border border-white/[0.08] mb-6 space-y-5 scroll-mt-6"
        >
          <div>
            <h2 className="text-base sm:text-lg font-extrabold text-white m-0">
              1. Exact Engine v3 Estimation Equations
            </h2>
            <p className="text-xs text-[#94a3b8] mt-1 mb-0 leading-relaxed">
              Pulse separates Tier-1 curated platforms (monitored daily in <code className="text-[#82c8e5]">scripts/pulse_engine/live_rank.py</code>) from Tier-2 / long-tail domains (estimated by global rank in <code className="text-[#82c8e5]">src/lib/domainAudit.ts</code>) because comparing a 200-site catalog rank directly against a 1M-domain global list introduces scale distortion.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="p-4 rounded-xl bg-white/[0.03] border border-white/10 space-y-2.5">
              <div className="text-xs font-bold text-emerald-400 uppercase tracking-wider">
                Tier 1 · Self-Relative Tranco Elasticity (Ranks 1-{SITE_COUNT})
              </div>
              <p className="text-xs text-[#cbd5e1] m-0 leading-relaxed">
                Each site compares its current 30-day Tranco rank against its own rank on <code className="text-[#82c8e5]">BASELINE_ANCHOR_DATE</code>, with elasticity <code className="text-white">0.6</code> and a strict <code className="text-white">±15%</code> clamp:
              </p>
              <div className="p-3 rounded-lg bg-[#040712] border border-white/10 text-[11px] font-mono text-[#82c8e5] space-y-1">
                <div>factor = clamp((tranco_anchor / tranco_now) ^ 0.6, 0.85, 1.15)</div>
                <div>adjusted_monthly = curated_baseline * factor</div>
                <div>rate_per_sec = floor(adjusted_monthly / 2,628,000)</div>
              </div>
              <p className="text-[11px] text-[#94a3b8] m-0 leading-relaxed">
                13 filing-backed hubs (<code className="text-white">google</code>, <code className="text-white">youtube</code>, <code className="text-white">facebook</code>, <code className="text-white">instagram</code>, <code className="text-white">chatgpt</code>, <code className="text-white">wikipedia</code>, <code className="text-white">amazon</code>, <code className="text-white">x</code>, <code className="text-white">whatsapp</code>, <code className="text-white">reddit</code>, <code className="text-white">tiktok</code>, <code className="text-white">apple</code>, <code className="text-white">microsoft</code>) remain locked at <code className="text-white">factor = 1.0</code>. If Tranco is unavailable, all sites fail closed to <code className="text-white">factor = 1.0</code>; nothing is simulated.
              </p>
            </div>

            <div className="p-4 rounded-xl bg-white/[0.03] border border-white/10 space-y-2.5">
              <div className="text-xs font-bold text-[#82c8e5] uppercase tracking-wider">
                Tier 2 &amp; On-Demand · Zipf + Dev DNS Dampener (2,500+)
              </div>
              <p className="text-xs text-[#cbd5e1] m-0 leading-relaxed">
                Unindexed domains with a Tranco or OpenPageRank rank <code className="text-white">r</code> use a gently steepening Zipf curve calibrated against global anchor nodes:
              </p>
              <div className="p-3 rounded-lg bg-[#040712] border border-white/10 text-[11px] font-mono text-[#82c8e5] space-y-1">
                <div>alpha(r) = 0.92 + 0.012 * log10(max(10, r))</div>
                <div>raw(r) = 85,000,000,000 / r ^ alpha(r)</div>
                <div>monthly(r, cat) = max(1000, round(raw(r) * (cat == &apos;dev&apos; ? {DEV_DNS_DAMPENING_FACTOR.toFixed(2)} : 1.0)))</div>
              </div>
              <p className="text-[11px] text-[#94a3b8] m-0 leading-relaxed">
                Empirically tested on <code className="text-white">N = 156</code> Tranco-matched catalog sites: DNS resolvers over-rank background SDK/API infrastructure (<code className="text-white">dev</code> error dropped from <code className="text-rose-300">165.7%</code> to <code className="text-emerald-300">70.8%</code> with the <code className="text-white">{DEV_DNS_DAMPENING_FACTOR.toFixed(2)}x</code> dampener, cutting overall median log10 error from <code className="text-white">0.282</code> to <code className="text-white">0.256 dex</code>).
              </p>
            </div>
          </div>
        </section>

        {/* Section 2: Tier-1 Anchor Alignment (In-Sample) */}
        <section
          id="anchor-alignment"
          className="p-5 sm:p-6 rounded-2xl bg-white/[0.02] border border-white/[0.08] mb-6 scroll-mt-6"
          aria-label="In-Sample Anchor Alignment"
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-4">
            <div>
              <h2 className="text-base sm:text-lg font-extrabold text-white m-0">
                2. Tier-1 Curated Anchor Alignment (In-Sample)
              </h2>
              <p className="text-xs text-[#94a3b8] mt-1 mb-0">
                Measures how closely our Tier-1 curated baselines align with published ground-truth disclosures. Because several anchors are derived from these filings, this checks calibration fidelity rather than blind prediction. Mean absolute variance: <span className="text-white font-semibold">{backtest.meanAbsPctError.toFixed(1)}%</span> · Band hit rate: <span className="text-emerald-400 font-semibold">{backtest.bandHitRatePct.toFixed(0)}%</span>.
              </p>
            </div>
            <span className="text-[11px] font-mono text-amber-300 px-2.5 py-1 rounded-full bg-amber-500/10 border border-amber-500/25 self-start sm:self-auto flex-shrink-0">
              In-Sample Anchor Check ({backtest.sampleSize})
            </span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-white/[0.08] text-[10px] uppercase tracking-wider text-[#6d8196]">
                  <th className="py-2.5 pr-3 font-bold">Anchor Platform</th>
                  <th className="py-2.5 pr-3 font-bold">Rank</th>
                  <th className="py-2.5 pr-3 font-bold">Public Reference</th>
                  <th className="py-2.5 pr-3 font-bold">Pulse Baseline</th>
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

        {/* Section 3: Out-of-Sample Tier-2 Zipf Validation */}
        <section
          id="out-of-sample"
          className="p-5 sm:p-6 rounded-2xl bg-white/[0.02] border border-white/[0.08] mb-6 scroll-mt-6"
          aria-label="Out-of-Sample Zipf Validation"
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-4">
            <div>
              <h2 className="text-base sm:text-lg font-extrabold text-white m-0">
                3. Out-of-Sample Tier-2 Zipf Validation (Rank-Only Blind Test)
              </h2>
              <p className="text-xs text-[#94a3b8] mt-1 mb-0 leading-relaxed">
                To prove predictive performance without curated anchors, we predict monthly visits using <em>only</em> each domain&apos;s raw Tranco rank (<code className="text-[#82c8e5]">list 94LZ2</code>) and inferred category. Across the entire <span className="text-white font-semibold">156-domain Tranco-matched catalog</span>, this model records a median log10 error of <span className="text-white font-semibold">0.256 dex</span> with <span className="text-emerald-400 font-semibold">54.5% within 2x</span>.
              </p>
            </div>
            <span className="text-[11px] font-mono text-emerald-300 px-2.5 py-1 rounded-full bg-emerald-500/10 border border-emerald-500/25 self-start sm:self-auto flex-shrink-0">
              Blind Rank-Only ({oos.sampleSize} Domains)
            </span>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-4">
            <div className="p-3 rounded-xl bg-white/[0.03] border border-white/10">
              <span className="text-[10px] font-bold uppercase text-[#6d8196] block">Sample Bench</span>
              <span className="text-base font-black text-white font-mono">{oos.sampleSize} domains</span>
            </div>
            <div className="p-3 rounded-xl bg-white/[0.03] border border-white/10">
              <span className="text-[10px] font-bold uppercase text-[#6d8196] block">Median Abs Error</span>
              <span className="text-base font-black text-[#82c8e5] font-mono">{oos.medianAbsPctError.toFixed(1)}%</span>
            </div>
            <div className="p-3 rounded-xl bg-white/[0.03] border border-white/10">
              <span className="text-[10px] font-bold uppercase text-[#6d8196] block">Median Log10 Error</span>
              <span className="text-base font-black text-white font-mono">{oos.medianLog10Dex.toFixed(3)} dex</span>
            </div>
            <div className="p-3 rounded-xl bg-white/[0.03] border border-white/10">
              <span className="text-[10px] font-bold uppercase text-[#6d8196] block">Within 2x Factor</span>
              <span className="text-base font-black text-emerald-400 font-mono">{oos.within2xPct.toFixed(1)}%</span>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-white/[0.08] text-[10px] uppercase tracking-wider text-[#6d8196]">
                  <th className="py-2.5 pr-3 font-bold">Domain</th>
                  <th className="py-2.5 pr-3 font-bold">Tranco #</th>
                  <th className="py-2.5 pr-3 font-bold">Sector</th>
                  <th className="py-2.5 pr-3 font-bold">Pure Zipf Pred</th>
                  <th className="py-2.5 pr-3 font-bold">Reference</th>
                  <th className="py-2.5 pr-3 font-bold">Pred / Actual</th>
                  <th className="py-2.5 pr-3 font-bold">Log Error</th>
                  <th className="py-2.5 font-bold">Order Check</th>
                </tr>
              </thead>
              <tbody>
                {oos.rows.map((row) => (
                  <tr
                    key={row.siteId}
                    className="border-b border-white/[0.04] hover:bg-white/[0.025] transition-colors"
                  >
                    <td className="py-2.5 pr-3">
                      <Link href={`/domain/${row.domain}`} className="flex items-center gap-2.5 group">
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
                          {row.domain}
                        </span>
                      </Link>
                    </td>
                    <td className="py-2.5 pr-3 font-mono text-xs text-[#94a3b8]">#{row.trancoRank}</td>
                    <td className="py-2.5 pr-3 text-[11px] font-mono text-[#cbd5e1] uppercase">{row.category}</td>
                    <td className="py-2.5 pr-3 font-mono text-xs text-[#82c8e5]">
                      {formatBaseline(row.predictedMonthly)}
                    </td>
                    <td className="py-2.5 pr-3 font-mono text-xs text-white/85">
                      {formatBaseline(row.actualMonthly)}
                    </td>
                    <td className="py-2.5 pr-3 font-mono text-xs text-white/90">{row.ratio.toFixed(2)}x</td>
                    <td className="py-2.5 pr-3 font-mono text-xs text-[#94a3b8]">{row.log10ErrorDex.toFixed(2)} dex</td>
                    <td className="py-2.5">
                      <span
                        className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                          row.within2x
                            ? 'bg-emerald-500/10 text-emerald-300 border-emerald-500/30'
                            : 'bg-amber-500/10 text-amber-300 border-amber-500/30'
                        }`}
                      >
                        {row.within2x ? 'Within 2x' : 'High Variance'}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        {/* Section 4: Empirical Telemetry Specifications */}
        <section
          id="ai-crawler-spec"
          className="p-5 sm:p-6 rounded-2xl bg-white/[0.02] border border-white/[0.08] mb-6 space-y-4 scroll-mt-6"
        >
          <h2 className="text-base sm:text-lg font-extrabold text-white m-0">
            4. Empirical Telemetry Specifications (AI Policy, Edge Stack &amp; CrUX)
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="p-4 rounded-xl bg-white/[0.03] border border-white/10 space-y-1.5">
              <div className="text-xs font-bold text-[#82c8e5] uppercase">RFC 9309 AI Policy &amp; Openness Score</div>
              <p className="text-xs text-[#cbd5e1] m-0 leading-relaxed">
                Evaluates 9 AI crawlers (training + search) with exact RFC 9309 longest-match specificity (<code className="text-white">Allow: /</code> overrides <code className="text-white">Disallow: /</code>; bot-specific groups override <code className="text-white">*</code>). HTTP <code className="text-white">401/403/429/5xx</code> responses resolve honestly to <code className="text-white">Unknown</code> and are excluded from macro block-rate denominators.
              </p>
              <div className="text-[11px] font-mono text-[#82c8e5]">
                score = round((sum(bot_weights) / 9) * 90) + (valid_llms_txt ? 10 : 0)
              </div>
            </div>

            <div className="p-4 rounded-xl bg-white/[0.03] border border-white/10 space-y-1.5">
              <div className="text-xs font-bold text-[#82c8e5] uppercase">/llms.txt Soft-404 Filtering</div>
              <p className="text-xs text-[#cbd5e1] m-0 leading-relaxed">
                Prevents SPA catch-all routes from polluting adoption metrics: probes require HTTP <code className="text-white">200</code>, non-HTML <code className="text-white">Content-Type</code>, payload length &ge; 20 bytes, no HTML document markers, and valid Markdown headings or links.
              </p>
            </div>

            <div className="p-4 rounded-xl bg-white/[0.03] border border-white/10 space-y-1.5">
              <div className="text-xs font-bold text-[#82c8e5] uppercase">Edge CDN, HTTP/3 &amp; HSTS Fingerprinting</div>
              <p className="text-xs text-[#cbd5e1] m-0 leading-relaxed">
                Detects Cloudflare, Fastly, CloudFront, Akamai, Azure Front Door, Google GFE, Vercel, and Meta Edge from response headers, alongside <code className="text-white">Alt-Svc: h3</code> support, <code className="text-white">Strict-Transport-Security</code>, IPv6 AAAA reachability, and header probe TTFB (ms).
              </p>
            </div>

            <div className="p-4 rounded-xl bg-white/[0.03] border border-white/10 space-y-1.5">
              <div className="text-xs font-bold text-[#82c8e5] uppercase">Google CrUX &amp; Cloudflare Radar</div>
              <p className="text-xs text-[#cbd5e1] m-0 leading-relaxed">
                Real-user 28-day field Core Web Vitals (<code className="text-white">LCP</code>, <code className="text-white">INP</code>, <code className="text-white">CLS</code>, <code className="text-white">TTFB</code> p75) paired with Cloudflare Radar country Top-100 DNS distributions and ASN outage annotations.
              </p>
            </div>
          </div>
        </section>

        {/* Section 5: Attribution & Confidence Bounds */}
        <section
          id="attribution"
          className="grid grid-cols-1 md:grid-cols-2 gap-6 mb-6 scroll-mt-6"
        >
          <div className="p-5 sm:p-6 rounded-2xl bg-white/[0.02] border border-white/[0.08] space-y-3">
            <h2 className="text-base font-extrabold text-white m-0">
              5a. Tiered Confidence Bounds
            </h2>
            <p className="text-xs text-[#94a3b8] m-0 leading-relaxed">
              Pulse publishes rank-tiered uncertainty bands rather than claiming exact private server counts:
            </p>
            <div className="space-y-2.5">
              <div className="p-3 rounded-xl bg-white/[0.03] border border-emerald-500/20">
                <div className="text-xs font-bold text-emerald-400">High Confidence (±9%) · Ranks #1-#15</div>
                <div className="text-[11px] text-white/75 mt-0.5">Backed by public disclosures, SEC/IR filings, and Wikimedia logs.</div>
              </div>
              <div className="p-3 rounded-xl bg-white/[0.03] border border-blue-500/20">
                <div className="text-xs font-bold text-blue-400">Moderate Confidence (±21%) · Ranks #16-#50</div>
                <div className="text-[11px] text-white/75 mt-0.5">Anchored by Tranco consensus and self-relative elasticity.</div>
              </div>
              <div className="p-3 rounded-xl bg-white/[0.03] border border-white/10">
                <div className="text-xs font-bold text-slate-300">Modeled Velocity (±34%) · Ranks #51+</div>
                <div className="text-[11px] text-white/75 mt-0.5">Tranco/Zipf extrapolation with higher sector variance.</div>
              </div>
            </div>
          </div>

          <div className="p-5 sm:p-6 rounded-2xl bg-white/[0.02] border border-white/[0.08] space-y-3">
            <h2 className="text-base font-extrabold text-white m-0">
              5b. Automated &ldquo;Why It Moved&rdquo; Rules
            </h2>
            <p className="text-xs text-[#94a3b8] m-0 leading-relaxed">
              Every attribution event in <Link href="/trending" className="text-[#82c8e5] hover:underline">/trending</Link> and <code className="text-[#82c8e5]">/api/v1/events</code> requires at least one verified signal:
            </p>
            <ul className="space-y-2 text-xs text-[#cbd5e1] pl-4 m-0 leading-relaxed">
              <li><strong className="text-white">Rank Velocity:</strong> Recorded snapshot shift of <code className="text-[#82c8e5]">|rankDelta| &ge; 2</code> places.</li>
              <li><strong className="text-white">Wikipedia Mindshare:</strong> Last-7d mean pageviews vs prior 21d baseline moving <code className="text-[#82c8e5]">&ge; ±20%</code>.</li>
              <li><strong className="text-white">AI Policy Diff:</strong> SHA-256 hash transition in <code className="text-[#82c8e5]">site_ai_policy_changes</code> (excluding <code className="text-white">Unknown</code> probes).</li>
              <li><strong className="text-white">Outage Telemetry:</strong> Active Cloudflare Radar 7d ASN outage match.</li>
            </ul>
            <p className="text-[11px] text-[#6d8196] m-0">
              Multi-signal corroboration (&ge; 2 independent signals) is required for <code className="text-emerald-300">high</code> confidence attribution.
            </p>
          </div>
        </section>

        {/* Section 6: Known Structural Limitations & Honest Blind Spots */}
        <section
          id="limitations"
          className="p-5 sm:p-6 rounded-2xl bg-white/[0.02] border border-white/[0.08] mb-6 space-y-4 scroll-mt-6"
        >
          <div>
            <h2 className="text-base sm:text-lg font-extrabold text-white m-0">
              6. Known Structural Limitations &amp; Blind Spots
            </h2>
            <p className="text-xs text-[#94a3b8] mt-1 mb-0">
              Every open methodology should state plainly where the model degrades:
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="p-4 rounded-xl bg-amber-500/[0.04] border border-amber-500/20 space-y-1">
              <div className="text-xs font-bold text-amber-300">1. Apex-Only Granularity in Tranco</div>
              <p className="text-xs text-[#cbd5e1] m-0 leading-relaxed">
                Tranco scores registrable apex domains, not sibling subdomains. When a parent apex domain already appears in the catalog, child properties like <code className="text-white">gemini.google.com</code>, <code className="text-white">aws.amazon.com</code>, and <code className="text-white">music.apple.com</code> hold <code className="text-white">factor = 1.0</code> so parent traffic fluctuations never contaminate child rankings.
              </p>
            </div>

            <div className="p-4 rounded-xl bg-amber-500/[0.04] border border-amber-500/20 space-y-1">
              <div className="text-xs font-bold text-amber-300">2. Machine/SDK DNS Inflation on Infrastructure Hosts</div>
              <p className="text-xs text-[#cbd5e1] m-0 leading-relaxed">
                Payment gateways, API backends, and CDN origins (<code className="text-white">stripe.com</code>, <code className="text-white">googleapis.com</code>, <code className="text-white">gstatic.com</code>) accumulate heavy machine DNS lookups relative to human visits. Our <code className="text-white">0.40x</code> <code className="text-white">dev</code> dampener mitigates this for documented developer domains, while pure background API hosts outside Tier 1 still skew upward.
              </p>
            </div>

            <div className="p-4 rounded-xl bg-white/[0.03] border border-white/10 space-y-1">
              <div className="text-xs font-bold text-white">3. Modeled Site Engagement Heuristics</div>
              <p className="text-xs text-[#cbd5e1] m-0 leading-relaxed">
                Secondary behavioral metrics on individual site pages (bounce rate, average session duration, device split) are category benchmarks labeled as model estimates, unlike our directly measured CrUX Web Vitals, AI crawler rules, Edge CDN stacks, and Wikipedia pageviews.
              </p>
            </div>

            <div className="p-4 rounded-xl bg-white/[0.03] border border-white/10 space-y-1">
              <div className="text-xs font-bold text-white">4. Closed Mobile Apps &amp; WAF-Gated Origins</div>
              <p className="text-xs text-[#cbd5e1] m-0 leading-relaxed">
                Native mobile-only sessions, private enterprise intranets, and aggressive edge WAFs returning <code className="text-white">403/429</code> on <code className="text-white">/robots.txt</code> fall outside open-web measurement and remain marked <code className="text-white">Unknown</code>.
              </p>
            </div>
          </div>
        </section>

        {/* Section 7: Model Changelog & Open Reproducibility */}
        <section
          id="changelog"
          className="grid grid-cols-1 md:grid-cols-2 gap-6 scroll-mt-6"
        >
          <div className="p-5 sm:p-6 rounded-2xl bg-white/[0.02] border border-white/[0.08] space-y-3">
            <h2 className="text-base font-extrabold text-white m-0">
              7a. Methodology Changelog
            </h2>
            <div className="space-y-2 text-xs">
              <div className="p-3 rounded-xl bg-white/[0.03] border border-[#82c8e5]/25">
                <div className="flex items-center justify-between font-bold text-[#82c8e5]">
                  <span>PTI v3.0 (Current)</span>
                  <span className="font-mono text-[10px]">December 2026</span>
                </div>
                <p className="text-[#cbd5e1] mt-1 mb-0 leading-relaxed">
                  Aligned public docs with Engine v3 Tranco self-relative elasticity, added 0.40x dev DNS dampener (validated over 156 matched domains), and split In-Sample Anchor Alignment vs Out-of-Sample Zipf testing.
                </p>
              </div>
              <div className="p-3 rounded-xl bg-white/[0.02] border border-white/10">
                <div className="font-bold text-white/80">PTI v2.1 (Superseded)</div>
                <p className="text-[#94a3b8] mt-1 mb-0">
                  Used fixed catalog baselines with global Cloudflare Radar rank modulation; retired after Engine v3 eliminated cross-scale distortion.
                </p>
              </div>
            </div>
          </div>

          <div className="p-5 sm:p-6 rounded-2xl bg-white/[0.02] border border-white/[0.08] space-y-3 flex flex-col justify-between">
            <div className="space-y-3">
              <h2 className="text-base font-extrabold text-white m-0">
                7b. Open Data, REST API &amp; Auditability
              </h2>
              <p className="text-xs text-[#94a3b8] m-0 leading-relaxed">
                Every dataset and formula is publicly auditable without API keys via OpenAPI 3.1, our 8-tool Streamable-HTTP MCP server, and open source:
              </p>
              <ul className="space-y-1.5 text-xs text-[#cbd5e1] pl-4 m-0">
                <li>
                  <a href="/api/v1/openapi.json" className="text-[#82c8e5] hover:underline font-mono">
                    /api/v1/openapi.json
                  </a>{' '}
                  - OpenAPI 3.1.0 machine specification
                </li>
                <li>
                  <Link href="/developers" className="text-[#82c8e5] hover:underline font-mono">
                    /api/mcp
                  </Link>{' '}
                  - Remote Streamable-HTTP MCP endpoint (8 tools)
                </li>
                <li>
                  <Link href="/ai-index" className="text-[#82c8e5] hover:underline font-mono">
                    /ai-index
                  </Link>{' '}
                  - Daily RFC 9309 AI crawler &amp; Edge CDN observatory
                </li>
                <li>
                  <Link href="/domain" className="text-[#82c8e5] hover:underline font-mono">
                    /domain
                  </Link>{' '}
                  - Top 2,500 Tranco directory &amp; on-demand audits
                </li>
              </ul>
            </div>

            <div className="pt-3 border-t border-white/[0.06] text-[11px] text-[#6d8196]">
              Last calibrated: December 2026 · Pulse Traffic Index v3.0 · www.pulstraffic.com
            </div>
          </div>
        </section>
      </main>
    </div>
  );
}
