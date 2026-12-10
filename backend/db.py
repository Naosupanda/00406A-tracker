"""SQLite schema and connection helpers for the 00406A tracker."""

from __future__ import annotations

import sqlite3
from pathlib import Path
from typing import Iterable, Optional

BASE_DIR = Path(__file__).resolve().parent.parent
DATA_DIR = BASE_DIR / "data"
DB_PATH = DATA_DIR / "tracker.db"

SCHEMA_SQL = """
PRAGMA journal_mode=WAL;
PRAGMA foreign_keys=ON;

CREATE TABLE IF NOT EXISTS daily_snapshots (
    nav_date TEXT PRIMARY KEY,
    announce_date TEXT NOT NULL,
    nav_total REAL NOT NULL,
    nav_per_unit REAL NOT NULL,
    units_outstanding REAL NOT NULL,
    units_diff REAL NOT NULL,
    stock_weight REAL NOT NULL,
    future_weight REAL NOT NULL,
    option_weight REAL NOT NULL,
    margin_amount REAL NOT NULL,
    margin_weight REAL NOT NULL,
    tx_spot REAL,
    tx_front_month TEXT,
    synced_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS stock_holdings (
    nav_date TEXT NOT NULL,
    code TEXT NOT NULL,
    name TEXT NOT NULL,
    qty REAL NOT NULL,
    weight REAL NOT NULL,
    amount REAL NOT NULL,
    price REAL NOT NULL,
    PRIMARY KEY (nav_date, code)
);

CREATE TABLE IF NOT EXISTS futures_positions (
    nav_date TEXT NOT NULL,
    code TEXT NOT NULL,
    name TEXT NOT NULL,
    contract_ym TEXT NOT NULL,
    qty REAL NOT NULL,
    weight REAL NOT NULL,
    amount REAL NOT NULL,
    price REAL NOT NULL,
    PRIMARY KEY (nav_date, code, contract_ym)
);

CREATE TABLE IF NOT EXISTS option_positions (
    nav_date TEXT NOT NULL,
    code TEXT NOT NULL,
    name TEXT NOT NULL,
    call_put TEXT NOT NULL,
    contract_ym TEXT NOT NULL,
    taifex_contract TEXT NOT NULL,
    qty REAL NOT NULL,
    weight REAL NOT NULL,
    PRIMARY KEY (nav_date, code, call_put, contract_ym)
);

CREATE TABLE IF NOT EXISTS taifex_options (
    trade_date TEXT NOT NULL,
    contract_code TEXT NOT NULL,
    strike REAL NOT NULL,
    call_put TEXT NOT NULL,
    volume INTEGER NOT NULL,
    settlement REAL,
    open_interest INTEGER NOT NULL,
    expiry_date TEXT,
    PRIMARY KEY (trade_date, contract_code, strike, call_put)
);

CREATE TABLE IF NOT EXISTS taifex_futures (
    trade_date TEXT NOT NULL,
    contract_ym TEXT NOT NULL,
    close_price REAL,
    settlement REAL,
    volume INTEGER NOT NULL,
    open_interest INTEGER NOT NULL,
    PRIMARY KEY (trade_date, contract_ym)
);

CREATE INDEX IF NOT EXISTS idx_stock_holdings_code ON stock_holdings (code, nav_date);
CREATE INDEX IF NOT EXISTS idx_taifex_options_lookup ON taifex_options (trade_date, contract_code, call_put);
CREATE INDEX IF NOT EXISTS idx_taifex_futures_date ON taifex_futures (trade_date);
"""


def get_connection(db_path: Optional[Path] = None) -> sqlite3.Connection:
    """Open a SQLite connection with row_factory=sqlite3.Row and ensure schema exists."""
    path = db_path or DB_PATH
    path.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(str(path), check_same_thread=False)
    conn.row_factory = sqlite3.Row
    return conn


def init_db(conn: Optional[sqlite3.Connection] = None) -> None:
    """Initialize database tables and indexes."""
    own_conn = conn is None
    c = conn or get_connection()
    try:
        c.executescript(SCHEMA_SQL)
        c.commit()
    finally:
        if own_conn:
            c.close()


def upsert_snapshot(conn: sqlite3.Connection, row: dict) -> None:
    """Insert or replace a daily_snapshots row."""
    conn.execute(
        """
        INSERT INTO daily_snapshots (
            nav_date, announce_date, nav_total, nav_per_unit, units_outstanding,
            units_diff, stock_weight, future_weight, option_weight,
            margin_amount, margin_weight, tx_spot, tx_front_month, synced_at
        ) VALUES (
            :nav_date, :announce_date, :nav_total, :nav_per_unit, :units_outstanding,
            :units_diff, :stock_weight, :future_weight, :option_weight,
            :margin_amount, :margin_weight, :tx_spot, :tx_front_month, :synced_at
        )
        ON CONFLICT(nav_date) DO UPDATE SET
            announce_date = excluded.announce_date,
            nav_total = excluded.nav_total,
            nav_per_unit = excluded.nav_per_unit,
            units_outstanding = excluded.units_outstanding,
            units_diff = excluded.units_diff,
            stock_weight = excluded.stock_weight,
            future_weight = excluded.future_weight,
            option_weight = excluded.option_weight,
            margin_amount = excluded.margin_amount,
            margin_weight = excluded.margin_weight,
            tx_spot = COALESCE(excluded.tx_spot, daily_snapshots.tx_spot),
            tx_front_month = COALESCE(excluded.tx_front_month, daily_snapshots.tx_front_month),
            synced_at = excluded.synced_at
        """,
        row,
    )


def replace_holdings_for_date(
    conn: sqlite3.Connection,
    nav_date: str,
    stocks: Iterable[dict],
    futures: Iterable[dict],
    options: Iterable[dict],
) -> None:
    """Replace all holdings/derivatives rows for a specific nav_date atomically."""
    conn.execute("DELETE FROM stock_holdings WHERE nav_date = ?", (nav_date,))
    conn.execute("DELETE FROM futures_positions WHERE nav_date = ?", (nav_date,))
    conn.execute("DELETE FROM option_positions WHERE nav_date = ?", (nav_date,))

    conn.executemany(
        """
        INSERT INTO stock_holdings (nav_date, code, name, qty, weight, amount, price)
        VALUES (:nav_date, :code, :name, :qty, :weight, :amount, :price)
        """,
        stocks,
    )
    conn.executemany(
        """
        INSERT INTO futures_positions (nav_date, code, name, contract_ym, qty, weight, amount, price)
        VALUES (:nav_date, :code, :name, :contract_ym, :qty, :weight, :amount, :price)
        """,
        futures,
    )
    conn.executemany(
        """
        INSERT INTO option_positions (nav_date, code, name, call_put, contract_ym, taifex_contract, qty, weight)
        VALUES (:nav_date, :code, :name, :call_put, :contract_ym, :taifex_contract, :qty, :weight)
        """,
        options,
    )


def upsert_taifex_options(conn: sqlite3.Connection, rows: Iterable[dict]) -> int:
    """Upsert TAIFEX daily option rows."""
    row_list = list(rows)
    if not row_list:
        return 0
    conn.executemany(
        """
        INSERT INTO taifex_options (
            trade_date, contract_code, strike, call_put, volume, settlement, open_interest, expiry_date
        ) VALUES (
            :trade_date, :contract_code, :strike, :call_put, :volume, :settlement, :open_interest, :expiry_date
        )
        ON CONFLICT(trade_date, contract_code, strike, call_put) DO UPDATE SET
            volume = excluded.volume,
            settlement = excluded.settlement,
            open_interest = excluded.open_interest,
            expiry_date = COALESCE(NULLIF(excluded.expiry_date, ''), taifex_options.expiry_date)
        """,
        row_list,
    )
    return len(row_list)


def upsert_taifex_futures(conn: sqlite3.Connection, rows: Iterable[dict]) -> int:
    """Upsert TAIFEX daily TX futures rows."""
    row_list = list(rows)
    if not row_list:
        return 0
    conn.executemany(
        """
        INSERT INTO taifex_futures (
            trade_date, contract_ym, close_price, settlement, volume, open_interest
        ) VALUES (
            :trade_date, :contract_ym, :close_price, :settlement, :volume, :open_interest
        )
        ON CONFLICT(trade_date, contract_ym) DO UPDATE SET
            close_price = excluded.close_price,
            settlement = excluded.settlement,
            volume = excluded.volume,
            open_interest = excluded.open_interest
        """,
        row_list,
    )
    return len(row_list)


def list_dates(conn: sqlite3.Connection) -> list[dict]:
    """Return stored snapshot dates sorted newest first."""
    rows = conn.execute(
        """
        SELECT nav_date, announce_date, nav_per_unit, nav_total, synced_at
        FROM daily_snapshots
        ORDER BY nav_date DESC
        """
    ).fetchall()
    return [dict(r) for r in rows]


def get_previous_nav_date(conn: sqlite3.Connection, nav_date: str) -> Optional[str]:
    """Find the immediately preceding stored nav_date before the given date."""
    row = conn.execute(
        "SELECT nav_date FROM daily_snapshots WHERE nav_date < ? ORDER BY nav_date DESC LIMIT 1",
        (nav_date,),
    ).fetchone()
    return row["nav_date"] if row else None


def get_previous_taifex_date(conn: sqlite3.Connection, trade_date: str) -> Optional[str]:
    """Find the immediately preceding stored TAIFEX trade_date before the given date."""
    row = conn.execute(
        "SELECT DISTINCT trade_date FROM taifex_options WHERE trade_date < ? ORDER BY trade_date DESC LIMIT 1",
        (trade_date,),
    ).fetchone()
    return row["trade_date"] if row else None
