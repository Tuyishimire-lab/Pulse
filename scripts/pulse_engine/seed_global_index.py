"""
seed_global_index.py - Tier 2 Global Top 2,500 Tranco Domain Index Seeder

Fetches the Top 2,500 domains from the Tranco 30-day aggregated ranking list,
computes monotonic Zipf traffic estimates + request velocity, links any domains
that belong to Pulse's 200 flagship platforms (`data/catalog.json`), ensures
the `global_domains` and `domain_profiles` Turso tables exist, and upserts the
directory into Turso.
"""

from __future__ import annotations

import argparse
import math
import sys
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

root_dir = Path(__file__).resolve().parent.parent.parent
sys.path.insert(0, str(root_dir))

from scripts.pulse_engine.config import TURSO_AUTH_TOKEN, TURSO_DATABASE_URL
from scripts.pulse_engine.signals import fetch_tranco_list, parse_domain
from scripts.pulse_engine.static_baselines import SECONDS_PER_MONTH, load_catalog
from scripts.pulse_engine.turso_client import TursoClient

WAVE3_DDL: list[tuple[str, list[Any] | None]] = [
    (
        """
        CREATE TABLE IF NOT EXISTS global_domains (
          domain TEXT PRIMARY KEY,
          tranco_rank INTEGER NOT NULL,
          estimated_monthly INTEGER NOT NULL,
          estimated_rate INTEGER NOT NULL,
          baseline TEXT NOT NULL,
          catalog_site_id TEXT,
          list_date TEXT NOT NULL,
          updated_at TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
        )
        """,
        None,
    ),
    (
        "CREATE INDEX IF NOT EXISTS idx_global_domains_rank ON global_domains(tranco_rank ASC)",
        None,
    ),
    (
        """
        CREATE TABLE IF NOT EXISTS domain_profiles (
          domain TEXT PRIMARY KEY,
          name TEXT NOT NULL,
          category TEXT NOT NULL DEFAULT 'web',
          description TEXT,
          tranco_rank INTEGER,
          opr_rank INTEGER,
          page_rank_score REAL,
          estimated_monthly INTEGER NOT NULL,
          estimated_rate INTEGER NOT NULL,
          baseline TEXT NOT NULL,
          is_unranked INTEGER NOT NULL DEFAULT 0,
          cdn_provider TEXT NOT NULL DEFAULT 'Unknown',
          server_header TEXT,
          http3_supported INTEGER NOT NULL DEFAULT 0,
          hsts_enabled INTEGER NOT NULL DEFAULT 0,
          ttfb_probe_ms INTEGER,
          robots_status INTEGER,
          llms_txt_present INTEGER NOT NULL DEFAULT 0,
          llms_full_present INTEGER NOT NULL DEFAULT 0,
          ai_openness_score INTEGER NOT NULL DEFAULT 0,
          policy_tier TEXT NOT NULL DEFAULT 'Unknown',
          bot_rules TEXT NOT NULL DEFAULT '{}',
          color TEXT NOT NULL DEFAULT '#82c8e5',
          logo TEXT NOT NULL DEFAULT '',
          audit_count INTEGER NOT NULL DEFAULT 1,
          audited_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
        )
        """,
        None,
    ),
    (
        "CREATE INDEX IF NOT EXISTS idx_domain_profiles_audited_at ON domain_profiles(audited_at DESC)",
        None,
    ),
]


def calculate_zipf_monthly(rank: int) -> int:
    """
    Calibrated monotonic Zipf power-law estimator matching Pulse's TypeScript estimator.
    """
    safe_rank = max(1, int(rank))
    alpha = 0.92 + (0.012 * math.log10(max(10, safe_rank)))
    visits = round(85_000_000_000 / (safe_rank ** alpha))
    return max(1_000, int(visits))


def format_baseline_py(monthly: int) -> str:
    """Format monthly visits cleanly: '42.1M / mo', '850.0K / mo', etc."""
    if monthly >= 1_000_000_000:
        return f"{monthly / 1_000_000_000:.1f}B / mo"
    if monthly >= 1_000_000:
        return f"{monthly / 1_000_000:.1f}M / mo"
    if monthly >= 1_000:
        return f"{monthly / 1_000:.1f}K / mo"
    return f"{monthly:,} / mo"


def build_catalog_domain_map(catalog: dict[str, Any] | None = None) -> dict[str, str]:
    """
    Maps cleaned catalog hostnames (and bare registrable hostnames when unambiguous)
    to their flagship Pulse site ID.
    """
    data = catalog if catalog is not None else load_catalog()
    mapping: dict[str, str] = {}
    for site in data.get("sites", []):
        site_id = str(site["id"]).strip()
        host = parse_domain(str(site.get("url", ""))).strip(".")
        if not host or not site_id:
            continue
        mapping[host] = site_id
        # Map registrable suffix if subdomain isn't multi-tenant like docs.google.com vs google.com
        parts = host.split(".")
        if len(parts) == 3 and parts[0] in ("open", "web", "store", "en", "mail", "news"):
            parent = ".".join(parts[1:])
            mapping.setdefault(parent, site_id)
    return mapping


def build_global_domain_rows(
    tranco_ranks: dict[str, int],
    list_date: str,
    catalog_map: dict[str, str],
) -> list[dict[str, Any]]:
    """Build normalized row dicts sorted by Tranco rank ascending."""
    ordered = sorted(tranco_ranks.items(), key=lambda kv: (kv[1], kv[0]))
    rows: list[dict[str, Any]] = []
    seen_domains: set[str] = set()
    for raw_domain, rank in ordered:
        domain = parse_domain(raw_domain).strip(".")
        if not domain or "." not in domain or domain in seen_domains:
            continue
        seen_domains.add(domain)
        monthly = calculate_zipf_monthly(rank)
        rate = max(1, round(monthly / SECONDS_PER_MONTH))
        baseline = format_baseline_py(monthly)
        catalog_site_id = catalog_map.get(domain)
        rows.append(
            {
                "domain": domain,
                "tranco_rank": int(rank),
                "estimated_monthly": monthly,
                "estimated_rate": rate,
                "baseline": baseline,
                "catalog_site_id": catalog_site_id,
                "list_date": list_date,
            }
        )
    return rows


def main() -> int:
    parser = argparse.ArgumentParser(description="Seed Turso Tier 2 Global Top 2,500 Tranco Index.")
    parser.add_argument("--limit", type=int, default=2500, help="Number of Tranco top domains to fetch (default 2500)")
    parser.add_argument("--dry-run", action="store_true", help="Fetch and build rows without writing to Turso")
    args = parser.parse_args()

    today_str = datetime.now(timezone.utc).date().isoformat()
    print(f"[GlobalIndex] Fetching Top {args.limit} Tranco domains (anchor date {today_str})...")
    tranco_ranks, list_date = fetch_tranco_list(today_str, top_n=args.limit, search_days=7, direction=-1)

    if not tranco_ranks or not list_date:
        print("[GlobalIndex] ERROR: Unable to fetch Tranco Top domains list.")
        return 1

    catalog_map = build_catalog_domain_map()
    rows = build_global_domain_rows(tranco_ranks, list_date, catalog_map)
    matched_flagship = sum(1 for r in rows if r["catalog_site_id"] is not None)
    print(
        f"[GlobalIndex] Built {len(rows)} rows from Tranco list {list_date} "
        f"({matched_flagship} linked to flagship catalog)."
    )

    if args.dry_run:
        for sample in rows[:10]:
            print(
                f"  #{sample['tranco_rank']:>4} {sample['domain']:<26} "
                f"{sample['baseline']:<12} flagship={sample['catalog_site_id']}"
            )
        return 0

    if not TURSO_DATABASE_URL or not TURSO_AUTH_TOKEN:
        print("[GlobalIndex] ERROR: TURSO_DATABASE_URL and TURSO_AUTH_TOKEN are required.")
        return 1

    client = TursoClient(TURSO_DATABASE_URL, TURSO_AUTH_TOKEN, timeout=30.0)
    print("[GlobalIndex] Ensuring Wave 3 Turso tables exist...")
    client.batch(WAVE3_DDL, chunk_size=10)

    now_iso = datetime.now(timezone.utc).isoformat()
    upsert_sql = """
        INSERT INTO global_domains (
          domain, tranco_rank, estimated_monthly, estimated_rate, baseline,
          catalog_site_id, list_date, updated_at
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(domain) DO UPDATE SET
          tranco_rank = excluded.tranco_rank,
          estimated_monthly = excluded.estimated_monthly,
          estimated_rate = excluded.estimated_rate,
          baseline = excluded.baseline,
          catalog_site_id = excluded.catalog_site_id,
          list_date = excluded.list_date,
          updated_at = excluded.updated_at
    """
    statements: list[tuple[str, list[Any] | None]] = [
        (
            upsert_sql,
            [
                r["domain"],
                r["tranco_rank"],
                r["estimated_monthly"],
                r["estimated_rate"],
                r["baseline"],
                r["catalog_site_id"],
                r["list_date"],
                now_iso,
            ],
        )
        for r in rows
    ]

    client.batch(statements, chunk_size=100)

    if len(rows) >= min(2000, args.limit):
        client.execute("DELETE FROM global_domains WHERE list_date != ?", [list_date])

    count_rows = client.execute("SELECT COUNT(*) AS cnt FROM global_domains")
    total_cnt = count_rows[0]["cnt"] if count_rows else 0
    print(f"[GlobalIndex] Seed complete. Turso global_domains row count = {total_cnt}.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
