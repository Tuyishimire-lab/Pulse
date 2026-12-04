/**
 * Pulse Weekly Traffic Digest - Email Template and Dispatch Engine
 *
 * Generates an executive, uncluttered, highly-readable, fully responsive
 * HTML and plaintext email digest from WeeklyReport data and dispatches
 * them via the Resend REST API.
 */

import crypto from 'node:crypto';
import type { WeeklyReport } from '../app/report/data/reportGenerator';

export interface EmailDispatchResult {
  success: boolean;
  id?: string;
  error?: string;
  dryRun?: boolean;
}

function getAppBaseUrl(): string {
  if (process.env.NEXT_PUBLIC_APP_URL) {
    return process.env.NEXT_PUBLIC_APP_URL.replace(/\/$/, '');
  }
  if (process.env.VERCEL_URL) {
    return `https://${process.env.VERCEL_URL}`;
  }
  return 'https://www.pulstraffic.com';
}

function resolveUnsubscribeSecret(secret?: string): string {
  return (
    secret ||
    process.env.CRON_SECRET ||
    process.env.RESEND_API_KEY ||
    'pulse-dev-unsubscribe-secret'
  );
}

/**
 * Generates an HMAC-SHA256 hex token authorizing unsubscribe actions for an email.
 */
export function createUnsubscribeToken(email: string, secret?: string): string {
  const normalized = email.trim().toLowerCase();
  return crypto
    .createHmac('sha256', resolveUnsubscribeSecret(secret))
    .update(`unsubscribe:${normalized}`)
    .digest('hex');
}

/**
 * Constant-time verification of a signed unsubscribe token.
 */
export function verifyUnsubscribeToken(
  email: string,
  token: string,
  secret?: string
): boolean {
  const normalized = email.trim().toLowerCase();
  const cleanToken = token.trim().toLowerCase();
  if (!normalized || !/^[0-9a-f]{64}$/.test(cleanToken)) {
    return false;
  }

  const expected = createUnsubscribeToken(normalized, secret);
  const actualBuf = Buffer.from(cleanToken, 'hex');
  const expectedBuf = Buffer.from(expected, 'hex');

  if (actualBuf.length !== expectedBuf.length) {
    return false;
  }
  return crypto.timingSafeEqual(actualBuf, expectedBuf);
}

/**
 * Builds a signed, RFC 8058-compatible unsubscribe URL for email footers and headers.
 */
export function buildUnsubscribeUrl(recipientEmail: string, appUrl?: string): string {
  const normalized = recipientEmail.trim().toLowerCase();
  const baseUrl = (appUrl || getAppBaseUrl()).replace(/\/$/, '');
  const token = createUnsubscribeToken(normalized);
  return `${baseUrl}/api/newsletter/subscribe?email=${encodeURIComponent(normalized)}&token=${token}`;
}

const DIGEST_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/**
 * Formats ISO dates cleanly in UTC (e.g. "2026-11-30T00:00:00.000Z" -> "Nov 30, 2026").
 */
export function formatDigestDate(isoOrDate: string): string {
  if (!isoOrDate) return '';
  const d = new Date(isoOrDate);
  if (Number.isNaN(d.getTime())) {
    return isoOrDate;
  }
  return `${DIGEST_MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}, ${d.getUTCFullYear()}`;
}

/**
 * Normalizes a monthly volume label so it displays exactly one " / mo" suffix.
 */
export function formatMonthlyBaseline(baseline: string): string {
  const clean = (baseline || '').replace(/\s*\/\s*mo(?:\s*\/\s*mo)*/gi, '').trim();
  return clean ? `${clean} / mo` : 'N/A';
}

function sanitizeMonthlyCopy(copy: string): string {
  return (copy || '')
    .replace(/(\s*\/\s*mo)+/gi, '/mo')
    .replace(/\/mo\s+monthly\s+visits/gi, ' monthly visits');
}

/**
 * Builds a concise, non-redundant weekly email subject line.
 */
export function buildDigestSubject(report: WeeklyReport): string {
  const lead = report.topMovers?.[0];
  if (lead && lead.rankChange !== 0) {
    return `Pulse Weekly (Week ${report.weekNumber}, ${report.year}): ${lead.site.name} Leads Top Movers`;
  }
  return `Pulse Weekly (Week ${report.weekNumber}, ${report.year}): Global Traffic & AI Brief`;
}

/**
 * Compiles an executive, responsive HTML email for the weekly digest.
 * Optimized for desktop and mobile email clients with fluid grid rules.
 * Strictly adheres to clean styling: zero emojis, zero em-dashes.
 */
export function renderWeeklyDigestHtml(
  report: WeeklyReport,
  recipientEmail: string,
  appUrl: string = getAppBaseUrl()
): string {
  const resolvedAppUrl = appUrl.replace(/\/$/, '');
  const reportUrl = `${resolvedAppUrl}/report/${report.slug}`;
  const unsubscribeUrl = buildUnsubscribeUrl(recipientEmail, resolvedAppUrl);
  const formattedDate = formatDigestDate(report.publishedDate);

  const rawTrend = Number((report.trafficChangePercent ?? 0).toFixed(1));
  const trendVal = rawTrend === 0 ? 0 : rawTrend;
  const trendColor = trendVal > 0 ? '#10b981' : trendVal < 0 ? '#dc2626' : '#475569';
  const trendLabel = trendVal > 0 ? `+${trendVal.toFixed(1)}%` : `${trendVal.toFixed(1)}%`;

  const rawAiGrowth = Number((report.aiSearchConvergence?.aiGrowthPercent ?? 0).toFixed(1));
  const aiGrowthVal = rawAiGrowth === 0 ? 0 : rawAiGrowth;
  const aiGrowthColor = aiGrowthVal > 0 ? '#059669' : aiGrowthVal < 0 ? '#dc2626' : '#64748b';
  const aiGrowthLabel =
    aiGrowthVal > 0
      ? `+${aiGrowthVal.toFixed(1)}% AI WoW`
      : `${aiGrowthVal.toFixed(1)}% AI WoW`;

  const regionalGrowth = (report.regionalSpotlight?.growthRate || '').trim();
  const regionalColor = regionalGrowth.startsWith('-')
    ? '#dc2626'
    : regionalGrowth.startsWith('+')
      ? '#059669'
      : '#475569';

  // Top movers list: clean, airy rows with responsive wrapping
  const topMoversList = (report.topMovers || []).slice(0, 5).map((mover, idx) => {
    const isUp = mover.rankChange > 0;
    const isDown = mover.rankChange < 0;
    const badgeColor = isUp ? '#059669' : isDown ? '#dc2626' : '#64748b';
    const badgeBg = isUp ? '#ecfdf5' : isDown ? '#fef2f2' : '#f1f5f9';
    const changeLabel = isUp ? `+${mover.rankChange}` : isDown ? `${mover.rankChange}` : '0';
    const rawDelta = Number((mover.trafficDelta ?? 0).toFixed(1));
    const deltaVal = rawDelta === 0 ? 0 : rawDelta;
    const trafficChange = deltaVal > 0 ? `+${deltaVal.toFixed(1)}%` : `${deltaVal.toFixed(1)}%`;
    const deltaColor = deltaVal > 0 ? '#059669' : deltaVal < 0 ? '#dc2626' : '#64748b';
    const isLast = idx === Math.min(4, (report.topMovers || []).length - 1);
    const siteProfileUrl = `${resolvedAppUrl}/sites/${encodeURIComponent(mover.site.id)}`;

    return `
      <div style="padding: 13px 0; ${isLast ? '' : 'border-bottom: 1px solid #f1f5f9;'}">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
          <tr>
            <td width="38" valign="top">
              <span style="display: inline-block; width: 32px; text-align: center; padding: 4px 0; border-radius: 6px; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; font-size: 12px; font-weight: 700; color: ${badgeColor}; background-color: ${badgeBg};">
                ${changeLabel}
              </span>
            </td>
            <td valign="top" style="padding-left: 8px; padding-right: 8px;">
              <div>
                <a href="${siteProfileUrl}" style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; font-size: 15px; font-weight: 700; color: #0f172a; text-decoration: none;">
                  ${mover.site.name}
                </a>
                <span style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; font-size: 12px; color: #64748b; margin-left: 6px;">
                  ${formatMonthlyBaseline(mover.site.baseline)}
                </span>
                <span style="display: inline-block; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; font-size: 10px; font-weight: 600; color: #64748b; background-color: #f1f5f9; padding: 1px 6px; border-radius: 4px; margin-left: 6px;">
                  ${mover.confidence?.label || 'Modeled'}
                </span>
              </div>
              <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; font-size: 13px; color: #475569; line-height: 1.4; margin-top: 3px;">
                ${sanitizeMonthlyCopy(mover.highlight)}
              </div>
            </td>
            <td width="64" align="right" valign="top">
              <span style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; font-size: 13px; font-weight: 700; color: ${deltaColor}; white-space: nowrap;">
                ${trafficChange}
              </span>
            </td>
          </tr>
        </table>
      </div>
    `;
  }).join('');

  // 2x2 Sector Breakdown grid: balanced on desktop, comfortable on mobile
  const sectors = (report.categoryBreakdown || []).slice(0, 4);
  const row1 = sectors.slice(0, 2);
  const row2 = sectors.slice(2, 4);

  const renderSectorCard = (cat?: { label: string; sharePercent?: number; totalBaseline: string }) => {
    if (!cat) return '';
    return `
      <td width="48%" style="padding: 10px 12px; background-color: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px;">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
          <tr>
            <td style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; font-size: 11px; font-weight: 600; color: #64748b; text-transform: uppercase; letter-spacing: 0.04em;">
              ${cat.label}
            </td>
            <td align="right" style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; font-size: 14px; font-weight: 800; color: #0f172a;">
              ${cat.sharePercent || 0}%
            </td>
          </tr>
          <tr>
            <td colspan="2" style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; font-size: 11px; color: #94a3b8; padding-top: 2px;">
              ${cat.totalBaseline}
            </td>
          </tr>
        </table>
      </td>
    `;
  };

  const sectorsTableHtml = `
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
      <tr>
        ${renderSectorCard(row1[0])}
        <td width="4%"></td>
        ${renderSectorCard(row1[1])}
      </tr>
      ${row2.length > 0 ? `
      <tr><td height="8" colspan="3"></td></tr>
      <tr>
        ${renderSectorCard(row2[0])}
        <td width="4%"></td>
        ${renderSectorCard(row2[1])}
      </tr>` : ''}
    </table>
  `;

  // Featured stories
  const storiesHtml = (report.stories || []).slice(0, 2).map((story) => {
    return `
      <div style="background-color: #f8fafc; border: 1px solid #e2e8f0; border-radius: 10px; padding: 18px 20px; margin-bottom: 14px;">
        <span style="display: inline-block; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; font-size: 10px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.06em; color: #0369a1; background-color: #e0f2fe; padding: 3px 8px; border-radius: 4px; margin-bottom: 8px;">
          ${story.tag || 'MARKET INSIGHT'}
        </span>
        <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; font-size: 16px; font-weight: 700; color: #0f172a; line-height: 1.35; margin-bottom: 6px;">
          ${story.title}
        </div>
        <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; font-size: 14px; color: #334155; line-height: 1.55;">
          ${sanitizeMonthlyCopy(story.summary)}
        </div>
      </div>
    `;
  }).join('');

  const aiAccessHtml =
    report.aiAccessSummary && report.aiAccessSummary.knownPolicyCount > 0
      ? `
          <!-- AI Crawler Openness Strip -->
          <tr>
            <td class="email-pad" style="padding: 0 28px 24px 28px;">
              <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.08em; color: #64748b; margin-bottom: 8px;">
                AI Crawler Openness Snapshot
              </div>
              <div style="background-color: #f8fafc; border: 1px solid #e2e8f0; border-radius: 10px; padding: 14px 18px;">
                <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
                  <tr>
                    <td class="stat-stack" width="33%" align="center" style="padding: 4px 6px;">
                      <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; font-size: 10px; font-weight: 600; text-transform: uppercase; letter-spacing: 0.04em; color: #64748b;">
                        Training Blocked
                      </div>
                      <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; font-size: 16px; font-weight: 800; color: #0f172a; margin-top: 2px;">
                        ${report.aiAccessSummary.trainingBlockRatePct}%
                      </div>
                    </td>
                    <td class="stat-stack" width="33%" align="center" style="padding: 4px 6px;">
                      <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; font-size: 10px; font-weight: 600; text-transform: uppercase; letter-spacing: 0.04em; color: #64748b;">
                        Search Bots Allowed
                      </div>
                      <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; font-size: 16px; font-weight: 800; color: #059669; margin-top: 2px;">
                        ${report.aiAccessSummary.searchAllowRatePct}%
                      </div>
                    </td>
                    <td class="stat-stack" width="33%" align="center" style="padding: 4px 6px;">
                      <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; font-size: 10px; font-weight: 600; text-transform: uppercase; letter-spacing: 0.04em; color: #64748b;">
                        /llms.txt Adoption
                      </div>
                      <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; font-size: 16px; font-weight: 800; color: #0284c7; margin-top: 2px;">
                        ${report.aiAccessSummary.llmsTxtAdoptionPct}%
                      </div>
                    </td>
                  </tr>
                </table>
                <div style="margin-top: 10px; padding-top: 8px; border-top: 1px dashed #cbd5e1; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; font-size: 11px; color: #64748b; text-align: center;">
                  ${report.aiAccessSummary.knownPolicyCount} verified RFC 9309 policies monitored on <a href="${resolvedAppUrl}/ai-index" style="color: #0284c7; font-weight: 700; text-decoration: none;">Pulse AI Crawler Index &rarr;</a>
                </div>
              </div>
            </td>
          </tr>`
      : '';

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Pulse Weekly Traffic Digest</title>
  <style type="text/css">
    /* Email client compatibility rules */
    body, table, td, a { -webkit-text-size-adjust: 100%; -ms-text-size-adjust: 100%; }
    table, td { mso-table-lspace: 0pt; mso-table-rspace: 0pt; }
    img { -ms-interpolation-mode: bicubic; border: 0; height: auto; line-height: 100%; outline: none; text-decoration: none; }
    table { border-collapse: collapse !important; }
    body { height: 100% !important; margin: 0 !important; padding: 0 !important; width: 100% !important; }

    /* Responsive adjustments for phones and tablets */
    @media only screen and (max-width: 580px) {
      .email-container {
        width: 100% !important;
        max-width: 100% !important;
        border-radius: 0 !important;
        border-left: none !important;
        border-right: none !important;
      }
      .email-pad {
        padding-left: 18px !important;
        padding-right: 18px !important;
      }
      .header-pad {
        padding: 18px 18px 14px 18px !important;
      }
      .stat-stack {
        display: block !important;
        width: 100% !important;
        margin-bottom: 8px !important;
        box-sizing: border-box !important;
      }
      .stat-spacer {
        display: none !important;
      }
      .headline-text {
        font-size: 20px !important;
        line-height: 1.35 !important;
      }
      .subheadline-text {
        font-size: 13px !important;
        line-height: 1.5 !important;
      }
      .cta-button {
        display: block !important;
        width: 100% !important;
        box-sizing: border-box !important;
        text-align: center !important;
        padding: 14px 12px !important;
      }
    }
  </style>
</head>
<body style="margin: 0; padding: 0; background-color: #f1f5f9; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color: #f1f5f9; margin: 0; padding: 24px 8px;">
    <tr>
      <td align="center">
        <!-- Main Email Container -->
        <table class="email-container" role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width: 580px; width: 100%; margin: 0 auto; background-color: #ffffff; border: 1px solid #e2e8f0; border-radius: 12px; overflow: hidden; box-shadow: 0 1px 3px rgba(0,0,0,0.05);">
          
          <!-- Header Bar -->
          <tr>
            <td class="header-pad" style="padding: 24px 28px 18px 28px; border-bottom: 1px solid #e2e8f0;">
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
                <tr>
                  <td>
                    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; font-size: 17px; font-weight: 900; letter-spacing: -0.01em; color: #0f172a;">
                      PULSE <span style="font-weight: 500; font-size: 12px; color: #0284c7; letter-spacing: 0.08em; text-transform: uppercase; margin-left: 4px;">/ Intelligence</span>
                    </div>
                  </td>
                  <td align="right">
                    <span style="display: inline-block; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; font-size: 11px; font-weight: 600; color: #64748b; background-color: #f1f5f9; padding: 3px 9px; border-radius: 20px;">
                      WEEK ${report.weekNumber} &middot; ${formattedDate}
                    </span>
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          <!-- Editorial Lead -->
          <tr>
            <td class="email-pad" style="padding: 28px 28px 20px 28px;">
              <div class="headline-text" style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; font-size: 22px; font-weight: 800; color: #0f172a; line-height: 1.3; letter-spacing: -0.01em;">
                ${report.headline}
              </div>
              <div class="subheadline-text" style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; font-size: 14px; color: #475569; line-height: 1.55; margin-top: 8px;">
                ${report.subheadline}
              </div>
            </td>
          </tr>

          <!-- Key Vital Signs -->
          <tr>
            <td class="email-pad" style="padding: 0 28px 20px 28px;">
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
                <tr>
                  <td class="stat-stack" width="32%" align="center" style="padding: 14px 10px; background-color: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px;">
                    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; font-size: 11px; font-weight: 600; text-transform: uppercase; letter-spacing: 0.05em; color: #64748b;">
                      Health Score
                    </div>
                    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; font-size: 19px; font-weight: 800; color: ${report.healthContext?.statusColor || '#10b981'}; margin-top: 3px;">
                      ${report.internetHealthScore} <span style="font-size: 11px; font-weight: 600; color: #94a3b8;">/ 100</span>
                    </div>
                    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; font-size: 10px; font-weight: 600; color: #64748b; margin-top: 2px;">
                      ${report.healthContext?.statusBand || 'Nominal'} (8-wk: ${report.healthContext?.historicalAverage || 76})
                    </div>
                  </td>
                  <td class="stat-spacer" width="2%"></td>
                  <td class="stat-stack" width="32%" align="center" style="padding: 14px 10px; background-color: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px;">
                    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; font-size: 11px; font-weight: 600; text-transform: uppercase; letter-spacing: 0.05em; color: #64748b;">
                      Top Velocity
                    </div>
                    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; font-size: 19px; font-weight: 800; color: #0f172a; margin-top: 3px;">
                      ${report.totalTopSitesVisitsPerSec.toLocaleString()} <span style="font-size: 11px; font-weight: 600; color: #64748b;">req/s</span>
                    </div>
                  </td>
                  <td class="stat-spacer" width="2%"></td>
                  <td class="stat-stack" width="32%" align="center" style="padding: 14px 10px; background-color: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px;">
                    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; font-size: 11px; font-weight: 600; text-transform: uppercase; letter-spacing: 0.05em; color: #64748b;">
                      7-Day Trend
                    </div>
                    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; font-size: 19px; font-weight: 800; color: ${trendColor}; margin-top: 3px;">
                      ${trendLabel}
                    </div>
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          <!-- Search & AI Convergence Index Card -->
          <tr>
            <td class="email-pad" style="padding: 0 28px 24px 28px;">
              <div style="background-color: #f8fafc; border: 1px solid #e2e8f0; border-radius: 10px; padding: 15px 18px;">
                <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
                  <tr>
                    <td>
                      <span style="display: inline-block; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; font-size: 10px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.06em; color: #0284c7; background-color: #e0f2fe; padding: 2px 7px; border-radius: 4px; margin-bottom: 5px;">
                        Structural Shift
                      </span>
                      <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; font-size: 14px; font-weight: 700; color: #0f172a;">
                        Search &amp; AI Convergence Ratio: <span style="color: #10b981;">${report.aiSearchConvergence?.ratioPercent || 0}%</span>
                      </div>
                    </td>
                    <td align="right" valign="top" style="padding-left: 12px;">
                      <span style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; font-size: 12px; font-weight: 700; color: ${aiGrowthColor}; white-space: nowrap;">
                        ${aiGrowthLabel}
                      </span>
                    </td>
                  </tr>
                </table>
                <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; font-size: 12px; color: #475569; line-height: 1.45; margin-top: 6px;">
                  ${report.aiSearchConvergence?.convergenceNarrative || ''}
                </div>
                <div style="margin-top: 10px; padding-top: 8px; border-top: 1px dashed #cbd5e1; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; font-size: 11px; color: #64748b;">
                  Track AI search citations &amp; agent readiness on <a href="https://www.citeroute.com" target="_blank" style="color: #05AD98; font-weight: 700; text-decoration: none;">CiteRoute &rarr;</a>
                </div>
              </div>
            </td>
          </tr>

          <!-- Top Movers Section -->
          <tr>
            <td class="email-pad" style="padding: 0 28px 24px 28px;">
              <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.08em; color: #64748b; margin-bottom: 6px;">
                Top Movers of the Week
              </div>
              ${topMoversList}
            </td>
          </tr>

          <!-- Sector Breakdown Section -->
          <tr>
            <td class="email-pad" style="padding: 0 28px 24px 28px;">
              <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.08em; color: #64748b; margin-bottom: 10px;">
                Traffic Share by Sector
              </div>
              ${sectorsTableHtml}
            </td>
          </tr>

          <!-- Regional Spotlight Section -->
          <tr>
            <td class="email-pad" style="padding: 0 28px 24px 28px;">
              <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.08em; color: #64748b; margin-bottom: 8px;">
                Regional Intelligence Spotlight
              </div>
              <div style="background-color: #f8fafc; border: 1px solid #e2e8f0; border-radius: 10px; padding: 15px 18px;">
                <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
                  <tr>
                    <td valign="top">
                      <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; font-size: 10px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.05em; color: #0284c7; margin-bottom: 3px;">
                        ${report.regionalSpotlight?.region || 'Global Markets'}
                      </div>
                      <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; font-size: 13px; font-weight: 700; color: #0f172a; line-height: 1.35;">
                        ${report.regionalSpotlight?.keyDriver || 'Velocity Growth'}
                      </div>
                    </td>
                    <td align="right" valign="top" style="padding-left: 12px; white-space: nowrap; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; font-size: 12px; font-weight: 700; color: ${regionalColor};">
                      ${regionalGrowth}
                    </td>
                  </tr>
                </table>
                <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; font-size: 12px; color: #475569; line-height: 1.45; margin-top: 6px;">
                  ${report.regionalSpotlight?.detail || ''}
                </div>
              </div>
            </td>
          </tr>
${aiAccessHtml}

          <!-- Executive Highlights Section -->
          <tr>
            <td class="email-pad" style="padding: 0 28px 28px 28px;">
              <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.08em; color: #64748b; margin-bottom: 12px;">
                Executive Highlights
              </div>
              ${storiesHtml}

              <!-- Primary CTA Button -->
              <div style="text-align: center; margin-top: 26px;">
                <a href="${reportUrl}" class="cta-button" style="display: inline-block; padding: 13px 28px; background-color: #0f172a; color: #ffffff; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; font-size: 13px; font-weight: 700; border-radius: 8px; text-decoration: none;">
                  Explore Full Interactive Report
                </a>
              </div>
            </td>
          </tr>

          <!-- Footer -->
          <tr>
            <td class="email-pad" style="padding: 22px 28px; background-color: #f8fafc; border-top: 1px solid #e2e8f0; text-align: center;">
              <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; font-size: 12px; color: #64748b; line-height: 1.5;">
                You received this weekly briefing because you subscribed to the Pulse Weekly Traffic Digest.
                <br>
                Pulse Traffic Index (PTI v3.0) &middot; Open Global Web &amp; AI Observatory
              </div>
              <div style="margin-top: 8px; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; font-size: 11px;">
                <a href="${unsubscribeUrl}" style="color: #94a3b8; text-decoration: underline;">
                  Unsubscribe from this digest
                </a>
              </div>
            </td>
          </tr>

        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

/**
 * Plain text fallback representation for text-only email clients.
 */
export function renderWeeklyDigestText(
  report: WeeklyReport,
  recipientEmail: string,
  appUrl: string = getAppBaseUrl()
): string {
  const resolvedAppUrl = appUrl.replace(/\/$/, '');
  const reportUrl = `${resolvedAppUrl}/report/${report.slug}`;
  const unsubscribeUrl = buildUnsubscribeUrl(recipientEmail, resolvedAppUrl);
  const formattedDate = formatDigestDate(report.publishedDate);
  const rawTrend = Number((report.trafficChangePercent ?? 0).toFixed(1));
  const trendVal = rawTrend === 0 ? 0 : rawTrend;
  const trendLabel = trendVal > 0 ? `+${trendVal.toFixed(1)}%` : `${trendVal.toFixed(1)}%`;

  const moversText = (report.topMovers || []).slice(0, 5).map((m) => {
    const shift = m.rankChange > 0 ? `+${m.rankChange}` : `${m.rankChange}`;
    const conf = m.confidence?.label ? ` [${m.confidence.label}]` : '';
    return `- ${m.site.name} (${formatMonthlyBaseline(m.site.baseline)}): Rank ${shift}, Traffic ${m.trafficDelta >= 0 ? '+' : ''}${m.trafficDelta.toFixed(1)}%${conf} (${sanitizeMonthlyCopy(m.highlight)})`;
  }).join('\n');

  const storiesText = (report.stories || []).slice(0, 2).map((s) => {
    return `[${s.tag.toUpperCase()}] ${s.title}\n${sanitizeMonthlyCopy(s.summary)}\n`;
  }).join('\n');

  return `PULSE WEEKLY TRAFFIC DIGEST
Week ${report.weekNumber}, ${report.year} (${formattedDate})
--------------------------------------------------
${report.headline}
${report.subheadline}

GLOBAL METRICS:
- Internet Health: ${report.internetHealthScore} / 100 (${report.healthContext?.statusBand || 'Nominal'}, 8-wk avg: ${report.healthContext?.historicalAverage || 76})
- Top Sites Total Velocity: ${report.totalTopSitesVisitsPerSec.toLocaleString()} req/s
- 7-Day Trend: ${trendLabel}

SEARCH & AI CONVERGENCE:
- AI-to-Search Ratio: ${report.aiSearchConvergence?.ratioPercent || 0}%
- ${report.aiSearchConvergence?.convergenceNarrative || ''}

REGIONAL SPOTLIGHT:
- ${report.regionalSpotlight?.region || 'Global'}: ${report.regionalSpotlight?.keyDriver || ''} (${report.regionalSpotlight?.growthRate || ''})
- ${report.regionalSpotlight?.detail || ''}

TOP MOVERS:
${moversText}

HIGHLIGHTS:
${storiesText}

Read the full interactive analysis:
${reportUrl}

--------------------------------------------------
To unsubscribe from this digest:
${unsubscribeUrl}
`;
}

/**
 * Dispatches a weekly digest email to a single recipient.
 * If RESEND_API_KEY is not defined, runs in simulated dry-run mode.
 */
export async function sendWeeklyDigestEmail(
  recipientEmail: string,
  report: WeeklyReport,
  appUrl?: string,
  fromOverride?: string
): Promise<EmailDispatchResult> {
  const apiKey = process.env.RESEND_API_KEY;
  const resolvedAppUrl = (appUrl || getAppBaseUrl()).replace(/\/$/, '');
  const unsubscribeUrl = buildUnsubscribeUrl(recipientEmail, resolvedAppUrl);
  const html = renderWeeklyDigestHtml(report, recipientEmail, resolvedAppUrl);
  const text = renderWeeklyDigestText(report, recipientEmail, resolvedAppUrl);
  const subject = buildDigestSubject(report);

  if (!apiKey) {
    if (process.env.NODE_ENV === 'production') {
      return {
        success: false,
        dryRun: false,
        error: 'RESEND_API_KEY is not configured',
      };
    }
    // Graceful dry-run fallback outside production
    console.log(`[EmailDigest Dry-Run] Dispatch simulated for ${recipientEmail}. Subject: "${subject}"`);
    return {
      success: true,
      dryRun: true,
      id: `sim-${Date.now()}-${Math.random().toString(36).substring(2, 8)}`,
    };
  }

  const fromEmail = fromOverride || process.env.EMAIL_FROM || 'Pulse Intelligence <digest@pulstraffic.com>';

  const maxAttempts = 3;
  let lastError = 'Unknown dispatch exception';

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      const response = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from: fromEmail,
          to: recipientEmail,
          subject,
          html,
          text,
          headers: {
            'List-Unsubscribe': `<${unsubscribeUrl}>`,
            'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
          },
        }),
      });

      const data = await response.json();

      if (!response.ok) {
        if (response.status === 429 && attempt < maxAttempts) {
          const baseDelay = 1000 * Math.pow(2, attempt - 1);
          const jitter = Math.random() * 500;
          console.warn(`[EmailDigest RateLimit] HTTP 429 on ${recipientEmail}. Retrying in ${Math.round(baseDelay + jitter)}ms (attempt ${attempt}/${maxAttempts})...`);
          await new Promise((r) => setTimeout(r, baseDelay + jitter));
          continue;
        }
        console.error(`[EmailDigest Error] Failed to send email to ${recipientEmail} (attempt ${attempt}):`, data);
        return {
          success: false,
          error: data.message || 'Resend API dispatch failed',
        };
      }

      return {
        success: true,
        id: data.id,
        dryRun: false,
      };
    } catch (err: unknown) {
      lastError = err instanceof Error ? err.message : 'Unknown dispatch exception';
      console.warn(`[EmailDigest Retry] Attempt ${attempt} failed for ${recipientEmail}: ${lastError}`);
      if (attempt < maxAttempts) {
        await new Promise((resolve) => setTimeout(resolve, 1000 * attempt));
      }
    }
  }

  return {
    success: false,
    error: lastError,
  };
}

export interface BatchDispatchResult {
  totalSubscribers: number;
  dispatched: number;
  failed: number;
  isDryRun: boolean;
  errors?: { email: string; error: string }[];
}

/**
 * Dispatches weekly digest emails in 100-recipient batches via Resend Batch API
 * (POST https://api.resend.com/emails/batch).
 *
 * Enforces:
 * 1. 100-recipient batch chunking
 * 2. 550ms pacing between successive batches (<= 1.81 req/sec beneath Resend's 2.0 req/sec limit)
 * 3. Jittered exponential backoff for 429/5xx transient errors (up to 3 retries)
 * 4. 422 Unprocessable Entity fallback: batch unpacking into single-message sends
 *    to drop invalid emails and preserve delivery for valid subscribers
 * 5. RFC 8058 one-click List-Unsubscribe headers
 */
export async function sendWeeklyDigestBatch(
  recipientEmails: string[],
  report: WeeklyReport,
  appUrl?: string,
  fromOverride?: string
): Promise<BatchDispatchResult> {
  const resolvedAppUrl = (appUrl || getAppBaseUrl()).replace(/\/$/, '');
  const apiKey = process.env.RESEND_API_KEY;
  const fromEmail = fromOverride || process.env.EMAIL_FROM || 'Pulse Intelligence <digest@pulstraffic.com>';
  const subject = buildDigestSubject(report);

  if (!recipientEmails || recipientEmails.length === 0) {
    return {
      totalSubscribers: 0,
      dispatched: 0,
      failed: 0,
      isDryRun: !apiKey && process.env.NODE_ENV !== 'production',
      errors: [],
    };
  }

  // Fail closed in production when RESEND_API_KEY is missing; allow dry-run locally
  if (!apiKey) {
    if (process.env.NODE_ENV === 'production') {
      return {
        totalSubscribers: recipientEmails.length,
        dispatched: 0,
        failed: recipientEmails.length,
        isDryRun: false,
        errors: [{ email: 'config', error: 'RESEND_API_KEY is not configured' }],
      };
    }
    console.log(`[EmailDigest Dry-Run] Batch dispatch simulated for ${recipientEmails.length} recipients. Subject: "${subject}"`);
    return {
      totalSubscribers: recipientEmails.length,
      dispatched: recipientEmails.length,
      failed: 0,
      isDryRun: true,
      errors: [],
    };
  }

  const BATCH_SIZE = 100;
  let dispatched = 0;
  let failed = 0;
  const errors: { email: string; error: string }[] = [];

  for (let i = 0; i < recipientEmails.length; i += BATCH_SIZE) {
    const batch = recipientEmails.slice(i, i + BATCH_SIZE);
    const batchPayload = batch.map((email) => {
      const unsubscribeUrl = buildUnsubscribeUrl(email, resolvedAppUrl);
      return {
        from: fromEmail,
        to: email,
        subject,
        html: renderWeeklyDigestHtml(report, email, resolvedAppUrl),
        text: renderWeeklyDigestText(report, email, resolvedAppUrl),
        headers: {
          'List-Unsubscribe': `<${unsubscribeUrl}>`,
          'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
        },
      };
    });

    let batchHandled = false;
    const maxAttempts = 3;

    for (let attempt = 1; attempt <= maxAttempts && !batchHandled; attempt++) {
      try {
        const response = await fetch('https://api.resend.com/emails/batch', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${apiKey}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify(batchPayload),
        });

        // 422 Unprocessable Entity or 400 Bad Request fallback:
        // Batch contains one or more invalid/malformed email addresses.
        // Unpack chunk into single-message sends to drop the bad addresses and deliver the rest!
        if (response.status === 422 || response.status === 400) {
          console.warn(`[EmailDigest Batch] HTTP ${response.status} detected on batch ${Math.floor(i / BATCH_SIZE) + 1}. Unpacking chunk into single-message sends.`);
          for (let bIdx = 0; bIdx < batch.length; bIdx++) {
            const email = batch[bIdx];
            try {
              const singleRes = await sendWeeklyDigestEmail(email, report, resolvedAppUrl, fromOverride);
              if (singleRes.success) {
                dispatched++;
              } else {
                failed++;
                errors.push({ email, error: singleRes.error || 'Single dispatch rejected' });
              }
            } catch (singleErr) {
              failed++;
              errors.push({
                email,
                error: singleErr instanceof Error ? singleErr.message : 'Unknown exception',
              });
            }

            // Enforce 550ms pacing delay between single dispatches to prevent saturating Resend's 2.0 req/s rate limit
            if (bIdx < batch.length - 1) {
              await new Promise((r) => setTimeout(r, 550));
            }
          }
          batchHandled = true;
          break;
        }

        // 429 Rate Limit or 5xx Server Error: Jittered exponential backoff
        if (response.status === 429 || response.status >= 500) {
          const errData = await response.json().catch(() => ({}));
          console.warn(`[EmailDigest Batch] HTTP ${response.status} on attempt ${attempt}:`, errData);
          if (attempt < maxAttempts) {
            const baseDelay = 1000 * Math.pow(2, attempt - 1);
            const jitter = Math.random() * 500;
            await new Promise((r) => setTimeout(r, baseDelay + jitter));
            continue;
          } else {
            failed += batch.length;
            errors.push({
              email: `batch-${Math.floor(i / BATCH_SIZE)}`,
              error: `Batch failed after ${maxAttempts} attempts with HTTP ${response.status}`,
            });
            batchHandled = true;
            break;
          }
        }

        if (!response.ok) {
          const errData = (await response.json().catch(() => ({}))) as { message?: string };
          console.error(`[EmailDigest Batch Error] HTTP ${response.status}:`, errData);
          failed += batch.length;
          errors.push({
            email: `batch-${Math.floor(i / BATCH_SIZE)}`,
            error: errData.message || `HTTP ${response.status}`,
          });
          batchHandled = true;
          break;
        }

        // Successful batch send (200 / 201)
        const resData = (await response.json()) as { data?: unknown[] };
        const dataArr = resData?.data;
        dispatched += Array.isArray(dataArr) ? dataArr.length : batch.length;
        batchHandled = true;
      } catch (networkErr) {
        console.warn(`[EmailDigest Batch Network Error] Attempt ${attempt} exception:`, networkErr);
        if (attempt < maxAttempts) {
          const baseDelay = 1000 * Math.pow(2, attempt - 1);
          const jitter = Math.random() * 500;
          await new Promise((r) => setTimeout(r, baseDelay + jitter));
        } else {
          failed += batch.length;
          errors.push({
            email: `batch-${Math.floor(i / BATCH_SIZE)}`,
            error: networkErr instanceof Error ? networkErr.message : 'Network failure',
          });
          batchHandled = true;
        }
      }
    }

    // 550ms pacing between batches (enforcing <= 1.81 req/sec beneath Resend's 2.0 req/sec limit)
    if (i + BATCH_SIZE < recipientEmails.length) {
      await new Promise((r) => setTimeout(r, 550));
    }
  }

  return {
    totalSubscribers: recipientEmails.length,
    dispatched,
    failed,
    isDryRun: false,
    errors,
  };
}

/**
 * Sends an immediate welcome email upon newsletter signup or reactivation.
 * Fails closed in production if RESEND_API_KEY is missing.
 */
export async function sendWelcomeEmail(
  recipientEmail: string,
  appUrl?: string
): Promise<EmailDispatchResult> {
  const apiKey = process.env.RESEND_API_KEY;
  const resolvedAppUrl = (appUrl || getAppBaseUrl()).replace(/\/$/, '');
  const unsubscribeUrl = buildUnsubscribeUrl(recipientEmail, resolvedAppUrl);
  const reportUrl = `${resolvedAppUrl}/report`;
  const subject = 'Welcome to the Pulse Weekly Traffic Digest';

  if (!apiKey) {
    if (process.env.NODE_ENV === 'production') {
      return {
        success: false,
        dryRun: false,
        error: 'RESEND_API_KEY is not configured',
      };
    }
    console.log(`[EmailDigest Dry-Run] Welcome email simulated for ${recipientEmail}.`);
    return {
      success: true,
      dryRun: true,
      id: `sim-welcome-${Date.now()}`,
    };
  }

  const fromEmail = process.env.EMAIL_FROM || 'Pulse Intelligence <digest@pulstraffic.com>';

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${subject}</title>
</head>
<body style="margin: 0; padding: 0; background-color: #f8fafc; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color: #f8fafc; padding: 24px 12px;">
    <tr>
      <td align="center">
        <table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" style="max-width: 600px; width: 100%; background-color: #ffffff; border: 1px solid #e2e8f0; border-radius: 12px; overflow: hidden;">
          <tr>
            <td style="padding: 26px 28px; background-color: #090d16;">
              <div style="font-size: 11px; font-weight: 700; letter-spacing: 0.08em; text-transform: uppercase; color: #82c8e5; margin-bottom: 6px;">
                Pulse Traffic Index (PTI v3.0)
              </div>
              <h1 style="margin: 0; font-size: 20px; font-weight: 800; color: #ffffff; line-height: 1.3;">
                You are subscribed to the Weekly Traffic Digest
              </h1>
            </td>
          </tr>
          <tr>
            <td style="padding: 26px 28px; color: #334155; font-size: 14px; line-height: 1.6;">
              <p style="margin: 0 0 14px 0;">
                Your subscription is active. Every Monday at 08:00 UTC, you will receive an executive briefing covering:
              </p>
              <ul style="margin: 0 0 20px 0; padding-left: 18px; color: #1e293b;">
                <li style="margin-bottom: 6px;">Top surging and cooling global platforms across 200 flagship websites</li>
                <li style="margin-bottom: 6px;">AI search convergence vs. traditional web gateways and sector shares</li>
                <li>Internet health score, major ASN outages, and causal movement signals</li>
              </ul>
              <div style="margin: 22px 0;">
                <a href="${reportUrl}" style="display: inline-block; padding: 11px 20px; background-color: #090d16; color: #ffffff; text-decoration: none; font-size: 13px; font-weight: 700; border-radius: 8px; margin-right: 10px;">
                  Read Latest Weekly Report
                </a>
                <a href="${resolvedAppUrl}" style="display: inline-block; padding: 11px 20px; background-color: #f1f5f9; color: #0f172a; text-decoration: none; font-size: 13px; font-weight: 700; border-radius: 8px;">
                  Open Live Observatory
                </a>
              </div>
            </td>
          </tr>
          <tr>
            <td style="padding: 18px 28px; background-color: #f8fafc; border-top: 1px solid #e2e8f0; text-align: center; font-size: 11px; color: #64748b;">
              Pulse Traffic Intelligence : Open Global Web &amp; AI Observatory
              <br>
              <a href="${unsubscribeUrl}" style="color: #94a3b8; text-decoration: underline;">
                Unsubscribe from this digest
              </a>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

  const text = `PULSE WEEKLY TRAFFIC DIGEST
--------------------------------------------------
Your subscription is now active.

Every Monday at 08:00 UTC you will receive our executive briefing covering top surging and cooling global domains, AI search convergence, sector shares, and internet health.

Read the latest report: ${reportUrl}
Open live observatory: ${resolvedAppUrl}

--------------------------------------------------
To unsubscribe at any time:
${unsubscribeUrl}
`;

  try {
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: fromEmail,
        to: recipientEmail.trim().toLowerCase(),
        subject,
        html,
        text,
        headers: {
          'List-Unsubscribe': `<${unsubscribeUrl}>`,
          'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
        },
      }),
    });

    const data = (await response.json().catch(() => ({}))) as {
      id?: string;
      message?: string;
    };

    if (!response.ok) {
      return {
        success: false,
        dryRun: false,
        error: data.message || `HTTP ${response.status}`,
      };
    }

    return {
      success: true,
      id: data.id,
      dryRun: false,
    };
  } catch (err: unknown) {
    return {
      success: false,
      dryRun: false,
      error: err instanceof Error ? err.message : 'Unknown dispatch exception',
    };
  }
}
