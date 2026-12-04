import { NextResponse } from 'next/server';
import { getTurso, isTursoConfigured, rowToObject, rowsToObjects } from '../../../../lib/turso';
import { generateWeeklyReport } from '../../../report/data/reportGenerator';
import { getCurrentWeekSlug } from '../../../../lib/weekSlug';
import {
  sendWeeklyDigestBatch,
  renderWeeklyDigestHtml,
} from '../../../../lib/emailDigest';
import { cronAuthError } from '../../../../lib/auth';

export const maxDuration = 120;
export const dynamic = 'force-dynamic';

async function handleWeeklyDigest(request: Request) {
  const url = new URL(request.url);

  const authError = cronAuthError(request);
  if (authError) return authError;

  const db = getTurso();
  if (!isTursoConfigured() || !db) {
    return NextResponse.json(
      { success: false, error: 'Database client is not configured' },
      { status: 500 }
    );
  }

  try {
    // 1. Resolve target week and generate report
    const requestedWeek = url.searchParams.get('week') || getCurrentWeekSlug();
    const report = await generateWeeklyReport(requestedWeek);

    if (!report) {
      return NextResponse.json(
        { success: false, error: `Could not generate report for week ${requestedWeek}` },
        { status: 500 }
      );
    }

    // 2. Check for single recipient test mode or preview mode
    const previewOnly = url.searchParams.get('preview') === 'true';
    const testRecipient = url.searchParams.get('testEmail');

    if (previewOnly) {
      const sampleEmail = testRecipient || 'subscriber@example.com';
      const html = renderWeeklyDigestHtml(report, sampleEmail);
      return new Response(html, {
        headers: { 'Content-Type': 'text/html; charset=utf-8' },
      });
    }

    if (process.env.NODE_ENV === 'production' && !process.env.RESEND_API_KEY) {
      return NextResponse.json(
        { success: false, error: 'Server misconfigured: RESEND_API_KEY is not set' },
        { status: 503 }
      );
    }

    // 3. Dispatch Idempotency Lock Check
    const force = url.searchParams.get('force') === 'true';
    if (!testRecipient) {
      try {
        const lockRs = await db.execute({
          sql: `SELECT digest_dispatched_at, digest_recipient_count
                FROM weekly_snapshots
                WHERE week_slug = ?
                LIMIT 1`,
          args: [report.slug],
        });
        const snapshotData = rowToObject<{
          digest_dispatched_at: string | null;
          digest_recipient_count: number | null;
        }>(lockRs);

        if (snapshotData?.digest_dispatched_at && !force) {
          return NextResponse.json({
            success: true,
            message: 'Weekly digest already dispatched for this report snapshot',
            week: report.slug,
            dispatchedAt: snapshotData.digest_dispatched_at,
            recipientCount: snapshotData.digest_recipient_count,
            skipped: true,
          });
        }
      } catch (lockCheckErr) {
        console.warn('[WeeklyDigest Cron] Snapshot lock check exception:', lockCheckErr);
      }
    }

    // 4. Retrieve subscribers via deterministic cursor pagination
    let recipientEmails: string[] = [];

    if (testRecipient) {
      recipientEmails = [testRecipient.trim()];
    } else {
      const PAGE_SIZE = 1000;
      let offset = 0;
      let hasMore = true;

      while (hasMore) {
        try {
          const subRs = await db.execute({
            sql: `SELECT email
                  FROM newsletter_subscribers
                  WHERE status = 'active'
                  ORDER BY created_at ASC
                  LIMIT ? OFFSET ?`,
            args: [PAGE_SIZE, offset],
          });
          const subs = rowsToObjects<{ email: string }>(subRs);

          if (subs.length === 0) {
            hasMore = false;
          } else {
            for (const s of subs) {
              if (s.email) recipientEmails.push(s.email.trim());
            }
            if (subs.length < PAGE_SIZE) {
              hasMore = false;
            } else {
              offset += PAGE_SIZE;
            }
          }
        } catch (subError) {
          console.error('[WeeklyDigest Cron] Failed to fetch subscribers:', subError);
          return NextResponse.json(
            { success: false, error: 'Failed to query newsletter subscribers' },
            { status: 500 }
          );
        }
      }
    }

    // Deduplicate recipient emails
    recipientEmails = Array.from(new Set(recipientEmails));

    if (recipientEmails.length === 0) {
      return NextResponse.json({
        success: true,
        message: 'No active subscribers to dispatch to.',
        week: report.slug,
        subscribersCount: 0,
        dispatched: 0,
      });
    }

    // 5. Batch dispatch emails via Resend Batch API (100-recipient chunks with 550ms pacing)
    const fromOverride = url.searchParams.get('from') || undefined;
    const batchResult = await sendWeeklyDigestBatch(
      recipientEmails,
      report,
      undefined,
      fromOverride
    );

    // 6. Record Dispatch Idempotency Lock (only on real non-test sends)
    if (!testRecipient && !batchResult.isDryRun && batchResult.dispatched > 0) {
      try {
        await db.execute({
          sql: `UPDATE weekly_snapshots
                SET digest_dispatched_at = ?, digest_recipient_count = ?
                WHERE week_slug = ?`,
          args: [new Date().toISOString(), batchResult.dispatched, report.slug],
        });
      } catch (lockUpdateErr) {
        console.warn('[WeeklyDigest Cron] Failed to update digest lock:', lockUpdateErr);
      }
    }

    if (batchResult.dispatched === 0 && batchResult.failed > 0) {
      return NextResponse.json(
        {
          success: false,
          week: report.slug,
          subscribersCount: recipientEmails.length,
          dispatched: batchResult.dispatched,
          failed: batchResult.failed,
          isDryRun: batchResult.isDryRun,
          errors: batchResult.errors?.slice(0, 50),
        },
        { status: 502 }
      );
    }

    return NextResponse.json({
      success: true,
      week: report.slug,
      headline: report.headline,
      subscribersCount: recipientEmails.length,
      dispatched: batchResult.dispatched,
      failed: batchResult.failed,
      isDryRun: batchResult.isDryRun,
      errors: batchResult.errors?.slice(0, 50),
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Unknown exception';
    console.error('[WeeklyDigest Cron Exception]:', err);
    return NextResponse.json(
      { success: false, error: message },
      { status: 500 }
    );
  }
}

export async function GET(request: Request) {
  return handleWeeklyDigest(request);
}

export async function POST(request: Request) {
  return handleWeeklyDigest(request);
}
