"""Lightweight synchronous Turso HTTP Hrana v2 pipeline client using httpx."""

from __future__ import annotations

import json
from typing import Any

import httpx


def _normalize_url(url: str) -> str:
    url = url.strip().rstrip("/")
    if url.startswith("libsql://"):
        return "https://" + url[len("libsql://"):]
    return url


def _encode_arg(val: Any) -> dict[str, Any]:
    if val is None:
        return {"type": "null"}
    if isinstance(val, bool):
        return {"type": "integer", "value": "1" if val else "0"}
    if isinstance(val, int):
        return {"type": "integer", "value": str(val)}
    if isinstance(val, float):
        return {"type": "float", "value": val}
    if isinstance(val, (dict, list)):
        return {"type": "text", "value": json.dumps(val)}
    return {"type": "text", "value": str(val)}


def _decode_cell(cell: dict[str, Any]) -> Any:
    ctype = cell.get("type")
    if ctype == "null":
        return None
    if ctype == "integer":
        return int(cell["value"])
    if ctype == "float":
        return float(cell["value"])
    return cell.get("value")


class TursoClient:
    """Synchronous HTTP pipeline client for Turso / libSQL databases."""

    def __init__(self, url: str, auth_token: str, timeout: float = 30.0) -> None:
        self.base_url = _normalize_url(url)
        self.auth_token = auth_token.strip()
        self.timeout = timeout

    def _run_pipeline(self, requests_payload: list[dict[str, Any]]) -> list[dict[str, Any]]:
        headers = {
            "Authorization": f"Bearer {self.auth_token}",
            "Content-Type": "application/json",
        }
        payload = {"requests": [*requests_payload, {"type": "close"}]}
        resp = httpx.post(
            f"{self.base_url}/v2/pipeline",
            headers=headers,
            json=payload,
            timeout=self.timeout,
        )
        resp.raise_for_status()
        body = resp.json()
        results = body.get("results", [])
        for item in results:
            if item.get("type") == "error":
                err = item.get("error", {})
                raise RuntimeError(f"Turso SQL error: {err.get('message', err)}")
        return results

    def execute(self, sql: str, args: list[Any] | None = None) -> list[dict[str, Any]]:
        stmt: dict[str, Any] = {"sql": sql}
        if args:
            stmt["args"] = [_encode_arg(a) for a in args]

        results = self._run_pipeline([{"type": "execute", "stmt": stmt}])
        if not results:
            return []
        result = results[0].get("response", {}).get("result", {})
        cols = [c.get("name", f"col_{i}") for i, c in enumerate(result.get("cols", []))]
        rows = result.get("rows", [])
        out: list[dict[str, Any]] = []
        for row in rows:
            out.append({cols[i]: _decode_cell(cell) for i, cell in enumerate(row)})
        return out

    def batch(self, statements: list[tuple[str, list[Any] | None]], chunk_size: int = 100) -> None:
        for i in range(0, len(statements), chunk_size):
            chunk = statements[i : i + chunk_size]
            reqs: list[dict[str, Any]] = []
            for sql, args in chunk:
                stmt: dict[str, Any] = {"sql": sql}
                if args:
                    stmt["args"] = [_encode_arg(a) for a in args]
                reqs.append({"type": "execute", "stmt": stmt})
            self._run_pipeline(reqs)

