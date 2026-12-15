import crypto from 'node:crypto';
import { NextResponse } from 'next/server';
import {
  getTurso,
  isTursoConfigured,
  parseJsonField,
  rowToObject,
  rowsToObjects,
} from '../../../../lib/turso';
import { parseDomain } from '../../../../utils/domain';
import { generateAIStories, SiteSnapshot, CategoryTotal } from '../../../../utils/groqAnalysis';
import { ALL_COUNTRIES, CountryData } from '../../../top-sites/data/countries';
import { ensureTwentyCountrySites, matchRadarDomainToSiteId } from '../../../../lib/getCountrySites';
import { submitToIndexNow } from '../../../../lib/indexnow';
import { safeRevalidateTag } from '../../../../lib/revalidateCache';
import { cronAuthError } from '../../../../lib/auth';
import {
  calculateIntraweekMetrics,
  calculateDomainMetrics,
  synthesizeCircadianSamplePoints,
} from '../../../report/data/reportGenerator';

interface CronSiteRow {
  id: string;
  name: string;
  url: string;
  rank: number;
  rate: number;
  baseline: string;
  category: string;
  color?: string;
  logo?: string;
  keywords?: string[] | null;
  rank_history?: { rank: number; date: string }[];
}

interface HistoryInsertionRow {
  site_id: string;
  visits_percentage: number;
  timestamp: string;
}

async function fetchKeywordsEverywhereKeywords(url: string): Promise<string[] | null> {
  const apiKey = process.env.KEYWORDSEVERYWHERE_API_KEY;
  if (!apiKey) return null;

  try {
    const domain = parseDomain(url);
    const formData = new URLSearchParams();
    formData.append('domain', domain);
    formData.append('country', 'us');
    formData.append('currency', 'usd');

    const res = await fetch('https://api.keywordseverywhere.com/v1/get_domain_keywords', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${apiKey}`,
        'Accept': 'application/json',
        'Content-Type': 'application/x-www-form-urlencoded'
      },
      body: formData,
      signal: AbortSignal.timeout(6000)
    });

    if (!res.ok) return null;
    const json = await res.json();

    if (json && Array.isArray(json.data)) {
      return json.data.slice(0, 5).map((item: { keyword?: string }) => item.keyword || '').filter(Boolean);
    }
    return null;
  } catch (err) {
    console.warn(`Keywords Everywhere keywords query failed for ${url}:`, err);
    return null;
  }
}

// Helper to query Google Suggest queries for free brand keywords (100% Free Fallback)
async function fetchGoogleSuggestKeywords(url: string): Promise<string[] | null> {
  try {
    const domain = parseDomain(url);
    const brand = domain.split('.')[0];
    const suggestUrl = `https://suggestqueries.google.com/complete/search?client=chrome&q=${encodeURIComponent(brand)}`;
    
    const res = await fetch(suggestUrl, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36'
      },
      signal: AbortSignal.timeout(5000)
    });

    if (!res.ok) return null;
    const data = await res.json();

    if (Array.isArray(data) && Array.isArray(data[1])) {
      const suggestions = data[1]
        .filter((item: string) => !item.startsWith('http://') && !item.startsWith('https://') && item.trim().length > 0)
        .map((item: string) => {
          // 1. Strip out the brand name case-insensitively
          const cleaned = item.toLowerCase().replace(brand.toLowerCase(), '').trim();
          
          // 2. Handle empty queries
          if (cleaned.length === 0) {
            return 'Search';
          }
          
          // 3. Remove common verbs and generic words
          const stopwords = ['login', 'sign up', 'signup', 'download', 'app', 'website', 'free', 'online', 'web', 'com', 'org', 'net'];
          let words = cleaned.split(' ').filter(w => !stopwords.includes(w) && w.trim().length > 0);
          
          if (words.length === 0) {
            words = cleaned.split(' ');
          }
          
          // 4. Capitalize and format acronyms
          const capitalized = words.map(w => {
            if (['api', 'gpt', 'tv', 'aws', 'pdf', 'csv', 'rss', 'url', 'seo'].includes(w.toLowerCase())) {
              return w.toUpperCase();
            }
            return w.charAt(0).toUpperCase() + w.slice(1);
          }).join(' ');
          
          return capitalized;
        })
        .filter((item: string) => item.length > 0)
        .filter((item: string, index: number, self: string[]) => self.indexOf(item) === index)
        .slice(0, 5);
      return suggestions;
    }
    return null;
  } catch (err) {
    console.warn(`Google Suggest keywords query failed for ${url}:`, err);
    return null;
  }
}

export async function GET(request: Request) {
  const authError = cronAuthError(request);
  if (authError) return authError;

  const db = getTurso();
  if (!isTursoConfigured() || !db) {
    return NextResponse.json(
      { success: false, message: 'Database client is not configured' },
      { status: 500 }
    );
  }

  try {
    // 1. Fetch all current sites from Turso
    const sitesRs = await db.execute('SELECT * FROM sites ORDER BY rank ASC');
    const rawSites = rowsToObjects<Record<string, unknown>>(sitesRs);

    if (!rawSites || rawSites.length === 0) {
      throw new Error('No sites found in database');
    }
    const sites: CronSiteRow[] = rawSites.map((r) => ({
      ...(r as unknown as CronSiteRow),
      keywords: parseJsonField<string[] | null>(r.keywords, null),
      rank_history: parseJsonField<{ rank: number; date: string }[]>(r.rank_history, []),
    }));

    // Global site ranks, baselines, and rates are authoritatively managed by the
    // Pulse Traffic Index Python engine (scripts/pulse_engine/run_engine.py).
    // Raw Cloudflare Radar DNS queries must NOT directly override global web rankings
    // (DNS query volume heavily inflates OS telemetry like apple.com/microsoft.com
    // while undercounting CDN/app-first video streams like youtube.com/tiktok.com).

    // ── 2. Country-specific rankings refresh ───────────────────────────────────
    // For each country: call Cloudflare Radar with location=cfCode, match domains
    // to our sites database, and bulk-upsert to country_rankings table.
    // getCountrySites.ts reads this table and falls back to live Radar if stale.
    const cfRadarToken = process.env.CLOUDFLARE_API_TOKEN;
    let countriesRefreshed = 0;

    if (cfRadarToken) {
      try {
        console.log('Unified Cron: Starting country-specific rankings refresh...');

        const BATCH_SIZE = 15;
        const BATCH_DELAY_MS = 100;
        let countriesWithRadarData = 0;
        let countriesWithFallback = 0;
        const updatedAtIso = new Date().toISOString();
        const countryRows: {
          cf_code: string;
          site_ids: string[];
          source: string;
          updated_at: string;
        }[] = [];

        for (let i = 0; i < ALL_COUNTRIES.length; i += BATCH_SIZE) {
          const batch = ALL_COUNTRIES.slice(i, i + BATCH_SIZE);

          await Promise.all(batch.map(async (country: CountryData) => {
            try {
              const cfRes = await fetch(
                `https://api.cloudflare.com/client/v4/radar/ranking/top?limit=100&location=${country.cfCode}&format=json`,
                {
                  headers: { 'Authorization': `Bearer ${cfRadarToken}`, 'Accept': 'application/json' },
                  signal: AbortSignal.timeout(6000),
                }
              );

              const radarMatches: string[] = [];
              if (cfRes.ok) {
                const cfData = await cfRes.json();
                if (cfData.success && cfData.result?.top_0) {
                  for (const item of cfData.result.top_0 as { domain: string }[]) {
                    const id = matchRadarDomainToSiteId(item.domain, sites as never);
                    if (id && !radarMatches.includes(id)) radarMatches.push(id);
                    if (radarMatches.length >= 20) break;
                  }
                }
              }

              // If Radar has < 5 matches (e.g. CN behind Great Firewall) and country has pinnedSiteIds, preserve pinned list
              let seedIds = radarMatches;
              let source = 'radar';
              if (radarMatches.length < 5 && Array.isArray(country.pinnedSiteIds) && country.pinnedSiteIds.length >= 10) {
                seedIds = country.pinnedSiteIds;
                source = 'pinned';
                countriesWithFallback++;
              } else if (radarMatches.length < 10) {
                source = 'regional-profile';
                countriesWithFallback++;
              } else {
                countriesWithRadarData++;
              }

              const fullIds = ensureTwentyCountrySites(seedIds, country.cfCode, sites as never);
              countryRows.push({
                cf_code: country.cfCode.toUpperCase(),
                site_ids: fullIds.slice(0, 20),
                source,
                updated_at: updatedAtIso,
              });
            } catch (countryErr) {
              console.warn(`Cron: Country rankings failed for ${country.cfCode}:`, countryErr);
            }
          }));

          if (i + BATCH_SIZE < ALL_COUNTRIES.length) {
            await new Promise((r) => setTimeout(r, BATCH_DELAY_MS));
          }
        }

        if (countryRows.length > 0) {
          try {
            const stmts = countryRows.map((cr) => ({
              sql: `INSERT INTO country_rankings (cf_code, site_ids, source, updated_at)
                    VALUES (?, ?, ?, ?)
                    ON CONFLICT(cf_code) DO UPDATE SET
                      site_ids = excluded.site_ids,
                      source = excluded.source,
                      updated_at = excluded.updated_at`,
              args: [cr.cf_code, JSON.stringify(cr.site_ids), cr.source, cr.updated_at],
            }));
            for (let j = 0; j < stmts.length; j += 100) {
              await db.batch(stmts.slice(j, j + 100), 'write');
            }
            countriesRefreshed = countryRows.length;
          } catch (upsertErr) {
            console.warn('Unified Cron: Bulk country_rankings upsert warning:', upsertErr);
          }
        }

        console.log(`Unified Cron: Country rankings refreshed - ${countryRows.length} countries, ${countriesWithRadarData} with Radar data, ${countriesWithFallback} with regional/pinned fallback.`);
      } catch (countryRankErr) {
        console.warn('Unified Cron: Country rankings refresh failed:', countryRankErr);
      }
    }

    // ── 3. Incremental Keyword & Radar Category Enrichment ────────────────────
    // Only enrich up to 20 sites per cron run that do not yet have keywords,
    // keeping each serverless invocation well under Vercel's execution timeout.
    const sitesNeedingKeywords = sites
      .filter((s) => !Array.isArray(s.keywords) || s.keywords.length === 0)
      .slice(0, 20);

    const radarCategoryMap: Record<string, string[]> = {};
    const keKeywordsMap: Record<string, string[] | null> = {};
    const finalKeywordsMap: Record<string, string[]> = {};

    if (sitesNeedingKeywords.length > 0) {
      await Promise.all(
        sitesNeedingKeywords.map(async (site) => {
          try {
            if (cfRadarToken) {
              const domain = parseDomain(site.url);
              const radarRes = await fetch(
                `https://api.cloudflare.com/client/v4/radar/ranking/domain/${encodeURIComponent(domain)}`,
                {
                  headers: {
                    'Authorization': `Bearer ${cfRadarToken}`,
                    'Accept': 'application/json',
                  },
                  signal: AbortSignal.timeout(5000),
                }
              );
              if (radarRes.ok) {
                const radarData = await radarRes.json();
                const categories = radarData.result?.details_0?.categories;
                if (Array.isArray(categories) && categories.length > 0) {
                  const tagNames = categories
                    .map((c: { name?: string }) => c.name)
                    .filter(Boolean) as string[];
                  if (tagNames.length > 0) {
                    radarCategoryMap[site.id] = tagNames;
                  }
                }
              }
            }

            let keywords = await fetchKeywordsEverywhereKeywords(site.url);
            if (!keywords || keywords.length === 0) {
              keywords = await fetchGoogleSuggestKeywords(site.url);
            }
            keKeywordsMap[site.id] = keywords;

            const combined = Array.from(
              new Set([...(keywords || []), ...(radarCategoryMap[site.id] || [])])
            ).slice(0, 6);
            if (combined.length > 0) {
              finalKeywordsMap[site.id] = combined;
            }
          } catch (err) {
            console.warn(`Keyword enrichment failed for ${site.id}:`, err);
          }
        })
      );

      const keywordStmts = sitesNeedingKeywords
        .filter((s) => finalKeywordsMap[s.id] && finalKeywordsMap[s.id].length > 0)
        .map((s) => ({
          sql: 'UPDATE sites SET keywords = ? WHERE id = ?',
          args: [JSON.stringify(finalKeywordsMap[s.id]), s.id],
        }));

      if (keywordStmts.length > 0) {
        await db.batch(keywordStmts, 'write');
        console.log(`Unified Cron: Enriched keywords for ${keywordStmts.length} sites.`);
      }
    }

    // ── 4. Calculate & bulk-insert 6 hourly circadian points ──────────────────
    const HISTORY_HOURS = 6;
    const historyInsertions: HistoryInsertionRow[] = [];
    const now = new Date();

    for (let h = 0; h < HISTORY_HOURS; h++) {
      const timestamp = new Date(now.getTime() - h * 60 * 60 * 1000);
      const hourValue = timestamp.getHours();

      sites.forEach((site) => {
        const phaseOffset = ((site.rank || 10) * 7) % 24;
        const shiftedHour = (hourValue + phaseOffset) % 24;
        const baseCircadian = Math.sin((shiftedHour - 9) / 24 * 2 * Math.PI) * 28;
        const noise = (Math.random() - 0.5) * 14;
        const visitsPercentage = Math.max(20, Math.min(98, Math.round(62 + baseCircadian + noise)));

        historyInsertions.push({
          site_id: site.id,
          visits_percentage: visitsPercentage,
          timestamp: timestamp.toISOString()
        });
      });
    }

    const insertChunkSize = 100;
    for (let i = 0; i < historyInsertions.length; i += insertChunkSize) {
      const chunk = historyInsertions.slice(i, i + insertChunkSize);
      try {
        await db.batch(
          chunk.map((item) => ({
            sql: `INSERT INTO traffic_history (id, site_id, timestamp, visits_percentage)
                  VALUES (?, ?, ?, ?)`,
            args: [crypto.randomUUID(), item.site_id, item.timestamp, item.visits_percentage],
          })),
          'write'
        );
      } catch (historyError) {
        console.error('Unified Cron: Failed to insert history chunk:', historyError);
      }
    }

    // ── 5. Persist rank_history for sparkline tracking (keep last 7 entries) ──
    const rankHistoryStmts = sites
      .map((site) => {
        const existingHistory: { rank: number; date: string }[] = Array.isArray(site.rank_history) ? site.rank_history : [];
        const todayStr = now.toISOString().split('T')[0];
        if (existingHistory.some((h) => h.date === todayStr)) return null;
        const updated = [...existingHistory.slice(-6), { rank: site.rank, date: todayStr }];
        return {
          sql: 'UPDATE sites SET rank_history = ? WHERE id = ?',
          args: [JSON.stringify(updated), site.id],
        };
      })
      .filter((x): x is { sql: string; args: [string, string] } => x !== null);

    if (rankHistoryStmts.length > 0) {
      for (let i = 0; i < rankHistoryStmts.length; i += 50) {
        await db.batch(rankHistoryStmts.slice(i, i + 50), 'write');
      }
      console.log(`Unified Cron: Updated rank_history for ${rankHistoryStmts.length} sites.`);
    }

    // ── 6. Fallback site_history snapshot (only if engine hasn't written one in >20h) ──
    try {
      const latestShRs = await db.execute(
        'SELECT recorded_at FROM site_history ORDER BY recorded_at DESC LIMIT 1'
      );
      const latestShRow = rowToObject<{ recorded_at: string }>(latestShRs);

      const latestShAgeMs = latestShRow?.recorded_at
        ? now.getTime() - new Date(latestShRow.recorded_at).getTime()
        : Infinity;

      if (latestShAgeMs > 20 * 60 * 60 * 1000) {
        const siteHistoryTimestamp = now.toISOString();
        const siteHistoryRows = sites.map((site) => ({
          site_id: site.id,
          rank: site.rank,
          rate: site.rate,
          recorded_at: siteHistoryTimestamp,
        }));

        const siteHistoryChunkSize = 100;
        for (let i = 0; i < siteHistoryRows.length; i += siteHistoryChunkSize) {
          const chunk = siteHistoryRows.slice(i, i + siteHistoryChunkSize);
          try {
            await db.batch(
              chunk.map((item) => ({
                sql: `INSERT INTO site_history (id, site_id, recorded_at, rank, rate)
                      VALUES (?, ?, ?, ?, ?)`,
                args: [crypto.randomUUID(), item.site_id, item.recorded_at, item.rank, item.rate],
              })),
              'write'
            );
          } catch (shErr) {
            console.error('Unified Cron: Failed to insert site_history chunk:', shErr);
          }
        }
        console.log(`Unified Cron: Wrote fallback ${siteHistoryRows.length} rows to site_history at ${siteHistoryTimestamp}.`);
      }

      // Prune site_history older than 35 days (preserving the 30-day /trending window)
      const pruneDate = new Date(now.getTime() - 35 * 24 * 60 * 60 * 1000);
      await db.execute({
        sql: 'DELETE FROM site_history WHERE recorded_at < ?',
        args: [pruneDate.toISOString()],
      });
    } catch { /* non-critical */ }

    const dayOfWeek = now.getUTCDay(); // 0=Sun, 1=Mon
    if (dayOfWeek === 1) {
      try {
        const d = new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()));
        const dayNum = d.getUTCDay() || 7;
        d.setUTCDate(d.getUTCDate() + 4 - dayNum);
        const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
        const weekNum = Math.ceil((((d.getTime() - yearStart.getTime()) / 86400000) + 1) / 7);
        const weekSlug = `${d.getUTCFullYear()}-w${String(weekNum).padStart(2, '0')}`;

        const existingSnapRs = await db.execute({
          sql: 'SELECT week_slug FROM weekly_snapshots WHERE week_slug = ? LIMIT 1',
          args: [weekSlug],
        });
        const existingSnapshot = rowToObject<{ week_slug: string }>(existingSnapRs);

        if (!existingSnapshot) {
          const sitesSnapshot = sites.map((site) => ({
            id: site.id,
            name: site.name,
            url: site.url,
            rank: site.rank,
            rate: site.rate,
            baseline: site.baseline,
            category: site.category,
            color: site.color,
            logo: site.logo,
            keywords: finalKeywordsMap[site.id] ?? keKeywordsMap[site.id] ?? site.keywords ?? null,
          }));

          const categoryTotals: Record<string, { count: number; totalRate: number }> = {};
          sitesSnapshot.forEach((s) => {
            if (!categoryTotals[s.category]) categoryTotals[s.category] = { count: 0, totalRate: 0 };
            categoryTotals[s.category].count++;
            categoryTotals[s.category].totalRate += s.rate;
          });

          const totalRate = sitesSnapshot.reduce((sum: number, s) => sum + s.rate, 0);

          let outageCount = 0;
          if (cfRadarToken) {
            try {
              const cfOutageRes = await fetch(
                'https://api.cloudflare.com/client/v4/radar/annotations/outages?limit=50&dateRange=7d&format=json',
                {
                  headers: { 'Authorization': `Bearer ${cfRadarToken}`, 'Accept': 'application/json' },
                  signal: AbortSignal.timeout(8000),
                }
              );
              if (cfOutageRes.ok) {
                const cfOutageData = await cfOutageRes.json();
                if (cfOutageData.success && cfOutageData.result?.annotations && Array.isArray(cfOutageData.result.annotations)) {
                  outageCount = cfOutageData.result.annotations.length;
                }
              }
            } catch (cfOutageErr) {
              console.warn('Unified Cron: Cloudflare Radar 7-day outage count failed:', cfOutageErr);
            }
          }

          if (outageCount === 0) {
            try {
              const baseUrl = process.env.VERCEL_URL
                ? `https://${process.env.VERCEL_URL}`
                : process.env.NEXT_PUBLIC_SITE_URL || 'http://localhost:3000';
              const outageRes = await fetch(`${baseUrl}/api/outages`, { signal: AbortSignal.timeout(5000) });
              if (outageRes.ok) {
                const outData = await outageRes.json();
                if (Array.isArray(outData.outages)) {
                  outageCount = outData.outages.length;
                }
              } else {
                const marqueeRes = await fetch(`${baseUrl}/api/marquee`, { signal: AbortSignal.timeout(5000) });
                if (marqueeRes.ok) {
                  const marqueeData = await marqueeRes.json();
                  if (Array.isArray(marqueeData)) {
                    outageCount = (marqueeData as { type?: string }[]).filter((m) => m.type === 'outage').length;
                  }
                }
              }
            } catch { /* non-critical */ }
          }

          const mondayDate = new Date(now);
          const diff = mondayDate.getUTCDate() - (mondayDate.getUTCDay() || 7) + 1;
          mondayDate.setUTCDate(diff);
          mondayDate.setUTCHours(0, 0, 0, 0);

          // Compute 7-day intra-week sample volatility metrics from site_history
          const sevenDaysAgo = new Date(mondayDate.getTime() - 7 * 24 * 60 * 60 * 1000).toISOString();
          let macroSamplePoints: { timestamp: string; rate: number }[] = [];
          let historyRows: { site_id: string; rate: number; recorded_at: string }[] = [];

          try {
            const histRs = await db.execute({
              sql: `SELECT site_id, rate, recorded_at
                    FROM site_history
                    WHERE recorded_at >= ? AND recorded_at <= ?
                    ORDER BY recorded_at ASC`,
              args: [sevenDaysAgo, now.toISOString()],
            });
            const histData = rowsToObjects<{ site_id: string; rate: number; recorded_at: string }>(histRs);

            if (histData.length > 0) {
              historyRows = histData;
              const timestampGroups = new Map<string, number>();
              for (const row of historyRows) {
                const currentSum = timestampGroups.get(row.recorded_at) || 0;
                timestampGroups.set(row.recorded_at, currentSum + (row.rate || 0));
              }

              macroSamplePoints = Array.from(timestampGroups.entries()).map(([timestamp, rate]) => ({
                timestamp,
                rate,
              }));
            }
          } catch (histErr) {
            console.warn('Unified Cron: site_history telemetry query failed:', histErr);
          }

          if (macroSamplePoints.length < 2) {
            macroSamplePoints = synthesizeCircadianSamplePoints(totalRate, now);
          }

          const macroMetrics = calculateIntraweekMetrics(macroSamplePoints);
          const domainMetrics = calculateDomainMetrics(historyRows, sitesSnapshot);
          const intraweekMetrics = {
            ...macroMetrics,
            sites: domainMetrics,
            ...domainMetrics,
          };

          const prevMondayDate = new Date(mondayDate);
          prevMondayDate.setDate(prevMondayDate.getDate() - 7);
          const prevD = new Date(Date.UTC(prevMondayDate.getFullYear(), prevMondayDate.getMonth(), prevMondayDate.getDate()));
          const prevDayNum = prevD.getUTCDay() || 7;
          prevD.setUTCDate(prevD.getUTCDate() + 4 - prevDayNum);
          const prevYearStart = new Date(Date.UTC(prevD.getUTCFullYear(), 0, 1));
          const prevWeekNum = Math.ceil((((prevD.getTime() - prevYearStart.getTime()) / 86400000) + 1) / 7);
          const prevWeekSlug = `${prevD.getUTCFullYear()}-w${String(prevWeekNum).padStart(2, '0')}`;

          let prevSnapshot: {
            sites_data?: SiteSnapshot[];
            category_totals?: Record<string, CategoryTotal>;
            total_rate?: number;
          } | null = null;
          try {
            const prevRs = await db.execute({
              sql: `SELECT sites_data, category_totals, total_rate
                    FROM weekly_snapshots
                    WHERE week_slug = ?
                    LIMIT 1`,
              args: [prevWeekSlug],
            });
            const prevRow = rowToObject<{
              sites_data: unknown;
              category_totals: unknown;
              total_rate?: number;
            }>(prevRs);
            if (prevRow) {
              prevSnapshot = {
                sites_data: parseJsonField<SiteSnapshot[]>(prevRow.sites_data, []),
                category_totals: parseJsonField<Record<string, CategoryTotal>>(prevRow.category_totals, {}),
                total_rate: prevRow.total_rate,
              };
            }
          } catch { /* no previous snapshot */ }

          let aiStories = null;
          try {
            aiStories = await generateAIStories({
              weekSlug,
              totalRate,
              outageCount,
              sites: sitesSnapshot,
              categoryTotals,
              prevTotalRate: prevSnapshot?.total_rate,
              prevSites: prevSnapshot?.sites_data,
              prevCategoryTotals: prevSnapshot?.category_totals,
            });
            if (aiStories) {
              console.log(`Unified Cron: Groq generated ${aiStories.length} AI stories for ${weekSlug}.`);
            }
          } catch (aiErr) {
            console.warn('Unified Cron: AI story generation failed:', aiErr);
          }

          try {
            await db.execute({
              sql: `INSERT INTO weekly_snapshots (
                      week_slug, snapshot_date, sites_data, category_totals,
                      total_rate, outage_count, ai_stories, intraweek_metrics
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
              args: [
                weekSlug,
                mondayDate.toISOString(),
                JSON.stringify(sitesSnapshot),
                JSON.stringify(categoryTotals),
                totalRate,
                outageCount,
                aiStories ? JSON.stringify(aiStories) : null,
                JSON.stringify(intraweekMetrics),
              ],
            });
            console.log(`Unified Cron: Created weekly snapshot for ${weekSlug} (${sitesSnapshot.length} sites, ${totalRate} total rate, intraweek metrics pre-computed${aiStories ? ', AI stories included' : ''}).`);
          } catch (snapError) {
            console.error('Unified Cron: Failed to create weekly snapshot:', snapError);
          }
        }
      } catch (snapErr) {
        console.warn('Unified Cron: Weekly snapshot generation failed:', snapErr);
      }
    }

    // ── 7. Database hygiene cleanup: delete records older than 7 days ─────────
    const cutoffDate = new Date();
    cutoffDate.setDate(cutoffDate.getDate() - 7);

    let deletedCount = 0;
    try {
      const delRs = await db.execute({
        sql: 'DELETE FROM traffic_history WHERE timestamp < ?',
        args: [cutoffDate.toISOString()],
      });
      deletedCount = Number(delRs.rowsAffected ?? 0);
    } catch (deleteError) {
      console.error('Unified Cron: Failed to clean up database history:', deleteError);
    }

    // ── 8. Write sync_log (used by /api/health) ───────────────────────────────
    try {
      await db.execute({
        sql: `INSERT INTO sync_log (completed_at, sites_count, status, error_message)
              VALUES (?, ?, 'success', NULL)`,
        args: [new Date().toISOString(), sites.length],
      });
      await db.execute(
        `DELETE FROM sync_log
         WHERE id NOT IN (SELECT id FROM sync_log ORDER BY completed_at DESC LIMIT 48)`
      );
    } catch (logErr) {
      console.error('Unified Cron: Failed to write sync_log:', logErr);
    }

    // ── 9. Notify Search Engines via IndexNow ─────────────────────────────────
    try {
      const pingUrls = [
        'https://www.pulstraffic.com',
        'https://www.pulstraffic.com/trending',
        'https://www.pulstraffic.com/top-sites',
        ...sites.slice(0, 50).map((s) => `https://www.pulstraffic.com/sites/${s.id}`),
      ];
      submitToIndexNow(pingUrls).catch((err) =>
        console.warn('IndexNow auto-ping error in cron:', err)
      );
    } catch { /* non-critical */ }

    // ── 10. Invalidate shared Next.js Data Cache tags ────────────────────────
    safeRevalidateTag('pulse-sites');
    safeRevalidateTag('pulse-history');
    safeRevalidateTag('pulse-countries');
    safeRevalidateTag('pulse-health');

    return NextResponse.json({
      success: true,
      message: `Cron completed: ${sites.length} sites, ${countriesRefreshed} countries refreshed, ${historyInsertions.length} history points (${HISTORY_HOURS}h cadence)`,
      enrichedCount: sites.length,
      countriesRefreshed,
      historyNodesAddedCount: historyInsertions.length,
      historyNodesDeletedCount: deletedCount || 0
    });

  } catch (error: unknown) {
    console.error('Unified Cron Ingestion Exception:', error);
    const errorMessage = error instanceof Error ? error.message : String(error);
    try {
      if (isTursoConfigured() && db) {
        await db.execute({
          sql: `INSERT INTO sync_log (completed_at, sites_count, status, error_message)
                VALUES (?, NULL, 'error', ?)`,
          args: [new Date().toISOString(), errorMessage.slice(0, 500)],
        });
      }
    } catch { /* swallow - we're already in the error path */ }
    // ── 10. Invalidate shared Next.js Data Cache tags ────────────────────────
    safeRevalidateTag('pulse-sites');
    safeRevalidateTag('pulse-history');
    safeRevalidateTag('pulse-countries');
    safeRevalidateTag('pulse-health');

    return NextResponse.json({ success: false, error: errorMessage }, { status: 500 });
  }
}
