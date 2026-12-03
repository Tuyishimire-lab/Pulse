'use client';

import React from 'react';
import Link from 'next/link';
import { AI_BOT_CATALOG, normalizeBotStatus, normalizePolicyTier } from '../../../lib/aiPolicyMetrics';

export interface AiPolicyPanelData {
  robots_status: number | null;
  llms_txt_present: number | boolean;
  llms_full_present: number | boolean;
  ai_openness_score: number;
  policy_tier: string;
  bot_rules: Record<string, string>;
}

export interface EdgeStackPanelData {
  cdn_provider: string;
  server_header: string | null;
  http3_supported: number | boolean;
  hsts_enabled: number | boolean;
  ipv6_supported: number | boolean;
  ttfb_probe_ms: number | null;
}

interface Props {
  aiPolicy?: AiPolicyPanelData | null;
  edgeStack?: EdgeStackPanelData | null;
}

const TIER_STYLES: Record<string, { color: string; bg: string; border: string }> = {
  Open:        { color: '#10b981', bg: 'rgba(16, 185, 129, 0.12)', border: 'rgba(16, 185, 129, 0.35)' },
  Selective:   { color: '#f59e0b', bg: 'rgba(245, 158, 11, 0.12)', border: 'rgba(245, 158, 11, 0.35)' },
  Restrictive: { color: '#f43f5e', bg: 'rgba(244, 63, 94, 0.12)',  border: 'rgba(244, 63, 94, 0.35)' },
  Unknown:     { color: '#94a3b8', bg: 'rgba(148, 163, 184, 0.12)', border: 'rgba(148, 163, 184, 0.3)' },
};

const BOT_STATUS_COLORS: Record<'allowed' | 'partial' | 'blocked', { color: string; bg: string; label: string }> = {
  allowed: { color: '#34d399', bg: 'rgba(16, 185, 129, 0.12)', label: 'Allowed' },
  partial: { color: '#fbbf24', bg: 'rgba(245, 158, 11, 0.12)', label: 'Partial' },
  blocked: { color: '#fb7185', bg: 'rgba(244, 63, 94, 0.12)',  label: 'Blocked' },
};

export default function AiPolicyEdgePanel({ aiPolicy, edgeStack }: Props) {
  if (!aiPolicy && !edgeStack) return null;

  const tier = normalizePolicyTier(aiPolicy?.policy_tier);
  const tierStyle = TIER_STYLES[tier] ?? TIER_STYLES.Unknown;
  const llmsPresent = aiPolicy?.llms_txt_present === 1 || aiPolicy?.llms_txt_present === true;
  const llmsFullPresent = aiPolicy?.llms_full_present === 1 || aiPolicy?.llms_full_present === true;

  const http3 = edgeStack?.http3_supported === 1 || edgeStack?.http3_supported === true;
  const hsts = edgeStack?.hsts_enabled === 1 || edgeStack?.hsts_enabled === true;
  const ipv6 = edgeStack?.ipv6_supported === 1 || edgeStack?.ipv6_supported === true;

  return (
    <div className="p-5 sm:p-6 rounded-2xl bg-white/[0.02] border border-white/[0.08] mt-4 text-left">
      <div className="flex items-start justify-between gap-3 flex-wrap mb-4">
        <div>
          <h4 className="text-sm font-bold text-white/90 tracking-tight m-0">
            AI Crawler Policy &amp; Edge Stack
          </h4>
          <p className="text-[11px] text-white/40 mt-0.5 mb-0">
            Live RFC 9309 robots.txt, /llms.txt &amp; CDN telemetry
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {aiPolicy && (
            <span
              className="text-[11px] font-bold px-2.5 py-0.5 rounded-full font-mono"
              style={{
                color: tierStyle.color,
                backgroundColor: tierStyle.bg,
                border: `1px solid ${tierStyle.border}`,
              }}
            >
              {tier}
              {tier !== 'Unknown' ? ` (${aiPolicy.ai_openness_score}/100)` : ''}
            </span>
          )}
          <Link
            href="/ai-index"
            className="text-[11px] font-semibold text-[#82c8e5] hover:underline"
          >
            View AI Index →
          </Link>
        </div>
      </div>

      {/* Edge Stack & llms.txt Summary Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 mb-4">
        <div className="px-3 py-2.5 rounded-xl bg-white/[0.03] border border-white/[0.06]">
          <div className="text-[10px] uppercase tracking-wider text-white/40 font-semibold">Edge CDN</div>
          <div className="text-xs font-bold text-white mt-0.5 truncate">
            {edgeStack?.cdn_provider || 'Unknown'}
          </div>
        </div>

        <div className="px-3 py-2.5 rounded-xl bg-white/[0.03] border border-white/[0.06]">
          <div className="text-[10px] uppercase tracking-wider text-white/40 font-semibold">/llms.txt</div>
          <div className={`text-xs font-bold mt-0.5 ${llmsPresent ? 'text-emerald-400' : 'text-white/50'}`}>
            {llmsFullPresent ? 'llms + full.txt' : llmsPresent ? 'Published' : 'Not detected'}
          </div>
        </div>

        <div className="px-3 py-2.5 rounded-xl bg-white/[0.03] border border-white/[0.06]">
          <div className="text-[10px] uppercase tracking-wider text-white/40 font-semibold">Protocols</div>
          <div className="flex items-center gap-1.5 mt-1 flex-wrap">
            <span className={`text-[10px] font-mono px-1.5 py-0.5 rounded ${http3 ? 'bg-cyan-500/15 text-cyan-300' : 'bg-white/5 text-white/35'}`}>
              HTTP/3
            </span>
            <span className={`text-[10px] font-mono px-1.5 py-0.5 rounded ${ipv6 ? 'bg-emerald-500/15 text-emerald-300' : 'bg-white/5 text-white/35'}`}>
              IPv6
            </span>
            <span className={`text-[10px] font-mono px-1.5 py-0.5 rounded ${hsts ? 'bg-indigo-500/15 text-indigo-300' : 'bg-white/5 text-white/35'}`}>
              HSTS
            </span>
          </div>
        </div>

        <div className="px-3 py-2.5 rounded-xl bg-white/[0.03] border border-white/[0.06]">
          <div className="text-[10px] uppercase tracking-wider text-white/40 font-semibold">Probe TTFB</div>
          <div className="text-xs font-bold text-white font-mono mt-0.5">
            {typeof edgeStack?.ttfb_probe_ms === 'number' ? `${edgeStack.ttfb_probe_ms} ms` : '—'}
          </div>
        </div>
      </div>

      {/* 9 AI Crawlers Breakdown */}
      {aiPolicy && tier !== 'Unknown' && (
        <div>
          <div className="text-[10px] uppercase tracking-wider text-white/40 font-semibold mb-2">
            AI Crawler Directives (robots.txt)
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            {AI_BOT_CATALOG.map((bot) => {
              const st = normalizeBotStatus(aiPolicy.bot_rules?.[bot.id]);
              const badge = BOT_STATUS_COLORS[st];
              return (
                <div
                  key={bot.id}
                  className="flex items-center justify-between px-2.5 py-1.5 rounded-lg bg-white/[0.02] border border-white/[0.05]"
                >
                  <div className="min-w-0 pr-2">
                    <div className="text-xs font-semibold text-white/85 truncate">{bot.name}</div>
                    <div className="text-[10px] text-white/35">{bot.operator} · {bot.category}</div>
                  </div>
                  <span
                    className="text-[10px] font-mono font-bold px-2 py-0.5 rounded-md flex-shrink-0"
                    style={{ color: badge.color, backgroundColor: badge.bg }}
                  >
                    {badge.label}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {aiPolicy && tier === 'Unknown' && (
        <p className="text-[11px] text-white/45 m-0">
          Automated robots.txt probe returned HTTP {aiPolicy.robots_status ?? 'timeout'} (edge WAF / bot-challenge restricted).
        </p>
      )}
    </div>
  );
}

