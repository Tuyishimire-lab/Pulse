"""
ai_policy_scanner.py - Daily AI Crawler Policy & llms.txt Observatory Scanner

Audits indexed domains for:
  - RFC 9309 robots.txt allow/disallow directives across 9 major AI crawlers
  - /llms.txt and /llms-full.txt specification adoption (with soft-404 HTML rejection)
  - Composite AI openness score (0-100) and policy tier (Open/Selective/Restrictive/Unknown)
  - SHA-256 rules_hash diffing to emit granular changelog records on policy shifts
"""

from __future__ import annotations

import asyncio
import hashlib
import json
from typing import Any

import httpx

TRACKED_AI_BOTS: list[str] = [
    "GPTBot",
    "OAI-SearchBot",
    "ClaudeBot",
    "PerplexityBot",
    "Google-Extended",
    "Meta-ExternalAgent",
    "Applebot-Extended",
    "CCBot",
    "Amazonbot",
]

BOT_WEIGHTS_DEFAULT = 1.0
STATUS_SCORES: dict[str, float] = {
    "allowed": 1.0,
    "partial": 0.5,
    "blocked": 0.0,
}

HTML_PREFIX_MARKERS = ("<!doctype html", "<html", "<head", "<body")
MAX_BODY_BYTES = 65_536


def _strip_comment(line: str) -> str:
    idx = line.find("#")
    if idx != -1:
        line = line[:idx]
    return line.strip()


def _matches_root(pattern: str) -> bool:
    """Returns True when a robots.txt rule pattern applies to root '/'."""
    if not pattern:
        return False
    return pattern in ("/", "/*")


def _pattern_specificity(pattern: str) -> int:
    """RFC 9309 match specificity: length in octets."""
    return len(pattern)


def parse_robots_txt(robots_text: str) -> dict[str, str]:
    """
    Parses RFC 9309 robots.txt and returns a status per tracked AI bot:
      - 'blocked': root '/' is disallowed (bot-specific or wildcard '*').
      - 'partial': bot has an explicit bot-specific group with non-root Disallow rules while '/' stays allowed.
      - 'allowed': root '/' is allowed and no bot-specific path disallows restrict it.
    """
    text = (robots_text or "").lstrip("\ufeff")
    groups: list[tuple[list[str], list[tuple[str, str]]]] = []
    current_agents: list[str] = []
    current_rules: list[tuple[str, str]] = []
    in_rules = False

    for raw_line in text.splitlines():
        line = _strip_comment(raw_line)
        if not line or ":" not in line:
            continue
        field, value = line.split(":", 1)
        directive = field.strip().lower()
        val = value.strip()

        if directive == "user-agent":
            if in_rules:
                groups.append((current_agents, current_rules))
                current_agents = []
                current_rules = []
                in_rules = False
            agent = val.lower()
            if agent:
                current_agents.append(agent)
        elif directive in ("allow", "disallow"):
            in_rules = True
            current_rules.append((directive, val))

    if current_agents or current_rules:
        groups.append((current_agents, current_rules))

    # Merge rules per lowercased user-agent token (handles split duplicate groups cleanly)
    rules_by_agent: dict[str, list[tuple[str, str]]] = {}
    for agents, rules in groups:
        for agent in agents:
            rules_by_agent.setdefault(agent, []).extend(rules)

    def eval_rules(rules: list[tuple[str, str]], is_specific_group: bool) -> str:
        # RFC 9309 longest-match check for '/', ties broken in favor of Allow
        best_len = -1
        best_kind = "allow"
        allows: list[str] = []
        disallows: list[str] = []

        for kind, raw_pattern in rules:
            pattern = raw_pattern.strip()
            if kind == "disallow" and not pattern:
                # Empty Disallow: resets/allows everything
                continue
            if kind == "allow" and pattern:
                allows.append(pattern)
            elif kind == "disallow":
                disallows.append(pattern)
            if _matches_root(pattern):
                spec = _pattern_specificity(pattern)
                if spec > best_len or (spec == best_len and kind == "allow"):
                    best_len = spec
                    best_kind = kind

        if best_len >= 0 and best_kind == "disallow":
            return "blocked"

        active_disallows = [
            d for d in disallows
            if not any(d.startswith(a) and len(a) >= len(d) for a in allows)
        ]
        if is_specific_group and active_disallows:
            return "partial"

        return "allowed"

    wildcard_rules = rules_by_agent.get("*", [])
    results: dict[str, str] = {}
    for bot in TRACKED_AI_BOTS:
        bot_key = bot.lower()
        if bot_key in rules_by_agent:
            results[bot] = eval_rules(rules_by_agent[bot_key], is_specific_group=True)
        elif wildcard_rules:
            results[bot] = eval_rules(wildcard_rules, is_specific_group=False)
        else:
            results[bot] = "allowed"

    return results


def is_valid_llms_txt(status_code: int, content_type: str, body: str) -> bool:
    """
    Strictly validates /llms.txt and /llms-full.txt responses.
    Rejects non-200 HTTP statuses, HTML soft-404 pages, and empty stubs.
    """
    if status_code != 200:
        return False
    ct = (content_type or "").lower()
    if "text/html" in ct or "application/xhtml+xml" in ct:
        return False
    trimmed = (body or "").strip()
    if len(trimmed) < 20:
        return False
    prefix = trimmed[:256].lower()
    if any(marker in prefix for marker in HTML_PREFIX_MARKERS):
        return False
    return True


def compute_openness_score(
    bot_rules: dict[str, str],
    robots_status: int | None,
    llms_txt_present: bool,
) -> tuple[int, str]:
    """
    Computes composite 0-100 AI Openness Score and tier ('Open', 'Selective', 'Restrictive', 'Unknown').
    HTTP 401/403/429/5xx/0 responses on robots.txt return (0, 'Unknown') rather than guessing Open.
    """
    if (
        robots_status is None
        or robots_status in (0, 401, 403, 429)
        or robots_status >= 500
    ):
        return 0, "Unknown"

    total = 0.0
    any_non_blocked = False
    for bot in TRACKED_AI_BOTS:
        status = bot_rules.get(bot, "allowed")
        if status != "blocked":
            any_non_blocked = True
        total += STATUS_SCORES.get(status, 0.0)

    base = round((total / len(TRACKED_AI_BOTS)) * 90)
    score = max(0, min(100, base + (10 if llms_txt_present else 0)))

    if not any_non_blocked or score <= 30:
        tier = "Restrictive"
    elif score >= 80:
        tier = "Open"
    else:
        tier = "Selective"

    return score, tier


def compute_rules_hash(
    bot_rules: dict[str, str],
    llms_txt_present: bool,
    llms_full_present: bool,
) -> str:
    payload = {
        "bot_rules": {bot: bot_rules.get(bot, "allowed") for bot in sorted(TRACKED_AI_BOTS)},
        "llms_txt_present": bool(llms_txt_present),
        "llms_full_present": bool(llms_full_present),
    }
    encoded = json.dumps(payload, sort_keys=True, separators=(",", ":")).encode("utf-8")
    return hashlib.sha256(encoded).hexdigest()


def diff_policy(
    site_id: str,
    site_name: str,
    prev_row: dict[str, Any] | None,
    new_record: dict[str, Any],
) -> list[dict[str, str]]:
    """
    Compares a previous site_ai_policy row with a newly scanned record and emits
    granular diff entries whenever bot rules or llms.txt adoption change.
    Ignores transitions involving 'Unknown' probes to avoid false positives on transient WAF blocks.
    """
    if not prev_row:
        return []
    if prev_row.get("policy_tier") == "Unknown" or new_record.get("policy_tier") == "Unknown":
        return []
    if prev_row.get("rules_hash") == new_record.get("rules_hash"):
        return []

    raw_prev_rules = prev_row.get("bot_rules")
    if isinstance(raw_prev_rules, str):
        try:
            prev_rules = json.loads(raw_prev_rules)
        except json.JSONDecodeError:
            prev_rules = {}
    elif isinstance(raw_prev_rules, dict):
        prev_rules = raw_prev_rules
    else:
        prev_rules = {}

    new_rules = new_record.get("bot_rules") or {}
    changes: list[dict[str, str]] = []

    for bot in TRACKED_AI_BOTS:
        old_s = str(prev_rules.get(bot, "allowed"))
        new_s = str(new_rules.get(bot, "allowed"))
        if old_s != new_s:
            changes.append({
                "site_id": site_id,
                "target": bot,
                "previous_status": old_s,
                "new_status": new_s,
                "summary": f"{site_name} changed {bot} policy from {old_s} to {new_s}.",
            })

    prev_llms = bool(prev_row.get("llms_txt_present"))
    new_llms = bool(new_record.get("llms_txt_present"))
    if prev_llms != new_llms:
        changes.append({
            "site_id": site_id,
            "target": "llms.txt",
            "previous_status": "present" if prev_llms else "absent",
            "new_status": "present" if new_llms else "absent",
            "summary": f"{site_name} {'published' if new_llms else 'removed'} /llms.txt specification.",
        })

    prev_full = bool(prev_row.get("llms_full_present"))
    new_full = bool(new_record.get("llms_full_present"))
    if prev_full != new_full:
        changes.append({
            "site_id": site_id,
            "target": "llms-full.txt",
            "previous_status": "present" if prev_full else "absent",
            "new_status": "present" if new_full else "absent",
            "summary": f"{site_name} {'published' if new_full else 'removed'} /llms-full.txt specification.",
        })

    return changes


def _origin_from_url(url: str) -> str:
    clean = (url or "").strip().rstrip("/")
    if not clean.startswith(("http://", "https://")):
        clean = f"https://{clean}"
    parts = clean.split("/", 3)
    return "/".join(parts[:3])


async def _fetch_text_capped(client: httpx.AsyncClient, url: str) -> tuple[int, str, str]:
    try:
        async with client.stream("GET", url) as resp:
            chunks: list[bytes] = []
            read_bytes = 0
            async for chunk in resp.aiter_bytes():
                chunks.append(chunk)
                read_bytes += len(chunk)
                if read_bytes >= MAX_BODY_BYTES:
                    break
            body = b"".join(chunks)[:MAX_BODY_BYTES].decode("utf-8", errors="replace")
            return resp.status_code, resp.headers.get("content-type", ""), body
    except Exception:
        return 0, "", ""


async def _scan_single_site(
    client: httpx.AsyncClient,
    sem: asyncio.Semaphore,
    site: dict[str, Any],
) -> tuple[str, dict[str, Any]]:
    site_id = site["id"]
    origin = _origin_from_url(site["url"])
    robots_url = f"{origin}/robots.txt"
    llms_url = f"{origin}/llms.txt"
    llms_full_url = f"{origin}/llms-full.txt"

    async with sem:
        (r_status, _, r_body), (l_status, l_ct, l_body), (lf_status, lf_ct, lf_body) = await asyncio.gather(
            _fetch_text_capped(client, robots_url),
            _fetch_text_capped(client, llms_url),
            _fetch_text_capped(client, llms_full_url),
        )

    llms_present = is_valid_llms_txt(l_status, l_ct, l_body)
    llms_full_present = is_valid_llms_txt(lf_status, lf_ct, lf_body)

    if r_status == 200:
        bot_rules = parse_robots_txt(r_body)
    elif r_status == 404:
        # 404 robots.txt means no crawler exclusions exist
        bot_rules = {bot: "allowed" for bot in TRACKED_AI_BOTS}
    else:
        bot_rules = {}

    score, tier = compute_openness_score(bot_rules, r_status, llms_present)
    rules_hash = compute_rules_hash(bot_rules, llms_present, llms_full_present)

    return site_id, {
        "robots_status": r_status,
        "robots_url": robots_url,
        "llms_txt_present": 1 if llms_present else 0,
        "llms_txt_url": llms_url,
        "llms_full_present": 1 if llms_full_present else 0,
        "ai_openness_score": score,
        "policy_tier": tier,
        "bot_rules": bot_rules,
        "rules_hash": rules_hash,
    }


async def scan_all_ai_policies(
    sites: list[dict[str, Any]],
    concurrency: int = 12,
    timeout: float = 8.0,
) -> dict[str, dict[str, Any]]:
    """Concurrently audits all catalog sites for AI crawler robots.txt rules and llms.txt adoption."""
    sem = asyncio.Semaphore(concurrency)
    headers = {
        "User-Agent": "PulseTraffic-AIObservatory/1.0 (+https://www.pulstraffic.com/ai-index)",
        "Accept": "text/plain, text/markdown, */*;q=0.1",
    }
    async with httpx.AsyncClient(
        follow_redirects=True,
        timeout=httpx.Timeout(timeout),
        headers=headers,
    ) as client:
        tasks = [_scan_single_site(client, sem, site) for site in sites]
        pairs = await asyncio.gather(*tasks)
    return dict(pairs)
