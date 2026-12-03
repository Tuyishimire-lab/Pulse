import { NextRequest } from 'next/server';
import { getOrAuditDomainProfile } from '../../../../../lib/auditDomainLive';
import { apiV1Error, apiV1Json, apiV1Options } from '../../../../../lib/apiV1';
import { cleanDomain, isValidPublicHostname } from '../../../../../lib/domainAudit';

export const dynamic = 'force-dynamic';

export function OPTIONS() {
  return apiV1Options();
}

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ hostname: string }> }
) {
  const { hostname } = await context.params;
  let decoded = hostname;
  try {
    decoded = decodeURIComponent(hostname);
  } catch {
    decoded = hostname;
  }

  const domain = cleanDomain(decoded);
  if (!isValidPublicHostname(decoded)) {
    return apiV1Error(`Invalid or non-public domain hostname: '${hostname}'`, 400);
  }

  const forceRefresh = request.nextUrl.searchParams.get('refresh') === '1';
  const profile = await getOrAuditDomainProfile(domain, { forceRefresh });

  if (!profile) {
    return apiV1Error(`Unable to audit domain '${domain}'`, 400);
  }

  return apiV1Json(
    {
      domain: profile.domain,
      name: profile.name,
      category: profile.category,
      description: profile.description,
      source: profile.source,
      rank: {
        flagshipRank: profile.flagshipRank,
        flagshipSiteId: profile.flagshipSiteId,
        trancoRank: profile.trancoRank,
        openPageRankRank: profile.oprRank,
        openPageRankScore: profile.pageRankScore,
      },
      traffic: {
        estimatedMonthly: profile.estimatedMonthly,
        baseline: profile.baseline,
        ratePerSec: profile.estimatedRate,
        isUnranked: profile.isUnranked,
      },
      aiPolicy: {
        robotsStatus: profile.robotsStatus,
        llmsTxtPresent: profile.llmsTxtPresent,
        llmsFullPresent: profile.llmsFullPresent,
        aiOpennessScore: profile.aiOpennessScore,
        policyTier: profile.policyTier,
        botRules: profile.botRules,
      },
      edgeStack: {
        cdnProvider: profile.cdnProvider,
        serverHeader: profile.serverHeader,
        http3Supported: profile.http3Supported,
        hstsEnabled: profile.hstsEnabled,
        ttfbProbeMs: profile.ttfbProbeMs,
      },
      auditCount: profile.auditCount,
      auditedAt: profile.auditedAt,
      cached: profile.cached,
      profileUrl: `https://www.pulstraffic.com/domain/${profile.domain}`,
    },
    undefined,
    forceRefresh ? 0 : 1800
  );
}

