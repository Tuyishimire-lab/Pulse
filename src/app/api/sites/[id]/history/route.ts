import { NextRequest, NextResponse } from 'next/server';
import { executeWithTimeout, isTursoConfigured, rowsToObjects } from '@/lib/turso';

export const revalidate = 300;

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function GET(req: NextRequest, context: RouteContext) {
  const { id } = await context.params;
  if (!id || !/^[a-z0-9-]+$/i.test(id)) {
    return NextResponse.json({ history: [] }, { status: 400 });
  }

  const rangeParam = req.nextUrl.searchParams.get('range');
  const range = rangeParam === '24h' ? '24h' : '7d';

  if (!isTursoConfigured()) {
    return NextResponse.json({ history: [] }, { status: 200 });
  }

  try {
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
      const history = rows
        .map((item: { visits_percentage: number | string; timestamp: string }) => ({
          visits_percentage: Number(item.visits_percentage),
          timestamp: String(item.timestamp),
        }))
        .reverse();

      return NextResponse.json(
        { history },
        {
          headers: {
            'Cache-Control': 'public, s-maxage=300, stale-while-revalidate=600',
          },
        }
      );
    }

    const rs = await executeWithTimeout(
      `SELECT substr(timestamp, 1, 10) AS date, ROUND(AVG(visits_percentage), 2) AS avg_visits_percentage
       FROM traffic_history
       WHERE site_id = ?
       GROUP BY date
       ORDER BY date DESC
       LIMIT 7`,
      [id],
      2500
    );
    const rows = rs
      ? rowsToObjects<{ avg_visits_percentage: number | string; date: string }>(rs)
      : [];
    const history = rows
      .map((item: { avg_visits_percentage: number | string; date: string }) => ({
        visits_percentage: Number(item.avg_visits_percentage),
        timestamp: new Date(String(item.date)).toISOString(),
      }))
      .reverse();

    return NextResponse.json(
      { history },
      {
        headers: {
          'Cache-Control': 'public, s-maxage=300, stale-while-revalidate=600',
        },
      }
    );
  } catch {
    return NextResponse.json({ history: [] }, { status: 200 });
  }
}
