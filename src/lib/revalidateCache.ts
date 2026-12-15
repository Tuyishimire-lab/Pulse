import { revalidateTag } from 'next/cache';

/**
 * Safely invalidates a Next.js cache tag using Next.js 16 two-argument semantics.
 * Server-route only (never import from modules reachable by Client Components).
 */
export function safeRevalidateTag(tag: string): void {
  try {
    revalidateTag(tag, 'max');
  } catch {
    // Non-fatal outside Next.js server runtime
  }
}
