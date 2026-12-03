import { NextResponse } from 'next/server';
import { API_V1_CORS_HEADERS } from '../../../../lib/apiV1';

export const revalidate = 86400;

export function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: API_V1_CORS_HEADERS });
}

export function GET() {
  const spec = {
    openapi: '3.1.0',
    info: {
      title: 'Pulse Web Traffic & AI Observatory API',
      version: '1.0.0',
      description:
        'Open, unauthenticated JSON REST API and remote MCP endpoint powering global website rankings, cohort benchmarking, AI crawler robots.txt policies, /llms.txt adoption, and edge CDN telemetry.',
      contact: {
        name: 'Pulse',
        url: 'https://www.pulstraffic.com/developers',
      },
    },
    servers: [
      {
        url: 'https://www.pulstraffic.com',
        description: 'Production API',
      },
    ],
    paths: {
      '/api/v1/sites': {
        get: {
          summary: 'List ranked global platforms',
          parameters: [
            { name: 'category', in: 'query', schema: { type: 'string', default: 'all' } },
            { name: 'q', in: 'query', schema: { type: 'string' } },
            { name: 'limit', in: 'query', schema: { type: 'integer', minimum: 1, maximum: 200, default: 50 } },
            { name: 'offset', in: 'query', schema: { type: 'integer', minimum: 0, default: 0 } },
          ],
          responses: { '200': { description: 'Paginated platform rankings and confidence bounds' } },
        },
      },
      '/api/v1/sites/{id}': {
        get: {
          summary: 'Fetch full telemetry dossier for a site',
          parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
          responses: {
            '200': { description: 'Site metrics, CrUX, Wiki mindshare, Security, AI Policy, Edge CDN & Top 20 countries' },
            '404': { description: 'Site not found' },
          },
        },
      },
      '/api/v1/benchmark': {
        get: {
          summary: 'Benchmark a custom cohort of 2-8 platforms side-by-side',
          parameters: [
            { name: 'sites', in: 'query', schema: { type: 'string', example: 'chatgpt,claude,gemini,perplexity' } },
          ],
          responses: { '200': { description: 'Combined cohort traffic, share %, CrUX, CDN & AI openness breakdown' } },
        },
      },
      '/api/v1/ai-index': {
        get: {
          summary: 'Query AI Crawler Policy & Edge Stack Index',
          parameters: [
            { name: 'tier', in: 'query', schema: { type: 'string', enum: ['all', 'Open', 'Selective', 'Restrictive', 'Unknown'] } },
            { name: 'bot', in: 'query', schema: { type: 'string', example: 'ClaudeBot' } },
            { name: 'llms_only', in: 'query', schema: { type: 'boolean' } },
            { name: 'limit', in: 'query', schema: { type: 'integer', default: 50 } },
            { name: 'offset', in: 'query', schema: { type: 'integer', default: 0 } },
          ],
          responses: { '200': { description: 'Macro AI crawler block rates, CDN share, changelog & site matrix' } },
        },
      },
      '/api/v1/trending': {
        get: {
          summary: 'Get trending rank movers and category momentum',
          parameters: [
            { name: 'timeframe', in: 'query', schema: { type: 'string', enum: ['24h', '7d', '30d'], default: '7d' } },
          ],
          responses: { '200': { description: 'Risers, fallers, volatility and category net place changes' } },
        },
      },
      '/api/v1/countries/{code}': {
        get: {
          summary: 'Get Top 20 websites for a sovereign country (ISO-2 code or slug)',
          parameters: [{ name: 'code', in: 'path', required: true, schema: { type: 'string', example: 'US' } }],
          responses: {
            '200': { description: 'Country metadata and top 20 ranked platforms' },
            '404': { description: 'Country not found' },
          },
        },
      },
      '/api/v1/domains': {
        get: {
          summary: 'Browse & search Tier-2 Global Top 2,500 Tranco domain directory',
          parameters: [
            { name: 'q', in: 'query', schema: { type: 'string', example: 'linear' } },
            { name: 'page', in: 'query', schema: { type: 'integer', minimum: 1, default: 1 } },
            { name: 'limit', in: 'query', schema: { type: 'integer', minimum: 1, maximum: 100, default: 25 } },
            { name: 'flagship_only', in: 'query', schema: { type: 'boolean', default: false } },
          ],
          responses: { '200': { description: 'Paginated Top 2,500 domain directory rows' } },
        },
      },
      '/api/v1/domains/{hostname}': {
        get: {
          summary: 'Run or retrieve a persistent live audit for any public hostname',
          parameters: [
            { name: 'hostname', in: 'path', required: true, schema: { type: 'string', example: 'mistral.ai' } },
            { name: 'refresh', in: 'query', schema: { type: 'string', enum: ['0', '1'] } },
          ],
          responses: {
            '200': { description: 'Traffic estimate, Tranco/OPR rank, AI crawler policy, /llms.txt & edge stack' },
            '400': { description: 'Invalid or non-public hostname' },
          },
        },
      },
      '/api/v1/events': {
        get: {
          summary: 'Query automated "Why It Moved" telemetry event attributions',
          parameters: [
            { name: 'site', in: 'query', schema: { type: 'string', example: 'chatgpt' } },
            { name: 'tag', in: 'query', schema: { type: 'string', example: 'Mindshare Surge' } },
            { name: 'limit', in: 'query', schema: { type: 'integer', minimum: 1, maximum: 100, default: 30 } },
          ],
          responses: { '200': { description: 'Correlated movement attribution events with supporting evidence signals' } },
        },
      },
      '/api/mcp': {
        post: {
          summary: 'Remote Model Context Protocol (MCP) Streamable-HTTP JSON-RPC 2.0 endpoint',
          responses: { '200': { description: 'JSON-RPC 2.0 response for initialize, tools/list, tools/call' } },
        },
      },
    },
  };

  return NextResponse.json(spec, {
    headers: {
      ...API_V1_CORS_HEADERS,
      'Cache-Control': 'public, s-maxage=86400, stale-while-revalidate=86400',
    },
  });
}

