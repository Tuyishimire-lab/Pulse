import type { Metadata } from 'next';
import WatchlistClient, { type WatchlistCatalogSite } from './WatchlistClient';
import { getAiPolicyIndex } from '../../lib/getAiPolicyIndex';
import { getAttributedMovers } from '../../lib/getMoveAttribution';
import { getSites } from '../../lib/getSites';

export const revalidate = 21600;

export const metadata: Metadata = {
  title: 'Watchlist & Webhook Alerts | Pulse',
  description:
    'Monitor custom site portfolios with automated "Why It Moved" event attribution and instant Slack, Discord, or signed webhook alerts.',
  alternates: {
    canonical: 'https://www.pulstraffic.com/watchlist',
  },
};

export default async function WatchlistPage() {
  const [allSites, aiIndex, attributed] = await Promise.all([
    getSites(),
    getAiPolicyIndex(),
    getAttributedMovers(60),
  ]);

  const policyBySiteId = new Map(
    aiIndex.rows.map((r) => [r.id, r.aiPolicy?.policy_tier ?? 'Unknown'])
  );

  const catalogSites: WatchlistCatalogSite[] = allSites.map((s) => ({
    id: s.id,
    name: s.name,
    url: s.url,
    rank: s.rank,
    category: s.category,
    logo: s.logo,
    color: s.color,
    baseline: s.baseline,
    rate: s.rate,
    policyTier: policyBySiteId.get(s.id) ?? 'Unknown',
  }));

  return (
    <WatchlistClient
      sites={catalogSites}
      attributions={attributed.bySiteId}
      recentEvents={attributed.events}
    />
  );
}

