import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import NavHeader from '../../components/NavHeader';
import FaviconImage from '../../components/ui/FaviconImage';
import AiPolicyEdgePanel from '../../components/ui/AiPolicyEdgePanel';
import DomainAuditActions from './DomainAuditActions';
import { getOrAuditDomainProfile } from '../../../lib/auditDomainLive';
import { cleanDomain, isValidPublicHostname } from '../../../lib/domainAudit';
import { executeWithTimeout, isTursoConfigured, rowToObject } from '../../../lib/turso';
import { assignConfidenceBand } from '../../report/data/telemetryCalculators';

export const dynamic = 'force-dynamic';

interface PageProps {
  params: Promise<{ hostname: string }>;
  searchParams: Promise<{ refresh?: string }>;
}

function decodeHostname(raw: string): string {
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { hostname } = await params;
  const decoded = decodeHostname(hostname);
  const domain = cleanDomain(decoded);

  if (!isValidPublicHostname(decoded)) {
    return {
      title: 'Domain Not Found | Pulse',
    };
  }

  return {
    title: `${domain} Traffic, AI Crawler Policy & Edge Stack Audit | Pulse`,
    description: `Live traffic estimate, Tranco rank signal, RFC 9309 robots.txt AI crawler audit, /llms.txt check, and edge CDN stack fingerprint for ${domain}.`,
    alternates: {
      canonical: `https://www.pulstraffic.com/domain/${domain}`,
    },
    openGraph: {
      title: `${domain} Live Audit | Pulse`,
      description: `Traffic estimate, AI crawler policy & edge CDN fingerprint for ${domain}.`,
      url: `https://www.pulstraffic.com/domain/${domain}`,
      siteName: 'Pulse',
      type: 'website',
      images: [
        {
          url: `https://www.pulstraffic.com/domain/${encodeURIComponent(domain)}/opengraph-image`,
          width: 1200,
          height: 630,
        },
      ],
    },
    twitter: {
      card: 'summary_large_image',
      title: `${domain} Live Audit | Pulse`,
      description: `Traffic estimate, AI crawler policy & edge CDN fingerprint for ${domain}.`,
      images: [`https://www.pulstraffic.com/domain/${encodeURIComponent(domain)}/opengraph-image`],
    },
  };
}

export default async function DomainAuditPage({ params, searchParams }: PageProps) {
  const { hostname } = await params;
  const sp = await searchParams;
  const decoded = decodeHostname(hostname);

  if (!isValidPublicHostname(decoded)) {
    notFound();
  }

  const forceRefresh = sp?.refresh === '1';
  const domainClean = cleanDomain(decoded);
  const [profile, verifiedRs] = await Promise.all([
    getOrAuditDomainProfile(domainClean, { forceRefresh }),
    isTursoConfigured()
      ? executeWithTimeout(
          'SELECT verified FROM verified_domains WHERE domain = ? AND verified = 1 LIMIT 1',
          [domainClean],
          1500
        )
      : Promise.resolve(null),
  ]);

  if (!profile) {
    notFound();
  }

  const isVerifiedOwner = Boolean(verifiedRs && rowToObject(verifiedRs));

  const effectiveRank = profile.flagshipRank ?? profile.trancoRank ?? profile.oprRank;
  const confidence = effectiveRank ? assignConfidenceBand(effectiveRank) : null;
  const sourceBadge =
    profile.source === 'flagship-catalog'
      ? `Tier 1 · Flagship #${profile.flagshipRank}`
      : profile.source === 'tranco-tier2'
      ? `Tier 2 · Tranco #${profile.trancoRank?.toLocaleString()}`
      : profile.source === 'openpagerank-calibrated'
      ? `Calibrated OPR #${profile.oprRank?.toLocaleString()}`
      : 'Long-Tail Live Audit';

  const jsonLd = {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'WebPage',
        name: `${profile.name} (${profile.domain}) Live Audit`,
        description: `Traffic estimate (${profile.baseline}), edge CDN (${profile.cdnProvider}), and AI crawler policy (${profile.policyTier}) for ${profile.domain}.`,
        url: `https://www.pulstraffic.com/domain/${profile.domain}`,
        dateModified: profile.auditedAt,
      },
      {
        '@type': 'BreadcrumbList',
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: 'Pulse', item: 'https://www.pulstraffic.com' },
          { '@type': 'ListItem', position: 2, name: 'Global Domain Explorer', item: 'https://www.pulstraffic.com/domain' },
          { '@type': 'ListItem', position: 3, name: profile.domain, item: `https://www.pulstraffic.com/domain/${profile.domain}` },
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
          <Link href="/domain" className="hover:text-white transition-colors">
            Global Domain Explorer
          </Link>
          <span>/</span>
          <span className="text-[#82c8e5] font-mono">{profile.domain}</span>
        </nav>

        {/* Hero Dossier Header */}
        <header className="p-6 sm:p-8 rounded-3xl border border-white/10 bg-gradient-to-br from-white/[0.04] via-[#070b16] to-[#04040c] mb-6 shadow-2xl">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-5">
            <div className="flex items-start gap-4 min-w-0">
              <div
                className="w-14 h-14 rounded-2xl border border-white/15 flex items-center justify-center flex-shrink-0 shadow-lg"
                style={{ backgroundColor: `${profile.color}1c` }}
              >
                <FaviconImage
                  url={`https://${profile.domain}`}
                  logo={profile.logo}
                  color={profile.color}
                  size={36}
                  className="w-9 h-9 rounded-lg object-contain"
                />
              </div>

              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap mb-1.5">
                  <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-[#82c8e5]/10 border border-[#82c8e5]/25 text-[#82c8e5]">
                    {sourceBadge}
                  </span>
                  <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-white/[0.04] border border-white/10 text-[#94a3b8] uppercase">
                    {profile.category}
                  </span>
                  {isVerifiedOwner ? (
                    <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-emerald-500/15 border border-emerald-500/35 text-emerald-300">
                      ✓ Pulse Verified Owner
                    </span>
                  ) : (
                    <Link
                      href={`/verify?domain=${encodeURIComponent(profile.domain)}`}
                      className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-white/[0.03] hover:bg-emerald-500/10 border border-white/10 hover:border-emerald-500/30 text-[#94a3b8] hover:text-emerald-300 transition-all"
                    >
                      Claim Ownership →
                    </Link>
                  )}
                </div>

                <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-white m-0 truncate">
                  {profile.name}{' '}
                  <span className="text-base sm:text-xl font-mono font-medium text-[#82c8e5]">
                    ({profile.domain})
                  </span>
                </h1>

                {profile.description && (
                  <p className="text-xs sm:text-sm text-[#94a3b8] mt-1.5 mb-0 max-w-2xl leading-relaxed">
                    {profile.description}
                  </p>
                )}
              </div>
            </div>

            <div className="flex flex-col items-start md:items-end gap-2 flex-shrink-0">
              <DomainAuditActions domain={profile.domain} />
              <span className="text-[11px] text-[#6d8196] font-mono">
                Audited{' '}
                {new Date(profile.auditedAt).toLocaleString('en-US', {
                  month: 'short',
                  day: 'numeric',
                  hour: '2-digit',
                  minute: '2-digit',
                })}{' '}
                · {profile.cached ? '24h cache' : 'Fresh live probe'} · #{profile.auditCount} audit
                {profile.auditCount === 1 ? '' : 's'}
              </span>
            </div>
          </div>

          {profile.flagshipSiteId && (
            <div className="mt-5 pt-4 border-t border-white/[0.06] flex items-center justify-between gap-3 flex-wrap">
              <span className="text-xs text-emerald-300">
                This domain is monitored in Pulse&apos;s Tier-1 Flagship Top 200 Catalog with full historical charts, CrUX Web Vitals, Security grades &amp; 115-country breakdowns.
              </span>
              <Link
                href={`/sites/${profile.flagshipSiteId}`}
                className="px-3.5 py-1.5 rounded-xl text-xs font-bold bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/35 text-emerald-300 transition-all"
              >
                Open Full Flagship Dossier →
              </Link>
            </div>
          )}

          {/* 4-Card KPI Strip */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mt-6 pt-6 border-t border-white/[0.06]">
            <div className="p-3.5 rounded-2xl bg-white/[0.02] border border-white/[0.06]">
              <span className="text-[10px] font-bold uppercase tracking-wider text-[#6d8196] block">
                Est. Monthly Visits
              </span>
              <div className="text-xl sm:text-2xl font-black text-white mt-1 tabular-nums">
                {profile.baseline}
              </div>
              <span className="text-[11px] text-[#94a3b8] mt-0.5 block truncate">
                {profile.isUnranked ? 'Emerging / long-tail signal' : confidence?.label ?? 'Zipf calibrated'}
              </span>
            </div>

            <div className="p-3.5 rounded-2xl bg-white/[0.02] border border-white/[0.06]">
              <span className="text-[10px] font-bold uppercase tracking-wider text-[#6d8196] block">
                Request Velocity
              </span>
              <div className="text-xl sm:text-2xl font-black text-[#82c8e5] mt-1 tabular-nums">
                {profile.estimatedRate.toLocaleString()} req/s
              </div>
              <span className="text-[11px] text-[#94a3b8] mt-0.5 block truncate">
                2,628,000 sec/month norm
              </span>
            </div>

            <div className="p-3.5 rounded-2xl bg-white/[0.02] border border-white/[0.06]">
              <span className="text-[10px] font-bold uppercase tracking-wider text-[#6d8196] block">
                Global Rank Anchor
              </span>
              <div className="text-xl sm:text-2xl font-black text-white mt-1 tabular-nums">
                {effectiveRank ? `#${effectiveRank.toLocaleString()}` : 'Unranked'}
              </div>
              <span className="text-[11px] text-[#94a3b8] mt-0.5 block truncate">
                {profile.trancoRank
                  ? 'Tranco 30d Composite'
                  : profile.oprRank
                  ? 'OpenPageRank Backlink Index'
                  : 'Outside Top 2,500'}
              </span>
            </div>

            <div className="p-3.5 rounded-2xl bg-white/[0.02] border border-white/[0.06]">
              <span className="text-[10px] font-bold uppercase tracking-wider text-[#6d8196] block">
                AI Openness Score
              </span>
              <div className="text-xl sm:text-2xl font-black text-emerald-400 mt-1 tabular-nums">
                {profile.policyTier === 'Unknown' ? 'WAF' : `${profile.aiOpennessScore}/100`}
              </div>
              <span className="text-[11px] text-[#94a3b8] mt-0.5 block truncate">
                Tier: {profile.policyTier}
              </span>
            </div>
          </div>
        </header>

        {/* Live AI Crawler Policy & Edge Stack Panel (Shared Component) */}
        <AiPolicyEdgePanel
          aiPolicy={{
            robots_status: profile.robotsStatus,
            llms_txt_present: profile.llmsTxtPresent,
            llms_full_present: profile.llmsFullPresent,
            ai_openness_score: profile.aiOpennessScore,
            policy_tier: profile.policyTier,
            bot_rules: profile.botRules,
          }}
          edgeStack={{
            cdn_provider: profile.cdnProvider,
            server_header: profile.serverHeader,
            http3_supported: profile.http3Supported,
            hsts_enabled: profile.hstsEnabled,
            ipv6_supported: false,
            ttfb_probe_ms: profile.ttfbProbeMs,
          }}
        />

        {/* Ecosystem Next Actions Card */}
        <section className="p-5 sm:p-6 rounded-2xl bg-white/[0.02] border border-white/[0.08] mt-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h2 className="text-sm font-bold text-white m-0">
              Deep Citation &amp; Model Calibration Context
            </h2>
            <p className="text-xs text-[#94a3b8] mt-1 mb-0 max-w-xl">
              Inspect Pulse&apos;s empirical accuracy backtests on our Methodology page, or audit how AI answer engines retrieve and cite <span className="text-white font-mono">{profile.domain}</span> with CiteRoute GEO.
            </p>
          </div>
          <div className="flex items-center gap-2.5 flex-shrink-0">
            <Link
              href="/methodology"
              className="px-3.5 py-2 rounded-xl text-xs font-semibold bg-white/[0.04] hover:bg-white/[0.08] border border-white/10 text-white transition-all"
            >
              Methodology &amp; Backtest
            </Link>
            <a
              href={`https://www.citeroute.com/?domain=${encodeURIComponent(profile.domain)}`}
              target="_blank"
              rel="noopener noreferrer"
              className="px-3.5 py-2 rounded-xl text-xs font-bold bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/35 text-emerald-300 transition-all"
            >
              CiteRoute GEO ↗
            </a>
          </div>
        </section>
      </main>
    </div>
  );
}
