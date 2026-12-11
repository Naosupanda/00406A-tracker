"""Export 00406A SQLite snapshots into static JSON files for GitHub Pages hosting."""

from __future__ import annotations

import argparse
import json
import shutil
from pathlib import Path
from typing import Optional

from .analytics import (
    build_overview,
    compute_options_analysis,
    compute_stock_diff,
    compute_stock_history,
)
from .db import BASE_DIR, get_connection, init_db, list_dates


def _write_json(path: Path, payload: dict) -> int:
    path.parent.mkdir(parents=True, exist_ok=True)
    text = json.dumps(payload, ensure_ascii=False, separators=(",", ":"))
    path.write_text(text, encoding="utf-8")
    return len(text.encode("utf-8"))


def complete_dates(conn) -> set[str]:
    """Public charts require same-day CTBC holdings and TAIFEX regular-session data."""
    return {row[0] for row in conn.execute("""
        SELECT d.nav_date FROM daily_snapshots d
        WHERE EXISTS (SELECT 1 FROM stock_holdings s WHERE s.nav_date = d.nav_date)
          AND EXISTS (SELECT 1 FROM taifex_options o WHERE o.trade_date = d.nav_date)
          AND EXISTS (SELECT 1 FROM taifex_futures f WHERE f.trade_date = d.nav_date)
    """)}


def export_static(out_dir: Path, max_days: int = 60) -> dict:
    """Export dates, per-day overview/stocks/options, and stock histories to JSON."""
    init_db()
    conn = get_connection()
    try:
        all_dates = list_dates(conn)
        if not all_dates:
            raise RuntimeError("資料庫無任何資料可供匯出，請先執行 sync。")

        available = complete_dates(conn)
        selected_dates = [row for row in all_dates if row["nav_date"] in available][:max(1, max_days)]
        if not selected_dates:
            raise RuntimeError("No snapshot has same-day CTBC holdings and TAIFEX options/futures; keep the previous deployment.")
        latest_complete = selected_dates[0]["nav_date"]
        latest_pending = next((d["nav_date"] for d in all_dates if d["nav_date"] > latest_complete), None)

        if out_dir.exists():
            shutil.rmtree(out_dir)
        out_dir.mkdir(parents=True, exist_ok=True)

        total_bytes = 0
        file_count = 0

        dates_payload = {
            "dates": selected_dates,
            "latest_nav_date": selected_dates[0]["nav_date"],
            "last_synced_at": selected_dates[0]["synced_at"],
            "pending_nav_date": latest_pending,
        }
        total_bytes += _write_json(out_dir / "dates.json", dates_payload)
        file_count += 1

        for entry in selected_dates:
            d = entry["nav_date"]
            snap_dir = out_dir / "snapshots" / d
            total_bytes += _write_json(snap_dir / "overview.json", build_overview(conn, d))
            total_bytes += _write_json(snap_dir / "stocks.json", compute_stock_diff(conn, d))
            total_bytes += _write_json(snap_dir / "options.json", compute_options_analysis(conn, d))
            file_count += 3

        codes = [
            r["code"]
            for r in conn.execute("SELECT DISTINCT code FROM stock_holdings ORDER BY code ASC").fetchall()
        ]
        for code in codes:
            total_bytes += _write_json(out_dir / "stocks" / f"{code}.json", compute_stock_history(conn, code))
            file_count += 1

        return {
            "dates_count": len(selected_dates),
            "latest_nav_date": selected_dates[0]["nav_date"],
            "stocks_count": len(codes),
            "files": file_count,
            "total_bytes": total_bytes,
            "out_dir": str(out_dir),
        }
    finally:
        conn.close()


def main(argv: Optional[list[str]] = None) -> int:
    parser = argparse.ArgumentParser(description="Export 00406A tracker snapshots to static JSON")
    parser.add_argument(
        "--out",
        type=Path,
        default=BASE_DIR / "frontend" / "dist-static" / "data",
        help="Target directory for exported JSON files (default: frontend/dist-static/data)",
    )
    parser.add_argument("--days", type=int, default=60, help="Maximum number of latest nav dates to export")
    args = parser.parse_args(argv)
    summary = export_static(args.out, max_days=args.days)
    mb = summary["total_bytes"] / (1024 * 1024)
    print(
        f"Exported {summary['files']} JSON files ({mb:.2f} MB) for {summary['dates_count']} dates "
        f"(latest={summary['latest_nav_date']}, stocks={summary['stocks_count']}) -> {summary['out_dir']}"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
