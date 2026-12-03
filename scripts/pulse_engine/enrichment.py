"""
enrichment.py - Site Enrichment Pipeline v1.1

Fetches supplementary data for ALL tracked sites (from Supabase):
  1. Google CrUX (Core Web Vitals)
  2. Wikipedia Pageviews (brand interest proxy)
  3. SSL Labs + Mozilla Observatory (Security grading)

Designed to run daily after run_engine.py.
Each enrichment is independent and fault-tolerant.
A failure in one does not block the others.
"""

import argparse
import asyncio
import json
import os
import sys
import time
from datetime import datetime, timedelta, timezone
from pathlib import Path

import httpx

root_dir = Path(__file__).resolve().parent.parent.parent
sys.path.insert(0, str(root_dir))

from scripts.pulse_engine.ai_policy_scanner import diff_policy, scan_all_ai_policies
from scripts.pulse_engine.config import TURSO_AUTH_TOKEN, TURSO_DATABASE_URL
from scripts.pulse_engine.edge_fingerprint import scan_all_edge_stacks
from scripts.pulse_engine.static_baselines import SITE_META
from scripts.pulse_engine.turso_client import TursoClient

# ---------------------------------------------------------------------------
# Configuration
# ---------------------------------------------------------------------------
CRUX_API_KEY = os.getenv("GOOGLE_CRUX_API_KEY", "")
CRUX_ENDPOINT = "https://chromeuxreport.googleapis.com/v1/records:queryRecord"

# Map site IDs to their origin URLs for CrUX lookups
def get_origin(site_id: str) -> str:
    """Derive the HTTPS origin URL from the site ID."""
    ORIGIN_MAP = {
        "google": "https://www.google.com",
        "youtube": "https://www.youtube.com",
        "facebook": "https://www.facebook.com",
        "instagram": "https://www.instagram.com",
        "chatgpt": "https://chatgpt.com",
        "wikipedia": "https://en.wikipedia.org",
        "amazon": "https://www.amazon.com",
        "x": "https://x.com",
        "whatsapp": "https://web.whatsapp.com",
        "reddit": "https://www.reddit.com",
        "tiktok": "https://www.tiktok.com",
        "yahoo": "https://www.yahoo.com",
        "yandex": "https://yandex.com",
        "baidu": "https://www.baidu.com",
        "netflix": "https://www.netflix.com",
        "openai": "https://openai.com",
        "bing": "https://www.bing.com",
        "microsoft": "https://www.microsoft.com",
        "linkedin": "https://www.linkedin.com",
        "office": "https://www.office.com",
        "github": "https://github.com",
        "twitch": "https://www.twitch.tv",
        "weather": "https://weather.com",
        "pinterest": "https://www.pinterest.com",
        "claude": "https://claude.ai",
        "zoom": "https://zoom.us",
        "canva": "https://www.canva.com",
        "gemini": "https://gemini.google.com",
        "spotify": "https://open.spotify.com",
        "quora": "https://www.quora.com",
        "ebay": "https://www.ebay.com",
        "duckduckgo": "https://duckduckgo.com",
        "roblox": "https://www.roblox.com",
        "stackoverflow": "https://stackoverflow.com",
        "imgur": "https://imgur.com",
        "apple": "https://www.apple.com",
        "naver": "https://www.naver.com",
        "bilibili": "https://www.bilibili.com",
        "imdb": "https://www.imdb.com",
        "fandom": "https://www.fandom.com",
        "aliexpress": "https://www.aliexpress.com",
        "booking": "https://www.booking.com",
        "discord": "https://discord.com",
        "telegram": "https://web.telegram.org",
        "adobe": "https://www.adobe.com",
        "steam": "https://store.steampowered.com",
        "bbc": "https://www.bbc.com",
        "cnn": "https://www.cnn.com",
        "mailru": "https://mail.ru",
        "globo": "https://www.globo.com",
        "nytimes": "https://www.nytimes.com",
        "paypal": "https://www.paypal.com",
        "walmart": "https://www.walmart.com",
        "target": "https://www.target.com",
        "etsy": "https://www.etsy.com",
        "medium": "https://medium.com",
        "espn": "https://www.espn.com",
        "salesforce": "https://www.salesforce.com",
        "vimeo": "https://vimeo.com",
        "dropbox": "https://www.dropbox.com",
        "slack": "https://slack.com",
        "dailymail": "https://www.dailymail.co.uk",
        "coinbase": "https://www.coinbase.com",
        "binance": "https://www.binance.com",
        "investing": "https://www.investing.com",
        "tradingview": "https://www.tradingview.com",
        "bloomberg": "https://www.bloomberg.com",
        "huggingface": "https://huggingface.co",
        "midjourney": "https://www.midjourney.com",
        "wikihow": "https://www.wikihow.com",
        "merriamwebster": "https://www.merriam-webster.com",
        "accuweather": "https://www.accuweather.com",
        "shopify": "https://www.shopify.com",
        "bestbuy": "https://www.bestbuy.com",
        "ikea": "https://www.ikea.com",
        "indeed": "https://www.indeed.com",
        "nike": "https://www.nike.com",
        "craigslist": "https://www.craigslist.org",
        "patreon": "https://www.patreon.com",
        "soundcloud": "https://soundcloud.com",
        "hulu": "https://www.hulu.com",
        "disneyplus": "https://www.disneyplus.com",
        "max": "https://www.max.com",
        "deviantart": "https://www.deviantart.com",
        "ign": "https://www.ign.com",
        "theguardian": "https://www.theguardian.com",
        "reuters": "https://www.reuters.com",
        "forbes": "https://www.forbes.com",
        "techcrunch": "https://techcrunch.com",
        "wired": "https://www.wired.com",
        "robinhood": "https://robinhood.com",
        "stripe": "https://stripe.com",
        "speedtest": "https://www.speedtest.net",
        "vercel": "https://vercel.com",
        "netlify": "https://www.netlify.com",
        "npm": "https://www.npmjs.com",
        "gitlab": "https://gitlab.com",
        "docker": "https://www.docker.com",
        "stackexchange": "https://stackexchange.com",
        "wunderground": "https://www.wunderground.com",
        "airbnb": "https://www.airbnb.com",
        "uber": "https://www.uber.com",
        "figma": "https://www.figma.com",
        "threads": "https://www.threads.net",
        "notion": "https://www.notion.so",
        "cloudflare": "https://www.cloudflare.com",
        "linear": "https://linear.app",
        "kick": "https://kick.com",
        "perplexity": "https://www.perplexity.ai",
        "substack": "https://substack.com",
        "bsky": "https://bsky.app",
        "suno": "https://suno.com",
        "cursor": "https://www.cursor.com",
        "supabase": "https://supabase.com",
        "deepseek": "https://www.deepseek.com",
        "temu": "https://www.temu.com",
        "characterai": "https://character.ai",
        "shein": "https://www.shein.com",
        "elevenlabs": "https://elevenlabs.io",
        "poe": "https://poe.com",
        "replit": "https://replit.com",
        "mistral": "https://mistral.ai",
        "chess": "https://www.chess.com",
        "crunchyroll": "https://www.crunchyroll.com",
        "epicgames": "https://www.epicgames.com",
        "civitai": "https://civitai.com",
        "postman": "https://www.postman.com",
        "runwayml": "https://runwayml.com",
        "revolut": "https://www.revolut.com",
        "coinmarketcap": "https://coinmarketcap.com",
        "wise": "https://wise.com",
        "bybit": "https://www.bybit.com",
        "letterboxd": "https://letterboxd.com",
        "digitalocean": "https://www.digitalocean.com",
        "sentry": "https://sentry.io",
        "luma": "https://lumalabs.ai",
        "jira": "https://www.atlassian.com",
        "copilot": "https://copilot.microsoft.com",
        "grok": "https://grok.com",
        "notebooklm": "https://notebooklm.google",
        "leonardo": "https://leonardo.ai",
        "kling": "https://klingai.com",
        "ollama": "https://ollama.com",
        "v0": "https://v0.dev",
        "lovable": "https://lovable.dev",
        "bolt": "https://bolt.new",
        "you": "https://you.com",
        "aws": "https://aws.amazon.com",
        "wordpress": "https://wordpress.com",
        "wix": "https://www.wix.com",
        "godaddy": "https://www.godaddy.com",
        "squarespace": "https://www.squarespace.com",
        "namecheap": "https://www.namecheap.com",
        "datadog": "https://www.datadoghq.com",
        "grafana": "https://grafana.com",
        "render": "https://render.com",
        "railway": "https://railway.app",
        "vk": "https://vk.com",
        "weibo": "https://weibo.com",
        "snapchat": "https://www.snapchat.com",
        "tumblr": "https://www.tumblr.com",
        "line": "https://line.me",
        "nextdoor": "https://nextdoor.com",
        "mastodon": "https://joinmastodon.org",
        "mercadolibre": "https://www.mercadolibre.com",
        "rakuten": "https://www.rakuten.co.jp",
        "flipkart": "https://www.flipkart.com",
        "coupang": "https://www.coupang.com",
        "homedepot": "https://www.homedepot.com",
        "costco": "https://www.costco.com",
        "doordash": "https://www.doordash.com",
        "wayfair": "https://www.wayfair.com",
        "instacart": "https://www.instacart.com",
        "primevideo": "https://www.primevideo.com",
        "dailymotion": "https://www.dailymotion.com",
        "myanimelist": "https://myanimelist.net",
        "applemusic": "https://music.apple.com",
        "rottentomatoes": "https://www.rottentomatoes.com",
        "lichess": "https://lichess.org",
        "itchio": "https://itch.io",
        "foxnews": "https://www.foxnews.com",
        "cnbc": "https://www.cnbc.com",
        "washingtonpost": "https://www.washingtonpost.com",
        "wsj": "https://www.wsj.com",
        "theverge": "https://www.theverge.com",
        "arstechnica": "https://arstechnica.com",
        "chase": "https://www.chase.com",
        "fidelity": "https://www.fidelity.com",
        "schwab": "https://www.schwab.com",
        "coingecko": "https://www.coingecko.com",
        "klarna": "https://www.klarna.com",
        "kraken": "https://www.kraken.com",
        "brave": "https://search.brave.com",
        "seznam": "https://www.seznam.cz",
        "ecosia": "https://www.ecosia.org",
        "kagi": "https://kagi.com",
        "archive": "https://archive.org",
        "goodreads": "https://www.goodreads.com",
        "arxiv": "https://arxiv.org",
        "wolframalpha": "https://www.wolframalpha.com",
    }
    return ORIGIN_MAP.get(site_id, f"https://{site_id}.com")


# Map site IDs to Wikipedia article titles
WIKI_ARTICLE_MAP = {
    "google": "Google", "youtube": "YouTube", "facebook": "Facebook",
    "instagram": "Instagram", "chatgpt": "ChatGPT", "wikipedia": "Wikipedia",
    "amazon": "Amazon_(company)", "x": "Twitter", "whatsapp": "WhatsApp",
    "reddit": "Reddit", "tiktok": "TikTok", "yahoo": "Yahoo!",
    "yandex": "Yandex", "baidu": "Baidu", "netflix": "Netflix",
    "openai": "OpenAI", "bing": "Microsoft_Bing", "microsoft": "Microsoft",
    "linkedin": "LinkedIn", "github": "GitHub", "twitch": "Twitch_(service)",
    "pinterest": "Pinterest", "claude": "Claude_(language_model)",
    "zoom": "Zoom_(software)", "canva": "Canva",
    "gemini": "Gemini_(chatbot)", "spotify": "Spotify", "quora": "Quora",
    "ebay": "EBay", "duckduckgo": "DuckDuckGo", "roblox": "Roblox",
    "stackoverflow": "Stack_Overflow", "apple": "Apple_Inc.",
    "bilibili": "Bilibili", "imdb": "IMDb", "discord": "Discord",
    "telegram": "Telegram_(software)", "adobe": "Adobe_Inc.",
    "steam": "Steam_(service)", "bbc": "BBC", "cnn": "CNN",
    "nytimes": "The_New_York_Times", "paypal": "PayPal",
    "walmart": "Walmart", "etsy": "Etsy", "medium": "Medium_(website)",
    "espn": "ESPN", "dropbox": "Dropbox_(service)", "slack": "Slack_(software)",
    "coinbase": "Coinbase", "binance": "Binance", "bloomberg": "Bloomberg_L.P.",
    "huggingface": "Hugging_Face", "shopify": "Shopify",
    "airbnb": "Airbnb", "uber": "Uber", "figma": "Figma_(software)",
    "nike": "Nike,_Inc.", "stripe": "Stripe_(company)",
    "vercel": "Vercel", "gitlab": "GitLab", "docker": "Docker_(software)",
    "robinhood": "Robinhood_Markets", "notion": "Notion_(productivity_software)",
    "cloudflare": "Cloudflare", "hulu": "Hulu", "disneyplus": "Disney%2B",
    "perplexity": "Perplexity_AI", "cursor": "Cursor_(text_editor)",
    "supabase": "Supabase", "substack": "Substack",
    "deepseek": "DeepSeek", "temu": "Temu",
    "characterai": "Character.ai", "shein": "Shein",
    "elevenlabs": "ElevenLabs", "poe": "Poe_(chatbot)",
    "replit": "Replit", "mistral": "Mistral_AI",
    "chess": "Chess.com", "crunchyroll": "Crunchyroll",
    "epicgames": "Epic_Games", "postman": "Postman_(software)",
    "revolut": "Revolut", "coinmarketcap": "CoinMarketCap",
    "wise": "Wise_(company)", "bybit": "Bybit",
    "letterboxd": "Letterboxd", "digitalocean": "DigitalOcean",
    "sentry": "Sentry_(software)", "jira": "Jira_(software)",
    "accuweather": "AccuWeather", "aliexpress": "AliExpress",
    "bestbuy": "Best_Buy", "booking": "Booking.com",
    "bsky": "Bluesky_(social_network)", "civitai": "Civitai",
    "craigslist": "Craigslist", "dailymail": "Daily_Mail",
    "deviantart": "DeviantArt", "fandom": "Fandom_(website)",
    "forbes": "Forbes", "globo": "TV_Globo",
    "ign": "IGN_(website)", "ikea": "IKEA",
    "imgur": "Imgur", "indeed": "Indeed",
    "investing": "Investing.com", "kick": "Kick_(service)",
    "linear": "Linear_(company)", "luma": "Luma_AI",
    "mailru": "Mail.ru", "max": "Max_(streaming_service)",
    "merriamwebster": "Merriam-Webster", "midjourney": "Midjourney",
    "naver": "Naver_(corporation)", "netlify": "Netlify",
    "npm": "Npm", "office": "Microsoft_Office",
    "patreon": "Patreon", "reuters": "Reuters",
    "runwayml": "Runway_(company)", "salesforce": "Salesforce",
    "soundcloud": "SoundCloud", "speedtest": "Speedtest.net",
    "stackexchange": "Stack_Exchange", "suno": "Suno_AI",
    "target": "Target_Corporation", "techcrunch": "TechCrunch",
    "theguardian": "The_Guardian", "threads": "Threads_(social_network)",
    "tradingview": "TradingView", "vimeo": "Vimeo",
    "weather": "The_Weather_Channel", "wikihow": "WikiHow",
    "wired": "Wired_(magazine)", "wunderground": "Weather_Underground_(weather_service)",
    "copilot": "Microsoft_Copilot", "grok": "Grok_(chatbot)",
    "notebooklm": "NotebookLM", "leonardo": "Canva",
    "kling": "Kuaishou", "ollama": "Ollama",
    "v0": "Vercel", "lovable": "Lovable_(company)",
    "bolt": "StackBlitz", "you": "You.com",
    "aws": "Amazon_Web_Services", "wordpress": "WordPress.com",
    "wix": "Wix.com", "godaddy": "GoDaddy",
    "squarespace": "Squarespace", "namecheap": "Namecheap",
    "datadog": "Datadog", "grafana": "Grafana",
    "render": "Render_(company)", "railway": "Railway_(company)",
    "vk": "VK_(service)", "weibo": "Sina_Weibo",
    "snapchat": "Snapchat", "tumblr": "Tumblr",
    "line": "Line_(software)", "nextdoor": "Nextdoor",
    "mastodon": "Mastodon_(social_network)", "mercadolibre": "Mercado_Libre",
    "rakuten": "Rakuten", "flipkart": "Flipkart",
    "coupang": "Coupang", "homedepot": "The_Home_Depot",
    "costco": "Costco", "doordash": "DoorDash",
    "wayfair": "Wayfair", "instacart": "Instacart",
    "primevideo": "Amazon_Prime_Video", "dailymotion": "Dailymotion",
    "myanimelist": "MyAnimeList", "applemusic": "Apple_Music",
    "rottentomatoes": "Rotten_Tomatoes", "lichess": "Lichess",
    "itchio": "Itch.io", "foxnews": "Fox_News",
    "cnbc": "CNBC", "washingtonpost": "The_Washington_Post",
    "wsj": "The_Wall_Street_Journal", "theverge": "The_Verge",
    "arstechnica": "Ars_Technica", "chase": "JPMorgan_Chase",
    "fidelity": "Fidelity_Investments", "schwab": "Charles_Schwab_Corporation",
    "coingecko": "CoinGecko", "klarna": "Klarna",
    "kraken": "Kraken_(company)", "brave": "Brave_(web_browser)",
    "seznam": "Seznam.cz", "ecosia": "Ecosia",
    "kagi": "Kagi_(search_engine)", "archive": "Internet_Archive",
    "goodreads": "Goodreads", "arxiv": "ArXiv",
    "wolframalpha": "WolframAlpha",
}


# ---------------------------------------------------------------------------
# 1. Google CrUX - Core Web Vitals
# ---------------------------------------------------------------------------
def compute_cwv_grade(lcp_rating: str, inp_rating: str, cls_rating: str) -> str:
    """
    Compute a letter grade from CrUX metric ratings.
      A = all 3 'good'
      B = 2 'good'
      C = 1 'good' or all 'needs-improvement'
      D = 1+ 'poor'
      F = 2+ 'poor'
    """
    ratings = [lcp_rating, inp_rating, cls_rating]
    good_count = ratings.count("good")
    poor_count = ratings.count("poor")

    if good_count == 3:
        return "A"
    elif good_count == 2 and poor_count == 0:
        return "B"
    elif poor_count >= 2:
        return "F"
    elif poor_count == 1:
        return "D"
    else:
        return "C"


def get_metric_rating(percentile_ms: float, metric: str) -> str:
    """Classify a CrUX metric percentile into good/needs-improvement/poor."""
    thresholds = {
        "largest_contentful_paint": (2500, 4000),
        "interaction_to_next_paint": (200, 500),
        "cumulative_layout_shift": (0.1, 0.25),
    }
    good_threshold, poor_threshold = thresholds.get(metric, (2500, 4000))
    if percentile_ms <= good_threshold:
        return "good"
    elif percentile_ms <= poor_threshold:
        return "needs-improvement"
    else:
        return "poor"


def fetch_crux_for_site(client: httpx.Client, origin: str) -> dict | None:
    """Fetch CrUX data for a single origin. Returns parsed metrics or None."""
    if not CRUX_API_KEY:
        return None

    try:
        resp = client.post(
            f"{CRUX_ENDPOINT}?key={CRUX_API_KEY}",
            json={"origin": origin},
            timeout=10,
        )
        if resp.status_code == 404:
            return None  # No CrUX data for this origin
        resp.raise_for_status()
        data = resp.json()

        metrics = data.get("record", {}).get("metrics", {})
        result = {}

        for metric_key, db_key in [
            ("largest_contentful_paint", "lcp"),
            ("interaction_to_next_paint", "inp"),
            ("cumulative_layout_shift", "cls"),
        ]:
            metric_data = metrics.get(metric_key, {})
            p75 = metric_data.get("percentiles", {}).get("p75")
            if p75 is not None:
                result[f"{db_key}_p75"] = float(p75)
                result[f"{db_key}_rating"] = get_metric_rating(float(p75), metric_key)

        if "lcp_rating" in result and "inp_rating" in result and "cls_rating" in result:
            result["cwv_grade"] = compute_cwv_grade(
                result["lcp_rating"], result["inp_rating"], result["cls_rating"]
            )

        # Fetch form factor breakdown
        form_factors = {}
        for ff in ["DESKTOP", "PHONE"]:
            try:
                ff_resp = client.post(
                    f"{CRUX_ENDPOINT}?key={CRUX_API_KEY}",
                    json={"origin": origin, "formFactor": ff},
                    timeout=10,
                )
                if ff_resp.status_code == 200:
                    ff_metrics = ff_resp.json().get("record", {}).get("metrics", {})
                    ff_data = {}
                    for mk, dk in [
                        ("largest_contentful_paint", "lcp"),
                        ("interaction_to_next_paint", "inp"),
                        ("cumulative_layout_shift", "cls"),
                    ]:
                        p75 = ff_metrics.get(mk, {}).get("percentiles", {}).get("p75")
                        if p75 is not None:
                            ff_data[dk] = float(p75)
                    if ff_data:
                        form_factors[ff.lower()] = ff_data
            except Exception:
                pass

        if form_factors:
            result["form_factors"] = form_factors

        return result if result else None

    except httpx.HTTPStatusError as e:
        if e.response.status_code == 429:
            print("  [WARN] CrUX rate limited, pausing 30s...")
            time.sleep(30)
        return None
    except Exception as e:
        print(f"  [FAIL] CrUX error: {e}")
        return None


# ---------------------------------------------------------------------------
# 2. Wikipedia Pageviews
# ---------------------------------------------------------------------------
def fetch_wiki_views(client: httpx.Client, article: str) -> dict | None:
    """Fetch Wikipedia daily pageviews for last 60 days."""
    try:
        end = datetime.now(timezone.utc)
        start = end - timedelta(days=60)
        start_str = start.strftime("%Y%m%d")
        end_str = end.strftime("%Y%m%d")

        url = (
            f"https://wikimedia.org/api/rest_v1/metrics/pageviews/per-article/"
            f"en.wikipedia/all-access/all-agents/{article}/daily/{start_str}/{end_str}"
        )
        resp = client.get(url, timeout=10)
        if resp.status_code == 404:
            return None
        resp.raise_for_status()
        data = resp.json()

        items = data.get("items", [])
        if not items:
            return None

        # Split into current 30 days and previous 30 days
        recent_30 = items[-30:] if len(items) >= 30 else items
        prev_30 = items[:30] if len(items) >= 60 else items[:len(items)//2]

        daily_views = [
            {"date": item["timestamp"][:8], "views": item["views"]}
            for item in recent_30
        ]
        monthly_avg = sum(d["views"] for d in daily_views) // max(len(daily_views), 1)

        prev_avg = sum(item["views"] for item in prev_30) // max(len(prev_30), 1) if prev_30 else 0
        trend_pct = round(((monthly_avg - prev_avg) / max(prev_avg, 1)) * 100, 1) if prev_avg else 0

        return {
            "daily_views": daily_views,
            "monthly_avg": monthly_avg,
            "trend_pct": trend_pct,
        }

    except Exception as e:
        print(f"  [FAIL] Wiki error for {article}: {e}")
        return None


# ---------------------------------------------------------------------------
# 3. Security - SSL Labs + Mozilla Observatory
# ---------------------------------------------------------------------------
def fetch_ssl_grade(client: httpx.Client, domain: str) -> dict | None:
    """
    Fetch SSL grade from SSL Labs using cached results only.
    Does NOT trigger a new scan (fromCache=on, maxAge=72).
    """
    try:
        resp = client.get(
            "https://api.ssllabs.com/api/v3/analyze",
            params={"host": domain, "fromCache": "on", "maxAge": 72, "all": "done"},
            timeout=15,
        )
        if resp.status_code != 200:
            return None

        data = resp.json()
        status = data.get("status")

        if status == "READY":
            endpoints = data.get("endpoints", [])
            if endpoints:
                ep = endpoints[0]
                return {
                    "ssl_grade": ep.get("grade", "?"),
                    "ssl_protocol": ep.get("details", {}).get("protocols", [{}])[0].get("name", "TLS")
                        if ep.get("details", {}).get("protocols") else "TLS",
                }
        elif status == "DNS":
            # Not in cache -- don't wait, skip
            return None

        return None

    except Exception as e:
        print(f"  [FAIL] SSL Labs error for {domain}: {e}")
        return None


def fetch_observatory(client: httpx.Client, domain: str) -> dict | None:
    """
    Fetch Mozilla Observatory security headers grade.
    Uses hidden=true to avoid public listing, rescan=false to use cache.
    """
    try:
        # Start/retrieve scan
        resp = client.post(
            f"https://http-observatory.security.mozilla.org/api/v1/analyze?host={domain}",
            data={"hidden": "true", "rescan": "false"},
            timeout=15,
        )
        if resp.status_code != 200:
            return None

        data = resp.json()
        state = data.get("state")

        if state == "FINISHED":
            return {
                "obs_grade": data.get("grade", "?"),
                "obs_score": data.get("score", 0),
            }

        return None

    except Exception as e:
        print(f"  [FAIL] Observatory error for {domain}: {e}")
        return None


GRADE_SCORES = {"A+": 100, "A": 95, "A-": 90, "B": 80, "B+": 85, "B-": 75,
                "C": 65, "C+": 70, "C-": 60, "D": 50, "D+": 55, "D-": 45,
                "E": 35, "F": 20, "T": 10, "?": 0}


def compute_security_grade(ssl_grade: str | None, obs_grade: str | None) -> str:
    """Combine SSL + Observatory into a single letter grade (SSL 60%, Obs 40%)."""
    ssl_score = GRADE_SCORES.get(ssl_grade or "?", 0)
    obs_score = GRADE_SCORES.get(obs_grade or "?", 0)

    # If we only have one, use it as 100%
    if ssl_grade and not obs_grade:
        combined = ssl_score
    elif obs_grade and not ssl_grade:
        combined = obs_score
    else:
        combined = ssl_score * 0.6 + obs_score * 0.4

    if combined >= 95:
        return "A+"
    if combined >= 85:
        return "A"
    if combined >= 75:
        return "B"
    if combined >= 60:
        return "C"
    if combined >= 45:
        return "D"
    return "F"


# ---------------------------------------------------------------------------
# Main Pipeline
# ---------------------------------------------------------------------------
def run_enrichment(only_passes: set[str] | None = None, dry_run: bool = False):
    active_passes = only_passes or {"crux", "wiki", "security", "ai-policy", "edge"}
    print("=" * 70)
    print(f"  Site Enrichment Pipeline v1.2 -- {datetime.now(timezone.utc).isoformat()}")
    print(f"  Active passes: {', '.join(sorted(active_passes))}{' (DRY RUN)' if dry_run else ''}")
    print("=" * 70)

    if not TURSO_DATABASE_URL or not TURSO_AUTH_TOKEN:
        print("[ERROR] Missing Turso credentials. Aborting.")
        return

    db = TursoClient(TURSO_DATABASE_URL, TURSO_AUTH_TOKEN)

    # Fetch ALL site IDs, names, and canonical URLs from Turso
    sites_rows = db.execute("SELECT id, name, url FROM sites ORDER BY rank ASC")
    site_ids = [row["id"] for row in sites_rows]
    if not site_ids:
        print("[WARN] No sites found in Turso. Aborting.")
        return
    catalog_sites = [
        {
            "id": row["id"],
            "name": row.get("name") or SITE_META.get(row["id"], {}).get("name", row["id"]),
            "url": row.get("url") or SITE_META.get(row["id"], {}).get("url") or get_origin(row["id"]),
        }
        for row in sites_rows
    ]
    print(f"\n  Processing {len(site_ids)} sites...\n")

    crux_results = {}
    wiki_results = {}
    security_results = {}
    ai_policy_results = {}
    ai_policy_changes = []
    edge_results = {}

    with httpx.Client(
        headers={"User-Agent": "PulseTraffic-Enrichment/1.0 (https://pulstraffic.com)"},
        follow_redirects=True,
    ) as client:

        # -- Pass 1: CrUX --
        if "crux" in active_passes and CRUX_API_KEY:
            print("-- 1/5: Google CrUX (Core Web Vitals) --")
            batch_count = 0
            for i, sid in enumerate(site_ids):
                origin = get_origin(sid)
                result = fetch_crux_for_site(client, origin)
                if result:
                    crux_results[sid] = result
                    grade = result.get("cwv_grade", "?")
                    lcp = result.get("lcp_p75", "?")
                    print(f"  [OK] {sid:20s}  Grade: {grade}  LCP: {lcp}ms")
                else:
                    print(f"  [--] {sid:20s}  (no CrUX data)")

                batch_count += 1
                if batch_count >= 50:
                    print("    ... pausing 20s (rate limit)")
                    time.sleep(20)
                    batch_count = 0
                else:
                    time.sleep(0.3)  # ~3 req/s within batch

            print(f"  CrUX: {len(crux_results)}/{len(site_ids)} sites have data\n")
        elif "crux" in active_passes:
            print("-- 1/5: CrUX SKIPPED (no GOOGLE_CRUX_API_KEY) --\n")

        # -- Pass 2: Wikipedia --
        if "wiki" in active_passes:
            print("-- 2/5: Wikipedia Pageviews --")
            for sid in site_ids:
                article = WIKI_ARTICLE_MAP.get(sid)
                if not article:
                    continue
                result = fetch_wiki_views(client, article)
                if result:
                    wiki_results[sid] = {**result, "article_title": article}
                    print(f"  [OK] {sid:20s}  avg: {result['monthly_avg']:,}/day  trend: {result['trend_pct']:+.1f}%")
                else:
                    print(f"  [--] {sid:20s}  (no Wikipedia article)")
                time.sleep(0.1)

            print(f"  Wiki: {len(wiki_results)}/{len(site_ids)} sites have data\n")

        # -- Pass 3: Security --
        if "security" in active_passes:
            print("-- 3/5: Security (SSL Labs + Mozilla Observatory) --")
            for sid in site_ids:
                origin = get_origin(sid)
                domain = origin.replace("https://", "").replace("http://", "").rstrip("/")

                ssl_data = fetch_ssl_grade(client, domain)
                time.sleep(1)  # SSL Labs courtesy delay

                obs_data = fetch_observatory(client, domain)
                time.sleep(1)  # Observatory courtesy delay

                if ssl_data or obs_data:
                    combined = {}
                    if ssl_data:
                        combined.update(ssl_data)
                    if obs_data:
                        combined.update(obs_data)
                    combined["security_grade"] = compute_security_grade(
                        combined.get("ssl_grade"), combined.get("obs_grade")
                    )
                    security_results[sid] = combined
                    print(f"  [OK] {sid:20s}  SSL: {combined.get('ssl_grade', '?')}  Obs: {combined.get('obs_grade', '?')}  Combined: {combined['security_grade']}")
                else:
                    print(f"  [--] {sid:20s}  (no security data)")

            print(f"  Security: {len(security_results)}/{len(site_ids)} sites have data\n")

    # -- Pass 4: AI Crawler Policy & llms.txt --
    if "ai-policy" in active_passes:
        print("-- 4/5: AI Crawler Policy & llms.txt --")
        existing_policy_rows = {
            r["site_id"]: r
            for r in db.execute(
                "SELECT site_id, policy_tier, bot_rules, llms_txt_present, llms_full_present, rules_hash FROM site_ai_policy"
            )
        }
        ai_policy_results = asyncio.run(scan_all_ai_policies(catalog_sites))
        site_name_map = {s["id"]: s["name"] for s in catalog_sites}
        for sid, rec in ai_policy_results.items():
            ai_policy_changes.extend(
                diff_policy(sid, site_name_map.get(sid, sid), existing_policy_rows.get(sid), rec)
            )
        known_count = sum(1 for r in ai_policy_results.values() if r["policy_tier"] != "Unknown")
        llms_count = sum(1 for r in ai_policy_results.values() if r["llms_txt_present"])
        print(
            f"  AI Policy: {known_count}/{len(ai_policy_results)} resolved "
            f"| llms.txt: {llms_count} | policy diffs: {len(ai_policy_changes)}\n"
        )

    # -- Pass 5: Edge / CDN Stack Fingerprinting --
    if "edge" in active_passes:
        print("-- 5/5: Edge / CDN Stack Fingerprinting --")
        edge_results = asyncio.run(scan_all_edge_stacks(catalog_sites))
        resolved_edge = sum(1 for r in edge_results.values() if r["cdn_provider"] != "Unknown")
        print(f"  Edge Stack: {resolved_edge}/{len(edge_results)} resolved\n")

    if dry_run:
        print("[DRY RUN] Skipping Turso writes.")
        return

    # -- Write to Turso --
    now = datetime.now(timezone.utc).isoformat()

    # CrUX upserts
    if crux_results:
        print("Writing CrUX data to Turso...")
        stmts = []
        for sid, data in crux_results.items():
            stmts.append((
                """INSERT INTO site_webvitals (
                     site_id, lcp_p75, inp_p75, cls_p75, lcp_rating, inp_rating,
                     cls_rating, form_factors, cwv_grade, fetched_at
                   ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                   ON CONFLICT(site_id) DO UPDATE SET
                     lcp_p75 = excluded.lcp_p75,
                     inp_p75 = excluded.inp_p75,
                     cls_p75 = excluded.cls_p75,
                     lcp_rating = excluded.lcp_rating,
                     inp_rating = excluded.inp_rating,
                     cls_rating = excluded.cls_rating,
                     form_factors = excluded.form_factors,
                     cwv_grade = excluded.cwv_grade,
                     fetched_at = excluded.fetched_at""",
                [
                    sid,
                    data.get("lcp_p75"),
                    data.get("inp_p75"),
                    data.get("cls_p75"),
                    data.get("lcp_rating"),
                    data.get("inp_rating"),
                    data.get("cls_rating"),
                    json.dumps(data.get("form_factors", {})),
                    data.get("cwv_grade"),
                    now,
                ],
            ))
        try:
            db.batch(stmts, chunk_size=100)
        except Exception as e:
            print(f"  [FAIL] CrUX batch write failed: {e}")

    # Wiki upserts
    if wiki_results:
        print("Writing Wikipedia data to Turso...")
        stmts = []
        for sid, data in wiki_results.items():
            stmts.append((
                """INSERT INTO site_wiki_views (
                     site_id, article_title, daily_views, monthly_avg, trend_pct, fetched_at
                   ) VALUES (?, ?, ?, ?, ?, ?)
                   ON CONFLICT(site_id) DO UPDATE SET
                     article_title = excluded.article_title,
                     daily_views = excluded.daily_views,
                     monthly_avg = excluded.monthly_avg,
                     trend_pct = excluded.trend_pct,
                     fetched_at = excluded.fetched_at""",
                [
                    sid,
                    data["article_title"],
                    json.dumps(data["daily_views"]),
                    data["monthly_avg"],
                    data["trend_pct"],
                    now,
                ],
            ))
        try:
            db.batch(stmts, chunk_size=100)
        except Exception as e:
            print(f"  [FAIL] Wiki batch write failed: {e}")

    # Security upserts
    if security_results:
        print("Writing Security data to Turso...")
        stmts = []
        for sid, data in security_results.items():
            stmts.append((
                """INSERT INTO site_security (
                     site_id, ssl_grade, ssl_protocol, obs_grade, obs_score, security_grade, fetched_at
                   ) VALUES (?, ?, ?, ?, ?, ?, ?)
                   ON CONFLICT(site_id) DO UPDATE SET
                     ssl_grade = excluded.ssl_grade,
                     ssl_protocol = excluded.ssl_protocol,
                     obs_grade = excluded.obs_grade,
                     obs_score = excluded.obs_score,
                     security_grade = excluded.security_grade,
                     fetched_at = excluded.fetched_at""",
                [
                    sid,
                    data.get("ssl_grade"),
                    data.get("ssl_protocol"),
                    data.get("obs_grade"),
                    data.get("obs_score"),
                    data.get("security_grade"),
                    now,
                ],
            ))
        try:
            db.batch(stmts, chunk_size=100)
        except Exception as e:
            print(f"  [FAIL] Security batch write failed: {e}")

    # AI Policy upserts
    if ai_policy_results:
        print("Writing AI Policy data to Turso...")
        stmts = []
        for sid, data in ai_policy_results.items():
            stmts.append((
                """INSERT INTO site_ai_policy (
                     site_id, robots_status, robots_url, llms_txt_present, llms_txt_url,
                     llms_full_present, ai_openness_score, policy_tier, bot_rules, rules_hash, fetched_at
                   ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                   ON CONFLICT(site_id) DO UPDATE SET
                     robots_status = excluded.robots_status,
                     robots_url = excluded.robots_url,
                     llms_txt_present = excluded.llms_txt_present,
                     llms_txt_url = excluded.llms_txt_url,
                     llms_full_present = excluded.llms_full_present,
                     ai_openness_score = excluded.ai_openness_score,
                     policy_tier = excluded.policy_tier,
                     bot_rules = excluded.bot_rules,
                     rules_hash = excluded.rules_hash,
                     fetched_at = excluded.fetched_at""",
                [
                    sid,
                    data.get("robots_status"),
                    data.get("robots_url"),
                    data.get("llms_txt_present", 0),
                    data.get("llms_txt_url"),
                    data.get("llms_full_present", 0),
                    data.get("ai_openness_score", 0),
                    data.get("policy_tier", "Unknown"),
                    json.dumps(data.get("bot_rules", {})),
                    data.get("rules_hash"),
                    now,
                ],
            ))
        try:
            db.batch(stmts, chunk_size=100)
        except Exception as e:
            print(f"  [FAIL] AI Policy batch write failed: {e}")

    if ai_policy_changes:
        print(f"Writing {len(ai_policy_changes)} AI Policy diffs to Turso...")
        change_stmts = [
            (
                """INSERT INTO site_ai_policy_changes (
                     site_id, changed_at, target, previous_status, new_status, summary
                   ) VALUES (?, ?, ?, ?, ?, ?)""",
                [
                    ch["site_id"],
                    now,
                    ch["target"],
                    ch["previous_status"],
                    ch["new_status"],
                    ch["summary"],
                ],
            )
            for ch in ai_policy_changes
        ]
        try:
            db.batch(change_stmts, chunk_size=100)
        except Exception as e:
            print(f"  [FAIL] AI Policy changes batch write failed: {e}")

    # Edge Stack upserts
    if edge_results:
        print("Writing Edge Stack data to Turso...")
        stmts = []
        for sid, data in edge_results.items():
            stmts.append((
                """INSERT INTO site_edge_stack (
                     site_id, cdn_provider, server_header, http3_supported, hsts_enabled,
                     ipv6_supported, ttfb_probe_ms, fetched_at
                   ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                   ON CONFLICT(site_id) DO UPDATE SET
                     cdn_provider = excluded.cdn_provider,
                     server_header = excluded.server_header,
                     http3_supported = excluded.http3_supported,
                     hsts_enabled = excluded.hsts_enabled,
                     ipv6_supported = excluded.ipv6_supported,
                     ttfb_probe_ms = excluded.ttfb_probe_ms,
                     fetched_at = excluded.fetched_at""",
                [
                    sid,
                    data.get("cdn_provider", "Unknown"),
                    data.get("server_header"),
                    data.get("http3_supported", 0),
                    data.get("hsts_enabled", 0),
                    data.get("ipv6_supported", 0),
                    data.get("ttfb_probe_ms"),
                    now,
                ],
            ))
        try:
            db.batch(stmts, chunk_size=100)
        except Exception as e:
            print(f"  [FAIL] Edge Stack batch write failed: {e}")

    # -- Summary --
    print("\n" + "=" * 70)
    print(f"  Enrichment complete at {datetime.now(timezone.utc).isoformat()}")
    print(f"  CrUX:      {len(crux_results):3d} sites")
    print(f"  Wiki:      {len(wiki_results):3d} sites")
    print(f"  Security:  {len(security_results):3d} sites")
    print(f"  AI Policy: {len(ai_policy_results):3d} sites ({len(ai_policy_changes)} diffs)")
    print(f"  Edge:      {len(edge_results):3d} sites")
    print("=" * 70)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Pulse Site Enrichment Pipeline")
    parser.add_argument(
        "--only",
        type=str,
        default="",
        help="Comma-separated passes to run: crux,wiki,security,ai-policy,edge",
    )
    parser.add_argument(
        "--dry-run",
        action="store_true",
        help="Scan without writing to Turso",
    )
    args = parser.parse_args()
    passes = {p.strip().lower() for p in args.only.split(",") if p.strip()} if args.only else None
    run_enrichment(only_passes=passes, dry_run=args.dry_run)

