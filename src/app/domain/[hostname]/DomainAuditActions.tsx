'use client';

import React, { useState } from 'react';
import { useRouter } from 'next/navigation';
import WatchToggleButton from '../../components/ui/WatchToggleButton';

interface Props {
  domain: string;
}

export default function DomainAuditActions({ domain }: Props) {
  const router = useRouter();
  const [copied, setCopied] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);

  const shareUrl = `https://www.pulstraffic.com/domain/${domain}`;

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Ignore clipboard failures in restricted frames
    }
  };

  const handleRefresh = () => {
    setIsRefreshing(true);
    router.push(`/domain/${encodeURIComponent(domain)}?refresh=1`);
    router.refresh();
    setTimeout(() => setIsRefreshing(false), 1200);
  };

  return (
    <div className="flex items-center gap-2 flex-wrap">
      <WatchToggleButton targetId={domain} />

      <button
        type="button"
        onClick={handleCopy}
        className="px-3 py-1.5 rounded-xl text-xs font-semibold bg-white/[0.04] border border-white/10 hover:bg-white/[0.08] text-white transition-all cursor-pointer"
      >
        {copied ? 'Copied Link ✓' : 'Copy Share Link'}
      </button>

      <button
        type="button"
        onClick={handleRefresh}
        disabled={isRefreshing}
        className="px-3 py-1.5 rounded-xl text-xs font-semibold bg-[#0047ab] hover:bg-[#0056d2] border border-[#82c8e5]/30 text-white transition-all cursor-pointer disabled:opacity-50"
      >
        {isRefreshing ? 'Re-probing...' : 'Re-audit Live ↻'}
      </button>

      <a
        href={`/api/v1/domains/${encodeURIComponent(domain)}`}
        target="_blank"
        rel="noopener noreferrer"
        className="px-3 py-1.5 rounded-xl text-xs font-mono font-semibold bg-white/[0.03] border border-white/10 hover:bg-white/[0.07] text-[#82c8e5] transition-all"
      >
        JSON API ↗
      </a>
    </div>
  );
}

