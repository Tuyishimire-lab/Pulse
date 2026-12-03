import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent.parent
sys.path.insert(0, str(ROOT))

from scripts.pulse_engine.ai_policy_scanner import (
    TRACKED_AI_BOTS,
    compute_openness_score,
    compute_rules_hash,
    diff_policy,
    is_valid_llms_txt,
    parse_robots_txt,
)
from scripts.pulse_engine.edge_fingerprint import (
    detect_cdn_provider,
    parse_edge_headers,
)


class TestAiPolicyScanner(unittest.TestCase):
    def test_robots_txt_wildcard_and_specific_override(self) -> None:
        robots = """
        # Block training scrapers globally
        User-agent: GPTBot
        Disallow: /

        User-agent: ClaudeBot
        Allow: /public/
        Disallow: /private/

        User-agent: OAI-SearchBot
        Disallow: /
        Allow: /

        User-agent: *
        Disallow: /admin/
        """
        rules = parse_robots_txt(robots)
        self.assertEqual(set(rules.keys()), set(TRACKED_AI_BOTS))
        self.assertEqual(rules["GPTBot"], "blocked")
        # Explicit group with /private/ disallow while / remains allowed -> partial
        self.assertEqual(rules["ClaudeBot"], "partial")
        # RFC 9309: Allow: / wins tie over Disallow: /
        self.assertEqual(rules["OAI-SearchBot"], "allowed")
        # Unspecified bots inherit wildcard '*', where /admin/ does not restrict root '/'
        self.assertEqual(rules["PerplexityBot"], "allowed")
        self.assertEqual(rules["CCBot"], "allowed")

    def test_robots_txt_wildcard_block_all(self) -> None:
        robots = "\ufeffUser-agent: *\nDisallow: /"
        rules = parse_robots_txt(robots)
        self.assertTrue(all(v == "blocked" for v in rules.values()))

    def test_llms_txt_rejects_soft_404_html(self) -> None:
        self.assertFalse(is_valid_llms_txt(404, "text/plain", "# Not Found"))
        self.assertFalse(
            is_valid_llms_txt(200, "text/html; charset=utf-8", "<html><body>404</body></html>")
        )
        self.assertFalse(
            is_valid_llms_txt(200, "text/plain", "<!DOCTYPE html><html><head></head></html>")
        )
        self.assertFalse(is_valid_llms_txt(200, "text/plain", "too short"))
        self.assertTrue(
            is_valid_llms_txt(
                200,
                "text/markdown; charset=utf-8",
                "# Stripe Docs\n\n> API documentation for AI coding agents.\n",
            )
        )

    def test_openness_score_and_waf_unknown(self) -> None:
        all_allowed = {bot: "allowed" for bot in TRACKED_AI_BOTS}
        score_open, tier_open = compute_openness_score(all_allowed, 200, llms_txt_present=True)
        self.assertEqual(score_open, 100)
        self.assertEqual(tier_open, "Open")

        score_waf, tier_waf = compute_openness_score({}, 403, llms_txt_present=False)
        self.assertEqual(score_waf, 0)
        self.assertEqual(tier_waf, "Unknown")

        mixed = {bot: ("blocked" if i < 4 else "allowed") for i, bot in enumerate(TRACKED_AI_BOTS)}
        score_sel, tier_sel = compute_openness_score(mixed, 200, llms_txt_present=False)
        self.assertEqual(tier_sel, "Selective")
        self.assertEqual(score_sel, 50)

        all_blocked = {bot: "blocked" for bot in TRACKED_AI_BOTS}
        score_res, tier_res = compute_openness_score(all_blocked, 200, llms_txt_present=False)
        self.assertEqual(score_res, 0)
        self.assertEqual(tier_res, "Restrictive")

    def test_policy_diff_generation(self) -> None:
        old_rules = {bot: "allowed" for bot in TRACKED_AI_BOTS}
        new_rules = {**old_rules, "ClaudeBot": "blocked"}

        prev_row = {
            "policy_tier": "Open",
            "bot_rules": old_rules,
            "llms_txt_present": 0,
            "llms_full_present": 0,
            "rules_hash": compute_rules_hash(old_rules, False, False),
        }
        new_record = {
            "policy_tier": "Open",
            "bot_rules": new_rules,
            "llms_txt_present": 1,
            "llms_full_present": 0,
            "rules_hash": compute_rules_hash(new_rules, True, False),
        }

        changes = diff_policy("nytimes", "NY Times", prev_row, new_record)
        self.assertEqual(len(changes), 2)
        targets = {c["target"]: c for c in changes}
        self.assertEqual(targets["ClaudeBot"]["new_status"], "blocked")
        self.assertEqual(targets["llms.txt"]["new_status"], "present")

        # Unknown transition must never emit noisy diffs
        unknown_record = {**new_record, "policy_tier": "Unknown"}
        self.assertEqual(diff_policy("nytimes", "NY Times", prev_row, unknown_record), [])


class TestEdgeFingerprint(unittest.TestCase):
    def test_cdn_provider_detection(self) -> None:
        self.assertEqual(detect_cdn_provider({"CF-RAY": "abc-IAD", "Server": "cloudflare"}), "Cloudflare")
        self.assertEqual(detect_cdn_provider({"X-Served-By": "cache-iad2123-IAD", "Via": "1.1 varnish"}), "Fastly")
        self.assertEqual(detect_cdn_provider({"X-Amz-Cf-Id": "xyz123", "Server": "AmazonS3"}), "Amazon CloudFront")
        self.assertEqual(detect_cdn_provider({"Server": "AkamaiGHost"}), "Akamai")
        self.assertEqual(detect_cdn_provider({"x-vercel-id": "iad1::abc"}), "Vercel")
        self.assertEqual(detect_cdn_provider({"Server": "gws", "Alt-Svc": 'h3=":443"; ma=2592000'}), "Google Cloud / GFE")
        self.assertEqual(detect_cdn_provider({"Server": "proxygen-bolt"}), "Meta Edge")
        self.assertEqual(detect_cdn_provider({"Server": "nginx"}), "Self-Hosted / Other")

    def test_parse_edge_headers(self) -> None:
        parsed = parse_edge_headers(
            {
                "Server": "cloudflare",
                "CF-Ray": "12345-LHR",
                "Alt-Svc": 'h3=":443"; ma=86400',
                "Strict-Transport-Security": "max-age=31536000",
            },
            ipv6_supported=True,
            ttfb_ms=42,
        )
        self.assertEqual(parsed["cdn_provider"], "Cloudflare")
        self.assertEqual(parsed["server_header"], "cloudflare")
        self.assertEqual(parsed["http3_supported"], 1)
        self.assertEqual(parsed["hsts_enabled"], 1)
        self.assertEqual(parsed["ipv6_supported"], 1)
        self.assertEqual(parsed["ttfb_probe_ms"], 42)


if __name__ == "__main__":
    unittest.main()

