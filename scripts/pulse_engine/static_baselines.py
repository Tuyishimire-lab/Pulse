"""
static_baselines.py - Single Source of Truth Loader for Site Traffic & Metadata

Loads the unified catalog from `data/catalog.json` (shared with Next.js / TypeScript
`src/app/data/sites.ts`) so both runtimes read identical baseline anchors, site IDs,
names, URLs, categories, colors, and logos with zero drift.

Rank is derived by sorting on monthly_visits descending - no separate rank field needed.
Rate (visits/sec) = monthly_visits // 2_628_000 (pure math, no model).

Engine v3: these curated values are the ANCHOR. The daily engine adjusts them (max ±15%)
by each site's Tranco rank movement since BASELINE_ANCHOR_DATE - see live_rank.py.
update_baselines.py bakes those adjustments in monthly and updates `data/catalog.json`.
"""

import json
from pathlib import Path

CATALOG_PATH: Path = Path(__file__).resolve().parent.parent.parent / "data" / "catalog.json"

# Seconds in a calendar month (30.4167 days)
SECONDS_PER_MONTH: int = 2_628_000


def load_catalog() -> dict:
    """Load the shared 200-site catalog JSON from `data/catalog.json`."""
    return json.loads(CATALOG_PATH.read_text(encoding="utf-8"))


_CATALOG: dict = load_catalog()

# Date (YYYY-MM-DD) the curated baselines were last calibrated.
# The daily engine measures Tranco rank movement relative to this date.
BASELINE_ANCHOR_DATE: str = str(_CATALOG["anchorDate"])

STATIC_BASELINES: dict[str, int] = {
    site["id"]: int(site["baselineRaw"])
    for site in _CATALOG["sites"]
}

SITE_META: dict[str, dict] = {
    site["id"]: {
        "name": site["name"],
        "url": site["url"],
        "category": site["category"],
        "color": site["color"],
        "glow": site["glow"],
        "logo": site["logo"],
    }
    for site in _CATALOG["sites"]
}


def get_rank_map() -> dict[str, int]:
    """
    Returns collision-free ranks derived by sorting on monthly visits descending.
    Sites with equal visits get a deterministic tiebreak via alphabetical site_id.
    """
    sorted_sites = sorted(
        STATIC_BASELINES.items(),
        key=lambda x: (-x[1], x[0]),  # primary: traffic DESC, secondary: id ASC
    )
    return {site_id: rank for rank, (site_id, _) in enumerate(sorted_sites, start=1)}


def get_baseline_str(monthly: int) -> str:
    """Format monthly visits as a human-readable string: '7.2B / mo'"""
    if monthly >= 1_000_000_000:
        return f"{monthly / 1_000_000_000:.1f}B / mo"
    if monthly >= 1_000_000:
        return f"{monthly / 1_000_000:.1f}M / mo"
    return f"{monthly / 1_000:.1f}K / mo"


def get_rate(monthly: int) -> int:
    """Pure math: visits per second = monthly / seconds_per_month"""
    return max(1, monthly // SECONDS_PER_MONTH)
