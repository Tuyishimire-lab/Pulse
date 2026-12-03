import crypto from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { cleanDomain, isValidPublicHostname } from '../../../lib/domainAudit';
import {
  buildVerificationInstructions,
  matchesDnsTxtAnswers,
  matchesHtmlMetaTag,
  matchesWellKnownBody,
  type VerificationMethod,
} from '../../../lib/domainVerification';
import { getSites } from '../../../lib/getSites';
import { submitToIndexNow } from '../../../lib/indexnow';
import { checkRateLimit, getClientIp, safePublicFetch } from '../../../lib/safeFetch';
import { executeWithTimeout, isTursoConfigured, rowToObject } from '../../../lib/turso';

const VALID_METHODS = new Set<VerificationMethod>(['dns_txt', 'well_known', 'meta_tag']);

export async function GET(request: NextRequest) {
  const rawDomain = request.nextUrl.searchParams.get('domain') ?? '';
  if (!isValidPublicHostname(rawDomain)) {
    return NextResponse.json(
      { success: false, error: 'Valid public domain is required.' },
      { status: 400 }
    );
  }

  const domain = cleanDomain(rawDomain);
  if (!isTursoConfigured()) {
    return NextResponse.json({
      success: true,
      domain,
      verified: false,
      method: null,
      verifiedAt: null,
    });
  }

  const rs = await executeWithTimeout(
    'SELECT domain, site_id, method, verified, verified_at FROM verified_domains WHERE domain = ? LIMIT 1',
    [domain],
    2000
  );
  const row = rs ? rowToObject<Record<string, unknown>>(rs) : null;

  return NextResponse.json({
    success: true,
    domain,
    siteId: typeof row?.site_id === 'string' ? row.site_id : null,
    verified: row?.verified === 1 || row?.verified === true,
    method: typeof row?.method === 'string' ? row.method : null,
    verifiedAt: typeof row?.verified_at === 'string' ? row.verified_at : null,
  });
}

async function probeDnsTxt(domain: string, token: string): Promise<boolean> {
  const candidates = [`_pulse-verify.${domain}`, domain];
  for (const name of candidates) {
    try {
      const res = await fetch(
        `https://cloudflare-dns.com/dns-query?name=${encodeURIComponent(name)}&type=TXT`,
        {
          headers: { Accept: 'application/dns-json' },
          signal: AbortSignal.timeout(4000),
        }
      );
      if (!res.ok) continue;
      const json = (await res.json()) as { Answer?: Array<{ data?: string }> };
      if (matchesDnsTxtAnswers(json.Answer, token)) {
        return true;
      }
    } catch {
      // Continue to fallback candidate
    }
  }
  return false;
}

async function probeWellKnown(domain: string, token: string): Promise<boolean> {
  for (const host of [domain, `www.${domain}`]) {
    try {
      const res = await safePublicFetch(
        `https://${host}/.well-known/pulse-verify.txt`,
        {
          headers: { 'User-Agent': 'PulseVerify/1.0 (+https://www.pulstraffic.com/verify)' },
        },
        { maxRedirects: 3, timeoutMs: 4000 }
      );
      const body = res.status === 200 ? (await res.text()).slice(0, 4096) : '';
      if (matchesWellKnownBody(res.status, body, token)) {
        return true;
      }
    } catch {
      // Try next host variant
    }
  }
  return false;
}

async function probeHtmlMetaTag(domain: string, token: string): Promise<boolean> {
  for (const host of [domain, `www.${domain}`]) {
    try {
      const res = await safePublicFetch(
        `https://${host}/`,
        {
          headers: { 'User-Agent': 'PulseVerify/1.0 (+https://www.pulstraffic.com/verify)' },
        },
        { maxRedirects: 3, timeoutMs: 4000 }
      );
      const html = res.status === 200 ? (await res.text()).slice(0, 32_768) : '';
      if (matchesHtmlMetaTag(res.status, html, token)) {
        return true;
      }
    } catch {
      // Try next host variant
    }
  }
  return false;
}

export async function POST(request: NextRequest) {
  const rl = checkRateLimit(`verify:${getClientIp(request)}`, 15, 60_000);
  if (!rl.allowed) {
    return NextResponse.json(
      { success: false, error: `Rate limit exceeded. Retry in ${rl.retryAfterSec}s.` },
      { status: 429, headers: { 'Retry-After': String(rl.retryAfterSec) } }
    );
  }

  if (!isTursoConfigured()) {
    return NextResponse.json(
      { success: false, error: 'Turso database is not configured.' },
      { status: 503 }
    );
  }

  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ success: false, error: 'Invalid JSON body.' }, { status: 400 });
  }

  const action = body.action === 'check' ? 'check' : 'start';
  const rawDomain = typeof body.domain === 'string' ? body.domain.trim() : '';
  const methodRaw = typeof body.method === 'string' ? body.method.trim() : 'dns_txt';
  const method: VerificationMethod = VALID_METHODS.has(methodRaw as VerificationMethod)
    ? (methodRaw as VerificationMethod)
    : 'dns_txt';

  if (!isValidPublicHostname(rawDomain)) {
    return NextResponse.json(
      { success: false, error: 'Enter a valid public domain name.' },
      { status: 400 }
    );
  }

  const domain = cleanDomain(rawDomain);
  const allSites = await getSites();
  const matchedSite = allSites.find((s) => cleanDomain(s.url) === domain);

  const existingRs = await executeWithTimeout(
    'SELECT domain, site_id, verification_token, method, verified, verified_at FROM verified_domains WHERE domain = ? LIMIT 1',
    [domain],
    2000
  );
  const existing = existingRs ? rowToObject<Record<string, unknown>>(existingRs) : null;

  if (action === 'start') {
    const token =
      typeof existing?.verification_token === 'string' && existing.verification_token
        ? existing.verification_token
        : crypto.randomBytes(16).toString('hex');

    if (!existing) {
      await executeWithTimeout(
        `INSERT INTO verified_domains (domain, site_id, verification_token, method, verified)
         VALUES (?, ?, ?, ?, 0)`,
        [domain, matchedSite?.id ?? null, token, method],
        2500
      );
    }

    const badgeId = matchedSite?.id ?? domain;
    const verified = existing?.verified === 1 || existing?.verified === true;
    return NextResponse.json({
      success: true,
      domain,
      siteId: matchedSite?.id ?? null,
      verified,
      token,
      instructions: buildVerificationInstructions(domain, token),
      badgeUrl: `https://www.pulstraffic.com/api/badge/${encodeURIComponent(badgeId)}`,
    });
  }

  // action === 'check'
  if (!existing || typeof existing.verification_token !== 'string') {
    return NextResponse.json(
      { success: false, error: 'Start verification first to generate a domain challenge token.' },
      { status: 400 }
    );
  }

  const token = existing.verification_token;
  let matched = false;
  if (method === 'dns_txt') {
    matched = await probeDnsTxt(domain, token);
  } else if (method === 'well_known') {
    matched = await probeWellKnown(domain, token);
  } else {
    matched = await probeHtmlMetaTag(domain, token);
  }

  const badgeId = matchedSite?.id ?? domain;
  const badgeUrl = `https://www.pulstraffic.com/api/badge/${encodeURIComponent(badgeId)}`;
  const targetUrl = matchedSite
    ? `https://www.pulstraffic.com/sites/${matchedSite.id}`
    : `https://www.pulstraffic.com/domain/${domain}`;

  if (!matched) {
    return NextResponse.json(
      {
        success: false,
        verified: false,
        domain,
        method,
        error: `Could not verify ${method.replace('_', ' ')} challenge token yet. DNS/CDN caches may take a minute to propagate.`,
      },
      { status: 200 }
    );
  }

  const verifiedAt = new Date().toISOString();
  await executeWithTimeout(
    `UPDATE verified_domains
     SET verified = 1, method = ?, site_id = COALESCE(site_id, ?), verified_at = ?
     WHERE domain = ?`,
    [method, matchedSite?.id ?? null, verifiedAt, domain],
    2500
  );

  if (process.env.NODE_ENV === 'production') {
    void submitToIndexNow([targetUrl]).catch(() => {});
  }

  return NextResponse.json({
    success: true,
    verified: true,
    domain,
    siteId: matchedSite?.id ?? null,
    method,
    verifiedAt,
    badgeUrl,
    markdownSnippet: `[![Pulse Verified Traffic & AI Badge for ${domain}](${badgeUrl})](${targetUrl})`,
    htmlSnippet: `<a href="${targetUrl}" target="_blank" rel="noopener"><img src="${badgeUrl}" alt="Pulse Verified for ${domain}" height="24" /></a>`,
  });
}

