import type { Metadata } from 'next';
import DomainHubClient from './DomainHubClient';
import {
  getAuditedProfileCount,
  getGlobalDomainDirectory,
  getRecentlyAuditedDomains,
} from '../../lib/auditDomainLive';

export const revalidate = 21600;

export const metadata: Metadata = {
  title: 'Global Domain Explorer (Top 2,500+) & Live Domain Audit | Pulse',
  description:
    'Browse the top 2,500 Tranco-ranked websites globally and run persistent, shareable traffic, AI crawler policy (robots.txt & /llms.txt), and edge CDN audits for any domain.',
  alternates: {
    canonical: 'https://www.pulstraffic.com/domain',
  },
};

export default async function DomainExplorerPage() {
  const [directory, auditedCount, recentAudits] = await Promise.all([
    getGlobalDomainDirectory({ page: 1, limit: 25 }),
    getAuditedProfileCount(),
    getRecentlyAuditedDomains(6),
  ]);

  return (
    <DomainHubClient
      initialItems={directory.items}
      initialTotal={directory.total}
      initialTotalPages={directory.totalPages}
      listDate={directory.listDate}
      auditedCount={auditedCount}
      recentAudits={recentAudits}
    />
  );
}

