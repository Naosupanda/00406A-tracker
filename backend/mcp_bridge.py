"""Single-shot JSON CLI bridge invoked by the Antigravity MCP App server."""

from __future__ import annotations

import argparse
import json
import sys
from typing import Optional

from .analytics import (
    build_overview,
    compute_options_analysis,
    compute_stock_diff,
    compute_stock_history,
)
from .db import get_connection, init_db, list_dates
from .sync import run_sync


def _build_snapshot_bundle(requested_date: Optional[str] = None) -> dict:
    init_db()
    conn = get_connection()
    try:
        dates = list_dates(conn)
        if not dates:
            return {
                "dates": [],
                "latest_nav_date": None,
                "last_synced_at": None,
                "nav_date": None,
                "overview": None,
                "stocks": None,
                "options": None,
            }

        target_date = requested_date
        if not target_date or not any(d["nav_date"] == target_date for d in dates):
            target_date = dates[0]["nav_date"]

        return {
            "dates": dates,
            "latest_nav_date": dates[0]["nav_date"],
            "last_synced_at": dates[0]["synced_at"],
            "nav_date": target_date,
            "overview": build_overview(conn, target_date),
            "stocks": compute_stock_diff(conn, target_date),
            "options": compute_options_analysis(conn, target_date),
        }
    finally:
        conn.close()


def main(argv: Optional[list[str]] = None) -> int:
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")
    if hasattr(sys.stderr, "reconfigure"):
        sys.stderr.reconfigure(encoding="utf-8")

    parser = argparse.ArgumentParser(description="JSON bridge for 00406A MCP server")
    sub = parser.add_subparsers(dest="command", required=True)

    p_snap = sub.add_parser("snapshot", help="Return full dashboard bundle for a date")
    p_snap.add_argument("--date", default=None, help="Target nav_date (YYYY-MM-DD)")

    p_hist = sub.add_parser("stock-history", help="Return multi-day history for a stock code")
    p_hist.add_argument("--code", required=True, help="Stock ticker code")

    p_sync = sub.add_parser("sync", help="Run CTBC + TAIFEX sync and return updated bundle")
    p_sync.add_argument("--days", type=int, default=5, help="Lookback calendar days (1-45)")

    args = parser.parse_args(argv)

    if args.command == "snapshot":
        payload = _build_snapshot_bundle(args.date)
    elif args.command == "stock-history":
        init_db()
        conn = get_connection()
        try:
            payload = compute_stock_history(conn, args.code.strip())
        finally:
            conn.close()
    elif args.command == "sync":
        days = max(1, min(45, int(args.days)))
        sync_res = run_sync(days=days)
        bundle = _build_snapshot_bundle(None)
        payload = {
            "sync": sync_res,
            **bundle,
        }
    else:
        raise ValueError(f"Unknown command: {args.command}")

    print(json.dumps(payload, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
