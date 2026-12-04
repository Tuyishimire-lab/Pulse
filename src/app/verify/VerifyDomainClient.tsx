'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import NavHeader from '../components/NavHeader';
import FaviconImage from '../components/ui/FaviconImage';
import { cleanDomain, isValidPublicHostname } from '../../lib/domainAudit';
import type {
  VerificationInstructions,
  VerificationMethod,
} from '../../lib/domainVerification';

export interface VerifiedDomainSummary {
  domain: string;
  siteId: string | null;
  method: string;
  verifiedAt: string | null;
}

interface Props {
  initialDomain: string;
  verifiedDomains: VerifiedDomainSummary[];
}

export default function VerifyDomainClient({ initialDomain, verifiedDomains }: Props) {
  const [domainInput, setDomainInput] = useState(initialDomain);
  const [method, setMethod] = useState<VerificationMethod>('dns_txt');
  const [instructions, setInstructions] = useState<VerificationInstructions | null>(null);
  const [verified, setVerified] = useState(false);
  const [badgeUrl, setBadgeUrl] = useState<string | null>(null);
  const [markdownSnippet, setMarkdownSnippet] = useState<string | null>(null);
  const [htmlSnippet, setHtmlSnippet] = useState<string | null>(null);

  const [isStarting, setIsStarting] = useState(false);
  const [isChecking, setIsChecking] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [copiedField, setCopiedField] = useState<string | null>(null);

  const handleStartVerification = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setStatusMsg(null);

    if (!isValidPublicHostname(domainInput)) {
      setErrorMsg('Enter a valid public domain (e.g. mistral.ai, linear.app).');
      return;
    }

    setIsStarting(true);
    try {
      const res = await fetch('/api/verify-domain', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'start',
          domain: cleanDomain(domainInput),
          method,
        }),
      });
      const json = (await res.json()) as {
        success?: boolean;
        error?: string;
        verified?: boolean;
        instructions?: VerificationInstructions;
        badgeUrl?: string;
      };
      if (!res.ok || !json.success || !json.instructions) {
        setErrorMsg(json.error ?? 'Could not initialize verification challenge.');
        return;
      }

      setInstructions(json.instructions);
      setVerified(Boolean(json.verified));
      setBadgeUrl(json.badgeUrl ?? null);
      if (json.verified) {
        setStatusMsg('This domain is already verified on Pulse.');
      }
    } catch {
      setErrorMsg('Network error starting verification.');
    } finally {
      setIsStarting(false);
    }
  };

  const handleCheckVerification = async () => {
    if (!instructions) return;
    setErrorMsg(null);
    setStatusMsg(null);
    setIsChecking(true);

    try {
      const res = await fetch('/api/verify-domain', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'check',
          domain: instructions.domain,
          method,
        }),
      });
      const json = (await res.json()) as {
        success?: boolean;
        verified?: boolean;
        error?: string;
        badgeUrl?: string;
        markdownSnippet?: string;
        htmlSnippet?: string;
      };

      if (json.verified) {
        setVerified(true);
        setBadgeUrl(json.badgeUrl ?? null);
        setMarkdownSnippet(json.markdownSnippet ?? null);
        setHtmlSnippet(json.htmlSnippet ?? null);
        setStatusMsg(`Ownership verified for ${instructions.domain}! Your live badge now displays PULSE VERIFIED ✓.`);
      } else {
        setErrorMsg(json.error ?? 'Verification record not found yet.');
      }
    } catch {
      setErrorMsg('Network error while checking ownership record.');
    } finally {
      setIsChecking(false);
    }
  };

  const handleCopy = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedField(key);
      setTimeout(() => setCopiedField(null), 2000);
    } catch {
      // Ignore clipboard failure
    }
  };

  const activeSpec = instructions ? instructions[method] : null;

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
          <span className="text-[#82c8e5]">Pulse Verified Ownership</span>
        </nav>

        {/* Hero Banner */}
        <header className="p-6 sm:p-8 rounded-3xl border border-white/10 bg-gradient-to-br from-white/[0.04] via-[#070b16] to-[#04040c] mb-6 shadow-2xl">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div>
              <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full text-xs font-bold bg-emerald-500/10 border border-emerald-500/30 text-emerald-300 mb-3">
                <span className="w-2 h-2 rounded-full bg-emerald-400" />
                <span>Opt-In Domain Ownership · DNS TXT, .well-known &amp; Meta</span>
              </div>
              <h1 className="text-2xl sm:text-4xl font-extrabold tracking-tight m-0 bg-gradient-to-r from-white via-white to-emerald-300 bg-clip-text text-transparent">
                Claim &amp; Verify Your Domain
              </h1>
              <p className="text-xs sm:text-sm text-[#94a3b8] mt-2 max-w-2xl leading-relaxed m-0">
                Verify technical ownership of your domain via DNS TXT, a <code className="text-[#82c8e5]">/.well-known/pulse-verify.txt</code> file, or an HTML <code className="text-[#82c8e5]">&lt;meta&gt;</code> tag to unlock an emerald <strong className="text-emerald-300">PULSE VERIFIED ✓</strong> live badge and verified dossier seal.
              </p>
            </div>

            <div className="p-4 rounded-2xl bg-white/[0.02] border border-white/[0.06] flex-shrink-0">
              <div className="text-[10px] font-bold uppercase tracking-wider text-[#6d8196] mb-1.5">
                Badge Preview
              </div>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={badgeUrl || '/api/badge/github'}
                alt="Pulse Rank & Verified Badge Preview"
                height={24}
                className="h-6 w-auto rounded"
              />
            </div>
          </div>
        </header>

        {/* Why Verify: 3 Free Owner Perks */}
        <section className="grid grid-cols-1 sm:grid-cols-3 gap-3 mb-6" aria-label="Owner verification benefits">
          <div className="p-4 rounded-2xl bg-white/[0.02] border border-white/[0.08] space-y-1">
            <div className="text-[10px] font-bold uppercase tracking-wider text-emerald-300">
              Perk 01 · Live Proof
            </div>
            <div className="text-xs sm:text-sm font-bold text-white">Verified Embed Badge</div>
            <p className="text-xs text-[#94a3b8] m-0 leading-relaxed">
              Unlock an emerald PULSE VERIFIED SVG badge for your README, footer, or press kit.
            </p>
          </div>
          <Link
            href="/watchlist"
            className="p-4 rounded-2xl bg-white/[0.02] border border-white/[0.08] hover:border-[#82c8e5]/40 transition-all space-y-1"
          >
            <div className="text-[10px] font-bold uppercase tracking-wider text-[#82c8e5]">
              Perk 02 · Automated Alerts
            </div>
            <div className="text-xs sm:text-sm font-bold text-white">Free Drift &amp; AI Alerts →</div>
            <p className="text-xs text-[#94a3b8] m-0 leading-relaxed">
              Monitor rank shifts, CrUX latency regressions, and AI crawler changes via Slack or Discord.
            </p>
          </Link>
          <div className="p-4 rounded-2xl bg-white/[0.02] border border-white/[0.08] space-y-1">
            <div className="text-[10px] font-bold uppercase tracking-wider text-amber-300">
              Perk 03 · Trust Seal
            </div>
            <div className="text-xs sm:text-sm font-bold text-white">Verified Dossier Seal</div>
            <p className="text-xs text-[#94a3b8] m-0 leading-relaxed">
              Display cryptographic ownership confirmation on public /domain and flagship /sites pages.
            </p>
          </div>
        </section>

        {/* 3-Step Verification Flow */}
        <section className="p-5 sm:p-6 rounded-2xl bg-white/[0.02] border border-white/[0.08] mb-6 space-y-6">
          <form onSubmit={handleStartVerification} className="space-y-4">
            <div className="text-xs font-bold uppercase tracking-wider text-[#82c8e5]">
              Step 1 · Enter Domain &amp; Verification Method
            </div>

            <div className="flex flex-col sm:flex-row gap-2.5">
              <input
                type="text"
                required
                value={domainInput}
                onChange={(e) => setDomainInput(e.target.value)}
                placeholder="e.g. mistral.ai, stripe.com, yoursite.com"
                className="flex-1 px-4 py-2.5 rounded-xl bg-[#040712] border border-white/15 focus:border-[#82c8e5]/60 focus:outline-none text-sm font-mono text-white"
              />
              <button
                type="submit"
                disabled={isStarting}
                className="px-5 py-2.5 rounded-xl text-xs font-bold bg-[#0047ab] hover:bg-[#0056d2] border border-[#82c8e5]/30 text-white transition-all cursor-pointer disabled:opacity-50 whitespace-nowrap"
              >
                {isStarting ? 'Generating Token...' : 'Generate Challenge Token →'}
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              {([
                { id: 'dns_txt', label: 'DNS TXT Record', desc: '_pulse-verify.<domain>' },
                { id: 'well_known', label: '.well-known File', desc: '/.well-known/pulse-verify.txt' },
                { id: 'meta_tag', label: 'HTML <meta> Tag', desc: '<head> meta attribute' },
              ] as const).map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setMethod(m.id)}
                  className={`p-3 rounded-xl border text-left transition-all cursor-pointer ${
                    method === m.id
                      ? 'bg-[#0047ab]/30 border-[#82c8e5]/50 text-white'
                      : 'bg-white/[0.02] border-white/10 text-[#94a3b8] hover:text-white'
                  }`}
                >
                  <div className="text-xs font-bold">{m.label}</div>
                  <div className="text-[11px] font-mono text-[#6d8196] mt-0.5">{m.desc}</div>
                </button>
              ))}
            </div>
          </form>

          {activeSpec && instructions && (
            <div className="pt-5 border-t border-white/[0.06] space-y-4">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="text-xs font-bold uppercase tracking-wider text-[#82c8e5]">
                  Step 2 · Publish Challenge for {instructions.domain}
                </div>
                <span className="text-[11px] font-mono text-[#6d8196]">
                  Target: <span className="text-white">{activeSpec.target}</span>
                </span>
              </div>

              <div className="flex items-center gap-2">
                <pre className="flex-1 m-0 p-3.5 rounded-xl bg-[#040712] border border-white/10 text-xs font-mono text-emerald-300 overflow-x-auto">
                  <code>{activeSpec.snippet}</code>
                </pre>
                <button
                  type="button"
                  onClick={() => handleCopy('challenge', activeSpec.snippet)}
                  className="px-3.5 py-3 rounded-xl text-xs font-bold bg-white/[0.05] hover:bg-white/[0.1] border border-white/10 text-white cursor-pointer flex-shrink-0"
                >
                  {copiedField === 'challenge' ? 'Copied ✓' : 'Copy'}
                </button>
              </div>

              <div className="flex items-center justify-between gap-3 flex-wrap pt-2">
                <div className="text-xs text-[#94a3b8]">
                  Step 3 · Click once DNS or HTTP propagation is live:
                </div>
                <button
                  type="button"
                  onClick={handleCheckVerification}
                  disabled={isChecking}
                  className="px-5 py-2.5 rounded-xl text-xs font-bold bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-500/40 text-emerald-300 transition-all cursor-pointer disabled:opacity-50"
                >
                  {isChecking ? 'Probing Live...' : 'Verify Ownership Now ✓'}
                </button>
              </div>
            </div>
          )}

          {errorMsg && <p className="text-xs text-rose-400 m-0">{errorMsg}</p>}
          {statusMsg && <p className="text-xs text-emerald-400 m-0">{statusMsg}</p>}

          {verified && markdownSnippet && htmlSnippet && (
            <div className="p-4 rounded-2xl bg-emerald-500/[0.06] border border-emerald-500/25 space-y-3">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="text-xs font-bold text-emerald-300">
                  Embed Your Verified Pulse Badge
                </div>
                <Link
                  href="/watchlist"
                  className="text-xs font-bold text-[#82c8e5] hover:text-white transition-colors"
                >
                  Configure Free Watchlist Alerts →
                </Link>
              </div>
              <div className="space-y-2">
                <div className="flex items-center gap-2">
                  <pre className="flex-1 m-0 p-2.5 rounded-xl bg-[#040712] border border-white/10 text-[11px] font-mono text-[#82c8e5] overflow-x-auto">
                    <code>{markdownSnippet}</code>
                  </pre>
                  <button
                    type="button"
                    onClick={() => handleCopy('md', markdownSnippet)}
                    className="px-3 py-2 rounded-xl text-xs font-bold bg-white/[0.05] border border-white/10 text-white cursor-pointer"
                  >
                    {copiedField === 'md' ? 'Copied ✓' : 'Copy MD'}
                  </button>
                </div>
                <div className="flex items-center gap-2">
                  <pre className="flex-1 m-0 p-2.5 rounded-xl bg-[#040712] border border-white/10 text-[11px] font-mono text-[#82c8e5] overflow-x-auto">
                    <code>{htmlSnippet}</code>
                  </pre>
                  <button
                    type="button"
                    onClick={() => handleCopy('html', htmlSnippet)}
                    className="px-3 py-2 rounded-xl text-xs font-bold bg-white/[0.05] border border-white/10 text-white cursor-pointer"
                  >
                    {copiedField === 'html' ? 'Copied ✓' : 'Copy HTML'}
                  </button>
                </div>
              </div>
            </div>
          )}
        </section>

        {/* Verified Domains Directory Strip */}
        <section className="p-5 sm:p-6 rounded-2xl bg-white/[0.02] border border-white/[0.08]">
          <div className="flex items-center justify-between gap-2 mb-3">
            <h2 className="text-sm sm:text-base font-extrabold text-white m-0">
              Recently Verified Domains ({verifiedDomains.length})
            </h2>
            <span className="text-[11px] text-[#6d8196]">Cryptographically confirmed ownership</span>
          </div>

          {verifiedDomains.length === 0 ? (
            <p className="text-xs text-[#6d8196] m-0">
              Be the first domain owner to claim your verified badge on Pulse.
            </p>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
              {verifiedDomains.map((v) => (
                <Link
                  key={v.domain}
                  href={v.siteId ? `/sites/${v.siteId}` : `/domain/${encodeURIComponent(v.domain)}`}
                  className="flex items-center justify-between gap-2.5 p-3 rounded-xl bg-white/[0.02] border border-white/[0.06] hover:bg-white/[0.05] transition-all"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="w-8 h-8 rounded-xl bg-white/[0.04] border border-white/10 flex items-center justify-center flex-shrink-0">
                      <FaviconImage
                        url={`https://${v.domain}`}
                        logo={v.domain.slice(0, 2).toUpperCase()}
                        color="#10b981"
                        size={20}
                        className="w-5 h-5 rounded object-contain"
                      />
                    </div>
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-white truncate">{v.domain}</div>
                      <div className="text-[10px] font-mono text-[#6d8196]">{v.method}</div>
                    </div>
                  </div>
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 flex-shrink-0">
                    Verified ✓
                  </span>
                </Link>
              ))}
            </div>
          )}
        </section>
      </main>
    </div>
  );
}

