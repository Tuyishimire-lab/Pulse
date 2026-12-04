import { SITE_COUNT } from '../../data/siteCount';
import { assignConfidenceBand, computeRunRateImpact } from './telemetryCalculators';
import {
  CATEGORY_META,
  type BreakoutPlatform,
  type SiteSummary,
  type TopMover,
  type WeeklySnapshot,
} from './types';

function stripMonthlySuffix(baseline: string): string {
  return (baseline || '').replace(/\s*\/\s*mo(?:\s*\/\s*mo)*/gi, '').trim();
}

/**
 * Breakout Tech Radar: identifies platforms ranked #31–#200 experiencing velocity growth >= +15.0%.
 */
export function computeBreakoutRadar(
  current: SiteSummary[],
  previous: SiteSummary[] | null
): BreakoutPlatform[] {
  if (!previous) return [];
  const prevMap = new Map(previous.map((s) => [s.id, s]));

  const breakouts: BreakoutPlatform[] = [];
  for (const site of current) {
    if (site.rank >= 31 && site.rank <= SITE_COUNT) {
      const prev = prevMap.get(site.id);
      if (prev && prev.rate > 0) {
        const velocityGrowthPct = ((site.rate - prev.rate) / prev.rate) * 100;
        if (velocityGrowthPct >= 15.0) {
          breakouts.push({
            site,
            rank: site.rank,
            prevRank: prev.rank,
            rate: site.rate,
            prevRate: prev.rate,
            velocityGrowthPct: Math.round(velocityGrowthPct * 10) / 10,
            runRateImpact: computeRunRateImpact(site.rate, prev.rate),
          });
        }
      }
    }
  }

  return breakouts.sort((a, b) => b.velocityGrowthPct - a.velocityGrowthPct);
}

/**
 * Evaluates mover qualification across all monitored platforms instead of truncating at rank 30.
 */
export function computeTopMovers(
  current: SiteSummary[],
  previous: SiteSummary[] | null,
): { movers: TopMover[]; hasRealMovers: boolean } {
  const allSites = current;

  if (!previous) {
    // No previous week - show top 5 by rank
    return {
      movers: allSites.slice(0, 5).map((site) => ({
        site,
        highlight: `Ranked #${site.rank} with ${stripMonthlySuffix(site.baseline)} monthly visits.`,
        rankChange: 0,
        trafficDelta: 0,
        confidence: assignConfidenceBand(site.rank),
        runRateImpact: 0,
      })),
      hasRealMovers: false,
    };
  }

  const prevMap = new Map(previous.map((s) => [s.id, s]));

  // Score each site across the entire catalog, require |rankChange| >= 2 to be a meaningful mover
  const qualifiedMovers = allSites
    .map((site) => {
      const prev = prevMap.get(site.id);
      const rankChange = prev ? prev.rank - site.rank : 0;
      const trafficDelta = prev && prev.rate > 0
        ? ((site.rate - prev.rate) / prev.rate) * 100
        : 0;
      const runRateImpact = prev ? computeRunRateImpact(site.rate, prev.rate) : 0;
      return { site, rankChange, trafficDelta, runRateImpact };
    })
    .filter((s) => Math.abs(s.rankChange) >= 2)
    .sort((a, b) => {
      if (Math.abs(b.rankChange) !== Math.abs(a.rankChange))
        return Math.abs(b.rankChange) - Math.abs(a.rankChange);
      return b.trafficDelta - a.trafficDelta;
    });

  const hasRealMovers = qualifiedMovers.length > 0;

  // If fewer than 3 qualify, fill with top sites by traffic rate (no 'held steady' filler)
  const result = qualifiedMovers.slice(0, 5);
  if (result.length < 3) {
    const used = new Set(result.map((r) => r.site.id));
    const filler = allSites
      .filter((s) => !used.has(s.id))
      .sort((a, b) => b.rate - a.rate)
      .slice(0, 5 - result.length)
      .map((site) => {
        const prev = prevMap.get(site.id);
        const rankChange = prev ? prev.rank - site.rank : 0;
        const trafficDelta = prev && prev.rate > 0
          ? ((site.rate - prev.rate) / prev.rate) * 100
          : 0;
        const runRateImpact = prev ? computeRunRateImpact(site.rate, prev.rate) : 0;
        return { site, rankChange, trafficDelta, runRateImpact };
      });
    result.push(...filler);
  }

  const mappedMovers = result.map(({ site, rankChange, trafficDelta, runRateImpact }) => {
    let highlight: string;
    const impactFormatted = runRateImpact !== 0
      ? ` Net monthly run-rate impact: ${runRateImpact > 0 ? '+' : ''}${(runRateImpact / 1e6).toFixed(1)}M requests.`
      : '';
    if (rankChange > 0) {
      highlight = `Climbed ${rankChange} position${rankChange > 1 ? 's' : ''} to #${site.rank}. Traffic ${trafficDelta >= 0 ? 'up' : 'down'} ${Math.abs(trafficDelta).toFixed(1)}% at ${stripMonthlySuffix(site.baseline)}/mo.${impactFormatted}`;
    } else if (rankChange < 0) {
      highlight = `Dropped ${Math.abs(rankChange)} position${Math.abs(rankChange) > 1 ? 's' : ''} to #${site.rank}. Traffic shifted ${trafficDelta >= 0 ? '+' : ''}${trafficDelta.toFixed(1)}%.${impactFormatted}`;
    } else {
      highlight = `Currently #${site.rank} - ${stripMonthlySuffix(site.baseline)} monthly visits.${impactFormatted}`;
    }
    return {
      site,
      highlight,
      rankChange,
      trafficDelta: Math.round(trafficDelta * 10) / 10,
      confidence: assignConfidenceBand(site.rank),
      runRateImpact: Math.round(runRateImpact),
    };
  });

  return { movers: mappedMovers, hasRealMovers };
}

export function generateDynamicStories(
  current: SiteSummary[],
  previous: SiteSummary[] | null,
  currentSnapshot: WeeklySnapshot,
  prevSnapshot: WeeklySnapshot | null,
): { title: string; summary: string; tag: string; tagColor: string }[] {
  const stories: { title: string; summary: string; tag: string; tagColor: string }[] = [];

  // Story 1: Biggest single-site mover
  if (previous) {
    const prevMap = new Map(previous.map((s) => [s.id, s]));
    let biggestMover = { site: current[0], change: 0 };

    for (const site of current) {
      const prev = prevMap.get(site.id);
      if (prev) {
        const change = prev.rank - site.rank;
        if (change > biggestMover.change) {
          biggestMover = { site, change };
        }
      }
    }

    if (biggestMover.change > 0) {
      const categoryLabel = CATEGORY_META[biggestMover.site.category]?.label || biggestMover.site.category;
      stories.push({
        title: `${biggestMover.site.name} surges ${biggestMover.change} positions`,
        summary: `The ${categoryLabel.toLowerCase()} platform jumped from #${biggestMover.site.rank + biggestMover.change} to #${biggestMover.site.rank} this week, the largest rank improvement across all ${SITE_COUNT} tracked sites. Current traffic sits at ${stripMonthlySuffix(biggestMover.site.baseline)} monthly visits.`,
        tag: categoryLabel,
        tagColor: CATEGORY_META[biggestMover.site.category]?.color || '#888',
      });
    }
  }

  // Story 2: Fastest growing category
  if (prevSnapshot) {
    const prevCats = prevSnapshot.category_totals;
    const curCats = currentSnapshot.category_totals;
    let fastestCat = { cat: '', growth: 0 };

    for (const [cat, cur] of Object.entries(curCats)) {
      const prev = prevCats[cat];
      if (prev && prev.totalRate > 0) {
        const growth = ((cur.totalRate - prev.totalRate) / prev.totalRate) * 100;
        if (growth > fastestCat.growth) {
          fastestCat = { cat, growth };
        }
      }
    }

    if (fastestCat.growth > 0) {
      const label = CATEGORY_META[fastestCat.cat]?.label || fastestCat.cat;
      const currentCatTotal = curCats[fastestCat.cat];
      const estMonthly = ((currentCatTotal.totalRate * 2592000) / 1e9).toFixed(1);

      stories.push({
        title: `${label} leads growth at +${fastestCat.growth.toFixed(1)}%`,
        summary: `The ${label.toLowerCase()} category saw the largest week-over-week traffic increase across all sectors, with ${currentCatTotal.count} tracked sites generating an estimated ${estMonthly}B monthly visits combined.`,
        tag: label,
        tagColor: CATEGORY_META[fastestCat.cat]?.color || '#888',
      });
    }
  }

  // Story 3: AI category spotlight (always interesting)
  const aiSites = current.filter((s) => s.category === 'ai');
  if (aiSites.length > 0) {
    const totalAiRate = aiSites.reduce((s, site) => s + site.rate, 0);
    const totalRate = current.reduce((s, site) => s + site.rate, 0);
    const aiSharePercent = totalRate > 0 ? ((totalAiRate / totalRate) * 100).toFixed(1) : '0';
    const topAi = aiSites.sort((a, b) => a.rank - b.rank)[0];

    stories.push({
      title: 'AI platforms command growing internet share',
      summary: `${aiSites.length} AI platforms now account for ${aiSharePercent}% of all tracked web traffic. ${topAi.name} leads the category at #${topAi.rank} with ${stripMonthlySuffix(topAi.baseline)} monthly visits.`,
      tag: 'AI',
      tagColor: '#10a37f',
    });
  }

  // Story 4: Overall traffic trend (fallback if we need more stories)
  if (stories.length < 3 && prevSnapshot) {
    const change = currentSnapshot.total_rate - prevSnapshot.total_rate;
    const changePercent = prevSnapshot.total_rate > 0
      ? ((change / prevSnapshot.total_rate) * 100).toFixed(2)
      : '0';
    const direction = change >= 0 ? 'up' : 'down';

    stories.push({
      title: `Global internet traffic ${direction} ${Math.abs(parseFloat(changePercent))}% this week`,
      summary: `Combined traffic across all ${SITE_COUNT} monitored sites is ${direction} from last week, with a current aggregate rate of ${currentSnapshot.total_rate.toLocaleString()} requests per second.`,
      tag: 'Traffic',
      tagColor: '#82c8e5',
    });
  }

  return stories.slice(0, 3);
}

