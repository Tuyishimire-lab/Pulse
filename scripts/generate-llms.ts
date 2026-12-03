import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { SITES, CATEGORIES } from '../src/app/data/sites';

const currentDir = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(currentDir, '..');

const header = `# Pulse - Comprehensive Platform Documentation

> The transparent, model-driven index of global web traffic, visitor velocities, and digital platform momentum.

Website: https://www.pulstraffic.com
Version: Pulse Traffic Index (PTI v2.1)
Monitored Catalog: ${SITES.length} Flagship Platforms + Top 2,500 Tranco Tier-2 Global Index

---

## 1. System Overview

Pulse (https://www.pulstraffic.com) tracks estimated global web traffic, visitor request rates (requests per second), and digital momentum for the world's most visited internet destinations. Rather than relying on intrusive consumer browser panels or third-party web scraping, Pulse utilizes a reproducible statistical and AI engine called the Pulse Traffic Index (PTI v1.2).

### Core Signals
1. Cloudflare Radar: Real-time DNS query velocity from Cloudflare 1.1.1.1 network telemetry.
2. Tranco Top Sites: Aggregated daily top ranking list combining Cisco Umbrella, Majestic, Farsight, and Google Chrome User Experience (CrUX) data.
3. Open PageRank: Logarithmic backlink authority score (0 to 10) validating structural domain presence.
4. Groq AI Momentum: Llama 3.3 70B contextual trend classification assigning dynamic momentum states (Surging, Growing, Stable, Cooling) weekly.
5. Google CrUX Core Web Vitals: Largest Contentful Paint (LCP), First Input Delay (FID), Cumulative Layout Shift (CLS), and Interaction to Next Paint (INP).

---

## 2. Mathematical Methodology and Rate Physics

### Traffic Estimation Formula
Base traffic estimation follows a Zipf power law anchored to verified macro traffic nodes (Google approximately 85 billion monthly visits):
- Base Monthly Visits = 85,000,000,000 / (Rank ^ 1.3)
- Authority Factor = 0.85 + (PageRank / 10.0) * 0.30
- Category Multipliers: Streaming (1.45x), Social Media (0.55x), Developer Tools (0.65x)
- Visit Velocity = Daily Visits / 86,400 seconds
- Exponential Smoothing Filter: (0.85 * Rate_prev) + (0.15 * Rate_new)

### Tiered Empirical Validation and Confidence Bounds
- Tier 1 (High Confidence, Ranks 1 to 15): Plus/minus 8% to 12% error margin. Verified against quarterly SEC filings, Wikimedia foundation server logs, and high-density Cloudflare Radar DNS telemetry.
- Tier 2 (Moderate Confidence, Ranks 16 to 50): Plus/minus 18% to 24% error margin. Stabilized by daily Tranco rankings and Open PageRank link authority.
- Tier 3 (Modeled Velocity, Ranks 51 to ${SITES.length}): Plus/minus 30% to 35% error margin. Growth-stage domains and developer platforms estimated through algorithmic backlink modeling and AI momentum vectors.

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
