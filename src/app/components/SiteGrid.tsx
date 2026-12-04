'use client';

import React from 'react';
import Link from 'next/link';
import { SiteConfig, CATEGORIES } from '../data/sites';
import FaviconImage from './ui/FaviconImage';
import VisitsCounter from './ui/VisitsCounter';
import RankSparkline from './ui/RankSparkline';
import Pagination from './ui/Pagination';

const CATEGORY_LABEL_MAP: Record<string, string> = Object.fromEntries(
  CATEGORIES.filter((c) => c.id !== 'all').map((c) => [c.id, c.label])
);

function formatCategoryBadge(category: string): string {
  return (
    CATEGORY_LABEL_MAP[category] ??
    (category ? category.charAt(0).toUpperCase() + category.slice(1) : 'Web')
  );
}

interface SiteGridProps {
  displayedSites: SiteConfig[];
  viewLayout: 'grid' | 'list';
  isMounted: boolean;
  pageLoadTime: number;
  sitesWithIncidents: Set<string>;
  incidentSeverityMap?: Map<string, { severity: 'outage' | 'degraded'; message?: string }>;
  watchlistIds: string[];
  compareModeActive: boolean;
  selectedCompareIds: string[];
  watchlistFilter: boolean;
  onSiteClick: (site: SiteConfig) => void;
  onToggleStar: (siteId: string, e: React.MouseEvent) => void;
  onToggleCompareSelect: (siteId: string, e: React.ChangeEvent<HTMLInputElement>) => void;
  onShowAddCustomModal: () => void;
  getRankChange: (site: SiteConfig) => number | null;
  currentPage: number;
  totalPages: number;
  onPageChange: (page: number) => void;
  totalItems: number;
  startIndex: number;
  endIndex: number;
  onResetFilters: () => void;
  /**
   * When a non-global filter is active (category, search, tier, watchlist),
   * this map contains the 1-based position of each site within the filtered
   * list. Cards show this position instead of site.rank so there are no gaps.
   * Omit (undefined) when the full unfiltered catalog is shown.
   */
  displayRankMap?: Record<string, number>;
  /**
   * Highest visitor rate (visits/sec) in the active filtered view.
   * Used to log-scale the progress bar so power-law web traffic renders
   * a proportional, readable bar across all 200 ranks and within category filters.
   */
  maxRate?: number;
}

/**
 * Log10-scaled bar fill (anchored at 3 visits/sec up to the active view's leader)
 * so power-law traffic distributions display meaningful visual widths from #1 to #200.
 */
function getProgressBarWidth(site: SiteConfig, maxRate?: number): number {
  const leaderRate = maxRate && maxRate > 0 ? maxRate : 32343;
  if (site.rate <= 0) return 6;
  if (site.rate >= leaderRate) return 100;
  const minLog = Math.log10(3);
  const maxLog = Math.log10(Math.max(leaderRate, 10));
  const curLog = Math.log10(Math.max(site.rate, 3));
  const pct = ((curLog - minLog) / (maxLog - minLog)) * 100;
  return Math.max(8, Math.min(100, Math.round(pct * 10) / 10));
}

/**
 * Renders the site card grid or list view, plus the infinite scroll trigger,
 * the empty state message, and the "Track Custom Domain" ghost card.
 */
export default function SiteGrid({
  displayedSites,
  viewLayout,
  isMounted,
  pageLoadTime,
  sitesWithIncidents,
  incidentSeverityMap,
  watchlistIds,
  compareModeActive,
  selectedCompareIds,
  watchlistFilter,
  onSiteClick,
  onToggleStar,
  onToggleCompareSelect,
  onShowAddCustomModal,
  getRankChange,
  currentPage,
  totalPages,
  onPageChange,
  totalItems,
  startIndex,
  endIndex,
  onResetFilters,
  displayRankMap,
  maxRate,
}: SiteGridProps) {
  // When a filter narrows the list we show position-within-view, not global rank,
  // so there are no confusing gaps (e.g. "RANK #15" jumps to "RANK #18").
  const getDisplayRank = (site: SiteConfig) => displayRankMap?.[site.id] ?? site.rank;
  const rankLabel = displayRankMap ? 'IN VIEW' : 'RANK';
  return (
    <>
      {viewLayout === 'grid' ? (
        <div className="counters-grid mt-4 w-full">
          {displayedSites.map((site) => {
            const incident = incidentSeverityMap?.get(site.id);
            const hasIncident = incident ? true : sitesWithIncidents.has(site.id);
            const isOutage = incident ? incident.severity === 'outage' : hasIncident;
            const isDegraded = incident ? incident.severity === 'degraded' : false;

            return (
            <div
              key={site.id}
              data-site-item="true"
              data-site-id={site.id}
              className={`card card-visible cursor-pointer ${
                isOutage ? 'card-incident animate-pulse' : isDegraded ? 'card-degraded' : ''
              }`}
              onClick={() => onSiteClick(site)}
              style={{
                ...({ '--brand-color': site.color, '--brand-glow': site.glow } as React.CSSProperties),
              }}
            >
              <div className="card-header">
                <div className="flex items-center gap-1.5">
                  <span className="rank-badge">{rankLabel} #{getDisplayRank(site)}</span>
                  {(() => {
                    const change = getRankChange(site);
                    if (change === null) return null;
                    if (change > 0) {
                      return (
                        <span className="text-[10px] font-mono font-semibold px-1 py-0.5 rounded bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
                          ▲+{change}
                        </span>
                      );
                    }
                    if (change < 0) {
                      return (
                        <span className="text-[10px] font-mono font-semibold px-1 py-0.5 rounded bg-rose-500/10 text-rose-400 border border-rose-500/20">
                          ▼{change}
                        </span>
                      );
                    }
                    return (
                      <span className="text-[10px] font-medium px-1.5 py-0.5 rounded bg-white/[0.04] text-[#7c90a6] border border-white/[0.06]">
                        Steady
                      </span>
                    );
                  })()}
                  {isOutage && (
                    <span className="text-[9px] font-extrabold text-[#ef4444] bg-[#ef4444]/10 border border-[#ef4444]/20 px-1.5 py-0.5 rounded-full uppercase tracking-wider animate-pulse flex items-center gap-0.5 ml-1">
                      Outage
                    </span>
                  )}
                  {isDegraded && (
                    <span className="text-[9px] font-extrabold text-amber-400 bg-amber-400/10 border border-amber-400/20 px-1.5 py-0.5 rounded-full uppercase tracking-wider flex items-center gap-0.5 ml-1">
                      Degraded
                    </span>
                  )}
                  {site.rank_history && site.rank_history.length >= 2 && (
                    <RankSparkline history={site.rank_history} />
                  )}
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    className={`star-btn ${watchlistIds.includes(site.id) ? 'active-star' : ''}`}
                    onClick={(e) => onToggleStar(site.id, e)}
                  >
                    ★
                  </button>
                  <div
                    className="site-logo"
                    style={{
                      backgroundColor: site.color,
                      border: site.color === '#ffffff' ? '1px solid rgba(255,255,255,0.2)' : 'none',
                    }}
                  >
                    <FaviconImage url={site.url} logo={site.logo} color={site.color} />
                  </div>
                </div>
              </div>
              <div className="card-info text-left">
                <div className="flex items-center justify-between">
                  <h2 className="site-name text-left">{site.name}</h2>
                  <Link
                    href={`/sites/${site.id}`}
                    onClick={(e) => e.stopPropagation()}
                    className="text-xs text-[#82c8e5]/70 hover:text-white transition"
                  >
                    Details ↗
                  </Link>
                </div>
                <div className="flex items-center justify-between gap-2 mt-0.5">
                  <a
                    href={site.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={(e) => e.stopPropagation()}
                    className="site-url text-left truncate"
                  >
                    {site.url.replace('https://', '')}
                  </a>
                  <span className="flex-shrink-0 text-[10px] font-semibold text-[#8da0b5] bg-white/[0.04] border border-white/[0.06] px-1.5 py-0.5 rounded-md">
                    {formatCategoryBadge(site.category)}
                  </span>
                </div>
              </div>
              <div className="counter-section text-left">
                <span className="counter-label">VISITS SINCE LANDING</span>
                <div id={`counter-${site.id}`} className="counter-number">
                  {isMounted ? (
                    <VisitsCounter rate={site.rate} pageLoadTime={pageLoadTime} />
                  ) : (
                    '0'
                  )}
                </div>
              </div>
              <div className="card-footer text-left">
                <div className="stat-row">
                  <span className="stat-label">Baseline Traffic</span>
                  <span className="stat-val">{site.baseline}</span>
                </div>
                <div className="stat-row">
                  <span className="stat-label">Estimated Rate</span>
                  <span className="stat-val">{site.rate.toLocaleString('en-US')} req/s</span>
                </div>
                <div
                  className="progress-bar-container"
                  title="Log-scaled relative traffic velocity vs. #1 in active view"
                >
                  <div
                    className="progress-bar-fill"
                    style={{ width: `${getProgressBarWidth(site, maxRate)}%` }}
                  />
                </div>
                {compareModeActive && (
                  <label className="compare-checkbox-label" onClick={(e) => e.stopPropagation()}>
                    <input
                      type="checkbox"
                      checked={selectedCompareIds.includes(site.id)}
                      onChange={(e) => onToggleCompareSelect(site.id, e)}
                    />
                    <span>Select for Battle</span>
                  </label>
                )}
              </div>
            </div>
          );
        })}

          {!watchlistFilter && (
            <div className="add-custom-card" onClick={onShowAddCustomModal}>
              <span className="add-custom-icon">+</span>
              <span className="text-sm font-bold text-[#6d8196]">Track Custom Domain</span>
            </div>
          )}
        </div>
      ) : (
        <div className="counters-list w-full">
          <div className="list-header">
            <span>Rank</span>
            <span>Website</span>
            <span>Category</span>
            <span>Baseline Traffic</span>
            <span>Visits Since Landing</span>
            <span>Progress</span>
          </div>

          {displayedSites.map((site) => {
            const incident = incidentSeverityMap?.get(site.id);
            const hasIncident = incident ? true : sitesWithIncidents.has(site.id);
            const isOutage = incident ? incident.severity === 'outage' : hasIncident;
            const isDegraded = incident ? incident.severity === 'degraded' : false;

            return (
            <div
              key={site.id}
              data-site-item="true"
              data-site-id={site.id}
              className={`list-row card-visible cursor-pointer ${
                isOutage ? 'row-incident animate-pulse' : isDegraded ? 'row-degraded' : ''
              }`}
              onClick={() => onSiteClick(site)}
              style={{
                ...({ '--brand-color': site.color, '--brand-glow': site.glow } as React.CSSProperties),
              }}
            >
              <div className="flex items-center gap-3">
                <button
                  className={`star-btn ${watchlistIds.includes(site.id) ? 'active-star' : ''}`}
                  onClick={(e) => onToggleStar(site.id, e)}
                >
                  ★
                </button>
                <div className="list-rank text-left flex items-center gap-1.5 min-w-0">
                  <span>#{getDisplayRank(site)}</span>
                  {(() => {
                    const change = getRankChange(site);
                    if (change === null || change === 0) return null;
                    if (change > 0) {
                      return (
                        <span className="text-[10px] font-mono font-semibold px-1 py-0.5 rounded bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 shrink-0">
                          ▲+{change}
                        </span>
                      );
                    } else {
                      return (
                        <span className="text-[10px] font-mono font-semibold px-1 py-0.5 rounded bg-rose-500/10 text-rose-400 border border-rose-500/20 shrink-0">
                          ▼{change}
                        </span>
                      );
                    }
                  })()}
                </div>
              </div>

              <div className="list-identity">
                <div
                  className="list-logo"
                  style={{
                    backgroundColor: site.color,
                    border: site.color === '#ffffff' ? '1px solid rgba(255,255,255,0.2)' : 'none',
                  }}
                >
                  <FaviconImage url={site.url} logo={site.logo} color={site.color} />
                </div>
                <div className="list-names text-left">
                  <div className="flex items-center gap-2">
                    <h2 className="list-name">{site.name}</h2>
                    {isOutage && (
                      <span className="text-[8px] font-extrabold text-[#ef4444] bg-[#ef4444]/10 border border-[#ef4444]/20 px-1 py-0.5 rounded-full uppercase tracking-wider animate-pulse">
                        Outage
                      </span>
                    )}
                    {isDegraded && (
                      <span className="text-[8px] font-extrabold text-amber-400 bg-amber-400/10 border border-amber-400/20 px-1 py-0.5 rounded-full uppercase tracking-wider">
                        Degraded
                      </span>
                    )}
                    <Link
                      href={`/sites/${site.id}`}
                      onClick={(e) => e.stopPropagation()}
                      className="text-[0.65rem] text-[#82c8e5]/50 hover:text-white transition"
                    >
                      Details ↗
                    </Link>
                  </div>
                  <a
                    href={site.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={(e) => e.stopPropagation()}
                    className="list-url"
                  >
                    {site.url.replace('https://', '')}
                  </a>
                </div>
              </div>

              <div className="list-category text-left">
                <span className="list-category-badge">{site.category}</span>
              </div>

              <div className="list-baseline text-left">{site.baseline}</div>

              <div className="list-counter-container text-left">
                <span className="counter-label md:hidden">VISITS SINCE LANDING</span>
                <div id={`counter-${site.id}`} className="list-counter-number">
                  {isMounted ? (
                    <VisitsCounter rate={site.rate} pageLoadTime={pageLoadTime} />
                  ) : (
                    '0'
                  )}
                </div>
              </div>

              <div className="list-progressbar">
                <div
                  className="progress-bar-container"
                  title="Log-scaled relative traffic velocity vs. #1 in active view"
                >
                  <div
                    className="progress-bar-fill"
                    style={{ width: `${getProgressBarWidth(site, maxRate)}%` }}
                  />
                </div>
                {compareModeActive && (
                  <label className="compare-checkbox-label" onClick={(e) => e.stopPropagation()}>
                    <input
                      type="checkbox"
                      checked={selectedCompareIds.includes(site.id)}
                      onChange={(e) => onToggleCompareSelect(site.id, e)}
                    />
                    <span>Select for Battle</span>
                  </label>
                )}
              </div>
            </div>
          );
        })}
        </div>
      )}

      {/* Empty state */}
      {displayedSites.length === 0 && (
        <div className="w-full text-center py-20 px-4 flex flex-col items-center justify-center">
          <div className="w-16 h-16 rounded-2xl bg-white/[0.03] border border-white/[0.08] flex items-center justify-center mb-4 text-[#82c8e5]">
            <svg className="w-8 h-8 opacity-80" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.5" d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0zM10 7v3m0 0v3m0-3h3m-3 0H7" />
            </svg>
          </div>
          <h3 className="text-lg font-bold text-white mb-1">No Matching Websites Found</h3>
          <p className="text-sm text-[#6d8196] max-w-md mb-6">
            We couldn&apos;t find any web domains matching your current search query or filter tags.
          </p>
          <div className="flex items-center gap-3">
            <button
              onClick={onResetFilters}
              className="px-5 py-2.5 bg-[#0047ab] text-white rounded-xl text-xs font-semibold hover:bg-[#003c91] transition shadow-md"
            >
              Reset Filters
            </button>
            <button
              onClick={onShowAddCustomModal}
              className="px-5 py-2.5 bg-white/[0.05] border border-white/10 text-white rounded-xl text-xs font-semibold hover:bg-white/[0.1] transition"
            >
              + Track Domain
            </button>
          </div>
        </div>
      )}

      {/* Pagination controls */}
      {totalPages > 1 && (
        <Pagination
          currentPage={currentPage}
          totalPages={totalPages}
          onPageChange={onPageChange}
          totalItems={totalItems}
          startIndex={startIndex}
          endIndex={endIndex}
        />
      )}
    </>
  );
}
