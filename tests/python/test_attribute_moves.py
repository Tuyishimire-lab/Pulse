import unittest

from scripts.pulse_engine.attribute_moves import (
    compute_wiki_spike_pct,
    synthesize_move_event,
)


class TestAttributeMoves(unittest.TestCase):
    def test_compute_wiki_spike_pct(self) -> None:
        # 21 baseline days @ 1000, 7 recent days @ 1500 => +50.0%
        views = [1000] * 21 + [1500] * 7
        self.assertEqual(compute_wiki_spike_pct(views), 50.0)
        self.assertIsNone(compute_wiki_spike_pct([1000] * 5))

    def test_synthesize_multi_signal_shift(self) -> None:
        ev = synthesize_move_event(
            site_id="mistral",
            site_name="Mistral",
            current_rank=64,
            rank_delta=5,
            wiki_spike_pct=42.5,
            policy_summaries=["GPTBot changed allowed -> blocked"],
            date_key="2026-12-03",
        )
        self.assertIsNotNone(ev)
        assert ev is not None
        self.assertEqual(ev["category_tag"], "Multi-Signal Shift")
        self.assertEqual(ev["confidence"], "high")
        self.assertEqual(ev["direction"], "up")
        self.assertEqual(len(ev["evidence_signals"]), 3)

    def test_steady_site_without_signals_returns_none(self) -> None:
        ev = synthesize_move_event(
            site_id="google",
            site_name="Google",
            current_rank=1,
            rank_delta=0,
            wiki_spike_pct=3.2,
            policy_summaries=[],
            date_key="2026-12-03",
        )
        self.assertIsNone(ev)

    def test_outage_attribution(self) -> None:
        ev = synthesize_move_event(
            site_id="cloudflare",
            site_name="Cloudflare",
            current_rank=18,
            rank_delta=-2,
            wiki_spike_pct=None,
            policy_summaries=[],
            date_key="2026-12-03",
            outage_title="BGP route leak in US-East",
        )
        self.assertIsNotNone(ev)
        assert ev is not None
        self.assertEqual(ev["category_tag"], "Outage / Incident")
        self.assertEqual(ev["confidence"], "high")


if __name__ == "__main__":
    unittest.main()

