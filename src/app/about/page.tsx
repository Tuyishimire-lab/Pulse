import type { Metadata } from 'next';
import Link from 'next/link';
import NavHeader from '../components/NavHeader';
import { SITE_COUNT } from '../data/siteCount';
import { computeCalibrationAccuracy } from '../../lib/domainAudit';

export const revalidate = 86400;

export const metadata: Metadata = {
  title: 'About Pulse - Open Web Traffic & AI Observatory | Pulse (PTI v3.0)',
  description:
    'Learn about Pulse Traffic Index (PTI v3.0): an open, model-driven global web traffic and AI crawler observatory spanning 200 flagship platforms, 2,500+ Tranco domains, REST v1 APIs, and MCP.',
  alternates: {
    canonical: 'https://www.pulstraffic.com/about',
  },
  openGraph: {
    title: 'About Pulse - Open Web Traffic & AI Observatory',
    description:
      'Transparent web traffic telemetry, RFC 9309 AI crawler policy tracking, edge stack fingerprinting, and open REST / MCP access.',
    url: 'https://www.pulstraffic.com/about',
    siteName: 'Pulse',
    type: 'website',
  },
};

const PLATFORM_CAPABILITIES = [
  {
    title: 'Live Global & Regional Traffic',
    href: '/',
    cta: 'Open Dashboard →',
    badge: 'Tier 1 · Telemetry',
    description:
      'Real-time per-second request velocity, weekly snapshots, and localized top-20 leaderboards across 115 countries and 9 industry sectors.',
  },
  {
    title: 'AI Crawler & Edge Stack Index',
    href: '/ai-index',
    cta: 'Inspect /ai-index →',
    badge: 'Wave 1 · Daily RFC 9309',
    description:
      'Daily robots.txt allow/block matrix across 9 major AI bots, /llms.txt adoption tracking, changelog diffs, and CDN / HTTP/3 / HSTS fingerprinting.',
  },
  {
    title: 'Top 2,500 Explorer & Live Audits',
    href: '/domain',
    cta: 'Browse 2,500+ Domains →',
    badge: 'Wave 3 · On-Demand',
    description:
      'Paginated Tier-2 Tranco directory plus instant, shareable /domain/[hostname] dossiers with live AI policy, edge CDN, and rank signals.',
  },
  {
    title: 'Why It Moved & Watchlist Alerts',
    href: '/watchlist',
    cta: 'Build a Watchlist →',
    badge: 'Wave 4 · Alerts',
    description:
      'Automated movement attribution linking rank shifts, Wikipedia spikes, AI policy edits, and Radar outages to deduplicated Slack, Discord & webhook alerts.',
  },
  {
    title: 'Open REST API v1 & MCP Server',
    href: '/developers',
    cta: 'Explore API & MCP →',
    badge: 'Wave 2 · Agents',
    description:
      'Unauthenticated CORS-enabled OpenAPI 3.1 endpoints, side-by-side cohort benchmarks (/benchmark), and an 8-tool Streamable-HTTP MCP server.',
  },
  {
    title: 'Opt-In Pulse Verified Ownership',
    href: '/verify',
    cta: 'Verify Domain →',
    badge: 'Wave 4 · Verification',
    description:
      'Confirm technical domain ownership via DNS TXT, /.well-known/pulse-verify.txt, or HTML meta tag to unlock an emerald PULSE VERIFIED SVG badge.',
  },
] as const;

export default function AboutPage() {
  const backtest = computeCalibrationAccuracy();

  const jsonLd = {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'AboutPage',
        name: 'About Pulse Traffic Index (PTI v3.0)',
        url: 'https://www.pulstraffic.com/about',
        description:
          `Pulse is an open web traffic and AI crawler observatory tracking ${SITE_COUNT} flagship platforms, 2,500+ Tranco domains, and on-demand domain audits.`,
        mainEntity: {
          '@type': 'Organization',
          name: 'Pulse',
          url: 'https://www.pulstraffic.com',
          contactPoint: {
            '@type': 'ContactPoint',
            email: 'tuyishime1angel@gmail.com',
            contactType: 'customer support',
          },
        },
      },
      {
        '@type': 'BreadcrumbList',
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: 'Pulse', item: 'https://www.pulstraffic.com' },
          { '@type': 'ListItem', position: 2, name: 'About', item: 'https://www.pulstraffic.com/about' },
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
          <span className="text-[#82c8e5]">About</span>
        </nav>

        {/* Hero Header + 4 Nested KPI Cards */}
        <header className="p-6 sm:p-8 rounded-3xl border border-white/10 bg-gradient-to-br from-white/[0.04] via-[#070b16] to-[#04040c] mb-6 shadow-2xl">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div>
              <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full text-xs font-bold bg-[#82c8e5]/10 border border-[#82c8e5]/25 text-[#82c8e5] mb-3">
                <span className="w-2 h-2 rounded-full bg-[#82c8e5] animate-pulse" />
                <span>Pulse Traffic Index (PTI v3.0) · Open Web &amp; AI Observatory</span>
              </div>
              <h1 className="text-2xl sm:text-4xl font-extrabold tracking-tight m-0 bg-gradient-to-r from-white via-white to-[#82c8e5] bg-clip-text text-transparent">
                About Pulse
              </h1>
              <p className="text-xs sm:text-sm text-[#94a3b8] mt-2 max-w-2xl leading-relaxed m-0">
                Pulse is a <strong className="text-white">transparent, model-driven observatory</strong> of global web traffic, AI crawler governance, and edge infrastructure. We publish our formulas, error bounds, calibration backtests, and open APIs without paywalls.
              </p>
            </div>

            <div className="flex items-center gap-2 flex-shrink-0">
              <Link
                href="/methodology"
                className="px-3.5 py-2 rounded-xl text-xs font-semibold bg-white/[0.04] border border-white/10 hover:bg-white/[0.08] text-white transition-all"
              >
                Explore Methodology
              </Link>
              <Link
                href="/developers"
                className="px-3.5 py-2 rounded-xl text-xs font-bold bg-[#0047ab] hover:bg-[#0056d2] border border-[#82c8e5]/30 text-white transition-all"
              >
                API &amp; MCP Docs →
              </Link>
            </div>
          </div>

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
                Global Domain Index
              </span>
              <div className="text-xl sm:text-2xl font-black text-[#82c8e5] mt-1 tabular-nums">
                2,500+
              </div>
              <span className="text-[11px] text-[#94a3b8] mt-0.5 block truncate">
                Tranco Tier-2 + live audits
              </span>
            </div>

            <div className="p-3.5 rounded-2xl bg-white/[0.02] border border-white/[0.06]">
              <span className="text-[10px] font-bold uppercase tracking-wider text-[#6d8196] block">
                Calibration Error
              </span>
              <div className="text-xl sm:text-2xl font-black text-emerald-400 mt-1 tabular-nums">
                ±{backtest.medianAbsPctError.toFixed(1)}%
              </div>
              <span className="text-[11px] text-[#94a3b8] mt-0.5 block truncate">
                Median across {backtest.sampleSize} anchors
              </span>
            </div>

            <div className="p-3.5 rounded-2xl bg-white/[0.02] border border-white/[0.06]">
              <span className="text-[10px] font-bold uppercase tracking-wider text-[#6d8196] block">
                Open Agent Access
              </span>
              <div className="text-xl sm:text-2xl font-black text-white mt-1 tabular-nums">
                8 MCP Tools
              </div>
              <span className="text-[11px] text-[#94a3b8] mt-0.5 block truncate">
                Plus OpenAPI 3.1 REST v1
              </span>
            </div>
          </div>
        </header>

        {/* Section 1: Platform Capabilities Grid */}
        <section className="mb-6" aria-label="Platform Capabilities">
          <div className="flex items-center justify-between mb-3 px-1">
            <h2 className="text-base sm:text-lg font-extrabold text-white m-0">
              What Pulse Tracks Today
            </h2>
            <span className="text-xs text-[#6d8196]">Open, unauthenticated access across all modules</span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {PLATFORM_CAPABILITIES.map((cap) => (
              <div
                key={cap.title}
                className="p-5 rounded-2xl bg-white/[0.02] border border-white/[0.08] hover:border-white/20 transition-all flex flex-col justify-between gap-4"
              >
                <div>
                  <span className="inline-flex px-2 py-0.5 rounded-full text-[10px] font-bold bg-[#82c8e5]/10 text-[#82c8e5] border border-[#82c8e5]/25 mb-2.5">
                    {cap.badge}
                  </span>
                  <h3 className="text-sm font-bold text-white m-0">{cap.title}</h3>
                  <p className="text-xs text-[#94a3b8] mt-1.5 mb-0 leading-relaxed">
                    {cap.description}
                  </p>
                </div>
                <Link
                  href={cap.href}
                  className="text-xs font-bold text-[#82c8e5] hover:text-white transition-colors"
                >
                  {cap.cta}
                </Link>
              </div>
            ))}
          </div>
        </section>

        {/* Section 2: Multi-Signal Telemetry & Accuracy */}
        <section className="p-5 sm:p-6 rounded-2xl bg-white/[0.02] border border-white/[0.08] mb-6 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <h2 className="text-base sm:text-lg font-extrabold text-white m-0">
                Multi-Signal Architecture &amp; Empirical Accuracy
              </h2>
              <p className="text-xs text-[#94a3b8] mt-1 mb-0">
                No third-party tool sees inside private corporate servers. Instead, PTI v3.0 fuses verifiable public network signals and publishes both anchor fit and out-of-sample Zipf bounds openly.
              </p>
            </div>
            <Link
              href="/methodology"
              className="text-xs font-bold text-[#82c8e5] hover:underline flex-shrink-0"
            >
              Inspect Full Backtest Table →
            </Link>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {[
              {
                label: 'Cloudflare Radar',
                desc: '1.1.1.1 resolver intelligence and outage annotations; live HTTP probe telemetry also powers /domain audits alongside edge header inspection.',
                color: '#f59e0b',
              },
              {
                label: 'Tranco 30d Composite',
                desc: 'Research-grade composite ranking powering Engine v3 daily rank elasticity ((tranco_anchor / tranco_now)^0.6, ±15% clamp) and blind Zipf extrapolation.',
                color: '#82c8e5',
              },
              {
                label: 'CrUX & Edge Stack',
                desc: 'Field Core Web Vitals (LCP, INP, CLS), CDN provider headers, HTTP/3 Alt-Svc, HSTS, and IPv6 telemetry.',
                color: '#3b82f6',
              },
              {
                label: 'RFC 9309 & OpenPageRank',
                desc: 'Daily AI bot policy auditing across 9 crawlers, /llms.txt validation, and backlink authority scoring.',
                color: '#10b981',
              },
            ].map((sig) => (
              <div key={sig.label} className="p-4 rounded-xl bg-white/[0.03] border border-white/10 space-y-1.5">
                <div className="text-xs font-bold uppercase tracking-wider" style={{ color: sig.color }}>
                  {sig.label}
                </div>
                <p className="text-xs text-[#94a3b8] m-0 leading-relaxed">{sig.desc}</p>
              </div>
            ))}
          </div>

          <div className="p-4 rounded-xl border border-amber-500/20 bg-amber-500/[0.05] text-xs text-[#cbd5e1] leading-relaxed">
            <strong className="text-amber-300">Confidence &amp; Calibration Standard:</strong> Across {backtest.sampleSize} flagship ground-truth anchors, PTI v3.0 maintains a <strong className="text-white">±{backtest.medianAbsPctError.toFixed(1)}% in-sample anchor median error</strong> (<strong className="text-white">{backtest.bandHitRatePct.toFixed(0)}% band hit rate</strong>). For unanchored sites predicted purely from Tranco rank using our Zipf curve with <code className="text-[#82c8e5]">0.40x</code> <code className="text-[#82c8e5]">dev</code> DNS dampening, empirical out-of-sample accuracy across 156 matched domains is <strong className="text-white">0.256 dex median log10 error</strong> (<strong className="text-white">54.5% within 2x</strong>).
          </div>
        </section>

        {/* Section 3: What Pulse Is vs What Pulse Is Not */}
        <section className="grid grid-cols-1 md:grid-cols-2 gap-6 mb-6">
          <div className="p-5 sm:p-6 rounded-2xl bg-white/[0.02] border border-white/[0.08] space-y-3">
            <h2 className="text-base font-extrabold text-white m-0">What Pulse Is</h2>
            <ul className="space-y-2 text-xs sm:text-sm text-[#cbd5e1] pl-0 list-none m-0">
              {[
                'A transparent statistical & network observatory that shows its exact methodology and error margins',
                'A daily monitor of how the open web governs AI crawlers (robots.txt & /llms.txt) and runs edge infrastructure',
                'An open platform for developers and AI agents via zero-auth REST APIs and a Streamable-HTTP MCP server',
                'A self-serve benchmarking and alert workbench for digital analysts, SEO/GEO teams, and researchers',
              ].map((item) => (
                <li key={item} className="flex items-start gap-2.5">
                  <span className="text-emerald-400 mt-0.5 flex-shrink-0">&#10003;</span>
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          </div>

          <div className="p-5 sm:p-6 rounded-2xl bg-white/[0.02] border border-white/[0.08] space-y-3">
            <h2 className="text-base font-extrabold text-white m-0">What Pulse Is Not</h2>
            <ul className="space-y-2 text-xs sm:text-sm text-[#cbd5e1] pl-0 list-none m-0">
              {[
                "A private server-log tap (nobody outside Google, Meta, or Amazon accesses their internal server logs)",
                'A replacement for Google Analytics, Plausible, or first-party telemetry on your own property',
                'Affiliated with or endorsed by Cloudflare, Tranco, Open PageRank, Google CrUX, or Groq',
                'Designed to meter closed native mobile apps or authenticated intranet portals',
              ].map((item) => (
                <li key={item} className="flex items-start gap-2.5">
                  <span className="text-rose-400 mt-0.5 flex-shrink-0">&#x2715;</span>
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          </div>
        </section>

        {/* Section 4: Ecosystem & Direct Contact */}
        <section className="p-5 sm:p-6 rounded-2xl bg-white/[0.02] border border-white/[0.08] flex flex-col md:flex-row md:items-center justify-between gap-6">
          <div className="space-y-2 max-w-xl">
            <div className="text-[11px] font-bold uppercase tracking-wider text-[#05AD98]">
              Ecosystem &amp; Direct Contact
            </div>
            <h2 className="text-base sm:text-lg font-extrabold text-white m-0">
              Questions, Data Corrections &amp; CiteRoute GEO
            </h2>
            <p className="text-xs text-[#94a3b8] m-0 leading-relaxed">
              For dataset questions, site metadata corrections, partnership inquiries, or Generative Engine Optimization (GEO) audits alongside{' '}
              <a
                href="https://www.citeroute.com"
                target="_blank"
                rel="noopener noreferrer"
                className="text-[#05AD98] hover:underline font-semibold"
              >
                CiteRoute
              </a>
              , reach out directly.
            </p>
            <div className="flex flex-wrap gap-4 pt-1 text-xs text-[#6d8196]">
              <Link href="/methodology" className="hover:text-white transition-colors">
                Methodology
              </Link>
              <Link href="/developers" className="hover:text-white transition-colors">
                API &amp; MCP Docs
              </Link>
              <Link href="/verify" className="hover:text-white transition-colors">
                Verify Domain
              </Link>
              <Link href="/privacy" className="hover:text-white transition-colors">
                Privacy Policy
              </Link>
              <Link href="/terms" className="hover:text-white transition-colors">
                Terms of Service
              </Link>
            </div>
          </div>

          <a
            href="mailto:tuyishime1angel@gmail.com"
            className="inline-flex items-center gap-2 px-5 py-3 rounded-xl bg-[#82c8e5]/10 border border-[#82c8e5]/25 hover:bg-[#82c8e5]/20 text-[#82c8e5] font-semibold text-sm transition-all flex-shrink-0 self-start md:self-center"
          >
            <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2}
                d="M3 8l7.89 5.26a2 2 0 002.22 0L21 8M5 19h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z"
              />
            </svg>
            tuyishime1angel@gmail.com
          </a>
        </section>
      </main>
    </div>
  );
}
