"""CLI & programmatic sync orchestrator for 00406A CTBC + TAIFEX data."""

from __future__ import annotations

import argparse
import sys
import time
from datetime import date, datetime, timedelta, timezone
from typing import Optional

from .db import (
    get_connection,
    init_db,
    replace_holdings_for_date,
    upsert_snapshot,
    upsert_taifex_futures,
    upsert_taifex_options,
)
from .fetchers import CTBCClient, TAIFEXClient

TAIPEI_TZ = timezone(timedelta(hours=8))


def announcement_dates(today: date, days: int) -> list[date]:
    """Probe upcoming disclosure dates across weekends/holidays, not future NAVs."""
    start = today - timedelta(days=max(days, 1))
    end = today + timedelta(days=7)
    return [d for n in range((end - start).days + 1)
            if (d := start + timedelta(days=n)).weekday() < 5]


def run_sync(days: int = 5, etf_id: str = "00406A") -> dict:
    """Fetch recent CTBC disclosures and corresponding TAIFEX TXO/TX data into SQLite."""
    init_db()
    conn = get_connection()
    try:
        ctbc = CTBCClient()
        taifex = TAIFEXClient()
        now_iso = datetime.now(TAIPEI_TZ).strftime("%Y-%m-%dT%H:%M:%S+08:00")

        today = datetime.now(TAIPEI_TZ).date()
        start_date = today - timedelta(days=max(days, 1))

        synced_nav_dates: list[str] = []
        errors: list[str] = []

        for announcement in announcement_dates(today, days):
            iso = announcement.isoformat()
            try:
                raw = ctbc.fetch_buyback(iso, etf_id=etf_id)
                if raw:
                    parsed = CTBCClient.parse_buyback(raw, synced_at_iso=now_iso)
                    snap = parsed["snapshot"]
                    nav_day = date.fromisoformat(snap["nav_date"])
                    if nav_day < start_date or nav_day > today or nav_day > announcement:
                        continue
                    if snap["announce_date"] != iso or not parsed["stocks"]:
                        continue
                    upsert_snapshot(conn, snap)
                    replace_holdings_for_date(
                        conn, snap["nav_date"], parsed["stocks"], parsed["futures"], parsed["options"]
                    )
                    conn.commit()
                    if snap["nav_date"] not in synced_nav_dates:
                        synced_nav_dates.append(snap["nav_date"])
            except Exception as exc:
                conn.rollback()
                errors.append(f"CTBC {iso}: {exc}")
            finally:
                time.sleep(0.15)

        synced_nav_dates.sort()

        # Fetch TAIFEX history covering 5 calendar days before min_nav_date (to compute ΔOI on earliest day) up to max_nav_date
        taifex_opt_count = 0
        taifex_fut_count = 0
        taifex_dates: list[str] = []

        if synced_nav_dates:
            min_d = date.fromisoformat(synced_nav_dates[0]) - timedelta(days=5)
            max_d = max(date.fromisoformat(synced_nav_dates[-1]), today)
        else:
            min_d = start_date - timedelta(days=5)
            max_d = today

        # Chunk into <= 25-day windows for TAIFEX CSV download limits
        chunk_start = min_d
        while chunk_start <= max_d:
            chunk_end = min(chunk_start + timedelta(days=24), max_d)
            s_iso, e_iso = chunk_start.isoformat(), chunk_end.isoformat()
            try:
                opt_rows = taifex.fetch_txo_history(s_iso, e_iso)
                fut_rows = taifex.fetch_tx_history(s_iso, e_iso)
                taifex_opt_count += upsert_taifex_options(conn, opt_rows)
                taifex_fut_count += upsert_taifex_futures(conn, fut_rows)
                conn.commit()
                for r in opt_rows:
                    if r["trade_date"] not in taifex_dates:
                        taifex_dates.append(r["trade_date"])
            except Exception as exc:
                errors.append(f"TAIFEX CSV {s_iso}..{e_iso}: {exc}")
            chunk_start = chunk_end + timedelta(days=1)
            time.sleep(0.2)

        # Also ensure latest OpenAPI day is captured if any nav_date is missing in taifex_options
        missing_taifex = [
            d for d in synced_nav_dates
            if conn.execute("SELECT 1 FROM taifex_options WHERE trade_date = ? LIMIT 1", (d,)).fetchone() is None
        ]
        if missing_taifex:
            try:
                opt_latest, fut_latest = taifex.fetch_latest_openapi()
                taifex_opt_count += upsert_taifex_options(conn, opt_latest)
                taifex_fut_count += upsert_taifex_futures(conn, fut_latest)
                conn.commit()
            except Exception as exc:
                errors.append(f"TAIFEX OpenAPI fallback: {exc}")

        # Backfill tx_spot on daily_snapshots from taifex_futures if any snapshot lacked TX futures price
        conn.execute(
            """
            UPDATE daily_snapshots
            SET tx_spot = (
                SELECT COALESCE(tf.settlement, tf.close_price)
                FROM taifex_futures tf
                WHERE tf.trade_date = daily_snapshots.nav_date
                ORDER BY tf.contract_ym ASC
                LIMIT 1
            )
            WHERE tx_spot IS NULL
            """
        )
        conn.commit()
    finally:
        conn.close()

    return {
        "status": "ok" if not errors else "partial",
        "synced_at": now_iso,
        "synced_nav_dates": synced_nav_dates,
        "taifex_opt_rows": taifex_opt_count,
        "taifex_fut_rows": taifex_fut_count,
        "errors": errors,
    }


def main(argv: Optional[list[str]] = None) -> int:
    parser = argparse.ArgumentParser(description="Sync 00406A CTBC & TAIFEX data into SQLite")
    parser.add_argument("--days", type=int, default=5, help="Calendar days lookback to sync (default: 5)")
    args = parser.parse_args(argv)
    result = run_sync(days=args.days)
    print(
        f"[{result['synced_at']}] status={result['status']} "
        f"nav_dates={len(result['synced_nav_dates'])} ({result['synced_nav_dates'][:1]}..{result['synced_nav_dates'][-1:]}) "
        f"txo_rows={result['taifex_opt_rows']} tx_rows={result['taifex_fut_rows']}"
    )
    if result["errors"]:
        for err in result["errors"]:
            print("  ERROR:", err, file=sys.stderr)
    return 0 if result["synced_nav_dates"] or not result["errors"] else 1


if __name__ == "__main__":
    raise SystemExit(main())
