import { NextRequest, NextResponse } from 'next/server';
import { getOrAuditDomainProfile } from '@/lib/auditDomainLive';
import { cleanDomain, isValidPublicHostname } from '@/lib/domainAudit';

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const rawInput = searchParams.get('url') || searchParams.get('domain') || '';
  const forceRefresh = searchParams.get('refresh') === '1';

  if (!rawInput.trim()) {
    return NextResponse.json(
      { success: false, error: 'Domain or URL parameter is required' },
      { status: 400 }
    );
  }

  const domain = cleanDomain(rawInput);
  if (!isValidPublicHostname(rawInput)) {
    return NextResponse.json(
      { success: false, error: 'Invalid or non-public domain hostname' },
      { status: 400 }
    );
  }

  const profile = await getOrAuditDomainProfile(domain, { forceRefresh });
  if (!profile) {
    return NextResponse.json(
      { success: false, error: 'Could not audit domain' },
      { status: 400 }
    );
  }

  // Map internal source labels cleanly while keeping backward compatibility
  const legacySource =
    profile.source === 'flagship-catalog'
      ? 'catalog'
      : profile.source === 'tranco-tier2'
      ? 'tranco-calibrated'
      : profile.source === 'openpagerank-calibrated'
      ? 'openpagerank-calibrated'
      : 'unranked-emerging';

  return NextResponse.json({
    success: true,
    isKnown: Boolean(profile.flagshipSiteId),
    source: legacySource,
    domain: profile.domain,
    name: profile.name,
    category: profile.category,
    rank: profile.flagshipRank ?? profile.trancoRank ?? profile.oprRank,
    trancoRank: profile.trancoRank,
    pageRankScore: profile.pageRankScore,
    monthlyVisits: profile.estimatedMonthly,
    baselineRaw: profile.estimatedMonthly,
    baseline: profile.baseline,
    rate: profile.estimatedRate,
    logo: profile.logo,
    color: profile.color,
    glow: profile.glow,
    isUnranked: profile.isUnranked,
    profileUrl: `/domain/${profile.domain}`,
    flagshipSiteId: profile.flagshipSiteId,
    flagshipUrl: profile.flagshipSiteId ? `/sites/${profile.flagshipSiteId}` : null,
    aiPolicy: {
      robots_status: profile.robotsStatus,
      llms_txt_present: profile.llmsTxtPresent,
      llms_full_present: profile.llmsFullPresent,
      ai_openness_score: profile.aiOpennessScore,
      policy_tier: profile.policyTier,
      bot_rules: profile.botRules,
    },
    edgeStack: {
      cdn_provider: profile.cdnProvider,
      server_header: profile.serverHeader,
      http3_supported: profile.http3Supported,
      hsts_enabled: profile.hstsEnabled,
      ttfb_probe_ms: profile.ttfbProbeMs,
    },
    auditedAt: profile.auditedAt,
    cached: profile.cached,
  });
}
