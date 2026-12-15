import { NextRequest, NextResponse } from 'next/server';
import { cachedQuery } from '@/lib/cachedQuery';
import { executeWithTimeout, isTursoConfigured, rowsToObjects } from '@/lib/turso';

export const revalidate = 3600;

interface RouteContext {
  params: Promise<{ id: string }>;
}

interface HistoryPoint {
  visits_percentage: number;
  timestamp: string;
}

const getCachedTrafficHistory = cachedQuery(
  async function fetchTrafficHistory(id: string, range: '24h' | '7d'): Promise<HistoryPoint[]> {
    if (range === '24h') {
      const rs = await executeWithTimeout(
        `SELECT visits_percentage, timestamp
         FROM traffic_history
         WHERE site_id = ?
         ORDER BY timestamp DESC
         LIMIT 24`,
        [id],
        2500
      );
      const rows = rs
        ? rowsToObjects<{ visits_percentage: number | string; timestamp: string }>(rs)
        : [];
      return rows
        .map((item) => ({
          visits_percentage: Number(item.visits_percentage),
          timestamp: String(item.timestamp),
        }))
        .reverse();
    }

    const sinceIso = new Date(Date.now() - 8 * 24 * 60 * 60 * 1000).toISOString();
    const rs = await executeWithTimeout(
      `SELECT substr(timestamp, 1, 10) AS date, ROUND(AVG(visits_percentage), 2) AS avg_visits_percentage
       FROM traffic_history
       WHERE site_id = ? AND timestamp >= ?
       GROUP BY date
       ORDER BY date DESC
       LIMIT 7`,
      [id, sinceIso],
      2500
    );
    const rows = rs
      ? rowsToObjects<{ avg_visits_percentage: number | string; date: string }>(rs)
      : [];
    return rows
      .map((item) => ({
        visits_percentage: Number(item.avg_visits_percentage),
        timestamp: new Date(String(item.date)).toISOString(),
      }))
      .reverse();
  },
  ['pulse-traffic-history-v1'],
  { revalidate: 3600, tags: ['pulse-history'] }
);

export async function GET(req: NextRequest, context: RouteContext) {
  const { id } = await context.params;
  if (!id || !/^[a-z0-9-]+$/i.test(id)) {
    return NextResponse.json({ history: [] }, { status: 400 });
  }

  const rangeParam = req.nextUrl.searchParams.get('range');
  const range: '24h' | '7d' = rangeParam === '24h' ? '24h' : '7d';

  if (!isTursoConfigured()) {
    return NextResponse.json({ history: [] }, { status: 200 });
  }

  try {
    const history = await getCachedTrafficHistory(id, range);
    return NextResponse.json(
      { history },
      {
        headers: {
          'Cache-Control': 'public, s-maxage=3600, stale-while-revalidate=7200',
        },
      }
    );
  } catch {
    return NextResponse.json({ history: [] }, { status: 200 });
  }
}
