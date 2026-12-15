import { Metadata } from 'next';
import { SITES } from '../data/sites';
import { getRadarStats } from '../../lib/getRadarStats';
import {
  resolveSiteHealth,
  type MonitoredPlatformStatus,
} from '../../lib/statusResolver';
import { getBatchSiteEnrichment } from '../../lib/getSiteEnrichment';
import { fetchOutagesData } from '../../lib/radarOutages';
import { getPipelineHealthSummary } from '../../lib/pipelineHealth';
import StatusPageClient from './StatusPageClient';

export const revalidate = 300;

export const metadata: Metadata = {
  title: 'Live Internet Outage & Platform Status Tracker - Pulse',
  description:
    'Real-time internet outage monitor, BGP/ASN disruption feed, and live operational health checks across 200 top web platforms powered by Statuspage v2 APIs, CrUX latency telemetry, and edge baseline reachability.',
  alternates: {
    canonical: 'https://www.pulstraffic.com/status',
  },
  openGraph: {
    title: 'Live Internet Outage & Platform Status Tracker - Pulse',
    description:
      'Monitor real-time internet disruptions, Cloudflare Radar ASN outage annotations, and live operational status across 200 major web platforms.',
    url: 'https://www.pulstraffic.com/status',
    siteName: 'Pulse',
    locale: 'en_US',
    type: 'website',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Live Internet Outage & Platform Status Tracker - Pulse',
    description:
      'Real-time internet outage monitor, BGP/ASN disruption feed, and live operational status across 200 major platforms.',
  },
};

export default async function StatusPage() {
  const [radarStats, outagePayload, enrichmentMap, pipelineHealth] = await Promise.all([
    getRadarStats('global'),
    fetchOutagesData(),
    getBatchSiteEnrichment(),
    getPipelineHealthSummary(),
  ]);

  const platformStatuses: MonitoredPlatformStatus[] = await Promise.all(
    SITES.map(async (site): Promise<MonitoredPlatformStatus> => {
      const enrichment = enrichmentMap.get(site.id) ?? null;
      const status = await resolveSiteHealth(site.id, enrichment);
      return {
        id: site.id,
        name: site.name,
        domain: site.url.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, ''),
        category: site.category,
        color: site.color,
        logo: site.logo,
        rank: site.rank,
        status,
      };
    })
  );

  const validPlatforms = platformStatuses.sort((a, b) => a.rank - b.rank);

  const jsonLd = {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'WebPage',
        name: 'Live Internet Outage & Platform Status Tracker - Pulse',
        description:
          'Real-time internet outage monitor, BGP/ASN disruption feed, and live operational health checks across 200 major global platforms.',
        url: 'https://www.pulstraffic.com/status',
        publisher: {
          '@type': 'Organization',
          name: 'Pulse',
          url: 'https://www.pulstraffic.com',
        },
      },
      {
        '@type': 'BreadcrumbList',
        itemListElement: [
          {
            '@type': 'ListItem',
            position: 1,
            name: 'Home',
            item: 'https://www.pulstraffic.com',
          },
          {
            '@type': 'ListItem',
            position: 2,
            name: 'Live Status & Outages',
            item: 'https://www.pulstraffic.com/status',
          },
        ],
      },
    ],
  };

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
      />
      <StatusPageClient
        initialPlatforms={validPlatforms}
        initialOutages={outagePayload.outages}
        outageSource={outagePayload.source}
        radarStats={radarStats}
        pipelineHealth={pipelineHealth}
      />
    </>
  );
}
