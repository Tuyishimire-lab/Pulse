import type { Metadata } from 'next';
import VerifyDomainClient, { type VerifiedDomainSummary } from './VerifyDomainClient';
import { cleanDomain, isValidPublicHostname } from '../../lib/domainAudit';
import { executeWithTimeout, isTursoConfigured, rowsToObjects } from '../../lib/turso';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Claim & Verify Domain Ownership | Pulse Verified',
  description:
    'Verify domain ownership on Pulse via DNS TXT, /.well-known/pulse-verify.txt, or HTML meta tag to unlock an emerald Pulse Verified SVG badge.',
  alternates: {
    canonical: 'https://www.pulstraffic.com/verify',
  },
};

export default async function VerifyDomainPage({
  searchParams,
}: {
  searchParams: Promise<{ domain?: string }>;
}) {
  const sp = await searchParams;
  const rawDomain = typeof sp?.domain === 'string' ? sp.domain : '';
  const initialDomain = isValidPublicHostname(rawDomain) ? cleanDomain(rawDomain) : '';

  let verifiedDomains: VerifiedDomainSummary[] = [];
  if (isTursoConfigured()) {
    const rs = await executeWithTimeout(
      `SELECT domain, site_id, method, verified_at
       FROM verified_domains
       WHERE verified = 1
       ORDER BY verified_at DESC
       LIMIT 12`,
      [],
      2000
    );
    if (rs) {
      verifiedDomains = rowsToObjects<Record<string, unknown>>(rs).map((r) => ({
        domain: String(r.domain),
        siteId: typeof r.site_id === 'string' ? r.site_id : null,
        method: String(r.method ?? 'dns_txt'),
        verifiedAt: typeof r.verified_at === 'string' ? r.verified_at : null,
      }));
    }
  }

  return (
    <VerifyDomainClient
      initialDomain={initialDomain}
      verifiedDomains={verifiedDomains}
    />
  );
}

