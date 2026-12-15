import { ImageResponse } from 'next/og';
import { BENCHMARK_PRESETS } from '../../lib/benchmarkCohort';
import { getSites } from '../../lib/getSites';
import { CURRENT_YEAR } from '../../lib/currentYear';

export const revalidate = 21600;
export const alt = `Cohort Benchmark Builder (${CURRENT_YEAR}) | Pulse`;
export const size = {
  width: 1200,
  height: 630,
};
export const contentType = 'image/png';

export default async function Image() {
  const sites = await getSites();
  const preset = BENCHMARK_PRESETS[0];
  const presetSites = preset.siteIds
    .map((id) => sites.find((s) => s.id === id))
    .filter((s): s is NonNullable<typeof s> => Boolean(s));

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
              PULSE BENCHMARK TERMINAL · MULTI-SITE ANALYTICS
            </div>
            <div style={{ display: 'flex', fontSize: '42px', fontWeight: 900, letterSpacing: '-1px' }}>
              {`Custom Cohort Benchmarks (${CURRENT_YEAR})`}
            </div>
          </div>
          <div
            style={{
              display: 'flex',
              padding: '10px 20px',
              borderRadius: '999px',
              background: 'rgba(130, 200, 229, 0.12)',
              border: '1px solid rgba(130, 200, 229, 0.35)',
              color: '#82c8e5',
              fontSize: '16px',
              fontWeight: 700,
            }}
          >
            2 – 8 PLATFORMS
          </div>
        </div>

        <div style={{ display: 'flex', gap: '16px' }}>
          {presetSites.map((s) => (
            <div
              key={s.id}
              style={{
                flex: 1,
                display: 'flex',
                flexDirection: 'column',
                padding: '20px',
                borderRadius: '16px',
                background: 'rgba(255,255,255,0.04)',
                border: '1px solid rgba(255,255,255,0.12)',
              }}
            >
              <div style={{ display: 'flex', fontSize: '14px', color: '#82c8e5', fontWeight: 700 }}>
                {`#${s.rank}`}
              </div>
              <div style={{ display: 'flex', fontSize: '22px', fontWeight: 800, marginTop: '6px' }}>
                {s.name}
              </div>
              <div style={{ display: 'flex', fontSize: '16px', color: '#94a3b8', marginTop: '8px' }}>
                {s.baseline}
              </div>
            </div>
          ))}
        </div>

        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '16px', color: '#94a3b8' }}>
          <span>Traffic Share · CrUX Core Web Vitals · Edge CDN · AI Crawler Policy</span>
          <span style={{ color: '#82c8e5', fontWeight: 700 }}>pulstraffic.com/benchmark</span>
        </div>
      </div>
    ),
    { ...size }
  );
}

