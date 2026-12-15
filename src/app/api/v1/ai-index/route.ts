import { NextRequest } from 'next/server';
import { getAiPolicyIndex } from '../../../../lib/getAiPolicyIndex';
import { normalizeBotStatus } from '../../../../lib/aiPolicyMetrics';
import { apiV1Json, apiV1Options } from '../../../../lib/apiV1';

export const revalidate = 21600;

export function OPTIONS() {
  return apiV1Options();
}

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const tier = (searchParams.get('tier') || 'all').trim();
  const bot = (searchParams.get('bot') || '').trim();
  const llmsOnly = searchParams.get('llms_only') === 'true';
  const limitRaw = parseInt(searchParams.get('limit') || '50', 10);
  const offsetRaw = parseInt(searchParams.get('offset') || '0', 10);

  const limit = Number.isFinite(limitRaw) ? Math.min(Math.max(limitRaw, 1), 200) : 50;
  const offset = Number.isFinite(offsetRaw) ? Math.max(offsetRaw, 0) : 0;

  const data = await getAiPolicyIndex();

  const filtered = data.rows.filter((row) => {
    if (tier !== 'all' && (row.aiPolicy?.policy_tier ?? 'Unknown').toLowerCase() !== tier.toLowerCase()) {
      return false;
    }
    if (llmsOnly && !row.aiPolicy?.llms_txt_present) {
      return false;
    }
    if (bot) {
      if (!row.aiPolicy || row.aiPolicy.policy_tier === 'Unknown') return false;
      if (normalizeBotStatus(row.aiPolicy.bot_rules[bot]) !== 'blocked') return false;
    }
    return true;
  });

  const paged = filtered.slice(offset, offset + limit);

  return apiV1Json(
    {
      updatedAt: data.updatedAt,
      summary: data.summary,
      changes: data.changes,
      sites: paged,
    },
    {
      total: filtered.length,
      limit,
      offset,
      returned: paged.length,
    },
    21600
  );
}

