import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path

root_dir = Path(__file__).resolve().parent.parent.parent
sys.path.insert(0, str(root_dir))

from scripts.pulse_engine.config import TURSO_AUTH_TOKEN, TURSO_DATABASE_URL
from scripts.pulse_engine.turso_client import TursoClient

print("=" * 60)
print("PTI ENGINE: Database Janitor (Turso)")
print("=" * 60)

if not TURSO_DATABASE_URL or not TURSO_AUTH_TOKEN:
    print("[Janitor] Missing Turso credentials.")
    sys.exit(1)

db = TursoClient(TURSO_DATABASE_URL, TURSO_AUTH_TOKEN)


def run_janitor():
    print("[1/2] Pruning Site History (Older than 35 days)...")
    cutoff_date = (datetime.now(timezone.utc) - timedelta(days=35)).isoformat()

    try:
        stale_count_rows = db.execute(
            "SELECT COUNT(*) AS cnt FROM site_history WHERE recorded_at < ?",
            [cutoff_date],
        )
        stale_count = int((stale_count_rows[0] or {}).get("cnt", 0)) if stale_count_rows else 0

        if stale_count == 0:
            print("  No history records older than 35 days found. DB is clean.")
        else:
            print(f"  Found {stale_count} stale history records. Cleaning up...")
            db.execute("DELETE FROM site_history WHERE recorded_at < ?", [cutoff_date])
            print("  Stale history successfully purged.")
    except Exception as e:
        print(f"  Error accessing site_history: {e}")

    print("\n[2/2] Scanning for Dead Domains...")
    try:
        dead_sites = db.execute("SELECT id, rank, rate, url FROM sites WHERE rank >= 5000")

        if not dead_sites:
            print("  No dead sites found. All tracked sites are active.")
        else:
            print(f"  Found {len(dead_sites)} domains ranking >= 5000.")
            for site in dead_sites:
                print(f"    - {site['id']} (Rank {site['rank']}) -> Candidate for archival/deletion.")
    except Exception as e:
        print(f"  Error scanning sites: {e}")

    print("\nJanitor maintenance complete.")


if __name__ == "__main__":
    run_janitor()
