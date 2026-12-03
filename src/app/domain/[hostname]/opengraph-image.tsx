import { ImageResponse } from 'next/og';
import { getOrAuditDomainProfile } from '../../../lib/auditDomainLive';
import { cleanDomain, isValidPublicHostname } from '../../../lib/domainAudit';
import { executeWithTimeout, isTursoConfigured, rowToObject } from '../../../lib/turso';

export const runtime = 'nodejs';
export const alt = 'Pulse Live Domain Audit Scorecard';
export const size = {
  width: 1200,
  height: 630,
};
export const contentType = 'image/png';

export default async function Image({
  params,
}: {
  params: Promise<{ hostname: string }>;
}) {
  const { hostname } = await params;
  let decoded = hostname;
  try {
    decoded = decodeURIComponent(hostname);
  } catch {
    decoded = hostname;
  }

  const domain = cleanDomain(decoded);
  const valid = isValidPublicHostname(decoded);

  const [profile, verifiedRs] = valid
    ? await Promise.all([
        getOrAuditDomainProfile(domain),
        isTursoConfigured()
          ? executeWithTimeout(
              'SELECT verified FROM verified_domains WHERE domain = ? AND verified = 1 LIMIT 1',
              [domain],
              1500
            )
          : Promise.resolve(null),
      ])
    : [null, null];

  const isVerified = Boolean(verifiedRs && rowToObject(verifiedRs));
  const title = profile?.name ?? (domain || 'Domain Audit');
  const effectiveRank =
    profile?.flagshipRank ?? profile?.trancoRank ?? profile?.oprRank ?? null;
  const rankText = effectiveRank ? `#${effectiveRank.toLocaleString()}` : 'Unranked';
  const baselineText = profile?.baseline ?? '< 2.5K / mo';
  const cdnText = profile?.cdnProvider ?? 'Unknown';
  const aiText =
    profile && profile.policyTier !== 'Unknown'
      ? `${profile.policyTier} (${profile.aiOpennessScore}/100)`
      : 'WAF / Unknown';

  return new ImageResponse(
    (
      <div
        style={{
          background: 'linear-gradient(135deg, #0b1124 0%, #02020a 100%)',
          width: '100%',
          height: '100%',
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'space-between',
          fontFamily: 'system-ui, sans-serif',
          color: '#ffffff',
          padding: '52px 64px',
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
          <div style={{ display: 'flex', flexDirection: 'column' }}>
            <div
              style={{
                display: 'flex',
                fontSize: '14px',
                fontWeight: 800,
                color: '#82c8e5',
                letterSpacing: '2px',
                marginBottom: '10px',
              }}
            >
              PULSE LIVE DOMAIN INTELLIGENCE
            </div>
            <div style={{ display: 'flex', fontSize: '46px', fontWeight: 900, letterSpacing: '-1px' }}>
              {title}
            </div>
            <div style={{ display: 'flex', fontSize: '22px', color: '#82c8e5', marginTop: '4px' }}>
              {domain}
            </div>
          </div>

          <div
            style={{
              display: 'flex',
              padding: '10px 20px',
              borderRadius: '999px',
              background: isVerified ? 'rgba(16, 185, 129, 0.16)' : 'rgba(130, 200, 229, 0.12)',
              border: isVerified
                ? '1px solid rgba(16, 185, 129, 0.45)'
                : '1px solid rgba(130, 200, 229, 0.35)',
              color: isVerified ? '#34d399' : '#82c8e5',
              fontSize: '16px',
              fontWeight: 800,
            }}
          >
            {isVerified ? '✓ PULSE VERIFIED' : 'LIVE AUDIT'}
          </div>
        </div>

        <div style={{ display: 'flex', gap: '18px' }}>
          <div
            style={{
              flex: 1,
              display: 'flex',
              flexDirection: 'column',
              padding: '22px',
              borderRadius: '18px',
              background: 'rgba(255,255,255,0.04)',
              border: '1px solid rgba(255,255,255,0.12)',
            }}
          >
            <div style={{ display: 'flex', fontSize: '13px', color: '#94a3b8', fontWeight: 700 }}>
              GLOBAL RANK ANCHOR
            </div>
            <div style={{ display: 'flex', fontSize: '30px', fontWeight: 900, marginTop: '8px' }}>
              {rankText}
            </div>
          </div>

          <div
            style={{
              flex: 1,
              display: 'flex',
              flexDirection: 'column',
              padding: '22px',
              borderRadius: '18px',
              background: 'rgba(255,255,255,0.04)',
              border: '1px solid rgba(255,255,255,0.12)',
            }}
          >
            <div style={{ display: 'flex', fontSize: '13px', color: '#94a3b8', fontWeight: 700 }}>
              EST. MONTHLY VISITS
            </div>
            <div style={{ display: 'flex', fontSize: '30px', fontWeight: 900, marginTop: '8px', color: '#82c8e5' }}>
              {baselineText}
            </div>
          </div>

          <div
            style={{
              flex: 1,
              display: 'flex',
              flexDirection: 'column',
              padding: '22px',
              borderRadius: '18px',
              background: 'rgba(255,255,255,0.04)',
              border: '1px solid rgba(255,255,255,0.12)',
            }}
          >
            <div style={{ display: 'flex', fontSize: '13px', color: '#94a3b8', fontWeight: 700 }}>
              AI CRAWLER POLICY
            </div>
            <div style={{ display: 'flex', fontSize: '26px', fontWeight: 900, marginTop: '10px', color: '#34d399' }}>
              {aiText}
            </div>
          </div>

          <div
            style={{
              flex: 1,
              display: 'flex',
              flexDirection: 'column',
              padding: '22px',
              borderRadius: '18px',
              background: 'rgba(255,255,255,0.04)',
              border: '1px solid rgba(255,255,255,0.12)',
            }}
          >
            <div style={{ display: 'flex', fontSize: '13px', color: '#94a3b8', fontWeight: 700 }}>
              EDGE CDN STACK
            </div>
            <div style={{ display: 'flex', fontSize: '26px', fontWeight: 900, marginTop: '10px' }}>
              {cdnText}
            </div>
          </div>
        </div>

        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '16px', color: '#94a3b8' }}>
          <span>RFC 9309 AI Policy · /llms.txt · HTTP/3 · Tranco &amp; Zipf Telemetry</span>
          <span style={{ color: '#82c8e5', fontWeight: 700 }}>{`pulstraffic.com/domain/${domain}`}</span>
        </div>
      </div>
    ),
    { ...size }
  );
}

