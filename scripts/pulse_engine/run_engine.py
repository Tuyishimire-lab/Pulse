"""
run_engine.py - Pulse Traffic Index Engine v3 (Live Rank)

Architecture:
  - baseline anchor      -> STATIC_BASELINES (curated, calibrated on BASELINE_ANCHOR_DATE)
  - live estimate        -> anchor x Tranco rank movement since the anchor date (max ±15%)
  - rank                 -> sites re-ranked daily by the live estimate
  - rate / baseline      -> derived from the live estimate (so rank and displayed numbers agree)

See live_rank.py for the formula and safeguards. If Tranco is unreachable, every factor is
1.0 and ranks fall back to the curated order - values are never simulated.

v3 changes vs v2.1:
  - rank is no longer frozen to the static file order
  - removed the CF-Radar rate modulator (it compared catalog rank with global rank, which are
    different scales, and biased most sites downward)
  - removed the Google Trends step (its output was computed but never stored)
  - site_history rows now include rank and share one recorded_at per run
"""

import json
import math
import sys
import uuid
from datetime import date, datetime, timezone
from pathlib import Path

root_dir = Path(__file__).resolve().parent.parent.parent
sys.path.insert(0, str(root_dir))

from scripts.pulse_engine.config import TURSO_AUTH_TOKEN, TURSO_DATABASE_URL
from scripts.pulse_engine.live_rank import compute_live, rank_by_value, resolve_tranco_domains
from scripts.pulse_engine.signals import fetch_cloudflare_outage_count, fetch_tranco_list
from scripts.pulse_engine.static_baselines import (
    BASELINE_ANCHOR_DATE,
    SITE_META,
    STATIC_BASELINES,
    get_baseline_str,
    get_rank_map,
    get_rate,
)
from scripts.pulse_engine.turso_client import TursoClient
from scripts.pulse_engine.validation import print_validation_report, run_validation

TRANCO_TOP_N = 100_000


def run_pulse_engine(run_validation_report: bool = True):
    print("=" * 60)
    print("Pulse Traffic Engine v3 (Live Rank)")
    print(f"anchor baselines <- STATIC_BASELINES (calibrated {BASELINE_ANCHOR_DATE})")
    print("live rank        <- anchor x Tranco movement since anchor (max ±15%)")
    print("=" * 60)

    if not TURSO_DATABASE_URL or not TURSO_AUTH_TOKEN:
        print("[Engine Error] Turso credentials missing. Check .env.local")
        return

    db = TursoClient(TURSO_DATABASE_URL, TURSO_AUTH_TOKEN)

    # ── 1. Current DB rows (urls for domain matching, previous rank for logging) ──
    print("[1/4] Fetching current DB rows from Turso...")
    db_sites = db.execute("SELECT id, url, rank, rate FROM sites")
    db_lookup: dict[str, dict] = {s["id"]: s for s in db_sites}
    print(f"  Found {len(db_sites)} rows in DB.")

    # ── 2. Tranco: latest list + the list at the baseline anchor date ───────────
    print("[2/4] Fetching Tranco lists (latest + anchor)...")
    tranco_now, now_date = fetch_tranco_list(date.today().isoformat(), TRANCO_TOP_N, search_days=3, direction=-1)
    tranco_anchor, anchor_date = fetch_tranco_list(BASELINE_ANCHOR_DATE, TRANCO_TOP_N, search_days=5, direction=+1)
    if not tranco_now or not tranco_anchor:
        print("  [Warning] Tranco unavailable - live adjustments disabled for this run (curated order kept).")
        tranco_now, tranco_anchor = {}, {}
    else:
        print(f"  Comparing Tranco {anchor_date} -> {now_date}")

    site_urls = {
        sid: (db_lookup.get(sid) or {}).get("url") or SITE_META.get(sid, {}).get("url", "")
        for sid in STATIC_BASELINES
    }
    tranco_domains = resolve_tranco_domains(site_urls)
    live = compute_live(STATIC_BASELINES, tranco_domains, tranco_now, tranco_anchor)
    live_values = {sid: v["adjusted"] for sid, v in live.items()}
    rank_map = rank_by_value(live_values)
    static_rank_map = get_rank_map()

    reasons: dict[str, int] = {}
    for v in live.values():
        reasons[v["reason"]] = reasons.get(v["reason"], 0) + 1
    moved = sum(1 for sid in rank_map if rank_map[sid] != static_rank_map[sid])
    print(f"  Signal coverage: {reasons}")
    print(f"  {moved} sites ranked differently from the curated order.")

    # ── 3. Write sites + one site_history snapshot ─────────────────────────────
    print("[3/4] Syncing all sites to Turso...")
    now_iso = datetime.now(timezone.utc).isoformat()
    google_live = live_values.get("google", STATIC_BASELINES.get("google", 85_000_000_000))
    google_rate = max(get_rate(google_live), 10)
    min_log = math.log10(3)
    max_log = math.log10(google_rate)
    updates_count = 0
    updated_sites = []
    site_statements: list[tuple[str, list]] = []
    history_statements: list[tuple[str, list]] = []

    for site_id in sorted(STATIC_BASELINES, key=lambda s: rank_map[s]):
        info = live[site_id]
        monthly = info["adjusted"]
        rank = rank_map[site_id]
        rate = get_rate(monthly)
        baseline_str = get_baseline_str(monthly)
        db_row = db_lookup.get(site_id, {})
        cur_log = math.log10(max(rate, 3))
        log_progress = max(8.0, min(100.0, round(((cur_log - min_log) / (max_log - min_log)) * 100.0, 1)))
        volatility = round((info["factor"] - 1.0) * 100.0, 2)

        if not db_row:
            meta = SITE_META.get(site_id, {})
            site_statements.append((
                """INSERT INTO sites (id, name, url, category, color, glow, logo, rank, baseline, baseline_raw, rate, progress, volatility, updated_at)
                   VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                   ON CONFLICT(id) DO UPDATE SET
                     rank = excluded.rank,
                     baseline = excluded.baseline,
                     baseline_raw = excluded.baseline_raw,
                     rate = excluded.rate,
                     progress = excluded.progress,
                     volatility = excluded.volatility,
                     updated_at = excluded.updated_at""",
                [
                    site_id,
                    meta.get("name", site_id.capitalize()),
                    meta.get("url", f"https://{site_id}.com"),
                    meta.get("category", "dev"),
                    meta.get("color", "#82c8e5"),
                    meta.get("glow", "rgba(130,200,229,0.15)"),
                    meta.get("logo", site_id[:2].upper()),
                    rank,
                    baseline_str,
                    monthly,
                    rate,
                    log_progress,
                    volatility,
                    now_iso,
                ],
            ))
            print(f"  [Warning] {site_id} was missing from DB; inserting with placeholder url - fix it in Turso.")
        else:
            site_statements.append((
                """UPDATE sites
                   SET rank = ?, baseline = ?, baseline_raw = ?, rate = ?, progress = ?, volatility = ?, updated_at = ?
                   WHERE id = ?""",
                [rank, baseline_str, monthly, rate, log_progress, volatility, now_iso, site_id],
            ))

        updates_count += 1
        prev = db_row.get("rank")
        move = f"{prev:>3}->{rank:<3}" if isinstance(prev, int) else f"new->{rank:<3}"
        tr = f"T {info['tranco_anchor']}->{info['tranco_now']}" if info["reason"] == "tranco" else info["reason"]
        print(f"  {site_id:18s} | {move} | {baseline_str:11s} | x{info['factor']:.3f} | {tr}")
        updated_sites.append({"id": site_id, "rank": rank, "rate": rate, "baseline": baseline_str})
        history_statements.append((
            """INSERT INTO site_history (id, site_id, recorded_at, rank, rate, volatility)
               VALUES (?, ?, ?, ?, ?, ?)""",
            [str(uuid.uuid4()), site_id, now_iso, rank, rate, volatility],
        ))

    try:
        db.batch(site_statements, chunk_size=100)
    except Exception as e:
        print(f"  X Failed to batch update sites: {e}")

    try:
        db.batch(history_statements, chunk_size=100)
        print(f"  site_history: wrote {len(history_statements)} rows at {now_iso}")
    except Exception as e:
        print(f"  [Warning] site_history insert failed: {e}")

    print()
    print(f"SUCCESS: Engine v3 updated {updates_count}/{len(STATIC_BASELINES)} sites.")

    # ── 4. Weekly snapshot ─────────────────────────────────────────────────────
    print("[4/4] Writing weekly snapshot to Turso...")
    try:
        now_utc = datetime.now(timezone.utc)
        iso_week = now_utc.isocalendar()
        week_slug = f"{iso_week.year}-w{str(iso_week.week).zfill(2)}"

        sites_data = []
        category_totals: dict[str, dict] = {}
        total_rate = 0
        for upd in updated_sites:
            sid = upd["id"]
            meta = SITE_META.get(sid, {})
            cat = meta.get("category", "general")
            sites_data.append({
                "id": sid,
                "name": meta.get("name", sid),
                "url": (db_lookup.get(sid) or {}).get("url", ""),
                "rank": upd["rank"],
                "rate": upd["rate"],
                "baseline": upd["baseline"],
                "category": cat,
                "color": meta.get("color", "#888"),
                "logo": meta.get("logo", sid[:2].upper()),
                "keywords": None,
            })
            total_rate += upd["rate"]
            category_totals.setdefault(cat, {"count": 0, "totalRate": 0})
            category_totals[cat]["count"] += 1
            category_totals[cat]["totalRate"] += upd["rate"]

        sites_data.sort(key=lambda s: s["rank"])
        db.execute(
            """INSERT INTO weekly_snapshots (week_slug, snapshot_date, sites_data, category_totals, total_rate, outage_count)
               VALUES (?, ?, ?, ?, ?, ?)
               ON CONFLICT(week_slug) DO UPDATE SET
                 snapshot_date = excluded.snapshot_date,
                 sites_data = excluded.sites_data,
                 category_totals = excluded.category_totals,
                 total_rate = excluded.total_rate,
                 outage_count = excluded.outage_count""",
            [
                week_slug,
                now_utc.isoformat(),
                json.dumps(sites_data),
                json.dumps(category_totals),
                total_rate,
                fetch_cloudflare_outage_count(),
            ],
        )
        print(f"  Snapshot written: {week_slug} ({len(sites_data)} sites, total_rate={total_rate}/s)")
    except Exception as e:
        print(f"  [Warning] Could not write weekly snapshot: {e}")

    if run_validation_report and updated_sites:
        try:
            print_validation_report(run_validation(updated_sites))
        except Exception as e:
            print(f"  [Warning] Ground-truth validation error: {e}")

    try:
        db.execute(
            """INSERT INTO sync_log (completed_at, sites_count, status, error_message)
               VALUES (?, ?, 'success', NULL)""",
            [datetime.now(timezone.utc).isoformat(), updates_count],
        )
    except Exception as e:
        print(f"  [Warning] Could not write sync_log: {e}")

    print("=" * 60)
    print("Pulse Engine v3 completed.")
    print("=" * 60)


if __name__ == "__main__":
    run_pulse_engine()
