import { NextRequest, NextResponse } from 'next/server';
import { SITES } from '../../../data/sites';
import { getSiteById } from '../../../../lib/getSites';
import { getSiteEnrichment } from '../../../../lib/getSiteEnrichment';
import { cleanDomain, isValidPublicHostname } from '../../../../lib/domainAudit';
import {
  executeWithTimeout,
  isTursoConfigured,
  rowToObject,
} from '../../../../lib/turso';

export const revalidate = 3600;

function escapeXml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function estimateTextWidth(text: string): number {
  let width = 0;
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (/[ilIj:;.,!'|()[\]]/.test(char)) {
      width += 4.2;
    } else if (/[MWmw]/.test(char)) {
      width += 10.0;
    } else if (/[A-Z#%&+]/.test(char)) {
      width += 7.8;
    } else if (char === ' ') {
      width += 4.0;
    } else if (/[0-9]/.test(char)) {
      width += 7.0;
    } else {
      width += 6.5;
    }
  }
  return width;
}

function getContrastColor(hexColor: string): { text: string; shadow: string } {
  let hex = (hexColor || '#3b82f6').replace(/^#/, '');
  if (hex.length === 3) {
    hex = hex
      .split('')
      .map((c) => c + c)
      .join('');
  }
  const r = parseInt(hex.substring(0, 2), 16) || 0;
  const g = parseInt(hex.substring(2, 4), 16) || 0;
  const b = parseInt(hex.substring(4, 6), 16) || 0;
  const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  const isBright = luminance > 0.65;
  return {
    text: isBright ? '#0f172a' : '#ffffff',
    shadow: isBright ? 'rgba(255, 255, 255, 0.4)' : 'rgba(0, 0, 0, 0.35)',
  };
}

interface BadgeOptions {
  label: string;
  value: string;
  brandColor: string;
  theme: 'dark' | 'light';
}

function renderBadgeSvg({ label, value, brandColor, theme }: BadgeOptions): string {
  const safeLabel = escapeXml(label);
  const safeValue = escapeXml(value);
  const isLight = theme === 'light';

  const labelWidth = Math.max(66, Math.round(estimateTextWidth(label) + 18));
  const valueWidth = Math.max(54, Math.round(estimateTextWidth(value) + 18));
  const totalWidth = labelWidth + valueWidth;
  const height = 24;

  const labelX = Math.round(labelWidth / 2);
  const valueX = Math.round(labelWidth + valueWidth / 2);

  const labelBg = isLight ? '#f1f5f9' : '#1e293b';
  const labelText = isLight ? '#0f172a' : '#ffffff';
  const labelShadow = isLight ? 'rgba(255, 255, 255, 0.5)' : 'rgba(0, 0, 0, 0.35)';
  const borderColor = isLight ? 'rgba(0, 0, 0, 0.12)' : 'rgba(255, 255, 255, 0.12)';

  const valueContrast = getContrastColor(brandColor);

  return `
<svg xmlns="http://www.w3.org/2000/svg" width="${totalWidth}" height="${height}" viewBox="0 0 ${totalWidth} ${height}" role="img" aria-label="${safeLabel}: ${safeValue}">
  <title>${safeLabel}: ${safeValue}</title>
  <linearGradient id="b" x2="0" y2="100%">
    <stop offset="0" stop-color="#bbb" stop-opacity=".1"/>
    <stop offset="1" stop-opacity=".1"/>
  </linearGradient>
  <clipPath id="r">
    <rect width="${totalWidth}" height="${height}" rx="4" fill="#fff"/>
  </clipPath>
  <g clip-path="url(#r)">
    <rect width="${labelWidth}" height="${height}" fill="${labelBg}"/>
    <rect x="${labelWidth}" width="${valueWidth}" height="${height}" fill="${brandColor}"/>
    <rect width="${totalWidth}" height="${height}" fill="url(#b)"/>
    <rect x="0.5" y="0.5" width="${totalWidth - 1}" height="${height - 1}" rx="3.5" fill="none" stroke="${borderColor}"/>
  </g>
  <g text-anchor="middle" font-family="-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif" font-size="11" font-weight="700" text-rendering="geometricPrecision">
    <text x="${labelX}" y="16" fill="${labelShadow}">${safeLabel}</text>
    <text x="${labelX}" y="15" fill="${labelText}">${safeLabel}</text>
    <text x="${valueX}" y="16" fill="${valueContrast.shadow}">${safeValue}</text>
    <text x="${valueX}" y="15" fill="${valueContrast.text}">${safeValue}</text>
  </g>
</svg>`.trim();
}

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  const decodedId = decodeURIComponent(id).toLowerCase().trim();
  const cleanedHost = cleanDomain(decodedId);

  const themeParam = request.nextUrl.searchParams.get('theme')?.toLowerCase();
  const styleParam = request.nextUrl.searchParams.get('style')?.toLowerCase();
  const theme: 'dark' | 'light' = themeParam === 'light' ? 'light' : 'dark';

  let site =
    (await getSiteById(decodedId)) ||
    SITES.find((s) => s.id === decodedId) ||
    SITES.find((s) => cleanDomain(s.url) === cleanedHost);

  let domainProfile: Record<string, unknown> | null = null;
  let isVerifiedOwner = false;

  if (isTursoConfigured()) {
    const verifyKeyA = site?.id ?? cleanedHost;
    const verifyKeyB = site ? cleanDomain(site.url) : cleanedHost;

    const verifiedRs = await executeWithTimeout(
      'SELECT domain FROM verified_domains WHERE (site_id = ? OR domain = ?) AND verified = 1 LIMIT 1',
      [verifyKeyA, verifyKeyB],
      1500
    );
    isVerifiedOwner = Boolean(verifiedRs && rowToObject(verifiedRs));

    if (!site && isValidPublicHostname(decodedId)) {
      const [profileRs, trancoRs] = await Promise.all([
        executeWithTimeout(
          'SELECT domain, tranco_rank, opr_rank, baseline, ai_openness_score, policy_tier, color FROM domain_profiles WHERE domain = ? LIMIT 1',
          [cleanedHost],
          1500
        ),
        executeWithTimeout(
          'SELECT domain, tranco_rank, baseline, catalog_site_id FROM global_domains WHERE domain = ? LIMIT 1',
          [cleanedHost],
          1500
        ),
      ]);
      domainProfile = profileRs ? rowToObject<Record<string, unknown>>(profileRs) : null;
      const trancoRow = trancoRs ? rowToObject<Record<string, unknown>>(trancoRs) : null;
      if (trancoRow?.catalog_site_id) {
        const linked = await getSiteById(String(trancoRow.catalog_site_id));
        if (linked) site = linked;
      }
      if (!domainProfile && trancoRow) {
        domainProfile = trancoRow;
      }
    }
  }

  if (!site && !domainProfile) {
    const notFoundSvg = renderBadgeSvg({
      label: isVerifiedOwner ? 'PULSE VERIFIED ✓' : 'PULSE RANK',
      value: isVerifiedOwner ? cleanedHost : 'site not found',
      brandColor: isVerifiedOwner ? '#10b981' : '#ef4444',
      theme,
    });

    return new NextResponse(notFoundSvg, {
      status: isVerifiedOwner ? 200 : 404,
      headers: {
        'Content-Type': 'image/svg+xml; charset=utf-8',
        'Cache-Control': 'public, max-age=60',
        'Access-Control-Allow-Origin': '*',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  }

  // Optional AI Policy badge style (?style=ai)
  if (styleParam === 'ai') {
    let policyTier = typeof domainProfile?.policy_tier === 'string' ? domainProfile.policy_tier : null;
    let score =
      typeof domainProfile?.ai_openness_score === 'number' ? domainProfile.ai_openness_score : null;

    if (site && policyTier === null) {
      const enrichment = await getSiteEnrichment(site.id);
      if (enrichment.aiPolicy) {
        policyTier = String(enrichment.aiPolicy.policy_tier ?? 'Unknown');
        score =
          typeof enrichment.aiPolicy.ai_openness_score === 'number'
            ? enrichment.aiPolicy.ai_openness_score
            : null;
      }
    }

    const aiColor =
      policyTier === 'Open'
        ? '#10b981'
        : policyTier === 'Selective'
        ? '#f59e0b'
        : policyTier === 'Restrictive'
        ? '#f43f5e'
        : '#64748b';
    const aiValue =
      policyTier && policyTier !== 'Unknown' && score !== null
        ? `${policyTier.toUpperCase()} ${score}/100`
        : policyTier
        ? policyTier.toUpperCase()
        : 'AUDITED';

    const aiSvg = renderBadgeSvg({
      label: isVerifiedOwner ? 'PULSE AI VERIFIED ✓' : 'PULSE AI POLICY',
      value: aiValue,
      brandColor: aiColor,
      theme,
    });

    return new NextResponse(aiSvg, {
      headers: {
        'Content-Type': 'image/svg+xml; charset=utf-8',
        'Cache-Control': 'public, max-age=3600, s-maxage=3600, stale-while-revalidate=86400',
        'Access-Control-Allow-Origin': '*',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  }

  const label = isVerifiedOwner ? 'PULSE VERIFIED ✓' : 'PULSE RANK';
  const rankVal = site
    ? site.rank
    : typeof domainProfile?.tranco_rank === 'number'
    ? domainProfile.tranco_rank
    : typeof domainProfile?.opr_rank === 'number'
    ? domainProfile.opr_rank
    : null;
  const rawBaseline = site ? site.baseline : String(domainProfile?.baseline ?? '');
  const baselineMetric = rawBaseline && rawBaseline !== '< 2.5K / mo' ? rawBaseline.split(' ')[0] : '';
  const value = rankVal
    ? baselineMetric
      ? `#${rankVal} (${baselineMetric})`
      : `#${rankVal}`
    : isVerifiedOwner
    ? 'Verified Owner'
    : 'Audited';

  const brandColor = isVerifiedOwner
    ? '#10b981'
    : site?.color && site.color.trim()
    ? site.color.trim()
    : typeof domainProfile?.color === 'string' && domainProfile.color.trim()
    ? domainProfile.color.trim()
    : '#3b82f6';

  const svg = renderBadgeSvg({
    label,
    value,
    brandColor,
    theme,
  });

  return new NextResponse(svg, {
    headers: {
      'Content-Type': 'image/svg+xml; charset=utf-8',
      'Cache-Control': 'public, max-age=3600, s-maxage=3600, stale-while-revalidate=86400',
      'Access-Control-Allow-Origin': '*',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}
