import { NextRequest } from 'next/server';
import { getTrendingData, type Timeframe } from '../../../../lib/getTrendingData';
import { apiV1Error, apiV1Json, apiV1Options } from '../../../../lib/apiV1';

export const revalidate = 21600;

export function OPTIONS() {
  return apiV1Options();
}

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const timeframe = (searchParams.get('timeframe') || '7d').trim().toLowerCase();

  if (timeframe !== '24h' && timeframe !== '7d' && timeframe !== '30d') {
    return apiV1Error("Invalid timeframe. Expected '24h', '7d', or '30d'.", 400);
  }

  const datasets = await getTrendingData();
  const dataset = datasets[timeframe as Timeframe];

  return apiV1Json(
    dataset,
    {
      timeframe,
      available: dataset.available,
    },
    21600
  );
}

