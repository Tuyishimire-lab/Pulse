"""
edge_fingerprint.py - Edge / CDN & Protocol Stack Fingerprinter

Probes indexed origins for:
  - CDN / Edge WAF provider (Cloudflare, Fastly, Akamai, Amazon CloudFront, Google Cloud / GFE,
    Vercel, Azure Front Door, Meta Edge, Self-Hosted / Other)
  - Edge Server header
  - HTTP/3 advertisement via Alt-Svc ('h3')
  - Strict-Transport-Security (HSTS)
  - IPv6 AAAA DNS reachability
  - Header TTFB probe latency (ms)
"""

from __future__ import annotations

import asyncio
import socket
import time
from typing import Any
from urllib.parse import urlparse

import httpx


def detect_cdn_provider(headers: dict[str, str]) -> str:
    """Identifies CDN or Edge proxy provider from case-insensitive HTTP response headers."""
    lower = {k.lower(): v for k, v in headers.items()}
    server = lower.get("server", "").lower()
    via = lower.get("via", "").lower()
    x_served_by = lower.get("x-served-by", "").lower()
    x_cache = lower.get("x-cache", "").lower()

    if "cf-ray" in lower or "cf-cache-status" in lower or "cloudflare" in server:
        return "Cloudflare"
    if "x-vercel-id" in lower or "vercel" in server:
        return "Vercel"
    if (
        "x-fastly-request-id" in lower
        or "fastly" in via
        or "fastly" in x_served_by
        or "cache-" in x_served_by
        or "varnish" in via
    ):
        return "Fastly"
    if (
        "x-amz-cf-id" in lower
        or "x-amz-cf-pop" in lower
        or "cloudfront" in via
        or "cloudfront" in x_cache
    ):
        return "Amazon CloudFront"
    if (
        "x-akamai-transformed" in lower
        or "akamai-grn" in lower
        or "akamaighost" in server
        or "akamai" in x_cache
    ):
        return "Akamai"
    if "x-azure-ref" in lower or "x-msedge-ref" in lower:
        return "Azure Front Door"
    if (
        server in ("gws", "sffe", "esf", "gfe", "ghs")
        or server.startswith("gws")
        or "1.1 google" in via
    ):
        return "Google Cloud / GFE"
    if "proxygen" in server or "x-fb-debug" in lower:
        return "Meta Edge"

    return "Self-Hosted / Other"


def parse_edge_headers(
    headers: dict[str, str],
    ipv6_supported: bool,
    ttfb_ms: int | None,
) -> dict[str, Any]:
    """Normalizes edge header and DNS capabilities into the Turso site_edge_stack row shape."""
    lower = {k.lower(): v for k, v in headers.items()}
    cdn_provider = detect_cdn_provider(headers)
    server_header = lower.get("server")
    if server_header:
        server_header = server_header.strip()[:80]

    alt_svc = lower.get("alt-svc", "").lower()
    http3_supported = 1 if ("h3=" in alt_svc or "h3-" in alt_svc or '"h3"' in alt_svc) else 0
    hsts_enabled = 1 if "strict-transport-security" in lower else 0

    return {
        "cdn_provider": cdn_provider,
        "server_header": server_header or None,
        "http3_supported": http3_supported,
        "hsts_enabled": hsts_enabled,
        "ipv6_supported": 1 if ipv6_supported else 0,
        "ttfb_probe_ms": ttfb_ms,
    }


async def _check_ipv6(host: str) -> bool:
    if not host:
        return False
    loop = asyncio.get_running_loop()
    try:
        res = await asyncio.wait_for(
            loop.getaddrinfo(host, 443, family=socket.AF_INET6, type=socket.SOCK_STREAM),
            timeout=3.0,
        )
        return len(res) > 0
    except Exception:
        return False


async def _probe_single_site(
    client: httpx.AsyncClient,
    sem: asyncio.Semaphore,
    site: dict[str, Any],
) -> tuple[str, dict[str, Any]]:
    site_id = site["id"]
    raw_url = (site.get("url") or "").strip()
    if not raw_url.startswith(("http://", "https://")):
        raw_url = f"https://{raw_url}"
    host = urlparse(raw_url).hostname or ""

    async with sem:
        headers_dict: dict[str, str] = {}
        ttfb_ms: int | None = None

        ipv6_task = asyncio.create_task(_check_ipv6(host))
        start = time.perf_counter()
        try:
            resp = await client.head(raw_url)
            if resp.status_code in (403, 405) and not resp.headers.get("server"):
                async with client.stream("GET", raw_url) as get_resp:
                    headers_dict = dict(get_resp.headers)
                    ttfb_ms = round((time.perf_counter() - start) * 1000)
            else:
                headers_dict = dict(resp.headers)
                ttfb_ms = round((time.perf_counter() - start) * 1000)
        except Exception:
            headers_dict = {}

        ipv6_supported = await ipv6_task

    if headers_dict:
        parsed = parse_edge_headers(headers_dict, ipv6_supported=ipv6_supported, ttfb_ms=ttfb_ms)
    else:
        parsed = {
            "cdn_provider": "Unknown",
            "server_header": None,
            "http3_supported": 0,
            "hsts_enabled": 0,
            "ipv6_supported": 1 if ipv6_supported else 0,
            "ttfb_probe_ms": None,
        }

    return site_id, parsed


async def scan_all_edge_stacks(
    sites: list[dict[str, Any]],
    concurrency: int = 12,
    timeout: float = 8.0,
) -> dict[str, dict[str, Any]]:
    """Concurrently fingerprints CDN, edge server, HTTP/3, HSTS, IPv6, and TTFB across all catalog sites."""
    sem = asyncio.Semaphore(concurrency)
    headers = {
        "User-Agent": "Mozilla/5.0 (compatible; PulseTraffic-EdgeProbe/1.0; +https://www.pulstraffic.com/ai-index)",
        "Accept": "text/html, */*;q=0.1",
    }
    async with httpx.AsyncClient(
        follow_redirects=True,
        timeout=httpx.Timeout(timeout),
        headers=headers,
    ) as client:
        tasks = [_probe_single_site(client, sem, site) for site in sites]
        pairs = await asyncio.gather(*tasks)
    return dict(pairs)

