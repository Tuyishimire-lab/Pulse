import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { SITES, CATEGORIES } from '../src/app/data/sites';

const currentDir = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(currentDir, '..');

const header = `# Pulse - Comprehensive Platform Documentation

> The transparent, model-driven index of global web traffic, visitor velocities, and digital platform momentum.

Website: https://www.pulstraffic.com
Version: Pulse Traffic Index (PTI v3.0)
Monitored Catalog: ${SITES.length} Flagship Platforms + Top 2,500 Tranco Tier-2 Global Index

---

## 1. System Overview

Pulse (https://www.pulstraffic.com) tracks estimated global web traffic, visitor request rates (requests per second), AI crawler policies, and edge infrastructure across the world's top web destinations using the Pulse Traffic Index (PTI v3.0).

### Core Signals
1. Tranco Top Sites (30-Day Composite): Aggregated ranking combining Cloudflare Radar, Cisco Umbrella, Majestic, Farsight, and Google CrUX; powers Engine v3 self-relative daily elasticity and our Tier-2 Top 2,500 index.
2. Cloudflare Radar: Country Top-100 domain distributions and ASN outage annotations feeding movement attribution.
3. Google CrUX Core Web Vitals & Edge Stack: Field LCP, INP, CLS, TTFB metrics plus CDN headers, HTTP/3 Alt-Svc, HSTS, and IPv6 telemetry.
4. RFC 9309 AI Policy & /llms.txt Probes: Daily allow/block matrices across 9 major AI crawlers with soft-404 HTML validation.
5. Open PageRank & Wikipedia Pageviews: Backlink authority fallback for long-tail domains and 7d attention spike attribution.

---

## 2. Mathematical Methodology and Rate Physics (Engine v3)

### Tier-1 Live Rank Adjustment (Ranks 1 to ${SITES.length})
- Self-relative Tranco elasticity compares each site against its own anchor rank on BASELINE_ANCHOR_DATE:
  factor = clamp((tranco_anchor / tranco_now) ^ 0.6, 0.85, 1.15)
- adjusted_monthly = curated_baseline * factor
- Visit Velocity = floor(adjusted_monthly / 2,628,000 seconds)
- 13 filing-backed hubs (Google, YouTube, Wikipedia, ChatGPT, Amazon, etc.) remain locked at factor = 1.0, as do child subdomains whose parent apex domain is already indexed.

### Tier-2 & On-Demand Zipf Estimator (Ranks 201+)
- alpha(r) = 0.92 + 0.012 * log10(max(10, r))
- monthly(r, category) = max(1000, round((85,000,000,000 / r ^ alpha(r)) * (category == 'dev' ? 0.40 : 1.0)))
- Validated out-of-sample across 156 Tranco-matched catalog domains (0.256 dex median log10 error, 54.5% within 2x factor).

### Tiered Empirical Confidence Bounds
- Tier 1 (High Confidence, Ranks 1 to 15): ±9% confidence bound. Anchored against SEC filings and Wikimedia telemetry.
- Tier 2 (Moderate Confidence, Ranks 16 to 50): ±21% confidence bound. Stabilized by Tranco self-relative elasticity.
- Tier 3 (Modeled Velocity, Ranks 51+): ±34% confidence bound. Rank-based extrapolation with higher sector variance.

---

## 3. Monitored Categories

${CATEGORIES.filter(c => c.id !== 'all').map(c => `- ${c.label} (ID: ${c.id})`).join('\n')}

---

## 4. Complete Catalog of Monitored Domains (${SITES.length} Websites)

| Rank | Name | Domain | Category | Monthly Baseline | Visit Velocity (req/s) |
|---|---|---|---|---|---|
${SITES.map(s => `| ${s.rank} | ${s.name} | ${s.url} | ${s.category} | ${s.baseline} | ${s.rate.toLocaleString()} |`).join('\n')}

---

## 5. Public APIs and Feeds

### Site Enrichment API
- Endpoint: GET https://www.pulstraffic.com/api/site-enrichment?domain={domain}
- Response: Core Web Vitals (CrUX), 30-day Wikipedia pageview history, and TLS / HSTS / DNSSEC security audit.

### Outage Monitoring API
- Endpoint: GET https://www.pulstraffic.com/api/outages
- Response: Active and resolved internet service disruptions, affected ASNs, and incident severity.

### Domain Traffic Estimator & Global Top 2,500 Explorer
- Web Explorer: https://www.pulstraffic.com/domain
- Shareable On-Demand Audit Dossiers: https://www.pulstraffic.com/domain/{hostname}
- Endpoints: GET https://www.pulstraffic.com/api/v1/domains and GET https://www.pulstraffic.com/api/v1/domains/{hostname} (legacy alias: GET /api/estimate-domain?url={domain})
- Response: Persistent traffic estimate, Tranco/OpenPageRank rank anchor, live RFC 9309 robots.txt AI crawler policy, /llms.txt check, and edge CDN stack.

### AI Crawler Policy & Edge Stack Index
- Web Observatory: https://www.pulstraffic.com/ai-index
- API Endpoint: GET https://www.pulstraffic.com/api/ai-index
- Response: Daily RFC 9309 robots.txt allow/block breakdown across 9 AI crawlers (GPTBot, OAI-SearchBot, ClaudeBot, PerplexityBot, Google-Extended, Meta-ExternalAgent, Applebot-Extended, CCBot, Amazonbot), /llms.txt adoption, changelog diffs, and CDN/HTTP/3/IPv6 edge stack fingerprints.

### Open REST API v1 & Remote MCP Server
- Developer Hub: https://www.pulstraffic.com/developers
- OpenAPI 3.1 Spec: https://www.pulstraffic.com/api/v1/openapi.json
- Remote MCP Endpoint (Streamable HTTP): https://www.pulstraffic.com/api/mcp
- Versioned Endpoints: /api/v1/sites, /api/v1/sites/{id}, /api/v1/domains, /api/v1/domains/{hostname}, /api/v1/events, /api/v1/benchmark?sites=..., /api/v1/ai-index, /api/v1/trending, /api/v1/countries/{code}
- MCP Tools (8): get_top_sites, get_site_profile, benchmark_cohort, get_ai_crawler_index, get_trending_movers, get_country_top_sites, audit_domain, get_movement_attributions
- Watchlist & Alerts: https://www.pulstraffic.com/watchlist (Slack, Discord & signed HMAC-SHA256 webhooks)
- Opt-In Domain Ownership Verification: https://www.pulstraffic.com/verify (DNS TXT, .well-known, HTML meta + PULSE VERIFIED SVG badge)
- Shareable Cohort Benchmarks: https://www.pulstraffic.com/benchmark?sites=chatgpt,claude,gemini,perplexity

### Search Engine Sitemap
- Location: https://www.pulstraffic.com/sitemap.xml
- Index: 700+ canonical routes covering site profiles, comparisons, country hubs, and weekly intelligence reports.

---

## 6. Ecosystem & AI Search Observability

### CiteRoute Platform
- URL: https://www.citeroute.com
- Description: Autonomous agent observability and Generative Engine Optimization (GEO) platform measuring entity citations across ChatGPT, Perplexity, Claude, and Gemini with machine-readable agent.json protocols.
`;

fs.writeFileSync(path.join(root, 'public', 'llms-full.txt'), header, 'utf8');
console.log(`Successfully generated public/llms-full.txt with ${SITES.length} sites.`);
