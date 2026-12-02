import os
from pathlib import Path

from dotenv import load_dotenv

# Load .env.local from project root
env_path = Path(__file__).resolve().parent.parent.parent / '.env.local'
if env_path.exists():
    load_dotenv(dotenv_path=env_path)

TURSO_DATABASE_URL = os.getenv("TURSO_DATABASE_URL", "")
TURSO_AUTH_TOKEN = os.getenv("TURSO_AUTH_TOKEN", "")

GROQ_API_KEY = os.getenv("GROQ_API_KEY", "")
CLOUDFLARE_API_TOKEN = os.getenv("CLOUDFLARE_API_TOKEN", "")
OPENPAGERANK_API_KEY = os.getenv("OPENPAGERANK_API_KEY", "")
KEYWORDSEVERYWHERE_API_KEY = os.getenv("KEYWORDSEVERYWHERE_API_KEY", "")

# Ground truth anchor calibrators
ANCHOR_MONTHLY = 85_000_000_000  # Google ~85 Billion monthly visits
ZIPF_EXPONENT = 1.31             # Calibrated via ML Auto-Tuner
                                # (YouTube is an outlier: traffic served via googleapis.com,
                                #  Reddit/GitHub/Discord have DNS-inflated ranks from API bots)
