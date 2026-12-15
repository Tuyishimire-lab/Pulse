import { NextRequest } from 'next/server';
import { apiV1Json, apiV1Options } from '../../../../lib/apiV1';
import { getAttributedMovers } from '../../../../lib/getMoveAttribution';

export const revalidate = 21600;

export function OPTIONS() {
  return apiV1Options();
}

export async function GET(request: NextRequest) {
  const { searchParams } = request.nextUrl;
  const siteFilter = (searchParams.get('site') ?? '').trim().toLowerCase();
  const tagFilter = (searchParams.get('tag') ?? '').trim().toLowerCase();
  const limitRaw = Number(searchParams.get('limit') ?? '30');
  const limit = Number.isFinite(limitRaw) && limitRaw > 0 ? Math.min(Math.round(limitRaw), 100) : 30;

  const { events } = await getAttributedMovers(100);
  const filtered = events.filter((ev) => {
    if (siteFilter && ev.siteId !== siteFilter) return false;
    if (tagFilter && ev.categoryTag.toLowerCase() !== tagFilter) return false;
    return true;
  });

  return apiV1Json(
    {
      events: filtered.slice(0, limit),
    },
    {
      totalMatching: filtered.length,
      limit,
    },
    21600
  );
}

