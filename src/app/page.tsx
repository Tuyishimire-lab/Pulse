import type { Metadata } from 'next';
import { getSites } from '../lib/getSites';
import { getRadarStats } from '../lib/getRadarStats';
import { getMarqueeItems } from '../lib/getMarquee';
import { RadarStatsData, MarqueeItem } from '../types/radar';
import HomeClient from './HomeClient';

export const revalidate = 1800;

export const metadata: Metadata = {
  alternates: {
    canonical: 'https://www.pulstraffic.com',
  },
};

/**
 * Server Component - fetches initial data server-side to eliminate
 * the client-side waterfall and reduce JS bundle size.
 * Uses getSites() which is the single source of truth for site data.
 */
export default async function Home() {
  // Fetch initial data in parallel directly without loopback HTTP fetches
  let initialRadarStats: RadarStatsData | null = null;
  let initialMarquee: MarqueeItem[] = [];

  const [initialSites, radarData, marqueeData] = await Promise.all([
    getSites(),
    getRadarStats('global', 1800).catch(() => null),
    getMarqueeItems().catch(() => []),
  ]);

  if (radarData && radarData.success) {
    initialRadarStats = radarData;
  }
  if (Array.isArray(marqueeData) && marqueeData.length > 0) {
    initialMarquee = marqueeData;
  }

  // Derive latest sync timestamp from already-fetched site rows (0 extra DB queries)
  let initialLastSynced: string | null = null;
  let latestUpdatedMs = 0;
  for (const site of initialSites) {
    if (site.updated_at) {
      const parsedMs = Date.parse(site.updated_at);
      if (!Number.isNaN(parsedMs) && parsedMs > latestUpdatedMs) {
        latestUpdatedMs = parsedMs;
        initialLastSynced = new Date(parsedMs).toISOString();
      }
    }
  }

  return (
    <HomeClient
      initialSites={initialSites}
      initialRadarStats={initialRadarStats}
      initialMarquee={initialMarquee}
      initialLastSynced={initialLastSynced}
    />
  );
}
