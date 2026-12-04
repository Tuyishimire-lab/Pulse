import crypto from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { getTurso, rowToObject } from '../../../../lib/turso';
import { sendWelcomeEmail, verifyUnsubscribeToken } from '../../../../lib/emailDigest';

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function escapeHtmlText(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function renderUnsubscribeHtml(title: string, message: string, ok: boolean): Response {
  const accent = ok ? '#10b981' : '#f43f5e';
  const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtmlText(title)} | Pulse</title>
</head>
<body style="margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#02020a;color:#e2e8f0;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;padding:24px;">
  <div style="max-width:460px;width:100%;background:rgba(255,255,255,0.03);border:1px solid rgba(255,255,255,0.1);border-radius:16px;padding:28px;text-align:center;">
    <div style="font-size:11px;font-weight:700;letter-spacing:0.08em;text-transform:uppercase;color:${accent};margin-bottom:8px;">
      Pulse Weekly Traffic Digest
    </div>
    <h1 style="margin:0 0 10px 0;font-size:20px;font-weight:800;color:#ffffff;">
      ${escapeHtmlText(title)}
    </h1>
    <p style="margin:0 0 22px 0;font-size:14px;line-height:1.6;color:#94a3b8;">
      ${escapeHtmlText(message)}
    </p>
    <a href="/" style="display:inline-block;padding:10px 18px;border-radius:10px;background:#ffffff;color:#02020a;font-size:13px;font-weight:700;text-decoration:none;">
      Return to Pulse Observatory
    </a>
  </div>
</body>
</html>`;

  return new Response(html, {
    status: ok ? 200 : 400,
    headers: { 'Content-Type': 'text/html; charset=utf-8' },
  });
}

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const email = searchParams.get('email')?.trim().toLowerCase() ?? '';
    const token = searchParams.get('token')?.trim() ?? '';

    if (!email || !token || !verifyUnsubscribeToken(email, token)) {
      return renderUnsubscribeHtml(
        'Invalid Unsubscribe Link',
        'This unsubscribe link is missing required parameters or has an invalid verification token.',
        false
      );
    }

    const db = getTurso();
    if (!db) {
      return renderUnsubscribeHtml(
        'Service Unavailable',
        'Database configuration is currently unavailable. Please try again shortly.',
        false
      );
    }

    await db.execute({
      sql: `UPDATE newsletter_subscribers SET status = 'unsubscribed' WHERE email = ?`,
      args: [email],
    });

    return renderUnsubscribeHtml(
      'You Have Been Unsubscribed',
      `${email} has been removed from future Monday Pulse Weekly Traffic Digest emails.`,
      true
    );
  } catch (err) {
    console.error('Unsubscribe GET error:', err);
    return renderUnsubscribeHtml(
      'Unsubscribe Failed',
      'An unexpected error occurred while processing your unsubscribe request.',
      false
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const oneClickEmail = searchParams.get('email')?.trim().toLowerCase();
    const oneClickToken = searchParams.get('token')?.trim();

    // RFC 8058 One-Click Unsubscribe POST: /api/newsletter/subscribe?email=...&token=...
    if (oneClickEmail && oneClickToken) {
      if (!verifyUnsubscribeToken(oneClickEmail, oneClickToken)) {
        return NextResponse.json(
          { success: false, message: 'Invalid unsubscribe verification token.' },
          { status: 400 }
        );
      }

      const db = getTurso();
      if (!db) {
        return NextResponse.json(
          { success: false, message: 'Database configuration missing.' },
          { status: 500 }
        );
      }

      await db.execute({
        sql: `UPDATE newsletter_subscribers SET status = 'unsubscribed' WHERE email = ?`,
        args: [oneClickEmail],
      });

      return NextResponse.json({
        success: true,
        unsubscribed: true,
        message: 'Unsubscribed successfully from Pulse Weekly Traffic Digest.',
      });
    }

    const body = await req.json();
    const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
    const source = typeof body.source === 'string' ? body.source.trim() : 'landing_page';

    if (!email || !EMAIL_REGEX.test(email)) {
      return NextResponse.json(
        { success: false, message: 'Please provide a valid email address.' },
        { status: 400 }
      );
    }

    const db = getTurso();
    if (!db) {
      return NextResponse.json(
        { success: false, message: 'Database configuration missing.' },
        { status: 500 }
      );
    }

    const findRs = await db.execute({
      sql: 'SELECT id, email, status FROM newsletter_subscribers WHERE email = ? LIMIT 1',
      args: [email],
    });
    const existing = rowToObject<{ id: string; email: string; status: string }>(findRs);

    const nowIso = new Date().toISOString();

    if (existing) {
      if (existing.status === 'active') {
        return NextResponse.json({
          success: true,
          message: 'You are already subscribed to the Pulse Weekly Traffic Digest.',
          alreadySubscribed: true,
        });
      }

      await db.execute({
        sql: `UPDATE newsletter_subscribers
              SET status = 'active', subscribed_at = ?, source = ?
              WHERE id = ?`,
        args: [nowIso, source, existing.id],
      });

      let welcomeEmailSent = false;
      try {
        const welcomeRes = await sendWelcomeEmail(email);
        welcomeEmailSent = welcomeRes.success && !welcomeRes.dryRun;
      } catch (welcomeErr) {
        console.warn('Welcome email send failed after reactivation:', welcomeErr);
      }

      return NextResponse.json({
        success: true,
        message: 'Welcome back! Your subscription has been reactivated.',
        welcomeEmailSent,
      });
    }

    await db.execute({
      sql: `INSERT INTO newsletter_subscribers (id, email, status, source, subscribed_at, created_at)
            VALUES (?, ?, 'active', ?, ?, ?)`,
      args: [crypto.randomUUID(), email, source, nowIso, nowIso],
    });

    let welcomeEmailSent = false;
    try {
      const welcomeRes = await sendWelcomeEmail(email);
      welcomeEmailSent = welcomeRes.success && !welcomeRes.dryRun;
    } catch (welcomeErr) {
      console.warn('Welcome email send failed after signup:', welcomeErr);
    }

    return NextResponse.json({
      success: true,
      message: 'Subscribed to Pulse Weekly Traffic Digest.',
      welcomeEmailSent,
    });
  } catch (err) {
    console.error('Unexpected subscription error:', err);
    return NextResponse.json(
      { success: false, message: 'Internal server error.' },
      { status: 500 }
    );
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const email = searchParams.get('email')?.trim().toLowerCase();
    const token = searchParams.get('token')?.trim() ?? '';

    if (!email) {
      return NextResponse.json(
        { success: false, message: 'Email query parameter required.' },
        { status: 400 }
      );
    }

    if (process.env.NODE_ENV === 'production' && !verifyUnsubscribeToken(email, token)) {
      return NextResponse.json(
        { success: false, message: 'Invalid or missing unsubscribe token.' },
        { status: 403 }
      );
    }

    const db = getTurso();
    if (!db) {
      return NextResponse.json(
        { success: false, message: 'Database configuration missing.' },
        { status: 500 }
      );
    }

    await db.execute({
      sql: `UPDATE newsletter_subscribers SET status = 'unsubscribed' WHERE email = ?`,
      args: [email],
    });

    return NextResponse.json({
      success: true,
      message: 'Unsubscribed successfully from Pulse Weekly Traffic Digest.',
    });
  } catch {
    return NextResponse.json(
      { success: false, message: 'Internal server error.' },
      { status: 500 }
    );
  }
}
