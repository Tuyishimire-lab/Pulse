'use client';

import React, { useEffect, useState } from 'react';

const STORAGE_WATCHLIST_KEY = 'pulse.watchlist.sites.v1';
const DEFAULT_WATCHLIST = ['chatgpt', 'claude', 'gemini', 'perplexity', 'github'];

interface Props {
  targetId: string;
  compact?: boolean;
  className?: string;
}

function readStoredWatchlist(): string[] {
  try {
    const raw = window.localStorage.getItem(STORAGE_WATCHLIST_KEY);
    if (!raw) return DEFAULT_WATCHLIST;
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return parsed.filter((x): x is string => typeof x === 'string').slice(0, 20);
    }
  } catch {
    // Ignore storage errors
  }
  return DEFAULT_WATCHLIST;
}

export default function WatchToggleButton({ targetId, compact = false, className = '' }: Props) {
  const normalizedTarget = targetId.trim().toLowerCase();
  const [watched, setWatched] = useState(false);

  useEffect(() => {
    const sync = () => {
      const list = readStoredWatchlist();
      setWatched(list.includes(normalizedTarget));
    };
    const timer = setTimeout(sync, 0);
    const onCustom = () => sync();
    window.addEventListener('pulse-watchlist-updated', onCustom);
    window.addEventListener('storage', onCustom);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('pulse-watchlist-updated', onCustom);
      window.removeEventListener('storage', onCustom);
    };
  }, [normalizedTarget]);

  const handleToggle = () => {
    const current = readStoredWatchlist();
    let next: string[];
    if (current.includes(normalizedTarget)) {
      next = current.filter((x) => x !== normalizedTarget);
    } else {
      if (current.length >= 20) {
        next = [...current.slice(1), normalizedTarget];
      } else {
        next = [...current, normalizedTarget];
      }
    }
    setWatched(next.includes(normalizedTarget));
    try {
      window.localStorage.setItem(STORAGE_WATCHLIST_KEY, JSON.stringify(next));
      window.dispatchEvent(new Event('pulse-watchlist-updated'));
    } catch {
      // Ignore storage errors
    }
  };

  if (compact) {
    return (
      <button
        type="button"
        onClick={handleToggle}
        title={watched ? 'Remove from Watchlist' : 'Add to Watchlist'}
        className={`px-2 py-0.5 rounded-md text-[10px] font-bold border transition-all cursor-pointer ${
          watched
            ? 'bg-emerald-500/15 border-emerald-500/35 text-emerald-300'
            : 'bg-white/[0.03] border-white/10 text-[#94a3b8] hover:text-white hover:bg-white/[0.08]'
        } ${className}`}
      >
        {watched ? '✓ Watching' : '+ Watch'}
      </button>
    );
  }

  return (
    <button
      type="button"
      onClick={handleToggle}
      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold border transition-all cursor-pointer ${
        watched
          ? 'bg-emerald-500/15 border-emerald-500/35 text-emerald-300 hover:bg-emerald-500/25'
          : 'bg-white/[0.04] border-white/10 text-white hover:bg-white/[0.08] hover:border-white/25'
      } ${className}`}
    >
      <span>{watched ? '✓ Watching' : '+ Watch'}</span>
    </button>
  );
}

