'use client';

import React, { useMemo, useState } from 'react';
import { SiteConfig } from '../data/sites';
import { SiteDetails } from '../data/details';
import FaviconImage from './ui/FaviconImage';
import VisitsCounter from './ui/VisitsCounter';
import { getMostSearchedTopics } from '../../utils/searchTopics';
import { RadarStatsData } from '../../types/radar';
import WebVitalsPanel, { WebVitalsData } from './ui/WebVitalsPanel';
import WikiInterestPanel, { WikiViewsData } from './ui/WikiInterestPanel';
import SecurityPanel, { SecurityData } from './ui/SecurityPanel';

interface SiteDetailModalProps {
  site: SiteConfig;
  details: SiteDetails;
  pageLoadTime: number;
  radarStats: RadarStatsData | null;
  incidentInfo?: { severity: 'outage' | 'degraded'; message?: string };
  onClose: () => void;
}

function LiveBadge({ title }: { title?: string }) {
  return (
    <span
      title={title}
      className="inline-flex items-center gap-1 text-[9px] font-extrabold text-emerald-400 bg-emerald-400/10 border border-emerald-400/20 px-1.5 py-0.5 rounded-full uppercase tracking-wider"
    >
      <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
      CF Radar
    </span>
  );
}

// ── ChartSection: tabbed 24h traffic wave + 30-day rank history ───────────────

interface ChartSectionProps {
  site: SiteConfig;
  details: SiteDetails;
  chartPoints: { x: number; y: number; value: number; hour: number }[];
  linePath: string;
  fillPath: string;
  radarStats: RadarStatsData | null;
}

function ChartSection({ site, details, chartPoints, linePath, fillPath }: ChartSectionProps) {
  const [activeTab, setActiveTab] = useState<'24h' | '30d'>('24h');

  // ── 30-day rank history chart ─────────────────────────────────────────────
  const rankPoints = useMemo(() => {
    if (!site.rank_history || site.rank_history.length < 2) return [];
    const sorted = [...site.rank_history].sort(
      (a, b) => new Date(a.date).getTime() - new Date(b.date).getTime()
    );
    return sorted;
  }, [site.rank_history]);

  const rankChartData = useMemo(() => {
    if (rankPoints.length < 2) return null;
    const width = 580;
    const height = 110;
    const ranks = rankPoints.map((p) => p.rank);
    const minRank = Math.min(...ranks);
    const maxRank = Math.max(...ranks);
    const range = maxRank - minRank || 1;

    const pts = rankPoints.map((p, idx) => {
      const x = (idx / (rankPoints.length - 1)) * width;
      // Invert: lower rank number (better) = higher on chart
      const y = minRank === maxRank ? 50 : 15 + ((p.rank - minRank) / range) * 80;
      return { x, y, rank: p.rank, date: p.date, idx };
    });

    const linePath = pts.map((pt, i) => `${i === 0 ? 'M' : 'L'} ${pt.x} ${pt.y}`).join(' ');
    const fillPath = `M 0 ${height} ${pts.map((pt) => `L ${pt.x} ${pt.y}`).join(' ')} L ${width} ${height} Z`;

    const best = pts.reduce((a, b) => (a.rank < b.rank ? a : b));
    const worst = pts.reduce((a, b) => (a.rank > b.rank ? a : b));

    return { pts, linePath, fillPath, minRank, maxRank, best, worst };
  }, [rankPoints]);

  const hasRankHistory = rankChartData !== null && rankChartData.pts.length >= 2;

  return (
    <div className="chart-container text-left">
      {/* Tab header */}
      <div className="flex items-center gap-2 mb-4">
        <button
          onClick={() => setActiveTab('24h')}
          className={`text-xs font-bold px-3 py-1.5 rounded-lg transition-all ${
            activeTab === '24h'
              ? 'bg-white/10 text-white'
              : 'text-[#6d8196] hover:text-white hover:bg-white/[0.05]'
          }`}
        >
          24h Traffic Wave
          {details.historySource === 'live' && (
            <span className="ml-1.5 text-[9px] text-emerald-400 font-extrabold">● LIVE</span>
          )}
        </button>
        <button
          onClick={() => setActiveTab('30d')}
          className={`text-xs font-bold px-3 py-1.5 rounded-lg transition-all ${
            activeTab === '30d'
              ? 'bg-white/10 text-white'
              : 'text-[#6d8196] hover:text-white hover:bg-white/[0.05]'
          } ${!hasRankHistory ? 'opacity-40 cursor-not-allowed' : ''}`}
          disabled={!hasRankHistory}
          title={!hasRankHistory ? 'Not enough rank history data yet' : undefined}
        >
          30-Day Rank
          {!hasRankHistory && <span className="ml-1 text-[10px]">N/A</span>}
        </button>
      </div>

      {activeTab === '24h' && (
        <>
          <div className="chart-wrapper-svg">
            <svg viewBox="0 0 580 110" className="chart-svg">
              <defs>
                <linearGradient id="chart-gradient" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor={site.color} stopOpacity="0.4" />
                  <stop offset="100%" stopColor={site.color} stopOpacity="0.0" />
                </linearGradient>
              </defs>
              <line x1="0" y1="20" x2="580" y2="20" className="chart-grid-line" />
              <line x1="0" y1="50" x2="580" y2="50" className="chart-grid-line" />
              <line x1="0" y1="80" x2="580" y2="80" className="chart-grid-line" />
              {fillPath && <path d={fillPath} className="chart-fill-path" />}
              {linePath && (
                <path
                  d={linePath}
                  className="chart-trend-line"
                  style={{ stroke: site.color, ...({ '--brand-glow': site.glow } as React.CSSProperties) }}
                />
              )}
              {chartPoints.map((pt, i) => (
                <circle
                  key={i}
                  cx={pt.x}
                  cy={pt.y}
                  className="chart-dot"
                  style={{ ...({ '--brand-color': site.color } as React.CSSProperties) }}
                >
                  <title>{`Hour ${pt.hour}:00 - Traffic Capacity: ${pt.value}%`}</title>
                </circle>
              ))}
            </svg>
          </div>
          <div className="chart-axis-labels">
            <span>24h Ago</span>
            <span>12h Ago</span>
            <span>Now</span>
          </div>
        </>
      )}

      {activeTab === '30d' && rankChartData && (
        <>
          <div className="chart-wrapper-svg">
            <svg viewBox="0 0 580 110" className="chart-svg">
              <defs>
                <linearGradient id="rank-gradient" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor={site.color} stopOpacity="0.35" />
                  <stop offset="100%" stopColor={site.color} stopOpacity="0.0" />
                </linearGradient>
              </defs>
              {/* Grid lines */}
              <line x1="0" y1="20" x2="580" y2="20" className="chart-grid-line" />
              <line x1="0" y1="55" x2="580" y2="55" className="chart-grid-line" />
              <line x1="0" y1="90" x2="580" y2="90" className="chart-grid-line" />
              {/* Fill area */}
              <path d={rankChartData.fillPath} fill="url(#rank-gradient)" opacity="0.5" />
              {/* Line */}
              <path
                d={rankChartData.linePath}
                fill="none"
                stroke={site.color}
                strokeWidth="2"
                strokeLinejoin="round"
                strokeLinecap="round"
                style={{ filter: `drop-shadow(0 0 4px ${site.glow})` }}
              />
              {/* Best / Worst or Stable Rank label */}
              {rankChartData.minRank === rankChartData.maxRank ? (
                <>
                  <circle cx={rankChartData.best.x} cy={rankChartData.best.y} r="4" fill={site.color} />
                  <text
                    x={Math.min(rankChartData.best.x + 6, 510)}
                    y={rankChartData.best.y - 6}
                    fontSize="9"
                    fill="#82c8e5"
                    fontWeight="bold"
                  >
                    #{rankChartData.best.rank} Steady
                  </text>
                </>
              ) : (
                <>
                  {/* Best rank label */}
                  <circle cx={rankChartData.best.x} cy={rankChartData.best.y} r="4" fill={site.color} />
                  <text
                    x={Math.min(rankChartData.best.x + 6, 530)}
                    y={rankChartData.best.y - 6}
                    fontSize="9"
                    fill="#4ade80"
                    fontWeight="bold"
                  >
                    #{rankChartData.best.rank} Best
                  </text>
                  {/* Worst rank label */}
                  <circle cx={rankChartData.worst.x} cy={rankChartData.worst.y} r="4" fill="#f87171" />
                  <text
                    x={Math.min(rankChartData.worst.x + 6, 510)}
                    y={rankChartData.worst.y + 14}
                    fontSize="9"
                    fill="#f87171"
                    fontWeight="bold"
                  >
                    #{rankChartData.worst.rank} Worst
                  </text>
                </>
              )}
              {/* Hover dots */}
              {rankChartData.pts.map((pt, i) => (
                <circle
                  key={i}
                  cx={pt.x}
                  cy={pt.y}
                  r="3"
                  fill="transparent"
                  stroke={site.color}
                  strokeWidth="1.5"
                  opacity="0"
                  className="chart-dot"
                  style={{ ...({ '--brand-color': site.color } as React.CSSProperties) }}
                >
                  <title>{`${new Date(pt.date).toLocaleDateString()} - Rank #${pt.rank}`}</title>
                </circle>
              ))}
            </svg>
          </div>
          <div className="chart-axis-labels">
            <span>30 Days Ago</span>
            <span>15 Days Ago</span>
            <span>Today</span>
          </div>
          <p className="text-[10px] text-[#6d8196] mt-2">
            Lower rank number = higher position. Y-axis inverted: top of chart = better rank.
          </p>
        </>
      )}
    </div>
  );
}

/**
 * The full-screen site detail modal showing:
 * - Site identity header (logo, name, URL, category)
 * - Aggregate stat boxes (bounce rate, visit duration, visits since landing)
 * - Desktop/mobile device split bar
 * - 24-hour traffic wave chart
 * - Top geographies breakdown
 * - Most searched topics / keywords
 * - Fun fact trivia
 */
export default function SiteDetailModal({
  site,
  details,
  pageLoadTime,
  radarStats,
  incidentInfo,
  onClose,
}: SiteDetailModalProps) {
  const chartPoints = useMemo(() => {
    const width = 580;
    const height = 110;
    const history = details.trafficHistory;
    return history.map((val, idx) => {
      const x = (idx / (history.length - 1)) * width;
      const y = height - (val / 100) * 80 - 15;
      return { x, y, value: val, hour: idx };
    });
  }, [details]);

  const linePath = useMemo(() => {
    if (chartPoints.length === 0) return '';
    return chartPoints.map((pt, i) => `${i === 0 ? 'M' : 'L'} ${pt.x} ${pt.y}`).join(' ');
  }, [chartPoints]);

  const fillPath = useMemo(() => {
    if (chartPoints.length === 0) return '';
    const start = `M 0 110`;
    const points = chartPoints.map((pt) => `L ${pt.x} ${pt.y}`).join(' ');
    const end = `L 580 110 Z`;
    return `${start} ${points} ${end}`;
  }, [chartPoints]);

  const displayedKeywords = useMemo(() => {
    const raw = details.keywords && details.keywords.length > 0 ? details.keywords : [];
    return raw.length > 0 ? raw : getMostSearchedTopics({ name: site.name, category: site.category });
  }, [details.keywords, site.name, site.category]);

  const [enrichment, setEnrichment] = useState<{
    webVitals: Record<string, unknown> | null;
    wikiViews: Record<string, unknown> | null;
    security: Record<string, unknown> | null;
    aiPolicy?: Record<string, unknown> | null;
    edgeStack?: Record<string, unknown> | null;
  } | null>(null);

  React.useEffect(() => {
    if (!site?.id) return;
    fetch(`/api/site-enrichment?id=${site.id}`)
      .then((r) => r.ok ? r.json() : Promise.reject(new Error("API Error")))
      .then(setEnrichment)
      .catch(() => {});
  }, [site?.id]);

  return (
    <div
      className="modal-overlay animate-fadeIn"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="modal-content"
        style={{
          ...({ '--brand-color': site.color, '--brand-glow': site.glow } as React.CSSProperties),
        }}
      >
        <div className="modal-body">
          {/* Header */}
          <div className="modal-header-section flex-wrap gap-y-2">
            <div className="modal-title-area">
              <div
                className="modal-logo"
                style={{
                  backgroundColor: site.color,
                  border: site.color === '#ffffff' ? '1px solid rgba(255,255,255,0.2)' : 'none',
                }}
              >
                <FaviconImage url={site.url} logo={site.logo} color={site.color} />
              </div>
              <div className="modal-headline">
                <div className="modal-name-row">
                  <h2 className="modal-name">{site.name}</h2>
                  <span className="list-category-badge">{site.category}</span>
                </div>
                <a href={site.url} target="_blank" rel="noopener noreferrer" className="modal-url-link">
                  {site.url}
                </a>
              </div>
            </div>
            <button
              className="modal-close-btn"
              onClick={onClose}
            >
              &times;
            </button>
          </div>

          {/* Active Incident / Service Degradation Advisory Banner */}
          {incidentInfo && (
            <div
              className={`p-4 rounded-2xl border mb-6 text-left flex items-start gap-3.5 backdrop-blur-sm ${
                incidentInfo.severity === 'outage'
                  ? 'border-rose-500/30 bg-rose-500/10 text-rose-200 shadow-lg shadow-rose-500/10'
                  : 'border-amber-500/30 bg-amber-500/10 text-amber-200 shadow-lg shadow-amber-500/10'
              }`}
            >
              <span className="text-lg select-none shrink-0 mt-0.5">
                {incidentInfo.severity === 'outage' ? '🚨' : '⚠️'}
              </span>
              <div className="space-y-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <span
                    className={`text-[9px] font-extrabold uppercase tracking-wider px-2 py-0.5 rounded-full ${
                      incidentInfo.severity === 'outage'
                        ? 'bg-rose-500/20 text-rose-300 border border-rose-500/30'
                        : 'bg-amber-500/20 text-amber-300 border border-amber-500/30'
                    }`}
                  >
                    {incidentInfo.severity === 'outage' ? 'Critical Outage' : 'Service Advisory (Degraded)'}
                  </span>
                  <span className="text-xs font-bold text-white">
                    {incidentInfo.severity === 'outage' ? 'Active System Disruption' : 'Partial Sub-Service Impairment'}
                  </span>
                </div>
                <p className="text-xs text-white/85 leading-relaxed">
                  {incidentInfo.message || (
                    incidentInfo.severity === 'outage'
                      ? `${site.name}'s official status page confirms an active critical service disruption.`
                      : `${site.name} is reporting degraded performance on partial sub-services. Core CDN, DNS, and Edge infrastructure remain operational.`
                  )}
                </p>
              </div>
            </div>
          )}

          {/* Executive Profile Card */}
          <div className="p-5 rounded-2xl bg-white/[0.02] border border-white/10 mb-6 text-left">
            <div className="flex items-center justify-between border-b border-white/5 pb-3 mb-4">
              <span className="text-[11px] font-bold tracking-widest text-[#82c8e5] uppercase">
                Executive Overview
              </span>
              <span className="text-[10px] font-mono text-white/40 uppercase">
                Verified Dossier
              </span>
            </div>
            
            <p className="text-sm leading-relaxed text-white/90 m-0">
              {details.description}
            </p>

            {/* 4-Chip Metadata Grid */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 mt-4 pt-4 border-t border-white/5 text-left">
              <div className="p-2 rounded-xl bg-white/[0.02] border border-white/5">
                <span className="text-[9px] font-bold text-white/40 uppercase tracking-wider block">
                  Headquarters
                </span>
                <span className="text-xs font-semibold text-white/90 mt-0.5 block truncate" title={details.headquarters}>
                  {details.headquarters}
                </span>
              </div>
              <div className="p-2 rounded-xl bg-white/[0.02] border border-white/5">
                <span className="text-[9px] font-bold text-white/40 uppercase tracking-wider block">
                  Founded
                </span>
                <span className="text-xs font-semibold text-white/90 mt-0.5 block">
                  {details.founded}
                </span>
              </div>
              <div className="p-2 rounded-xl bg-white/[0.02] border border-white/5">
                <span className="text-[9px] font-bold text-white/40 uppercase tracking-wider block">
                  Business Model
                </span>
                <span className="text-xs font-semibold text-white/90 mt-0.5 block truncate" title={details.businessModel}>
                  {details.businessModel}
                </span>
              </div>
              <div className="p-2 rounded-xl bg-white/[0.02] border border-white/5">
                <span className="text-[9px] font-bold text-white/40 uppercase tracking-wider block">
                  Infrastructure
                </span>
                <span className="text-xs font-semibold text-white/90 mt-0.5 block truncate" title={details.primaryTech}>
                  {details.primaryTech}
                </span>
              </div>
            </div>
          </div>

          {/* Stat boxes: Real Telemetry (CrUX Field + RFC 9309 AI Policy + Live Counter) */}
          <div className="modal-stats-grid text-left">
            {(() => {
              const lcpRaw = enrichment?.webVitals?.lcp_p75;
              const lcpNum = typeof lcpRaw === 'number' ? lcpRaw : Number(lcpRaw);
              const cwvGrade =
                typeof enrichment?.webVitals?.cwv_grade === 'string'
                  ? enrichment.webVitals.cwv_grade
                  : null;
              const hasCrux = Number.isFinite(lcpNum) && lcpNum > 0;

              return (
                <div className="modal-stat-box">
                  <span className="modal-stat-label">
                    {hasCrux ? 'Core Web Vitals' : 'Baseline Traffic'}{' '}
                    <span
                      className={`text-[10px] font-semibold px-1.5 py-0.5 rounded-full ml-1 ${
                        hasCrux
                          ? 'text-emerald-300 bg-emerald-500/10'
                          : 'text-[#82c8e5]/70 bg-[#82c8e5]/10'
                      }`}
                    >
                      {hasCrux ? 'CrUX Field' : 'PTI v3.0'}
                    </span>
                  </span>
                  <span className="modal-stat-value flex items-center gap-2">
                    {hasCrux ? `${(lcpNum / 1000).toFixed(1)}s LCP` : site.baseline}
                    {hasCrux && cwvGrade && (
                      <span className="text-[11px] font-mono px-1.5 py-0.5 rounded bg-white/[0.06] text-[#82c8e5]">
                        Grade {cwvGrade}
                      </span>
                    )}
                  </span>
                </div>
              );
            })()}

            {(() => {
              const policyTier =
                typeof enrichment?.aiPolicy?.policy_tier === 'string'
                  ? enrichment.aiPolicy.policy_tier
                  : null;
              const scoreRaw = enrichment?.aiPolicy?.ai_openness_score;
              const aiScore = typeof scoreRaw === 'number' ? scoreRaw : Number(scoreRaw);
              const hasLlmsTxt = Boolean(enrichment?.aiPolicy?.llms_txt_present);
              const hasAiPolicy = Boolean(policyTier && Number.isFinite(aiScore));

              return (
                <div className="modal-stat-box">
                  <span className="modal-stat-label">
                    {hasAiPolicy ? 'AI Crawler Policy' : 'Global Rank'}{' '}
                    <span
                      className={`text-[10px] font-semibold px-1.5 py-0.5 rounded-full ml-1 ${
                        hasAiPolicy
                          ? 'text-emerald-300 bg-emerald-500/10'
                          : 'text-[#82c8e5]/70 bg-[#82c8e5]/10'
                      }`}
                    >
                      {hasAiPolicy ? 'RFC 9309' : 'Engine v3'}
                    </span>
                  </span>
                  <span className="modal-stat-value flex items-center gap-1.5 flex-wrap">
                    {hasAiPolicy ? (
                      <>
                        <span>{aiScore}/100</span>
                        <span className="text-[11px] font-mono px-1.5 py-0.5 rounded bg-white/[0.06] text-white/80">
                          {policyTier}
                        </span>
                        {hasLlmsTxt && (
                          <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-[#82c8e5]/15 text-[#82c8e5]">
                            /llms.txt
                          </span>
                        )}
                      </>
                    ) : (
                      `#${site.rank}`
                    )}
                  </span>
                </div>
              );
            })()}

            <div className="modal-stat-box">
              <span className="modal-stat-label">Visits Since Landing</span>
              <span className="modal-stat-value glow-ticker">
                <VisitsCounter rate={site.rate} pageLoadTime={pageLoadTime} />
              </span>
              <span className="text-[10px] font-mono text-[#6d8196] mt-0.5 block">
                {site.rate.toLocaleString('en-US')} req/s
              </span>
            </div>
          </div>

          {enrichment?.edgeStack && (
            <div className="flex items-center justify-between flex-wrap gap-2 px-3.5 py-2.5 rounded-xl bg-white/[0.02] border border-white/[0.06] mb-5 text-[11px]">
              <span className="text-[#6d8196] font-bold uppercase tracking-wider text-[10px]">
                Edge Telemetry
              </span>
              <div className="flex items-center gap-2 flex-wrap font-mono">
                <span className="px-2 py-0.5 rounded bg-white/[0.04] text-[#82c8e5] border border-white/[0.06]">
                  CDN: {String(enrichment.edgeStack.cdn_provider ?? 'Origin')}
                </span>
                {Boolean(enrichment.edgeStack.http3_supported) && (
                  <span className="px-2 py-0.5 rounded bg-emerald-500/10 text-emerald-300 border border-emerald-500/20">
                    HTTP/3
                  </span>
                )}
                {Boolean(enrichment.edgeStack.hsts_enabled) && (
                  <span className="px-2 py-0.5 rounded bg-blue-500/10 text-blue-300 border border-blue-500/20">
                    HSTS
                  </span>
                )}
                {Boolean(enrichment.edgeStack.ipv6_supported) && (
                  <span className="px-2 py-0.5 rounded bg-white/[0.05] text-slate-300 border border-white/10">
                    IPv6
                  </span>
                )}
              </div>
            </div>
          )}

          {/* Device Split */}
          <div className="device-split-container text-left">

            <div className="device-labels">
              <span className="flex items-center gap-2">
                <span className="text-[10px] font-semibold text-[#82c8e5]/70 bg-[#82c8e5]/10 px-1.5 py-0.5 rounded-full">
                  PTI model
                </span>
              </span>
              <span className="device-label-item">
                <span className="device-dot desktop" style={{ backgroundColor: site.color }} />
                Desktop: {details.desktopShare}%
              </span>
              <span className="device-label-item">
                <span className="device-dot mobile" />
                Mobile: {details.mobileShare}%
              </span>
            </div>
            <div className="device-bar-track">
              <div
                className="device-bar-fill"
                style={{ width: `${details.desktopShare}%`, backgroundColor: site.color }}
              />
            </div>
          </div>

          {/* Chart Section with tabs */}
          <ChartSection site={site} details={details} chartPoints={chartPoints} linePath={linePath} fillPath={fillPath} radarStats={radarStats} />

          {/* Top Geographies */}
          <div className="geo-section text-left">
            <h4 className="geo-title flex items-center gap-2">
              Top Traffic Geographies
              {details.geoSource === 'cloudflare' ? (
                <LiveBadge title="Derived from Cloudflare Radar Top-20 domain rankings across 115 countries" />
              ) : (
                <span className="text-[10px] font-semibold text-[#82c8e5]/70 bg-[#82c8e5]/10 px-1.5 py-0.5 rounded-full">PTI model</span>
              )}
            </h4>
            <div className="geo-grid">
              {details.geographies.map((geo, index) => (
                <div key={index} className="geo-row">
                  <div className="geo-info-row">
                    <span className="geo-country-name">{geo.country}</span>
                    <span className="geo-percentage" style={{ color: site.color }}>
                      {geo.percentage}%
                    </span>
                  </div>
                  <div className="geo-bar-track">
                    <div
                      className="geo-bar-fill"
                      style={{ width: `${geo.percentage}%`, backgroundColor: site.color }}
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Related Topics */}
          <div className="geo-section text-left mt-6 animate-fadeIn">
            <h4 className="geo-title flex items-center gap-2">
              Related Topics
              <span className="text-[10px] font-semibold text-[#82c8e5]/70 bg-[#82c8e5]/10 px-1.5 py-0.5 rounded-full">Editorial</span>
            </h4>
            <p className="text-[10px] text-white/30 mt-1 mb-3">
              Category-derived topic associations - not real search-query data.
            </p>
            <div className="flex flex-wrap gap-2">
              {displayedKeywords.map((kw, index) => (
                <div
                  key={index}
                  className="px-3.5 py-1.5 rounded-xl text-xs font-semibold border transition-all duration-300 select-none cursor-default"
                  style={{
                    backgroundColor: 'color-mix(in srgb, var(--brand-color) 4%, rgba(255,255,255,0.02))',
                    borderColor: 'rgba(255, 255, 255, 0.05)',
                    color: 'rgba(255, 255, 255, 0.85)',
                  }}
                  onMouseEnter={(e) => {
                    e.currentTarget.style.borderColor = site.color;
                    e.currentTarget.style.color = '#ffffff';
                    e.currentTarget.style.boxShadow = `0 0 16px ${site.glow}`;
                    e.currentTarget.style.transform = 'translateY(-2px)';
                  }}
                  onMouseLeave={(e) => {
                    e.currentTarget.style.borderColor = 'rgba(255, 255, 255, 0.05)';
                    e.currentTarget.style.color = 'rgba(255, 255, 255, 0.85)';
                    e.currentTarget.style.boxShadow = 'none';
                    e.currentTarget.style.transform = 'translateY(0)';
                  }}
                >
                  {kw}
                </div>
              ))}
            </div>
          </div>

          {/* -- Enrichment Panels (CrUX + Wikipedia + Security) -- */}
          {enrichment?.webVitals && (
            <WebVitalsPanel data={enrichment.webVitals as unknown as WebVitalsData} />
          )}
          {enrichment?.wikiViews && (
            <WikiInterestPanel data={enrichment.wikiViews as unknown as WikiViewsData} color={site.color} />
          )}
          {enrichment?.security && (
            <SecurityPanel data={enrichment.security as unknown as SecurityData} />
          )}

          {/* Market & Traffic Intelligence Card */}
          <div 
            className="p-5 rounded-2xl bg-white/[0.02] border transition-all mt-6 text-left"
            style={{
              borderColor: 'color-mix(in srgb, var(--brand-color) 30%, rgba(255,255,255,0.08))',
              boxShadow: `0 4px 20px -8px ${site.glow}`
            }}
          >
            <div className="flex items-center justify-between border-b border-white/5 pb-3 mb-3">
              <span className="text-[11px] font-bold tracking-widest text-[#82c8e5] uppercase">
                Market &amp; Traffic Intelligence
              </span>
              <span 
                className="text-[10px] font-mono font-semibold px-2 py-0.5 rounded-full"
                style={{
                  backgroundColor: 'color-mix(in srgb, var(--brand-color) 15%, transparent)',
                  color: site.color
                }}
              >
                PTI Analysis
              </span>
            </div>
            <p className="text-sm leading-relaxed text-white/85 m-0 mb-3">
              {details.marketIntelligence}
            </p>
            <div className="pt-3 border-t border-white/5 flex items-start gap-2">
              <span className="text-[10px] font-bold text-white/40 uppercase tracking-wider whitespace-nowrap mt-0.5">
                Historical Milestone:
              </span>
              <span className="text-xs text-white/70 leading-normal">
                {details.funFact}
              </span>
            </div>
          </div>

          {/* AI Search & Generative Engine Optimization (GEO) via CiteRoute */}
          <div className="p-4 sm:p-5 rounded-2xl bg-gradient-to-r from-[#05AD98]/10 via-[#05AD98]/5 to-transparent border border-[#05AD98]/25 mt-6 text-left flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <span className="w-2 h-2 rounded-full bg-[#05AD98] animate-pulse" />
                <span className="text-xs font-bold text-white tracking-wide">
                  AI Search &amp; GEO Observability
                </span>
                <span className="text-[9px] font-mono font-bold text-[#05AD98] bg-[#05AD98]/15 border border-[#05AD98]/30 px-1.5 py-0.5 rounded">
                  via CiteRoute
                </span>
              </div>
              <p className="text-[11px] text-[#8fa2b2] leading-relaxed max-w-md">
                Audit how {site.name} is cited across ChatGPT, Perplexity, and Claude, and inspect machine-readable <code className="text-[#05AD98] font-mono">agent.json</code> endpoints.
              </p>
            </div>
            <a
              href={`https://www.citeroute.com/audit?domain=${encodeURIComponent(site.url.replace(/^https?:\/\//, '').replace(/\/$/, ''))}`}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold bg-[#05AD98] hover:bg-[#038a79] text-white shadow-lg shadow-[#05AD98]/20 transition-all shrink-0 group"
            >
              <span>Scan on CiteRoute</span>
              <svg className="w-3.5 h-3.5 group-hover:translate-x-0.5 transition-transform" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M14 5l7 7m0 0l-7 7m7-7H3"/></svg>
            </a>
          </div>
        </div>
      </div>
    </div>
  );
}
