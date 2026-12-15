import { NextResponse } from 'next/server';
import { getAiPolicyIndex } from '../../../lib/getAiPolicyIndex';

export const revalidate = 21600;

export async function GET() {
  const data = await getAiPolicyIndex();

  return NextResponse.json(
    {
      updatedAt: data.updatedAt,
      summary: data.summary,
      changes: data.changes,
      sites: data.rows,
    },
    {
      headers: {
        'Cache-Control': 'public, s-maxage=21600, stale-while-revalidate=43200',
      },
    }
  );
}

