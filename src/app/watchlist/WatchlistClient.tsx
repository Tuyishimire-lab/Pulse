'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import NavHeader from '../components/NavHeader';
import FaviconImage from '../components/ui/FaviconImage';
import { cleanDomain, isValidPublicHostname } from '../../lib/domainAudit';
import type { MoveAttributionEvent } from '../../lib/moveAttribution';
import type { PolicyTier } from '../../lib/aiPolicyMetrics';
import type { AlertChannelType } from '../../lib/watchlistAlerts';

export interface WatchlistCatalogSite {
  id: string;
  name: string;
  url: string;
  rank: number;
  category: string;
  logo: string;
  color: string;
  baseline: string;
  rate: number;
  policyTier: PolicyTier;
}

interface Props {
  sites: WatchlistCatalogSite[];
  attributions: Record<string, MoveAttributionEvent>;
  recentEvents: MoveAttributionEvent[];
}

interface SavedAlertState {
  id: string;
  token: string;
  label: string;
  channelType: AlertChannelType;
  maskedWebhookUrl: string;
  watchedTargets: string[];
  triggerRankDelta: number;
  triggerAiPolicy: boolean;
  triggerOutage: boolean;
  status: string;
}

interface AlertDeliveryRow {
  id: number;
  eventType: string;
  payloadSummary: string;
  httpStatus: number | null;
  deliveredAt: string;
}

const DEFAULT_WATCHLIST = ['chatgpt', 'claude', 'gemini', 'perplexity', 'github'];
const STORAGE_WATCHLIST_KEY = 'pulse.watchlist.sites.v1';
const STORAGE_ALERT_KEY = 'pulse.watchlist.alert.v1';

const TIER_BADGE: Record<PolicyTier, string> = {
  Open: 'bg-emerald-500/10 text-emerald-300 border-emerald-500/30',
  Selective: 'bg-amber-500/10 text-amber-300 border-amber-500/30',
  Restrictive: 'bg-rose-500/10 text-rose-300 border-rose-500/30',
  Unknown: 'bg-slate-500/10 text-slate-300 border-slate-400/25',
};

export default function WatchlistClient({ sites, attributions, recentEvents }: Props) {
  const [watchedIds, setWatchedIds] = useState<string[]>(DEFAULT_WATCHLIST);
  const [searchFilter, setSearchFilter] = useState('');

  // Alert creation / management state
  const [alertLabel, setAlertLabel] = useState('AI & Infra Watchlist');
  const [channelType, setChannelType] = useState<AlertChannelType>('slack');
  const [webhookUrl, setWebhookUrl] = useState('');
  const [rankDelta, setRankDelta] = useState(3);
  const [triggerAiPolicy, setTriggerAiPolicy] = useState(true);
  const [triggerOutage, setTriggerOutage] = useState(true);
  const [isSubmittingAlert, setIsSubmittingAlert] = useState(false);
  const [alertError, setAlertError] = useState<string | null>(null);
  const [alertNotice, setAlertNotice] = useState<string | null>(null);

  const [savedAlert, setSavedAlert] = useState<SavedAlertState | null>(null);
  const [deliveries, setDeliveries] = useState<AlertDeliveryRow[]>([]);
  const [lookupToken, setLookupToken] = useState('');
  const [isTestingPing, setIsTestingPing] = useState(false);
  const [copiedToken, setCopiedToken] = useState(false);

  // Hydrate persisted watchlist + saved alert token cleanly on client
  useEffect(() => {
    const timer = setTimeout(() => {
      try {
        const rawList = window.localStorage.getItem(STORAGE_WATCHLIST_KEY);
        if (rawList) {
          const parsed = JSON.parse(rawList);
          if (Array.isArray(parsed) && parsed.length > 0) {
            setWatchedIds(parsed.filter((x): x is string => typeof x === 'string').slice(0, 20));
          }
        }
        const rawAlert = window.localStorage.getItem(STORAGE_ALERT_KEY);
        if (rawAlert) {
          const parsedAlert = JSON.parse(rawAlert) as SavedAlertState;
          if (parsedAlert?.id && parsedAlert?.token) {
            setSavedAlert(parsedAlert);
          }
        }
      } catch {
        // Ignore storage errors
      }
    }, 0);
    return () => clearTimeout(timer);
  }, []);

  const siteById = useMemo(() => new Map(sites.map((s) => [s.id, s])), [sites]);

  const watchedSites = useMemo(
    () =>
      watchedIds
        .map((id) => siteById.get(id))
        .filter((s): s is WatchlistCatalogSite => Boolean(s)),
    [watchedIds, siteById]
  );

  const watchedCustomDomains = useMemo(
    () =>
      watchedIds.filter((id) => !siteById.has(id) && isValidPublicHostname(id)),
    [watchedIds, siteById]
  );

  const totalWatchedCount = watchedSites.length + watchedCustomDomains.length;
  const customDomainCandidate = useMemo(() => {
    if (!isValidPublicHostname(searchFilter)) return null;
    const cleaned = cleanDomain(searchFilter);
    if (watchedIds.includes(cleaned)) return null;
    if (sites.some((s) => cleanDomain(s.url) === cleaned)) return null;
    return cleaned;
  }, [searchFilter, watchedIds, sites]);

  const quickAddCandidates = useMemo(() => {
    const q = searchFilter.trim().toLowerCase();
    const watchedSet = new Set(watchedIds);
    return sites
      .filter((s) => {
        if (watchedSet.has(s.id)) return false;
        if (!q) return true;
        return (
          s.name.toLowerCase().includes(q) ||
          s.id.toLowerCase().includes(q) ||
          s.url.toLowerCase().includes(q)
        );
      })
      .slice(0, 8);
  }, [sites, watchedIds, searchFilter]);

  const persistWatchlist = (next: string[]) => {
    setWatchedIds(next);
    try {
      window.localStorage.setItem(STORAGE_WATCHLIST_KEY, JSON.stringify(next));
      window.dispatchEvent(new Event('pulse-watchlist-updated'));
    } catch {
      // Ignore storage quota errors
    }
  };

  const handleAddSite = (siteId: string) => {
    if (watchedIds.includes(siteId) || watchedIds.length >= 20) return;
    persistWatchlist([...watchedIds, siteId]);
  };

  const handleRemoveSite = (siteId: string) => {
    if (watchedIds.length <= 1) return;
    persistWatchlist(watchedIds.filter((id) => id !== siteId));
  };

  const handleCreateAlert = async (e: React.FormEvent) => {
    e.preventDefault();
    setAlertError(null);
    setAlertNotice(null);
    setIsSubmittingAlert(true);

    try {
      const res = await fetch('/api/alerts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          label: alertLabel,
          channelType,
          webhookUrl,
          watchedTargets: watchedIds,
          triggerRankDelta: rankDelta,
          triggerAiPolicy,
          triggerOutage,
        }),
      });
      const json = (await res.json()) as {
        success?: boolean;
        error?: string;
        id?: string;
        managementToken?: string;
        maskedWebhookUrl?: string;
        alert?: Omit<SavedAlertState, 'token'>;
      };

      if (!res.ok || !json.success || !json.id || !json.managementToken || !json.alert) {
        setAlertError(json.error ?? 'Failed to create alert rule.');
        return;
      }

      const nextSaved: SavedAlertState = {
        ...json.alert,
        id: json.id,
        token: json.managementToken,
      };
      setSavedAlert(nextSaved);
      setDeliveries([]);
      setWebhookUrl('');
      setAlertNotice('Watchlist webhook rule saved. Store your management token to inspect or delete later.');
      try {
        window.localStorage.setItem(STORAGE_ALERT_KEY, JSON.stringify(nextSaved));
      } catch {
        // Ignore storage errors
      }
    } catch {
      setAlertError('Network error while saving webhook alert.');
    } finally {
      setIsSubmittingAlert(false);
    }
  };

  const handleLoadRuleByToken = async (tokenToLoad: string) => {
    const t = tokenToLoad.trim();
    if (!t) return;
    setAlertError(null);
    setAlertNotice(null);

    try {
      const res = await fetch(`/api/alerts?token=${encodeURIComponent(t)}`);
      const json = (await res.json()) as {
        success?: boolean;
        error?: string;
        alert?: Omit<SavedAlertState, 'token'>;
        deliveries?: AlertDeliveryRow[];
      };
      if (!res.ok || !json.success || !json.alert) {
        setAlertError(json.error ?? 'Could not find alert rule for that token.');
        return;
      }
      const loaded: SavedAlertState = { ...json.alert, token: t };
      setSavedAlert(loaded);
      setDeliveries(json.deliveries ?? []);
      setAlertNotice(`Loaded rule "${loaded.label}".`);
      try {
        window.localStorage.setItem(STORAGE_ALERT_KEY, JSON.stringify(loaded));
      } catch {
        // Ignore storage errors
      }
    } catch {
      setAlertError('Failed to fetch alert rule status.');
    }
  };

  const handleTestPing = async () => {
    if (!savedAlert) return;
    setIsTestingPing(true);
    setAlertError(null);
    setAlertNotice(null);

    try {
      const res = await fetch('/api/alerts/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: savedAlert.id, token: savedAlert.token }),
      });
      const json = (await res.json()) as { success?: boolean; message?: string };
      if (json.success) {
        setAlertNotice(json.message ?? 'Test ping delivered.');
      } else {
        setAlertError(json.message ?? 'Test webhook delivery failed.');
      }
      await handleLoadRuleByToken(savedAlert.token);
    } catch {
      setAlertError('Failed to execute webhook test ping.');
    } finally {
      setIsTestingPing(false);
    }
  };

  const handleDeleteAlert = async () => {
    if (!savedAlert) return;
    setAlertError(null);
    try {
      const res = await fetch(
        `/api/alerts?id=${encodeURIComponent(savedAlert.id)}&token=${encodeURIComponent(savedAlert.token)}`,
        { method: 'DELETE' }
      );
      if (res.ok) {
        setSavedAlert(null);
        setDeliveries([]);
        setAlertNotice('Watchlist webhook rule deleted.');
        try {
          window.localStorage.removeItem(STORAGE_ALERT_KEY);
        } catch {
          // Ignore
        }
      }
    } catch {
      setAlertError('Failed to delete webhook rule.');
    }
  };

  const handleCopyToken = async () => {
    if (!savedAlert) return;
    try {
      await navigator.clipboard.writeText(savedAlert.token);
      setCopiedToken(true);
      setTimeout(() => setCopiedToken(false), 2000);
    } catch {
      // Ignore clipboard failure
    }
  };

  const flagshipIds = watchedSites.map((s) => s.id).slice(0, 8);
  const compareHref =
    flagshipIds.length >= 2 ? `/benchmark?sites=${flagshipIds.join(',')}` : '/benchmark';
  const attributedWatchedCount = watchedSites.filter((s) => Boolean(attributions[s.id])).length;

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
          <span className="text-[#82c8e5]">Watchlist &amp; Webhook Alerts</span>
        </nav>

        {/* Hero Banner + 4 KPI Cards */}
        <header className="p-6 sm:p-8 rounded-3xl border border-white/10 bg-gradient-to-br from-white/[0.04] via-[#070b16] to-[#04040c] mb-6 shadow-2xl">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div>
              <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full text-xs font-bold bg-[#82c8e5]/10 border border-[#82c8e5]/25 text-[#82c8e5] mb-3">
                <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
                <span>Custom Telemetry Monitors · Slack, Discord &amp; Webhooks</span>
              </div>
              <h1 className="text-2xl sm:text-4xl font-extrabold tracking-tight m-0 bg-gradient-to-r from-white via-white to-[#82c8e5] bg-clip-text text-transparent">
                Watchlist &amp; Automated Alerts
              </h1>
              <p className="text-xs sm:text-sm text-[#94a3b8] mt-2 max-w-2xl leading-relaxed m-0">
                Track a custom cohort of platforms, inspect automated &ldquo;Why It Moved&rdquo; event attributions, and stream instant Slack, Discord, or signed JSON webhook alerts whenever ranks, AI crawler policies, or status telemetry shift.
              </p>
            </div>

            <div className="flex items-center gap-2 flex-shrink-0">
              <Link
                href={compareHref}
                className="px-3.5 py-2 rounded-xl text-xs font-bold bg-[#0047ab] hover:bg-[#0056d2] border border-[#82c8e5]/30 text-white transition-all whitespace-nowrap"
              >
                Benchmark Cohort →
              </Link>
              <Link
                href="/trending"
                className="px-3.5 py-2 rounded-xl text-xs font-semibold bg-white/[0.04] border border-white/10 hover:bg-white/[0.08] text-white transition-all whitespace-nowrap"
              >
                All Movers
              </Link>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mt-6 pt-6 border-t border-white/[0.06]">
            <div className="p-3.5 rounded-2xl bg-white/[0.02] border border-white/[0.06]">
              <span className="text-[10px] font-bold uppercase tracking-wider text-[#6d8196] block">
                Watched Platforms
              </span>
              <div className="text-xl sm:text-2xl font-black text-white mt-1 tabular-nums">
                {totalWatchedCount} / 20
              </div>
              <span className="text-[11px] text-[#94a3b8] mt-0.5 block truncate">Saved in browser</span>
            </div>

            <div className="p-3.5 rounded-2xl bg-white/[0.02] border border-white/[0.06]">
              <span className="text-[10px] font-bold uppercase tracking-wider text-[#6d8196] block">
                Active Events
              </span>
              <div className="text-xl sm:text-2xl font-black text-[#82c8e5] mt-1 tabular-nums">
                {attributedWatchedCount}
              </div>
              <span className="text-[11px] text-[#94a3b8] mt-0.5 block truncate">
                {recentEvents.length} global events tracked
              </span>
            </div>

            <div className="p-3.5 rounded-2xl bg-white/[0.02] border border-white/[0.06]">
              <span className="text-[10px] font-bold uppercase tracking-wider text-[#6d8196] block">
                Webhook Channel
              </span>
              <div className="text-xl sm:text-2xl font-black text-emerald-400 mt-1 truncate">
                {savedAlert ? savedAlert.channelType.toUpperCase() : 'Not Armed'}
              </div>
              <span className="text-[11px] text-[#94a3b8] mt-0.5 block truncate">
                {savedAlert ? savedAlert.maskedWebhookUrl : 'HTTPS + HMAC-SHA256'}
              </span>
            </div>

            <div className="p-3.5 rounded-2xl bg-white/[0.02] border border-white/[0.06]">
              <span className="text-[10px] font-bold uppercase tracking-wider text-[#6d8196] block">
                SSRF Guardrail
              </span>
              <div className="text-xl sm:text-2xl font-black text-white mt-1 truncate">
                Strict HTTPS
              </div>
              <span className="text-[11px] text-[#94a3b8] mt-0.5 block truncate">
                Public targets + token redact
              </span>
            </div>
          </div>
        </header>

        {/* Watched Platforms Table + Quick Picker */}
        <section className="p-5 sm:p-6 rounded-2xl bg-white/[0.02] border border-white/[0.08] mb-6" aria-label="Tracked Watchlist Platforms">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
            <div>
              <h2 className="text-base sm:text-lg font-extrabold text-white m-0">
                Your Monitored Portfolio ({totalWatchedCount})
              </h2>
              <p className="text-xs text-[#94a3b8] mt-0.5 mb-0">
                Add any of the 200 flagship platforms or custom Tier-2 domains (e.g. mistral.ai) to track rank &amp; AI policy shifts.
              </p>
            </div>
            <input
              type="search"
              value={searchFilter}
              onChange={(e) => setSearchFilter(e.target.value)}
              placeholder="Search site or domain (e.g. mistral.ai)..."
              className="px-3.5 py-2 rounded-xl bg-white/[0.03] border border-white/10 focus:border-[#82c8e5]/50 focus:outline-none text-xs text-white placeholder-[#6d8196] w-full sm:w-64"
            />
          </div>

          {/* Quick-Add Suggestions */}
          {(quickAddCandidates.length > 0 || customDomainCandidate) && (
            <div className="flex items-center gap-2 flex-wrap mb-4 pb-4 border-b border-white/[0.06]">
              <span className="text-[11px] text-[#6d8196]">Quick add:</span>
              {customDomainCandidate && (
                <button
                  type="button"
                  onClick={() => handleAddSite(customDomainCandidate)}
                  disabled={watchedIds.length >= 20}
                  className="px-2.5 py-1 rounded-full text-[11px] font-bold bg-[#0047ab] border border-[#82c8e5]/40 text-white hover:bg-[#0056d2] transition-all cursor-pointer disabled:opacity-40"
                >
                  + Watch {customDomainCandidate} (Custom Domain)
                </button>
              )}
              {quickAddCandidates.map((cand) => (
                <button
                  key={cand.id}
                  type="button"
                  onClick={() => handleAddSite(cand.id)}
                  disabled={watchedIds.length >= 20}
                  className="px-2.5 py-1 rounded-full text-[11px] font-semibold bg-white/[0.03] border border-white/10 hover:bg-[#0047ab] hover:border-[#82c8e5]/40 text-white transition-all cursor-pointer disabled:opacity-40"
                >
                  + {cand.name}
                </button>
              ))}
            </div>
          )}

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-white/[0.08] text-[10px] uppercase tracking-wider text-[#6d8196]">
                  <th className="py-2.5 pr-3 font-bold">Rank</th>
                  <th className="py-2.5 pr-3 font-bold">Platform</th>
                  <th className="py-2.5 pr-3 font-bold">Monthly Baseline</th>
                  <th className="py-2.5 pr-3 font-bold">AI Policy</th>
                  <th className="py-2.5 pr-3 font-bold">Why It Moved</th>
                  <th className="py-2.5 text-right font-bold">Action</th>
                </tr>
              </thead>
              <tbody>
                {watchedSites.map((site) => {
                  const ev = attributions[site.id];
                  return (
                    <tr key={site.id} className="border-b border-white/[0.04] hover:bg-white/[0.025]">
                      <td className="py-2.5 pr-3 font-mono text-xs text-[#94a3b8] tabular-nums">
                        #{site.rank}
                      </td>
                      <td className="py-2.5 pr-3">
                        <Link href={`/sites/${site.id}`} className="flex items-center gap-2.5 group">
                          <div
                            className="w-8 h-8 rounded-xl border border-white/10 flex items-center justify-center flex-shrink-0"
                            style={{ backgroundColor: `${site.color}18` }}
                          >
                            <FaviconImage
                              url={site.url}
                              logo={site.logo}
                              color={site.color}
                              size={20}
                              className="w-5 h-5 rounded object-contain"
                            />
                          </div>
                          <span className="text-xs sm:text-sm font-bold text-white group-hover:text-[#82c8e5]">
                            {site.name}
                          </span>
                        </Link>
                      </td>
                      <td className="py-2.5 pr-3 text-xs font-mono text-white/90">{site.baseline}</td>
                      <td className="py-2.5 pr-3">
                        <span
                          className={`inline-flex px-2 py-0.5 rounded-full text-[10px] font-bold border ${TIER_BADGE[site.policyTier]}`}
                        >
                          {site.policyTier}
                        </span>
                      </td>
                      <td className="py-2.5 pr-3 max-w-xs">
                        {ev ? (
                          <div className="text-[11px] text-[#cbd5e1] truncate" title={ev.evidenceSummary}>
                            <span className="text-[#82c8e5] font-semibold">{ev.categoryTag}:</span>{' '}
                            {ev.evidenceSummary}
                          </div>
                        ) : (
                          <span className="text-[11px] text-[#6d8196]">Steady within baseline</span>
                        )}
                      </td>
                      <td className="py-2.5 text-right">
                        <button
                          type="button"
                          onClick={() => handleRemoveSite(site.id)}
                          disabled={watchedIds.length <= 1}
                          className="text-[11px] font-semibold text-rose-300 hover:text-rose-200 px-2 py-1 rounded-lg bg-rose-500/10 border border-rose-500/20 disabled:opacity-30 cursor-pointer"
                        >
                          Remove
                        </button>
                      </td>
                    </tr>
                  );
                })}
                {watchedCustomDomains.map((dom) => (
                  <tr key={dom} className="border-b border-white/[0.04] hover:bg-white/[0.025]">
                    <td className="py-2.5 pr-3 font-mono text-xs text-[#6d8196]">Tier 2</td>
                    <td className="py-2.5 pr-3">
                      <Link href={`/domain/${encodeURIComponent(dom)}`} className="flex items-center gap-2.5 group">
                        <div className="w-8 h-8 rounded-xl border border-white/10 bg-[#82c8e5]/10 flex items-center justify-center flex-shrink-0">
                          <FaviconImage
                            url={`https://${dom}`}
                            logo={dom.slice(0, 2).toUpperCase()}
                            color="#82c8e5"
                            size={20}
                            className="w-5 h-5 rounded object-contain"
                          />
                        </div>
                        <span className="text-xs sm:text-sm font-bold text-white group-hover:text-[#82c8e5]">
                          {dom}
                        </span>
                      </Link>
                    </td>
                    <td className="py-2.5 pr-3 text-xs font-mono text-[#94a3b8]">On-demand audit</td>
                    <td className="py-2.5 pr-3">
                      <Link
                        href={`/domain/${encodeURIComponent(dom)}`}
                        className="inline-flex px-2 py-0.5 rounded-full text-[10px] font-bold border border-[#82c8e5]/30 bg-[#82c8e5]/10 text-[#82c8e5]"
                      >
                        Inspect Live →
                      </Link>
                    </td>
                    <td className="py-2.5 pr-3 text-[11px] text-[#6d8196]">
                      Custom domain tracked for alerts
                    </td>
                    <td className="py-2.5 text-right">
                      <button
                        type="button"
                        onClick={() => handleRemoveSite(dom)}
                        disabled={watchedIds.length <= 1}
                        className="text-[11px] font-semibold text-rose-300 hover:text-rose-200 px-2 py-1 rounded-lg bg-rose-500/10 border border-rose-500/20 disabled:opacity-30 cursor-pointer"
                      >
                        Remove
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        {/* Webhook / Slack / Discord Alert Config + Saved Rule Status */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <section className="p-5 sm:p-6 rounded-2xl bg-white/[0.02] border border-white/[0.08]">
            <h2 className="text-base font-extrabold text-white m-0">
              Create Slack, Discord or Webhook Alert
            </h2>
            <p className="text-xs text-[#94a3b8] mt-1 mb-4">
              Dispatched automatically on watched rank spikes, AI crawler policy updates, or Radar outages.
            </p>

            <form onSubmit={handleCreateAlert} className="space-y-3.5">
              <div>
                <label htmlFor="alert-label" className="block text-[11px] font-bold uppercase text-[#6d8196] mb-1">
                  Alert Label
                </label>
                <input
                  id="alert-label"
                  type="text"
                  required
                  value={alertLabel}
                  onChange={(e) => setAlertLabel(e.target.value)}
                  className="w-full px-3.5 py-2 rounded-xl bg-[#040712] border border-white/15 text-xs text-white focus:border-[#82c8e5]/60 focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-3 gap-2">
                {(['slack', 'discord', 'webhook'] as const).map((ch) => (
                  <button
                    key={ch}
                    type="button"
                    onClick={() => setChannelType(ch)}
                    className={`py-2 rounded-xl text-xs font-bold border uppercase cursor-pointer transition-all ${
                      channelType === ch
                        ? 'bg-[#0047ab] text-white border-[#82c8e5]/50'
                        : 'bg-white/[0.03] text-[#94a3b8] border-white/10 hover:text-white'
                    }`}
                  >
                    {ch}
                  </button>
                ))}
              </div>

              <div>
                <label htmlFor="webhook-url" className="block text-[11px] font-bold uppercase text-[#6d8196] mb-1">
                  HTTPS Endpoint URL
                </label>
                <input
                  id="webhook-url"
                  type="url"
                  required
                  value={webhookUrl}
                  onChange={(e) => setWebhookUrl(e.target.value)}
                  placeholder={
                    channelType === 'slack'
                      ? 'https://hooks.slack.com/services/T00/B00/XXX'
                      : channelType === 'discord'
                      ? 'https://discord.com/api/webhooks/12345/token'
                      : 'https://api.example.com/webhooks/pulse'
                  }
                  className="w-full px-3.5 py-2 rounded-xl bg-[#040712] border border-white/15 text-xs text-white font-mono focus:border-[#82c8e5]/60 focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-1">
                <div>
                  <label htmlFor="rank-delta" className="block text-[10px] font-bold uppercase text-[#6d8196] mb-1">
                    Min Rank Delta
                  </label>
                  <input
                    id="rank-delta"
                    type="number"
                    min={1}
                    max={50}
                    value={rankDelta}
                    onChange={(e) => setRankDelta(Math.max(1, Number(e.target.value) || 1))}
                    className="w-full px-3 py-1.5 rounded-xl bg-[#040712] border border-white/15 text-xs text-white font-mono"
                  />
                </div>

                <label className="flex items-center gap-2 text-xs text-white/85 pt-4 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={triggerAiPolicy}
                    onChange={(e) => setTriggerAiPolicy(e.target.checked)}
                    className="accent-[#82c8e5]"
                  />
                  AI Policy shifts
                </label>

                <label className="flex items-center gap-2 text-xs text-white/85 pt-4 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={triggerOutage}
                    onChange={(e) => setTriggerOutage(e.target.checked)}
                    className="accent-[#82c8e5]"
                  />
                  Outage incidents
                </label>
              </div>

              {alertError && <p className="text-xs text-rose-400 m-0">{alertError}</p>}
              {alertNotice && <p className="text-xs text-emerald-400 m-0">{alertNotice}</p>}

              <button
                type="submit"
                disabled={isSubmittingAlert}
                className="w-full py-2.5 rounded-xl text-xs font-bold bg-[#0047ab] hover:bg-[#0056d2] border border-[#82c8e5]/30 text-white transition-all cursor-pointer disabled:opacity-50"
              >
                {isSubmittingAlert
                  ? 'Arming Alert...'
                  : `Arm ${channelType.toUpperCase()} Alert for ${totalWatchedCount} Targets`}
              </button>
            </form>
          </section>

          <section className="p-5 sm:p-6 rounded-2xl bg-white/[0.02] border border-white/[0.08] flex flex-col justify-between space-y-4">
            <div>
              <h2 className="text-base font-extrabold text-white m-0">
                Manage Existing Alert &amp; Delivery Log
              </h2>
              <p className="text-xs text-[#94a3b8] mt-1 mb-4">
                Test your active webhook integration or recover a rule using your management token.
              </p>

              <div className="flex gap-2 mb-4">
                <input
                  type="text"
                  value={lookupToken}
                  onChange={(e) => setLookupToken(e.target.value)}
                  placeholder="Paste management token..."
                  className="flex-1 px-3 py-2 rounded-xl bg-[#040712] border border-white/15 text-xs font-mono text-white focus:border-[#82c8e5]/60 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => handleLoadRuleByToken(lookupToken)}
                  className="px-3.5 py-2 rounded-xl text-xs font-semibold bg-white/[0.05] hover:bg-white/[0.1] border border-white/10 text-white cursor-pointer"
                >
                  Load
                </button>
              </div>

              {savedAlert ? (
                <div className="p-4 rounded-xl bg-white/[0.03] border border-white/10 space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="text-xs font-bold text-white">{savedAlert.label}</div>
                      <div className="text-[11px] font-mono text-[#82c8e5] mt-0.5 break-all">
                        {savedAlert.channelType.toUpperCase()} · {savedAlert.maskedWebhookUrl}
                      </div>
                    </div>
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                      {savedAlert.status}
                    </span>
                  </div>

                  <div className="flex items-center gap-2 flex-wrap">
                    <button
                      type="button"
                      onClick={handleTestPing}
                      disabled={isTestingPing}
                      className="px-3 py-1.5 rounded-xl text-xs font-bold bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/30 text-emerald-300 cursor-pointer disabled:opacity-50"
                    >
                      {isTestingPing ? 'Sending Ping...' : 'Send Test Ping →'}
                    </button>
                    <button
                      type="button"
                      onClick={handleCopyToken}
                      className="px-3 py-1.5 rounded-xl text-xs font-semibold bg-white/[0.04] hover:bg-white/[0.08] border border-white/10 text-white cursor-pointer"
                    >
                      {copiedToken ? 'Token Copied ✓' : 'Copy Token'}
                    </button>
                    <button
                      type="button"
                      onClick={handleDeleteAlert}
                      className="px-3 py-1.5 rounded-xl text-xs font-semibold bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/25 text-rose-300 cursor-pointer ml-auto"
                    >
                      Delete Rule
                    </button>
                  </div>

                  {deliveries.length > 0 && (
                    <div className="pt-3 border-t border-white/[0.06] space-y-1.5">
                      <div className="text-[10px] font-bold uppercase text-[#6d8196]">
                        Recent Deliveries
                      </div>
                      {deliveries.slice(0, 5).map((d) => (
                        <div key={d.id} className="text-[11px] flex items-center justify-between gap-2 text-[#cbd5e1]">
                          <span className="truncate">{d.payloadSummary}</span>
                          <span className="font-mono text-[10px] text-[#82c8e5] flex-shrink-0">
                            {d.httpStatus ?? 'ERR'}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              ) : (
                <div className="p-6 rounded-xl bg-white/[0.015] border border-dashed border-white/10 text-center text-xs text-[#6d8196]">
                  No active webhook rule loaded yet. Create one on the left or paste a saved management token above.
                </div>
              )}
            </div>

            <div className="text-[11px] text-[#6d8196] pt-2 border-t border-white/[0.06]">
              Generic webhooks include an <code className="text-[#82c8e5]">X-Pulse-Signature: sha256=...</code> HMAC header signed with your secret token.
            </div>
          </section>
        </div>
      </main>
    </div>
  );
}

