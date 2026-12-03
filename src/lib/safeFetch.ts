import { isValidPublicHostname } from './domainAudit';

export interface SafeRedirectOptions {
  httpsOnly?: boolean;
}

export interface SafeFetchOptions {
  maxRedirects?: number;
  httpsOnly?: boolean;
  timeoutMs?: number;
}

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  retryAfterSec: number;
}

interface RateBucket {
  timestamps: number[];
}

const rateBuckets = new Map<string, RateBucket>();
const MAX_BUCKETS = 2000;

/**
 * Extracts best-effort client IP from forwarding headers for API rate limiting.
 */
export function getClientIp(request: Request): string {
  const xff = request.headers.get('x-forwarded-for');
  if (xff) {
    const first = xff.split(',')[0]?.trim();
    if (first) return first;
  }
  const realIp = request.headers.get('x-real-ip')?.trim();
  return realIp || 'unknown';
}

/**
 * In-memory bounded sliding-window rate limiter.
 */
export function checkRateLimit(
  key: string,
  maxRequests: number,
  windowMs: number,
  nowMs = Date.now()
): RateLimitResult {
  const cutoff = nowMs - windowMs;
  const existing = rateBuckets.get(key);
  const timestamps = existing ? existing.timestamps.filter((t) => t > cutoff) : [];

  if (timestamps.length >= maxRequests) {
    const oldest = timestamps[0] ?? nowMs;
    const retryAfterSec = Math.max(1, Math.ceil((oldest + windowMs - nowMs) / 1000));
    rateBuckets.set(key, { timestamps });
    return { allowed: false, remaining: 0, retryAfterSec };
  }

  timestamps.push(nowMs);
  if (!existing && rateBuckets.size >= MAX_BUCKETS) {
    const oldestKey = rateBuckets.keys().next().value;
    if (oldestKey) rateBuckets.delete(oldestKey);
  }
  rateBuckets.set(key, { timestamps });

  return {
    allowed: true,
    remaining: Math.max(0, maxRequests - timestamps.length),
    retryAfterSec: 0,
  };
}

/**
 * Validates HTTP redirect `Location` headers against SSRF targets:
 *   - Resolves relative paths against `currentUrl`
 *   - Enforces http/https (or https-only when `httpsOnly: true`)
 *   - Blocks credentials, non-standard ports, localhost, private IPs, and internal TLDs
 */
export function isSafeRedirectTarget(
  rawLocation: string,
  currentUrl: string,
  opts?: SafeRedirectOptions
): string | null {
  const trimmed = (rawLocation || '').trim();
  if (!trimmed) return null;

  let target: URL;
  try {
    target = new URL(trimmed, currentUrl);
  } catch {
    return null;
  }

  const httpsOnly = opts?.httpsOnly === true;
  if (httpsOnly) {
    if (target.protocol !== 'https:') return null;
  } else if (target.protocol !== 'https:' && target.protocol !== 'http:') {
    return null;
  }

  if (target.username || target.password) {
    return null;
  }

  if (target.port && target.port !== '443' && (httpsOnly || target.port !== '80')) {
    return null;
  }

  if (!isValidPublicHostname(target.hostname)) {
    return null;
  }

  return target.toString();
}

const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);

/**
 * Performs an SSRF-hardened outbound HTTP request using manual redirect handling
 * so every redirect hop is re-validated before being followed.
 */
export async function safePublicFetch(
  initialUrl: string,
  init: RequestInit = {},
  opts?: SafeFetchOptions
): Promise<Response> {
  const maxRedirects = opts?.maxRedirects ?? 3;
  const httpsOnly = opts?.httpsOnly === true;
  const timeoutMs = opts?.timeoutMs ?? 4000;

  let currentUrl = isSafeRedirectTarget(initialUrl, initialUrl, { httpsOnly });
  if (!currentUrl) {
    throw new Error('Blocked unsafe outbound target URL');
  }

  for (let hop = 0; hop <= maxRedirects; hop++) {
    const res = await fetch(currentUrl, {
      ...init,
      redirect: 'manual',
      signal: init.signal ?? AbortSignal.timeout(timeoutMs),
    });

    if (!REDIRECT_STATUSES.has(res.status)) {
      return res;
    }

    if (hop === maxRedirects) {
      return res;
    }

    const location = res.headers.get('location');
    if (!location) {
      return res;
    }

    const nextUrl = isSafeRedirectTarget(location, currentUrl, { httpsOnly });
    if (!nextUrl) {
      throw new Error(`Blocked unsafe redirect target: ${location}`);
    }
    currentUrl = nextUrl;
  }

  throw new Error('Exceeded maximum safe redirects');
}

