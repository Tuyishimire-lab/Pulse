import { NextRequest, NextResponse } from 'next/server';
import { API_V1_CORS_HEADERS } from '../../../lib/apiV1';
import { handleMcpJsonRpc, MCP_TOOLS } from '../../../lib/mcpServer';
import { checkRateLimit, getClientIp } from '../../../lib/safeFetch';

export function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: API_V1_CORS_HEADERS });
}

export function GET() {
  return NextResponse.json(
    {
      name: 'pulse-traffic-index',
      version: '1.0.0',
      protocol: 'mcp',
      transport: 'streamable-http',
      endpoint: 'https://www.pulstraffic.com/api/mcp',
      docs: 'https://www.pulstraffic.com/developers',
      tools: MCP_TOOLS.map((t) => ({ name: t.name, description: t.description })),
    },
    {
      headers: {
        ...API_V1_CORS_HEADERS,
        'Cache-Control': 'public, s-maxage=3600, stale-while-revalidate=7200',
      },
    }
  );
}

export async function POST(req: NextRequest) {
  const rl = checkRateLimit(`mcp:${getClientIp(req)}`, 60, 60_000);
  if (!rl.allowed) {
    return NextResponse.json(
      {
        jsonrpc: '2.0',
        id: null,
        error: { code: -32005, message: `Rate limit exceeded. Retry in ${rl.retryAfterSec}s.` },
      },
      {
        status: 429,
        headers: {
          ...API_V1_CORS_HEADERS,
          'Retry-After': String(rl.retryAfterSec),
        },
      }
    );
  }

  let payload: unknown;
  try {
    payload = await req.json();
  } catch {
    return NextResponse.json(
      { jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error: invalid JSON' } },
      { status: 400, headers: API_V1_CORS_HEADERS }
    );
  }

  const result = await handleMcpJsonRpc(payload);
  if (result.body === null) {
    return new NextResponse(null, { status: result.status, headers: API_V1_CORS_HEADERS });
  }

  return NextResponse.json(result.body, {
    status: result.status,
    headers: API_V1_CORS_HEADERS,
  });
}

