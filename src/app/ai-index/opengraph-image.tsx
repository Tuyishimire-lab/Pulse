import { ImageResponse } from 'next/og';
import { getAiPolicyIndex } from '../../lib/getAiPolicyIndex';
import { CURRENT_YEAR } from '../../lib/currentYear';

export const revalidate = 21600;
export const alt = `AI Crawler Policy & Edge Stack Index (${CURRENT_YEAR}) | Pulse`;
export const size = {
  width: 1200,
  height: 630,
};
export const contentType = 'image/png';

export default async function Image() {
  const { summary } = await getAiPolicyIndex();
  const topBots = summary.botStats.slice(0, 4);
  const topCdn = summary.cdnShare[0];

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
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <div style={{ display: 'flex', flexDirection: 'column' }}>
            <div
              style={{
                display: 'flex',
                fontSize: '14px',
                fontWeight: 800,
                color: '#82c8e5',
                letterSpacing: '2px',
                marginBottom: '8px',
              }}
            >
              PULSE OPEN WEB OBSERVATORY · DAILY AUDIT
            </div>
            <div style={{ display: 'flex', fontSize: '42px', fontWeight: 900, letterSpacing: '-1px' }}>
              {`AI Crawler & Edge Stack Index (${CURRENT_YEAR})`}
            </div>
          </div>

          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              padding: '10px 20px',
              borderRadius: '999px',
              background: 'rgba(130, 200, 229, 0.12)',
              border: '1px solid rgba(130, 200, 229, 0.35)',
              color: '#82c8e5',
              fontSize: '16px',
              fontWeight: 700,
            }}
          >
            {`${summary.knownPolicyCount || summary.totalCatalogCount} SITES AUDITED`}
          </div>
        </div>

        <div style={{ display: 'flex', gap: '24px' }}>
          <div
            style={{
              flex: 1,
              display: 'flex',
              flexDirection: 'column',
              padding: '24px',
              borderRadius: '18px',
              background: 'rgba(244, 63, 94, 0.08)',
              border: '1px solid rgba(244, 63, 94, 0.25)',
            }}
          >
            <div style={{ display: 'flex', fontSize: '14px', color: '#fda4af', fontWeight: 700 }}>
              TRAINING BOT BLOCK RATE
            </div>
            <div style={{ display: 'flex', fontSize: '46px', fontWeight: 900, marginTop: '8px' }}>
              {`${summary.trainingBlockRatePct.toFixed(1)}%`}
            </div>
          </div>

          <div
            style={{
              flex: 1,
              display: 'flex',
              flexDirection: 'column',
              padding: '24px',
              borderRadius: '18px',
              background: 'rgba(16, 185, 129, 0.08)',
              border: '1px solid rgba(16, 185, 129, 0.25)',
            }}
          >
            <div style={{ display: 'flex', fontSize: '14px', color: '#6ee7b7', fontWeight: 700 }}>
              SEARCH BOT ALLOW RATE
            </div>
            <div style={{ display: 'flex', fontSize: '46px', fontWeight: 900, marginTop: '8px' }}>
              {`${summary.searchAllowRatePct.toFixed(1)}%`}
            </div>
          </div>

          <div
            style={{
              flex: 1,
              display: 'flex',
              flexDirection: 'column',
              padding: '24px',
              borderRadius: '18px',
              background: 'rgba(255, 255, 255, 0.04)',
              border: '1px solid rgba(255, 255, 255, 0.12)',
            }}
          >
            <div style={{ display: 'flex', fontSize: '14px', color: '#94a3b8', fontWeight: 700 }}>
              /llms.txt ADOPTION
            </div>
            <div style={{ display: 'flex', fontSize: '46px', fontWeight: 900, marginTop: '8px' }}>
              {`${summary.llmsTxtCount} sites`}
            </div>
          </div>
        </div>

        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <div style={{ display: 'flex', gap: '20px', fontSize: '16px', color: '#cbd5e1' }}>
            {topBots.map((b) => (
              <div key={b.botId} style={{ display: 'flex', gap: '8px' }}>
                <span style={{ fontWeight: 700, color: '#ffffff' }}>{b.name}:</span>
                <span style={{ color: '#fb7185' }}>{`${b.blockRatePct.toFixed(0)}% blocked`}</span>
              </div>
            ))}
          </div>
          <div style={{ display: 'flex', fontSize: '16px', color: '#82c8e5', fontWeight: 700 }}>
            {topCdn ? `Top CDN: ${topCdn.provider} (${topCdn.sharePct.toFixed(0)}%)` : 'pulstraffic.com/ai-index'}
          </div>
        </div>
      </div>
    ),
    { ...size }
  );
}

