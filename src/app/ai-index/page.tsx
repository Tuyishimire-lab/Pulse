import type { Metadata } from 'next';
import { getAiPolicyIndex } from '../../lib/getAiPolicyIndex';
import { CURRENT_YEAR } from '../../lib/currentYear';
import { SITE_COUNT } from '../data/siteCount';
import AiIndexClient from './AiIndexClient';

export const revalidate = 21600;

export const metadata: Metadata = {
  title: `AI Crawler Policy & Edge Stack Index (${CURRENT_YEAR}) | Pulse`,
  description: `Live observatory tracking how the top ${SITE_COUNT} websites regulate GPTBot, ClaudeBot, PerplexityBot, OAI-SearchBot, and Google-Extended in robots.txt, /llms.txt adoption, and edge CDN infrastructure.`,
  alternates: {
    canonical: 'https://www.pulstraffic.com/ai-index',
  },
  openGraph: {
    title: `AI Crawler Policy & Edge Stack Index (${CURRENT_YEAR}) | Pulse`,
    description: `Which of the world's top ${SITE_COUNT} websites block AI scrapers, adopt /llms.txt, and run Cloudflare, Fastly, Akamai, or CloudFront? Audited daily by Pulse.`,
    url: 'https://www.pulstraffic.com/ai-index',
    type: 'website',
    images: [{ url: '/ai-index/opengraph-image', width: 1200, height: 630 }],
  },
  twitter: {
    card: 'summary_large_image',
    title: `AI Crawler Policy & Edge Stack Index (${CURRENT_YEAR}) | Pulse`,
    description: `Daily robots.txt AI crawler audit, /llms.txt tracker & edge CDN stack observatory across top ${SITE_COUNT} sites.`,
    images: ['/ai-index/opengraph-image'],
  },
};

export default async function AiIndexPage() {
  const data = await getAiPolicyIndex();

  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'Dataset',
    name: `Pulse AI Crawler Policy & Edge Stack Index (${CURRENT_YEAR})`,
    description: `Daily automated audit of RFC 9309 robots.txt directives for 9 major AI crawlers, /llms.txt specification adoption, and CDN/HTTP/3 infrastructure across the top ${SITE_COUNT} global websites.`,
    url: 'https://www.pulstraffic.com/ai-index',
    creator: {
      '@type': 'Organization',
      name: 'Pulse',
      url: 'https://www.pulstraffic.com',
    },
    dateModified: data.updatedAt ?? new Date().toISOString(),
    distribution: [
      {
        '@type': 'DataDownload',
        encodingFormat: 'application/json',
        contentUrl: 'https://www.pulstraffic.com/api/ai-index',
      },
    ],
  };

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
      />
      <AiIndexClient
        rows={data.rows}
        changes={data.changes}
        summary={data.summary}
        updatedAt={data.updatedAt}
      />
    </>
  );
}

