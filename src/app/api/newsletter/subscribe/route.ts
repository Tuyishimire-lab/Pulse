import crypto from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { getTurso, rowToObject } from '../../../../lib/turso';

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export async function POST(req: NextRequest) {
  try {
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

      return NextResponse.json({
        success: true,
        message: 'Welcome back! Your subscription has been reactivated.',
      });
    }

    await db.execute({
      sql: `INSERT INTO newsletter_subscribers (id, email, status, source, subscribed_at, created_at)
            VALUES (?, ?, 'active', ?, ?, ?)`,
      args: [crypto.randomUUID(), email, source, nowIso, nowIso],
    });

    return NextResponse.json({
      success: true,
      message: 'Subscribed to Pulse Weekly Traffic Digest.',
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

    if (!email) {
      return NextResponse.json(
        { success: false, message: 'Email query parameter required.' },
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
