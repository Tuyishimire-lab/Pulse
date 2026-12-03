'use client';

import React, { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import SearchModal from './SearchModal';
import {
  getPlatformLinks,
  getPrimaryNavLinks,
  RANKINGS_DROPDOWN_LINKS,
  RESOURCE_LINKS,
} from '../../lib/navLinks';

/**
 * Shared navigation header for all pages with global search button & modal.
 * Desktop uses a consolidated 5-item bar (`Rankings ▾` + 4 core tabs) to prevent clutter.
 */
export default function NavHeader() {
  const pathname = usePathname();
  const [menuOpen, setMenuOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [rankingsOpen, setRankingsOpen] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);

  const primaryLinks = getPrimaryNavLinks();
  const mobileLinks = getPlatformLinks();

  const isActive = (href: string) => {
    if (href === '/') return pathname === '/';
    if (href === '/category/ai') return pathname.startsWith('/category');
    return pathname.startsWith(href);
  };

  const isRankingsActive =
    pathname === '/' ||
    pathname.startsWith('/domain') ||
    pathname.startsWith('/watchlist') ||
    pathname.startsWith('/trending') ||
    pathname.startsWith('/top-sites') ||
    pathname.startsWith('/category') ||
    pathname.startsWith('/map') ||
    pathname.startsWith('/benchmark');

  useEffect(() => {
    const handleOutsideClick = (event: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        setRankingsOpen(false);
      }
    };
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setRankingsOpen(false);
      }
    };

    document.addEventListener('mousedown', handleOutsideClick);
    document.addEventListener('keydown', handleEscape);
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
      document.removeEventListener('keydown', handleEscape);
    };
  }, []);

  return (
    <>
      <header className="relative z-50 w-full border-b border-white/[0.06] bg-[#02020a]/80 backdrop-blur-md">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 flex items-center justify-between h-14 gap-4">

          {/* Logo */}
          <Link href="/" className="flex items-center gap-2.5 group flex-shrink-0">
            <span className="relative flex items-center justify-center w-7 h-7">
              <span className="absolute inline-flex h-full w-full rounded-full bg-[#82c8e5] opacity-25 animate-ping" />
              <span className="relative inline-flex rounded-full h-3 w-3 bg-[#82c8e5]" />
            </span>
            <span className="text-lg font-extrabold tracking-tight bg-gradient-to-r from-white to-[#82c8e5] bg-clip-text text-transparent">
              Pulse
            </span>
          </Link>

          {/* Global Search trigger button */}
          <button
            onClick={() => setSearchOpen(true)}
            className="flex items-center gap-2 px-3 py-1.5 rounded-xl border border-white/10 bg-white/[0.03] hover:bg-white/[0.07] hover:border-white/20 text-[#6d8196] hover:text-white transition-all text-xs flex-1 max-w-sm"
            aria-label="Search sites, vs, countries"
          >
            <svg className="w-3.5 h-3.5 text-[#82c8e5] flex-shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z"/></svg>
            <span className="hidden xs:inline truncate">Search sites, vs, countries...</span>
            <span className="xs:hidden">Search...</span>
            <kbd className="hidden sm:inline-block ml-auto text-[10px] font-mono text-[#6d8196] bg-white/10 px-1.5 py-0.5 rounded border border-white/5">
              ⌘K
            </kbd>
          </button>

          {/* Desktop Nav (>= lg / 1024px): 5 focused items + CiteRoute GEO pill */}
          <nav className="hidden lg:flex items-center gap-1 flex-shrink-0" aria-label="Main navigation">
            {/* Rankings Dropdown */}
            <div
              ref={dropdownRef}
              className="relative"
              onMouseEnter={() => setRankingsOpen(true)}
              onMouseLeave={() => setRankingsOpen(false)}
            >
              <button
                type="button"
                onClick={() => setRankingsOpen((prev) => !prev)}
                aria-expanded={rankingsOpen}
                aria-haspopup="menu"
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer whitespace-nowrap ${
                  isRankingsActive || rankingsOpen
                    ? 'bg-white/[0.08] text-white'
                    : 'text-[#6d8196] hover:text-white hover:bg-white/[0.04]'
                }`}
              >
                <span>Rankings</span>
                <svg
                  className={`w-3.5 h-3.5 transition-transform duration-150 ${
                    rankingsOpen ? 'rotate-180 text-[#82c8e5]' : ''
                  }`}
                  fill="none"
                  viewBox="0 0 24 24"
                  stroke="currentColor"
                  strokeWidth={2}
                >
                  <path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" />
                </svg>
              </button>

              {rankingsOpen && (
                <div className="absolute left-0 top-full pt-2 z-50">
                  <div
                    role="menu"
                    aria-label="Rankings sections"
                    className="w-72 p-2 rounded-2xl border border-white/10 bg-[#070b16]/95 backdrop-blur-xl shadow-2xl space-y-0.5"
                  >
                    {RANKINGS_DROPDOWN_LINKS.map((item) => {
                      const active = isActive(item.href);
                      return (
                        <Link
                          key={item.href}
                          href={item.href}
                          role="menuitem"
                          onClick={() => setRankingsOpen(false)}
                          className={`block px-3 py-2 rounded-xl transition-all ${
                            active
                              ? 'bg-[#82c8e5]/12 text-white border border-[#82c8e5]/25'
                              : 'text-[#94a3b8] hover:text-white hover:bg-white/[0.05] border border-transparent'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-bold text-white">{item.label}</span>
                            {active && (
                              <span className="w-1.5 h-1.5 rounded-full bg-[#82c8e5]" />
                            )}
                          </div>
                          <div className="text-[11px] text-[#6d8196] mt-0.5">
                            {item.description}
                          </div>
                        </Link>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>

            {primaryLinks.map(({ href, label }) => (
              <Link
                key={href}
                href={href}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all whitespace-nowrap ${
                  isActive(href)
                    ? 'bg-white/[0.08] text-white'
                    : 'text-[#6d8196] hover:text-white hover:bg-white/[0.04]'
                }`}
              >
                {label}
              </Link>
            ))}

            <a
              href="https://www.citeroute.com"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold bg-[#05AD98]/10 text-[#05AD98] border border-[#05AD98]/25 hover:bg-[#05AD98]/20 hover:border-[#05AD98]/40 transition-all ml-1.5 group whitespace-nowrap"
              title="Generative Engine Optimization & AI Agent Observability"
            >
              <span className="w-1.5 h-1.5 rounded-full bg-[#05AD98] animate-pulse" />
              <span>CiteRoute GEO</span>
              <svg className="w-3 h-3 opacity-60 group-hover:opacity-100 group-hover:translate-x-0.5 transition-all" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M10 6H6a2 2 0 00-2 2v10a2 2 0 002 2h10a2 2 0 002-2v-4M14 4h6m0 0v6m0-6L10 14"/></svg>
            </a>
          </nav>

          {/* Mobile & Tablet hamburger (< lg) */}
          <button
            className="lg:hidden flex flex-col justify-center gap-1.5 w-9 h-9 items-center rounded-lg hover:bg-white/[0.05] transition-colors"
            onClick={() => setMenuOpen((o) => !o)}
            aria-label="Toggle menu"
            aria-expanded={menuOpen}
          >
            <span className={`block h-0.5 w-5 bg-white/70 transition-all ${menuOpen ? 'rotate-45 translate-y-2' : ''}`} />
            <span className={`block h-0.5 w-5 bg-white/70 transition-all ${menuOpen ? 'opacity-0' : ''}`} />
            <span className={`block h-0.5 w-5 bg-white/70 transition-all ${menuOpen ? '-rotate-45 -translate-y-2' : ''}`} />
          </button>
        </div>

        {/* Mobile & Tablet dropdown */}
        {menuOpen && (
          <nav className="lg:hidden border-t border-white/[0.06] bg-[#02020a]/98 backdrop-blur-xl px-4 py-3 flex flex-col gap-1 shadow-2xl animate-fadeIn" aria-label="Mobile navigation">
            {mobileLinks.map(({ href, label }) => (
              <Link
                key={href}
                href={href}
                onClick={() => setMenuOpen(false)}
                className={`px-3 py-2 rounded-lg text-sm font-semibold transition-all ${
                  isActive(href)
                    ? 'bg-white/[0.08] text-white'
                    : 'text-[#6d8196] hover:text-white hover:bg-white/[0.04]'
                }`}
              >
                {label}
              </Link>
            ))}
            {/* Secondary resource links - ensures /about and /methodology are always reachable on mobile */}
            <div className="mt-2 pt-2 border-t border-white/[0.06] flex flex-col gap-1">
              <a
                href="https://www.citeroute.com"
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => setMenuOpen(false)}
                className="px-3 py-2 rounded-lg text-xs font-semibold text-[#05AD98] bg-[#05AD98]/10 border border-[#05AD98]/20 flex items-center justify-between"
              >
                <span className="flex items-center gap-2">
                  <span className="w-1.5 h-1.5 rounded-full bg-[#05AD98] animate-pulse" />
                  CiteRoute: AI &amp; GEO Observability
                </span>
                <span className="text-[10px] text-[#05AD98]">Visit ↗</span>
              </a>
              {RESOURCE_LINKS.map(({ href, label }) => (
                <Link
                  key={href}
                  href={href}
                  onClick={() => setMenuOpen(false)}
                  className="px-3 py-2 rounded-lg text-xs text-[#6d8196] hover:text-white hover:bg-white/[0.04] transition-all"
                >
                  {label}
                </Link>
              ))}
            </div>
          </nav>
        )}
      </header>

      {/* Global Command Palette Search Modal */}
      <SearchModal isOpen={searchOpen} onClose={() => setSearchOpen(false)} />
    </>
  );
}
