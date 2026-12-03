import type { Metadata } from 'next';
import { CURRENT_YEAR } from '../../lib/currentYear';
import DevelopersClient from './DevelopersClient';

export const revalidate = 86400;

export const metadata: Metadata = {
  title: `Open Data API v1 & Remote MCP Server (${CURRENT_YEAR}) | Pulse`,
  description:
    'Connect AI agents via Pulse Remote MCP Server (/api/mcp) or query our open, unauthenticated REST API (/api/v1/*) with OpenAPI 3.1 docs and live playground.',
  alternates: {
    canonical: 'https://www.pulstraffic.com/developers',
  },
  openGraph: {
    title: `Open Data API v1 & Remote MCP Server | Pulse`,
    description:
      'Agent-native Model Context Protocol server and REST API for global web traffic, country rankings, AI crawler policies, and edge CDN telemetry.',
    url: 'https://www.pulstraffic.com/developers',
    type: 'website',
    images: [{ url: '/opengraph-image', width: 1200, height: 630 }],
  },
};

export default function DevelopersPage() {
  return <DevelopersClient />;
}

