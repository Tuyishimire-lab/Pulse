import { unstable_cache } from 'next/cache';

export interface CachedQueryOptions {
  revalidate: number;
  tags?: string[];
}

/**
 * Wraps a deterministic async data loader in Next.js Data Cache (`unstable_cache`).
 * Falls back directly to invoking `fn` when running outside a Next.js runtime
 * (such as unit tests or standalone Node CLI scripts).
 */
export function cachedQuery<Args extends unknown[], Result>(
  fn: (...args: Args) => Promise<Result>,
  keyParts: string[],
  options: CachedQueryOptions
): (...args: Args) => Promise<Result> {
  const cachedFn = unstable_cache(fn, keyParts, {
    revalidate: options.revalidate,
    tags: options.tags,
  });

  return async (...args: Args): Promise<Result> => {
    try {
      return await cachedFn(...args);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (
        msg.includes('incrementalCache') ||
        msg.includes('static generation store') ||
        msg.includes('Invariant')
      ) {
        return fn(...args);
      }
      throw err;
    }
  };
}
