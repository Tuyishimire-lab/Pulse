export type PipelineHealthState = 'healthy' | 'stale' | 'pending' | 'degraded';

export interface PipelineFreshnessInput {
  id: string;
  name: string;
  cadence: string;
  lastRunAt: string | null;
  rowCount?: number;
  scaleLabel?: string;
  maxAgeHours: number;
  allowPending?: boolean;
  detail?: string;
}

export interface PipelineStatusItem {
  id: string;
  name: string;
  cadence: string;
  state: PipelineHealthState;
  lastRunAt: string | null;
  ageHours: number | null;
  ageLabel: string;
  rowCount: number;
  scaleLabel?: string;
  maxAgeHours: number;
  detail?: string;
}

export interface PipelineHealthSummary {
  overall: 'healthy' | 'degraded';
  healthyCount: number;
  staleCount: number;
  pendingCount: number;
  totalCount: number;
  checkedAt: string;
  pipelines: PipelineStatusItem[];
}

export function formatRelativeAge(ageHours: number | null, state: PipelineHealthState): string {
  if (state === 'pending' && ageHours === null) {
    return 'Awaiting first run';
  }
  if (ageHours === null || !Number.isFinite(ageHours)) {
    return 'No timestamp';
  }
  if (ageHours < 1) {
    const mins = Math.max(1, Math.round(ageHours * 60));
    return `${mins}m ago`;
  }
  if (ageHours < 48) {
    return `${Math.round(ageHours)}h ago`;
  }
  return `${Math.round(ageHours / 24)}d ago`;
}

/**
 * Evaluates freshness state for a single scheduled observatory pipeline.
 */
export function evaluatePipelineFreshness(
  input: PipelineFreshnessInput,
  nowMs: number = Date.now()
): PipelineStatusItem {
  const rowCount = Number.isFinite(input.rowCount) ? Math.max(0, Math.round(input.rowCount ?? 0)) : 0;

  if (!input.lastRunAt) {
    const state: PipelineHealthState = input.allowPending ? 'pending' : 'stale';
    return {
      id: input.id,
      name: input.name,
      cadence: input.cadence,
      state,
      lastRunAt: null,
      ageHours: null,
      ageLabel: formatRelativeAge(null, state),
      rowCount,
      scaleLabel: input.scaleLabel,
      maxAgeHours: input.maxAgeHours,
      detail: input.detail,
    };
  }

  const parsedMs = Date.parse(input.lastRunAt);
  if (Number.isNaN(parsedMs)) {
    return {
      id: input.id,
      name: input.name,
      cadence: input.cadence,
      state: 'degraded',
      lastRunAt: input.lastRunAt,
      ageHours: null,
      ageLabel: 'Invalid timestamp',
      rowCount,
      scaleLabel: input.scaleLabel,
      maxAgeHours: input.maxAgeHours,
      detail: input.detail,
    };
  }

  const ageHours = Math.max(0, Math.round(((nowMs - parsedMs) / 3_600_000) * 10) / 10);
  const state: PipelineHealthState = ageHours <= input.maxAgeHours ? 'healthy' : 'stale';

  return {
    id: input.id,
    name: input.name,
    cadence: input.cadence,
    state,
    lastRunAt: new Date(parsedMs).toISOString(),
    ageHours,
    ageLabel: formatRelativeAge(ageHours, state),
    rowCount,
    scaleLabel: input.scaleLabel,
    maxAgeHours: input.maxAgeHours,
    detail: input.detail,
  };
}

/**
 * Aggregates all monitored pipelines into a compact summary for /api/health and /status.
 */
export function summarizePipelineHealth(
  pipelines: PipelineStatusItem[],
  checkedAt: string = new Date().toISOString()
): PipelineHealthSummary {
  let healthyCount = 0;
  let staleCount = 0;
  let pendingCount = 0;

  for (const p of pipelines) {
    if (p.state === 'healthy') healthyCount++;
    else if (p.state === 'pending') pendingCount++;
    else staleCount++;
  }

  return {
    overall: staleCount > 0 ? 'degraded' : 'healthy',
    healthyCount,
    staleCount,
    pendingCount,
    totalCount: pipelines.length,
    checkedAt,
    pipelines,
  };
}

