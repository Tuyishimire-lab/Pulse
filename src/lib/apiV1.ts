import { NextResponse } from 'next/server';

export const API_V1_CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Accept, Mcp-Session-Id',
};

export function apiV1Json(
  data: unknown,
  meta?: Record<string, unknown>,
  cacheSeconds = 3600
): NextResponse {
  const swr = cacheSeconds * 2;
  return NextResponse.json(
    {
      version: '1.0',
      generatedAt: new Date().toISOString(),
      data,
      ...(meta ? { meta } : {}),
    },
    {
      headers: {
        ...API_V1_CORS_HEADERS,
        'Cache-Control': `public, s-maxage=${cacheSeconds}, stale-while-revalidate=${swr}`,
      },
    }
  );
}

export function apiV1Error(message: string, status = 400): NextResponse {
  return NextResponse.json(
    {
      version: '1.0',
      error: {
        message,
        status,
      },
    },
    {
      status,
      headers: API_V1_CORS_HEADERS,
    }
  );
}

export function apiV1Options(): NextResponse {
  return new NextResponse(null, {
    status: 204,
    headers: API_V1_CORS_HEADERS,
  });
}

