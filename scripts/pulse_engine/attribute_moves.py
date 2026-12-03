"""
attribute_moves.py - Automated "Why It Moved" Telemetry Attribution Engine (Wave 4A + P0 Hardening)

Applies Wave 4 Turso schema DDL (site_move_events, watchlist_alerts, alert_deliveries,
verified_domains), synthesizes evidence-backed movement attributions by correlating:
  1. Recorded 7d rank shifts (`weekly_snapshots` / `site_history`)
  2. Wikipedia pageview attention spikes (`site_wiki_views`)
  3. Recent AI crawler robots.txt / llms.txt shifts (`site_ai_policy_changes`)
  4. Cloudflare Radar ASN outage annotations (when CLOUDFLARE_API_TOKEN is present)
And prunes `site_move_events` / `alert_deliveries` older than 30 days.
"""

from __future__ import annotations

import argparse
import json
import sys
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import httpx

root_dir = Path(__file__).resolve().parent.parent.parent
sys.path.insert(0, str(root_dir))

from scripts.pulse_engine.config import CLOUDFLARE_API_TOKEN, TURSO_AUTH_TOKEN, TURSO_DATABASE_URL
from scripts.pulse_engine.static_baselines import load_catalog
from scripts.pulse_engine.turso_client import TursoClient

WAVE4_DDL: list[tuple[str, list[Any] | None]] = [
    (
        """
        CREATE TABLE IF NOT EXISTS site_move_events (
          id TEXT PRIMARY KEY,
          site_id TEXT NOT NULL REFERENCES sites(id) ON DELETE CASCADE,
          detected_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
          timeframe TEXT NOT NULL DEFAULT '7d',
          direction TEXT NOT NULL,
          rank_delta INTEGER NOT NULL DEFAULT 0,
          category_tag TEXT NOT NULL,
          headline TEXT NOT NULL,
          evidence_summary TEXT NOT NULL,
          evidence_signals TEXT NOT NULL DEFAULT '[]',
          confidence TEXT NOT NULL DEFAULT 'medium'
        )
        """,
        None,
    ),
    (
        "CREATE INDEX IF NOT EXISTS idx_site_move_events_detected ON site_move_events(detected_at DESC)",
        None,
    ),
    (
        "CREATE INDEX IF NOT EXISTS idx_site_move_events_site ON site_move_events(site_id, detected_at DESC)",
        None,
    ),
    (
        """
        CREATE TABLE IF NOT EXISTS watchlist_alerts (
          id TEXT PRIMARY KEY,
          label TEXT NOT NULL,
          channel_type TEXT NOT NULL,
          webhook_url TEXT NOT NULL,
          watched_targets TEXT NOT NULL DEFAULT '[]',
          trigger_rank_delta INTEGER NOT NULL DEFAULT 3,
          trigger_ai_policy INTEGER NOT NULL DEFAULT 1,
          trigger_outage INTEGER NOT NULL DEFAULT 1,
          status TEXT NOT NULL DEFAULT 'active',
          secret_token TEXT NOT NULL,
          last_triggered_at TEXT,
          created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
        )
        """,
        None,
    ),
    (
        "CREATE INDEX IF NOT EXISTS idx_watchlist_alerts_status ON watchlist_alerts(status)",
        None,
    ),
    (
        """
        CREATE TABLE IF NOT EXISTS alert_deliveries (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          alert_id TEXT NOT NULL REFERENCES watchlist_alerts(id) ON DELETE CASCADE,
          event_type TEXT NOT NULL,
          payload_summary TEXT NOT NULL,
          http_status INTEGER,
          delivered_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
        )
        """,
        None,
    ),
    (
        "CREATE INDEX IF NOT EXISTS idx_alert_deliveries_alert ON alert_deliveries(alert_id, delivered_at DESC)",
        None,
    ),
    (
        """
        CREATE TABLE IF NOT EXISTS verified_domains (
          domain TEXT PRIMARY KEY,
          site_id TEXT,
          verification_token TEXT NOT NULL,
          method TEXT NOT NULL DEFAULT 'dns_txt',
          verified INTEGER NOT NULL DEFAULT 0,
          verified_at TEXT,
          created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
        )
        """,
        None,
    ),
    (
        "CREATE INDEX IF NOT EXISTS idx_verified_domains_verified ON verified_domains(verified, verified_at DESC)",
        None,
    ),
]


def compute_wiki_spike_pct(daily_views: list[Any] | None) -> float | None:
    """Compare last-7d mean pageviews against prior-21d baseline mean."""
    if not daily_views or len(daily_views) < 14:
        return None
    nums: list[float] = []
    for item in daily_views:
        if isinstance(item, dict) and isinstance(item.get("views"), (int, float)):
            nums.append(float(item["views"]))
        elif isinstance(item, (int, float)):
            nums.append(float(item))
    if len(nums) < 14:
        return None
    recent = nums[-7:]
    prior = nums[-28:-7] if len(nums) >= 21 else nums[:-7]
    if not prior:
        return None
    prior_mean = sum(prior) / len(prior)
    if prior_mean <= 0:
        return None
    recent_mean = sum(recent) / len(recent)
    pct = ((recent_mean - prior_mean) / prior_mean) * 100.0
    return round(pct, 1)


def fetch_cloudflare_outages_by_asn() -> dict[int, str]:
    """Fetch 7-day Cloudflare Radar outage annotations keyed by ASN (best-effort)."""
    if not CLOUDFLARE_API_TOKEN:
        return {}
    url = "https://api.cloudflare.com/client/v4/radar/annotations/outages?dateRange=7d&limit=25&format=json"
    headers = {
        "Authorization": f"Bearer {CLOUDFLARE_API_TOKEN}",
        "Accept": "application/json",
    }
    by_asn: dict[int, str] = {}
    try:
        with httpx.Client(timeout=10.0) as client:
            res = client.get(url, headers=headers)
            if res.status_code != 200:
                return {}
            data = res.json()
            annotations = (data.get("result") or {}).get("annotations") or []
            for ann in annotations:
                if not isinstance(ann, dict):
                    continue
                desc = str(
                    ann.get("description")
                    or ann.get("outage", {}).get("outageCause")
                    or "Cloudflare Radar disruption"
                ).strip()
                for raw_asn in ann.get("asns") or []:
                    try:
                        asn_int = int(raw_asn)
                        by_asn.setdefault(asn_int, desc[:120])
                    except (TypeError, ValueError):
                        continue
    except Exception:
        return {}
    return by_asn


def synthesize_move_event(
    site_id: str,
    site_name: str,
    current_rank: int,
    rank_delta: int,
    wiki_spike_pct: float | None,
    policy_summaries: list[str],
    date_key: str,
    outage_title: str | None = None,
) -> dict[str, Any] | None:
    """
    Synthesize a deterministic, evidence-cited attribution record when a site moved
    or had a corroborating telemetry event (outage, AI policy shift, or mindshare spike).
    """
    has_significant_rank = abs(rank_delta) >= 2
    has_wiki_spike = wiki_spike_pct is not None and abs(wiki_spike_pct) >= 20.0
    has_policy_shift = len(policy_summaries) > 0
    has_outage = bool(outage_title and outage_title.strip())

    if not (has_significant_rank or has_wiki_spike or has_policy_shift or has_outage):
        return None

    direction = (
        "up"
        if rank_delta > 0
        else "down"
        if rank_delta < 0
        else ("outage" if has_outage else ("policy" if has_policy_shift else "attention"))
    )

    signals: list[str] = []
    if has_outage and outage_title:
        signals.append(f"Radar outage annotation: {outage_title.strip()}")
    if has_significant_rank:
        verb = "climbed" if rank_delta > 0 else "dropped"
        signals.append(f"Rank {verb} {abs(rank_delta)} places to #{current_rank} (7d)")
    if has_wiki_spike and wiki_spike_pct is not None:
        sign = "+" if wiki_spike_pct >= 0 else ""
        signals.append(f"Wikipedia mindshare {sign}{wiki_spike_pct}% (7d vs baseline)")
    if has_policy_shift:
        signals.append(policy_summaries[0])

    evidence_count = (
        (1 if has_outage else 0)
        + (1 if has_significant_rank else 0)
        + (1 if has_wiki_spike else 0)
        + (1 if has_policy_shift else 0)
    )
    confidence = (
        "high"
        if evidence_count >= 2
        else ("medium" if has_outage or has_significant_rank or has_policy_shift else "low")
    )

    if has_outage:
        category_tag = "Outage / Incident"
        headline = f"{site_name} experienced network outage telemetry"
    elif has_policy_shift and (has_significant_rank or has_wiki_spike):
        category_tag = "Multi-Signal Shift"
        headline = f"{site_name} shifted with correlated AI policy update"
    elif has_policy_shift:
        category_tag = "AI Policy Shift"
        headline = f"{site_name} updated AI crawler directives"
    elif has_wiki_spike and wiki_spike_pct is not None and wiki_spike_pct > 0:
        category_tag = "Mindshare Surge"
        headline = f"{site_name} attention surged +{wiki_spike_pct}% in public interest"
    elif has_wiki_spike and wiki_spike_pct is not None:
        category_tag = "Mindshare Surge"
        headline = f"{site_name} public interest cooled ({wiki_spike_pct}%)"
    else:
        category_tag = "Rank Momentum"
        move_word = "gained" if rank_delta > 0 else "slipped"
        headline = f"{site_name} {move_word} {abs(rank_delta)} spots over 7 days"

    return {
        "id": f"{date_key}:{site_id}:7d",
        "site_id": site_id,
        "detected_at": f"{date_key}T12:00:00Z",
        "timeframe": "7d",
        "direction": direction,
        "rank_delta": int(rank_delta),
        "category_tag": category_tag,
        "headline": headline,
        "evidence_summary": " · ".join(signals),
        "evidence_signals": signals,
        "confidence": confidence,
    }


def _parse_snapshot_ranks(sites_data_raw: Any) -> dict[str, int]:
    data = sites_data_raw
    if isinstance(data, str):
        try:
            data = json.loads(data)
        except json.JSONDecodeError:
            return {}
    if not isinstance(data, list):
        return {}
    ranks: dict[str, int] = {}
    for item in data:
        if isinstance(item, dict) and item.get("id") and item.get("rank") is not None:
            ranks[str(item["id"])] = int(item["rank"])
    return ranks


def main() -> int:
    parser = argparse.ArgumentParser(description="Apply Wave 4 DDL and attribute 7d telemetry movements.")
    parser.add_argument("--dry-run", action="store_true", help="Compute attributions without writing to Turso")
    args = parser.parse_args()

    if not TURSO_DATABASE_URL or not TURSO_AUTH_TOKEN:
        print("[AttributeMoves] ERROR: TURSO_DATABASE_URL and TURSO_AUTH_TOKEN are required.")
        return 1

    client = TursoClient(TURSO_DATABASE_URL, TURSO_AUTH_TOKEN, timeout=30.0)
    print("[AttributeMoves] Ensuring Wave 4 Turso tables exist...")
    if not args.dry_run:
        client.batch(WAVE4_DDL, chunk_size=10)

    catalog = load_catalog()
    asns_by_site: dict[str, list[int]] = {
        str(s["id"]): [int(a) for a in (s.get("asn") or [])]
        for s in catalog.get("sites", [])
    }
    outages_by_asn = fetch_cloudflare_outages_by_asn()

    site_rows = client.execute("SELECT id, name, rank FROM sites ORDER BY rank ASC")
    snapshots = client.execute(
        "SELECT snapshot_date, sites_data FROM weekly_snapshots ORDER BY snapshot_date DESC LIMIT 3"
    )
    wiki_rows = client.execute("SELECT site_id, daily_views FROM site_wiki_views")
    policy_change_rows = client.execute(
        "SELECT site_id, summary, changed_at FROM site_ai_policy_changes ORDER BY changed_at DESC LIMIT 100"
    )

    prev_ranks: dict[str, int] = {}
    if len(snapshots) >= 2:
        prev_ranks = _parse_snapshot_ranks(snapshots[1].get("sites_data"))
    elif len(snapshots) == 1:
        prev_ranks = _parse_snapshot_ranks(snapshots[0].get("sites_data"))

    wiki_by_site: dict[str, list[Any]] = {}
    for w in wiki_rows:
        sid = str(w.get("site_id", ""))
        raw_views = w.get("daily_views")
        if isinstance(raw_views, str):
            try:
                raw_views = json.loads(raw_views)
            except json.JSONDecodeError:
                raw_views = []
        if sid and isinstance(raw_views, list):
            wiki_by_site[sid] = raw_views

    policy_by_site: dict[str, list[str]] = {}
    for p in policy_change_rows:
        sid = str(p.get("site_id", ""))
        summary = str(p.get("summary", "")).strip()
        if sid and summary:
            policy_by_site.setdefault(sid, []).append(summary)

    date_key = datetime.now(timezone.utc).date().isoformat()
    events: list[dict[str, Any]] = []
    for row in site_rows:
        sid = str(row["id"])
        name = str(row["name"])
        curr_rank = int(row["rank"])
        prev_rank = prev_ranks.get(sid, curr_rank)
        rank_delta = prev_rank - curr_rank
        wiki_spike = compute_wiki_spike_pct(wiki_by_site.get(sid))
        outage_title = next(
            (outages_by_asn[a] for a in asns_by_site.get(sid, []) if a in outages_by_asn),
            None,
        )
        ev = synthesize_move_event(
            site_id=sid,
            site_name=name,
            current_rank=curr_rank,
            rank_delta=rank_delta,
            wiki_spike_pct=wiki_spike,
            policy_summaries=policy_by_site.get(sid, []),
            date_key=date_key,
            outage_title=outage_title,
        )
        if ev is not None:
            events.append(ev)

    print(
        f"[AttributeMoves] Synthesized {len(events)} attributed events across {len(site_rows)} sites "
        f"(ASN outages matched={len(outages_by_asn)})."
    )
    if args.dry_run:
        for sample in events[:10]:
            print(f"  - {sample['site_id']}: [{sample['category_tag']}] {sample['headline']} ({sample['evidence_summary']})")
        return 0

    upsert_sql = """
        INSERT INTO site_move_events (
          id, site_id, detected_at, timeframe, direction, rank_delta,
          category_tag, headline, evidence_summary, evidence_signals, confidence
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          detected_at = excluded.detected_at,
          direction = excluded.direction,
          rank_delta = excluded.rank_delta,
          category_tag = excluded.category_tag,
          headline = excluded.headline,
          evidence_summary = excluded.evidence_summary,
          evidence_signals = excluded.evidence_signals,
          confidence = excluded.confidence
    """
    statements: list[tuple[str, list[Any] | None]] = [
        (
            upsert_sql,
            [
                ev["id"],
                ev["site_id"],
                ev["detected_at"],
                ev["timeframe"],
                ev["direction"],
                ev["rank_delta"],
                ev["category_tag"],
                ev["headline"],
                ev["evidence_summary"],
                json.dumps(ev["evidence_signals"]),
                ev["confidence"],
            ],
        )
        for ev in events
    ]
    if statements:
        client.batch(statements, chunk_size=50)

    # Prune records older than 30 days to keep Turso row counts lean
    client.batch(
        [
            ("DELETE FROM site_move_events WHERE detected_at < strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-30 days')", None),
            ("DELETE FROM alert_deliveries WHERE delivered_at < strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-30 days')", None),
        ],
        chunk_size=10,
    )

    count_rows = client.execute("SELECT COUNT(*) AS cnt FROM site_move_events")
    total_cnt = count_rows[0]["cnt"] if count_rows else 0
    print(f"[AttributeMoves] Done. Turso site_move_events count = {total_cnt}.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
