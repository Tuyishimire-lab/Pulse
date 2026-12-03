import unittest

from scripts.pulse_engine.seed_global_index import (
    build_catalog_domain_map,
    build_global_domain_rows,
    calculate_zipf_monthly,
    format_baseline_py,
)


class TestSeedGlobalIndex(unittest.TestCase):
    def test_zipf_monotonic_decay(self) -> None:
        ranks = [1, 10, 100, 500, 1000, 2500]
        estimates = [calculate_zipf_monthly(r) for r in ranks]
        for idx in range(len(estimates) - 1):
            self.assertGreater(
                estimates[idx],
                estimates[idx + 1],
                f"Expected rank {ranks[idx]} > rank {ranks[idx + 1]}",
            )
        self.assertGreaterEqual(estimates[-1], 1_000)

    def test_format_baseline(self) -> None:
        self.assertEqual(format_baseline_py(85_000_000_000), "85.0B / mo")
        self.assertEqual(format_baseline_py(42_500_000), "42.5M / mo")
        self.assertEqual(format_baseline_py(125_000), "125.0K / mo")
        self.assertEqual(format_baseline_py(900), "900 / mo")

    def test_catalog_domain_mapping_links_flagships(self) -> None:
        catalog_map = build_catalog_domain_map()
        self.assertEqual(catalog_map.get("google.com"), "google")
        self.assertEqual(catalog_map.get("chatgpt.com"), "chatgpt")
        self.assertEqual(catalog_map.get("github.com"), "github")

    def test_build_global_domain_rows_sorts_and_links(self) -> None:
        catalog_map = build_catalog_domain_map()
        rows = build_global_domain_rows(
            {"weather.com": 1420, "google.com": 1, "github.com": 15, "unlisted-tier2-example.org": 2100},
            "2026-12-03",
            catalog_map,
        )
        self.assertEqual([r["tranco_rank"] for r in rows], [1, 15, 1420, 2100])
        self.assertEqual(rows[0]["catalog_site_id"], "google")
        self.assertEqual(rows[1]["catalog_site_id"], "github")
        # Ensure 'weather.com' is never corrupted by lstrip('www.')
        self.assertEqual(rows[2]["domain"], "weather.com")
        self.assertEqual(rows[2]["catalog_site_id"], "weather")
        self.assertIsNone(rows[3]["catalog_site_id"])
        self.assertGreater(rows[0]["estimated_rate"], rows[3]["estimated_rate"])


if __name__ == "__main__":
    unittest.main()
