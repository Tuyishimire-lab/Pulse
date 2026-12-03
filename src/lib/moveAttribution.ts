export type AttributionCategory =
  | 'AI Policy Shift'
  | 'Outage / Incident'
  | 'Mindshare Surge'
  | 'Multi-Signal Shift'
  | 'Rank Momentum';

export type AttributionConfidence = 'high' | 'medium' | 'low';

export interface MoveAttributionEvent {
  id: string;
  siteId: string;
  siteName: string;
  detectedAt: string;
  timeframe: '24h' | '7d' | '30d';
  direction: 'up' | 'down' | 'policy' | 'outage' | 'attention';
  rankDelta: number;
  currentRank: number;
  categoryTag: AttributionCategory;
  headline: string;
  evidenceSummary: string;
  evidenceSignals: string[];
  confidence: AttributionConfidence;
}

export interface MoveAttributionInput {
  siteId: string;
  siteName: string;
  rankDelta: number;
  currentRank: number;
  timeframe?: '24h' | '7d' | '30d';
  detectedAt?: string;
  wikiSpikePct?: number | null;
  recentPolicyChanges?: string[];
  activeOutageTitle?: string | null;
}

/**
 * Computes percentage change between the trailing 7-day Wikipedia pageviews mean
 * and the prior baseline window (up to 21 prior days).
 */
export function computeWikiSpikePct(dailyViews: unknown): number | null {
  if (!Array.isArray(dailyViews) || dailyViews.length < 14) {
    return null;
  }

  const nums: number[] = [];
  for (const item of dailyViews) {
    if (typeof item === 'number' && Number.isFinite(item)) {
      nums.push(item);
    } else if (
      item &&
      typeof item === 'object' &&
      typeof (item as { views?: unknown }).views === 'number'
    ) {
      nums.push((item as { views: number }).views);
    }
  }

  if (nums.length < 14) return null;

  const recent = nums.slice(-7);
  const prior = nums.length >= 21 ? nums.slice(-28, -7) : nums.slice(0, -7);
  if (prior.length === 0) return null;

  const priorMean = prior.reduce((s, n) => s + n, 0) / prior.length;
  if (priorMean <= 0) return null;

  const recentMean = recent.reduce((s, n) => s + n, 0) / recent.length;
  const pct = ((recentMean - priorMean) / priorMean) * 100;
  return Math.round(pct * 10) / 10;
}

/**
 * Deterministically synthesizes an evidence-backed "Why It Moved" attribution record
 * for a site based on rank velocity, Wikipedia attention spikes, AI crawler policy
 * changes, and active Radar outage advisories.
 */
export function synthesizeMoveAttribution(input: MoveAttributionInput): MoveAttributionEvent | null {
  const {
    siteId,
    siteName,
    rankDelta,
    currentRank,
    timeframe = '7d',
    detectedAt = new Date().toISOString(),
    wikiSpikePct = null,
    recentPolicyChanges = [],
    activeOutageTitle = null,
  } = input;

  const hasRankMove = Math.abs(rankDelta) >= 2;
  const hasWikiSpike = wikiSpikePct !== null && Math.abs(wikiSpikePct) >= 20;
  const hasPolicyShift = recentPolicyChanges.length > 0;
  const hasOutage = Boolean(activeOutageTitle && activeOutageTitle.trim());

  if (!hasRankMove && !hasWikiSpike && !hasPolicyShift && !hasOutage) {
    return null;
  }

  const signals: string[] = [];
  if (hasOutage && activeOutageTitle) {
    signals.push(`Active disruption telemetry: ${activeOutageTitle.trim()}`);
  }
  if (hasRankMove) {
    const verb = rankDelta > 0 ? 'climbed' : 'dropped';
    signals.push(`Rank ${verb} ${Math.abs(rankDelta)} places to #${currentRank} (${timeframe})`);
  }
  if (hasWikiSpike && wikiSpikePct !== null) {
    const sign = wikiSpikePct >= 0 ? '+' : '';
    signals.push(`Wikipedia attention ${sign}${wikiSpikePct.toFixed(1)}% vs prior baseline`);
  }
  if (hasPolicyShift) {
    signals.push(recentPolicyChanges[0]);
  }

  const signalCount =
    (hasOutage ? 1 : 0) +
    (hasRankMove ? 1 : 0) +
    (hasWikiSpike ? 1 : 0) +
    (hasPolicyShift ? 1 : 0);

  const confidence: AttributionConfidence =
    signalCount >= 2 ? 'high' : hasOutage || hasRankMove || hasPolicyShift ? 'medium' : 'low';

  const direction: MoveAttributionEvent['direction'] =
    rankDelta > 0
      ? 'up'
      : rankDelta < 0
      ? 'down'
      : hasOutage
      ? 'outage'
      : hasPolicyShift
      ? 'policy'
      : 'attention';

  let categoryTag: AttributionCategory = 'Rank Momentum';
  let headline = '';

  if (hasOutage) {
    categoryTag = 'Outage / Incident';
    headline = `${siteName} experienced telemetry disruption`;
  } else if (hasPolicyShift && (hasRankMove || hasWikiSpike)) {
    categoryTag = 'Multi-Signal Shift';
    headline = `${siteName} moved alongside AI crawler policy changes`;
  } else if (hasPolicyShift) {
    categoryTag = 'AI Policy Shift';
    headline = `${siteName} updated AI crawler access rules`;
  } else if (hasWikiSpike && wikiSpikePct !== null) {
    categoryTag = 'Mindshare Surge';
    headline =
      wikiSpikePct >= 0
        ? `${siteName} public attention surged +${wikiSpikePct.toFixed(1)}%`
        : `${siteName} public interest cooled (${wikiSpikePct.toFixed(1)}%)`;
  } else {
    categoryTag = 'Rank Momentum';
    const verb = rankDelta > 0 ? 'gained' : 'slipped';
    headline = `${siteName} ${verb} ${Math.abs(rankDelta)} places over ${timeframe}`;
  }

  return {
    id: `${detectedAt.slice(0, 10)}:${siteId}:${timeframe}`,
    siteId,
    siteName,
    detectedAt,
    timeframe,
    direction,
    rankDelta,
    currentRank,
    categoryTag,
    headline,
    evidenceSummary: signals.join(' · '),
    evidenceSignals: signals,
    confidence,
  };
}

