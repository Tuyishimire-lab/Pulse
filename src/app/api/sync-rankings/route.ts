import { NextResponse } from 'next/server';
import { getTurso, isTursoConfigured, rowsToObjects } from '../../../lib/turso';
import { SITES } from '../../data/sites';
import { checkRateLimit } from '../../../lib/rateLimit';

export const revalidate = 3600; // Revalidate at most once per hour

interface RadarRankItem {
  rank: number;
  domain: string;
}

interface SyncSiteItem {
  id: string;
  url: string;
  rank: number;
  baseline_raw?: number;
  baselineRaw?: number;
}

export async function GET(req: Request) {
  const rateLimitResponse = checkRateLimit(req, 10);
  if (rateLimitResponse) return rateLimitResponse;

  const { searchParams } = new URL(req.url);
  const rawLocation = searchParams.get('location') || 'global';
  const location = rawLocation.toLowerCase() === 'global' ? 'global' : rawLocation.toUpperCase();
  const hasLocation = location !== 'global';
  
  const token = process.env.CLOUDFLARE_API_TOKEN;

  if (!token) {
    // Generate some mock country rankings
    const mockRanks: Record<string, number> = {};
    if (location === 'US') {
      mockRanks['google'] = 2;
      mockRanks['youtube'] = 1;
      mockRanks['amazon'] = 4;
      mockRanks['chatgpt'] = 5;
      mockRanks['github'] = 8;
    } else if (location === 'IN') {
      mockRanks['google'] = 1;
      mockRanks['youtube'] = 2;
      mockRanks['facebook'] = 3;
      mockRanks['instagram'] = 4;
      mockRanks['chatgpt'] = 10;
    } else if (location === 'JP') {
      mockRanks['yahoo'] = 2;
      mockRanks['google'] = 1;
      mockRanks['youtube'] = 3;
      mockRanks['chatgpt'] = 12;
    }
    return NextResponse.json({
      success: true,
      source: 'mock',
      inMemory: hasLocation,
      ranks: mockRanks
    });
  }

  try {
    const locationQuery = hasLocation ? `&location=${location}` : '';
    const res = await fetch(`https://api.cloudflare.com/client/v4/radar/ranking/top?limit=100&format=json${locationQuery}`, {
      headers: {
        'Authorization': `Bearer ${token}`,
        'Accept': 'application/json'
      },
      next: { revalidate: 3600 } // cache for 1 hour
    });

    if (!res.ok) {
      return NextResponse.json({
        success: false,
        error: `Cloudflare Radar Ranking API returned status: ${res.status}`
      }, { status: res.status });
    }

    const data = await res.json();
    if (!data.success || !data.result || !data.result.top_0) {
      return NextResponse.json({
        success: false,
        error: 'Invalid response format from Cloudflare Radar rankings API'
      }, { status: 400 });
    }

    const radarRanks: RadarRankItem[] = data.result.top_0;
    
    // Create domain to rank map
    const rankMap = new Map<string, number>();
    radarRanks.forEach((item) => {
      rankMap.set(item.domain.toLowerCase(), item.rank);
    });

    // Match and update sites
    const updates: { id: string; rank: number; baseline_raw?: number }[] = [];
    const ranksObj: Record<string, number> = {};
    
    let currentSites: SyncSiteItem[] = SITES;
    const db = getTurso();
    if (db) {
      try {
        const rs = await db.execute('SELECT id, url, rank, baseline_raw FROM sites');
        const dbSites = rowsToObjects<SyncSiteItem>(rs);
        if (dbSites.length > 0) {
          currentSites = dbSites;
        }
      } catch {
        // Fallback to static SITES
      }
    }

    currentSites.forEach((site) => {
      // Extract domain from URL
      const domain = site.url
        .replace('https://', '')
        .replace('http://', '')
        .replace('www.', '')
        .split('/')[0]
        .toLowerCase();
      
      const newRank = rankMap.get(domain);
      if (newRank !== undefined) {
        ranksObj[site.id] = newRank;
        if (newRank !== site.rank) {
          // Carry baseline_raw forward: use existing DB value or fall back to static seed
          const staticEntry = SITES.find((s) => s.id === site.id);
          updates.push({
            id: site.id,
            rank: newRank,
            baseline_raw: site.baseline_raw ?? site.baselineRaw ?? staticEntry?.baselineRaw,
          });
        }
      }
    });

    // Write updates to Turso ONLY if we are in GLOBAL mode and there are updates
    if (!hasLocation && isTursoConfigured() && db && updates.length > 0) {
      const nowIso = new Date().toISOString();
      const stmts = updates.map((upd) => ({
        sql: `UPDATE sites
              SET rank = ?, baseline_raw = COALESCE(?, baseline_raw), updated_at = ?
              WHERE id = ?`,
        args: [upd.rank, upd.baseline_raw ?? null, nowIso, upd.id],
      }));

      const chunkSize = 50;
      for (let i = 0; i < stmts.length; i += chunkSize) {
        await db.batch(stmts.slice(i, i + chunkSize), 'write');
      }
    }

    return NextResponse.json({
      success: true,
      source: 'cloudflare',
      inMemory: hasLocation,
      syncedCount: updates.length,
      ranks: ranksObj,
      updates
    });

  } catch (err: unknown) {
    console.error('Failed to sync rankings:', err);
    const message = err instanceof Error ? err.message : 'Unknown error';
    return NextResponse.json({
      success: false,
      error: message
    }, { status: 500 });
  }
}
