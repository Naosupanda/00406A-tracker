"""Deterministic analytics for 00406A stock diffs, options OI inference, and risk."""

from __future__ import annotations

import json
import math
import sqlite3
from datetime import datetime
from pathlib import Path
from typing import Optional

from .db import get_previous_nav_date, get_previous_taifex_date

RISK_FREE_RATE = 0.015
DEFAULT_VOL = 0.25
TXO_MULTIPLIER = 50.0
TX_MULTIPLIER = 200.0
TAIFEX_INSTITUTIONAL_CALL_LIMIT = 50000.0
PROSPECTUS_DELTA_CAP_PCT = 25.0

STOCK_PROFILES_PATH = Path(__file__).resolve().parent / "stock_profiles.json"
_STOCK_PROFILES_CACHE: tuple[float, dict[str, str]] = (-1.0, {})


def load_stock_profiles() -> dict[str, str]:
    """Load stock highlight taglines from stock_profiles.json with mtime caching."""
    global _STOCK_PROFILES_CACHE
    try:
        mtime = STOCK_PROFILES_PATH.stat().st_mtime
    except OSError:
        return {}

    cached_mtime, cached_data = _STOCK_PROFILES_CACHE
    if mtime == cached_mtime:
        return cached_data

    try:
        raw = json.loads(STOCK_PROFILES_PATH.read_text(encoding="utf-8"))
        if isinstance(raw, dict):
            parsed = {str(k): str(v) for k, v in raw.items() if v}
            _STOCK_PROFILES_CACHE = (mtime, parsed)
            return parsed
    except (OSError, json.JSONDecodeError):
        pass
    return cached_data


def norm_cdf(x: float) -> float:
    return 0.5 * (1.0 + math.erf(x / math.sqrt(2.0)))


def norm_pdf(x: float) -> float:
    return math.exp(-0.5 * x * x) / math.sqrt(2.0 * math.pi)


def black76_call(F: float, K: float, T: float, r: float, sigma: float) -> tuple[float, float, float]:
    """Return (price, delta, gamma) for a Call under Black-76."""
    if F <= 0 or K <= 0 or T <= 0 or sigma <= 0:
        intrinsic = max(F - K, 0.0)
        delta = 1.0 if F > K else (0.5 if F == K else 0.0)
        return intrinsic, delta, 0.0

    sqrt_t = math.sqrt(T)
    vol_sqrt_t = sigma * sqrt_t
    d1 = (math.log(F / K) + 0.5 * sigma * sigma * T) / vol_sqrt_t
    d2 = d1 - vol_sqrt_t
    disc = math.exp(-r * T)
    price = disc * (F * norm_cdf(d1) - K * norm_cdf(d2))
    delta = disc * norm_cdf(d1)
    gamma = disc * norm_pdf(d1) / (F * vol_sqrt_t)
    return price, delta, gamma


def implied_vol_call(market_price: Optional[float], F: float, K: float, T: float, r: float = RISK_FREE_RATE) -> float:
    """Solve implied volatility via bisection within [0.05, 1.50]; fallback to DEFAULT_VOL."""
    if market_price is None or market_price <= 0 or F <= 0 or K <= 0 or T <= 0:
        return DEFAULT_VOL

    intrinsic = math.exp(-r * T) * max(F - K, 0.0)
    if market_price <= intrinsic + 0.5:
        return DEFAULT_VOL

    low, high = 0.05, 1.50
    p_low, _, _ = black76_call(F, K, T, r, low)
    p_high, _, _ = black76_call(F, K, T, r, high)
    if market_price <= p_low:
        return low
    if market_price >= p_high:
        return high

    for _ in range(40):
        mid = 0.5 * (low + high)
        p_mid, _, _ = black76_call(F, K, T, r, mid)
        if abs(p_mid - market_price) < 0.05:
            return mid
        if p_mid < market_price:
            low = mid
        else:
            high = mid
    return 0.5 * (low + high)


def _days_between(start_iso: str, end_iso: Optional[str]) -> float:
    if not end_iso:
        return 5.0
    try:
        d0 = datetime.strptime(start_iso, "%Y-%m-%d").date()
        d1 = datetime.strptime(end_iso, "%Y-%m-%d").date()
        return max((d1 - d0).days, 0.5)
    except ValueError:
        return 5.0


def _resolve_tx_spot(conn: sqlite3.Connection, nav_date: str, snapshot: sqlite3.Row) -> Optional[float]:
    if snapshot["tx_spot"]:
        return float(snapshot["tx_spot"])
    row = conn.execute(
        """
        SELECT COALESCE(settlement, close_price) AS px
        FROM taifex_futures
        WHERE trade_date = ?
        ORDER BY contract_ym ASC
        LIMIT 1
        """,
        (nav_date,),
    ).fetchone()
    return float(row["px"]) if row and row["px"] is not None else None


def compute_stock_diff(conn: sqlite3.Connection, nav_date: str) -> dict:
    """Compute day-over-day stock portfolio diff against previous stored nav_date."""
    prev_date = get_previous_nav_date(conn, nav_date)

    curr_rows = conn.execute(
        "SELECT code, name, qty, weight, amount, price FROM stock_holdings WHERE nav_date = ? ORDER BY weight DESC",
        (nav_date,),
    ).fetchall()
    curr_map = {r["code"]: dict(r) for r in curr_rows}

    prev_map: dict[str, dict] = {}
    if prev_date:
        prev_rows = conn.execute(
            "SELECT code, name, qty, weight, amount, price FROM stock_holdings WHERE nav_date = ?",
            (prev_date,),
        ).fetchall()
        prev_map = {r["code"]: dict(r) for r in prev_rows}

    profiles = load_stock_profiles()
    added: list[dict] = []
    removed: list[dict] = []
    holdings: list[dict] = []

    for code, item in curr_map.items():
        prev = prev_map.get(code)
        qty_diff = item["qty"] - prev["qty"] if prev else item["qty"]
        weight_diff = round(item["weight"] - prev["weight"], 4) if prev else item["weight"]
        est_trade_value = qty_diff * item["price"]
        status = "new" if (prev_date and not prev) else ("up" if qty_diff > 0 else ("down" if qty_diff < 0 else "flat"))

        row = {
            **item,
            "tagline": profiles.get(code, ""),
            "prev_qty": prev["qty"] if prev else 0.0,
            "prev_weight": prev["weight"] if prev else 0.0,
            "qty_diff": qty_diff,
            "weight_diff": weight_diff,
            "est_trade_value": est_trade_value,
            "status": status,
        }
        holdings.append(row)
        if prev_date and not prev:
            added.append(row)

    if prev_date:
        for code, prev in prev_map.items():
            if code not in curr_map:
                removed.append(
                    {
                        "code": code,
                        "name": prev["name"],
                        "tagline": profiles.get(code, ""),
                        "qty": 0.0,
                        "weight": 0.0,
                        "amount": 0.0,
                        "price": prev["price"],
                        "prev_qty": prev["qty"],
                        "prev_weight": prev["weight"],
                        "qty_diff": -prev["qty"],
                        "weight_diff": round(-prev["weight"], 4),
                        "est_trade_value": -prev["qty"] * prev["price"],
                        "status": "removed",
                    }
                )

    changed = [h for h in holdings if abs(h["qty_diff"]) > 0]
    top_increases_weight = sorted([h for h in changed if h["qty_diff"] > 0], key=lambda x: x["weight_diff"], reverse=True)[:10]
    top_decreases_weight = sorted([h for h in changed if h["qty_diff"] < 0], key=lambda x: x["weight_diff"])[:10]
    top_increases_value = sorted([h for h in changed if h["qty_diff"] > 0], key=lambda x: x["est_trade_value"], reverse=True)[:10]
    top_decreases_value = sorted([h for h in changed if h["qty_diff"] < 0], key=lambda x: x["est_trade_value"])[:10]

    top10_weight = round(sum(h["weight"] for h in holdings[:10]), 2)

    return {
        "nav_date": nav_date,
        "prev_date": prev_date,
        "total_count": len(holdings),
        "top10_weight": top10_weight,
        "added": added,
        "removed": removed,
        "top_increases_weight": top_increases_weight,
        "top_decreases_weight": top_decreases_weight,
        "top_increases_value": top_increases_value,
        "top_decreases_value": top_decreases_value,
        "holdings": holdings,
    }


def compute_stock_history(conn: sqlite3.Connection, code: str) -> dict:
    """Return multi-day holding qty and weight history for a single stock code."""
    rows = conn.execute(
        """
        SELECT s.nav_date, s.name, s.qty, s.weight, s.price, s.amount
        FROM stock_holdings s
        WHERE s.code = ?
        ORDER BY s.nav_date ASC
        """,
        (code,),
    ).fetchall()
    name = rows[-1]["name"] if rows else ""
    profiles = load_stock_profiles()
    return {
        "code": code,
        "name": name,
        "tagline": profiles.get(code, ""),
        "history": [dict(r) for r in rows],
    }


def _get_futures_summary(
    conn: sqlite3.Connection, nav_date: str, prev_date: Optional[str], future_weight: float
) -> dict:
    """Return TX futures contracts, total long lots, and day-over-day lot diff."""
    futures = [
        dict(r)
        for r in conn.execute(
            "SELECT code, name, contract_ym, qty, weight, amount, price FROM futures_positions WHERE nav_date = ? ORDER BY contract_ym",
            (nav_date,),
        ).fetchall()
    ]
    tx_long_lots = sum(f["qty"] for f in futures if f["code"].upper() == "TX")
    prev_tx_long_lots: Optional[float] = None
    if prev_date:
        r_prev_fut = conn.execute(
            "SELECT SUM(qty) AS q FROM futures_positions WHERE nav_date = ? AND UPPER(code) = 'TX'",
            (prev_date,),
        ).fetchone()
        if r_prev_fut and r_prev_fut["q"] is not None:
            prev_tx_long_lots = float(r_prev_fut["q"])
    return {
        "tx_long_lots": tx_long_lots,
        "tx_long_lots_diff": (tx_long_lots - prev_tx_long_lots) if prev_tx_long_lots is not None else None,
        "future_weight": future_weight,
        "futures": futures,
    }


DELTA_LOW_CONFIDENCE_THRESHOLD = 0.15


def _score_strike_for_institutional_short_call(
    s: dict,
    target_delta: Optional[float],
    qty_diff: Optional[float],
    abs_qty: float,
) -> float:
    """Heuristic score favoring high-OI, low-turnover, Delta-plausible institutional short call strikes."""
    oi = float(s["open_interest"])
    if oi <= 0:
        return 0.0

    vol = float(s.get("volume") or 0.0)
    turnover = vol / max(oi, 1.0)
    # Static lock-up bonus: active ETF positions tend to have low daily vol/OI after entry
    static_factor = 1.0 / (1.0 + 1.5 * turnover)

    est_d = float(s["est_delta"])
    settle = s.get("settlement")
    delta_factor = 1.0
    if target_delta is not None:
        # Heavily down-weight deep-OTM penny options when fund's official implied Delta is substantial
        if target_delta >= 0.25 and est_d < 0.05:
            delta_factor = 0.04
        elif target_delta >= 0.25 and settle is not None and settle < 5.0:
            delta_factor = 0.10
        else:
            # Mild preference for strikes closer to target_delta without killing split-strike clusters
            d_dist = abs(est_d - target_delta)
            delta_factor = 1.0 / (1.0 + 0.8 * d_dist)

    base = oi * static_factor * delta_factor

    # Boost strikes whose daily ΔOI aligns with official short-call qty_diff
    # Note: official qty is negative for short calls, so qty_diff < 0 means net new short calls added.
    chg = s.get("oi_change")
    if chg is not None and qty_diff is not None and abs(qty_diff) >= 50:
        if qty_diff < 0 and chg > 0:
            base += min(float(chg), abs(qty_diff)) * 0.8
        elif qty_diff > 0 and chg < 0:
            base += min(float(-chg), abs(qty_diff)) * 0.8

    # Mild penalty if strike is tiny relative to the fund's position
    if oi < max(150.0, abs_qty * 0.015):
        base *= 0.6

    return base


def _run_delta_swap_calibration(
    pool: list[dict],
    abs_qty: float,
    target_delta: Optional[float],
    score_map: dict[float, float],
) -> dict[float, float]:
    """Greedy-fill pool by score descending, then shift lots to match target_delta."""
    pool_by_score = sorted(pool, key=lambda s: score_map.get(s["strike"], 0.0), reverse=True)
    alloc: dict[float, float] = {s["strike"]: 0.0 for s in pool}
    rem = abs_qty
    for s in pool_by_score:
        if rem <= 0:
            break
        take = min(float(s["open_interest"]), rem)
        alloc[s["strike"]] = take
        rem -= take

    allocated_total = sum(alloc.values())
    if target_delta is None or allocated_total <= 0 or len(pool) < 2:
        return alloc

    delta_map = {s["strike"]: float(s["est_delta"]) for s in pool}
    cap_map = {s["strike"]: float(s["open_interest"]) for s in pool}

    # Allow up to 0.10 tolerance for TX-futures vs cash-spot/internal-valuation basis noise
    # so we don't cannibalize tight institutional OI blocks into far-OTM penny options.
    delta_tol = 0.10

    for _ in range(300):
        cur_delta = sum(alloc[k] * delta_map[k] for k in alloc) / allocated_total
        err = target_delta - cur_delta
        if abs(err) <= delta_tol:
            break

        # Do not use far-OTM penny options as mathematical "ballast" when target_delta is substantial
        def is_ballast(k: float) -> bool:
            return target_delta >= 0.25 and delta_map[k] < 0.08

        if err > 0:
            donors = sorted([k for k, v in alloc.items() if v > 0], key=lambda k: (score_map.get(k, 0.0), delta_map[k]))
            receivers = sorted([k for k, v in alloc.items() if cap_map[k] - v > 0], key=lambda k: (-delta_map[k], -score_map.get(k, 0.0)))
        else:
            donors = sorted([k for k, v in alloc.items() if v > 0], key=lambda k: (score_map.get(k, 0.0), -delta_map[k]))
            receivers = sorted([k for k, v in alloc.items() if cap_map[k] - v > 0 and not is_ballast(k)], key=lambda k: (delta_map[k], -score_map.get(k, 0.0)))

        moved = False
        for d_k in donors:
            for r_k in receivers:
                if d_k == r_k:
                    continue
                d_diff = delta_map[r_k] - delta_map[d_k]
                if (err > 0 and d_diff <= 1e-5) or (err < 0 and d_diff >= -1e-5):
                    continue
                max_shift = min(alloc[d_k], cap_map[r_k] - alloc[r_k])
                if max_shift <= 0:
                    continue
                needed_shift = (err * allocated_total) / d_diff
                shift = min(max_shift, max(1.0, round(needed_shift)))
                alloc[d_k] -= shift
                alloc[r_k] += shift
                moved = True
                break
            if moved:
                break
        if not moved:
            break

    return alloc


def _allocate_strikes_delta_calibrated(
    enriched_strikes: list[dict],
    abs_qty: float,
    target_delta: Optional[float],
    qty_diff: Optional[float],
) -> tuple[list[dict], dict[float, float]]:
    """Select candidate strikes and allocate lots calibrated to institutional fingerprint, OI change, and official implied Delta.

    Returns (candidates_list, allocation_by_strike).
    """
    active = [s for s in enriched_strikes if s["open_interest"] > 0]
    if not active or abs_qty <= 0:
        return [], {}

    score_map = {
        s["strike"]: _score_strike_for_institutional_short_call(s, target_delta, qty_diff, abs_qty)
        for s in active
    }
    by_score = sorted(active, key=lambda x: score_map[x["strike"]], reverse=True)

    # Initial focused pool: top institutional-scoring strikes covering at least 1.5x abs_qty (up to 16 strikes)
    pool: list[dict] = []
    pool_strikes: set[float] = set()
    running_oi = 0.0
    for s in by_score:
        pool.append(s)
        pool_strikes.add(s["strike"])
        running_oi += float(s["open_interest"])
        if len(pool) >= 8 and running_oi >= abs_qty * 1.5:
            break
        if len(pool) >= 16:
            break

    alloc = _run_delta_swap_calibration(pool, abs_qty, target_delta, score_map)

    # If the focused pool still can't get within 0.12 of target_delta, widen to top 40 strikes by OI/score
    allocated_total = sum(alloc.values())
    if target_delta is not None and allocated_total > 0:
        delta_map = {s["strike"]: float(s["est_delta"]) for s in active}
        cur_delta = sum(alloc[k] * delta_map[k] for k in alloc) / allocated_total
        if abs(cur_delta - target_delta) > 0.12 or allocated_total < abs_qty * 0.98:
            widened = list(pool)
            for s in sorted(active, key=lambda x: (score_map[x["strike"]], x["open_interest"]), reverse=True)[:40]:
                if s["strike"] not in pool_strikes:
                    widened.append(s)
                    pool_strikes.add(s["strike"])
            alloc_wide = _run_delta_swap_calibration(widened, abs_qty, target_delta, score_map)
            wide_total = sum(alloc_wide.values())
            if wide_total > 0:
                wide_delta = sum(alloc_wide[k] * delta_map[k] for k in alloc_wide) / wide_total
                if wide_total > allocated_total or abs(wide_delta - target_delta) < abs(cur_delta - target_delta) - 0.02:
                    alloc = alloc_wide

    min_meaningful = max(50.0, abs_qty * 0.02)
    final_strikes = {k for k, v in alloc.items() if v >= min_meaningful}
    if not final_strikes:
        final_strikes = {k for k, v in alloc.items() if v > 0}

    candidates = [s for s in enriched_strikes if s["strike"] in final_strikes]
    return candidates, alloc


def compute_options_analysis(conn: sqlite3.Connection, nav_date: str) -> dict:
    """Analyze official option positions and cross-reference against TAIFEX OI."""
    snap = conn.execute("SELECT * FROM daily_snapshots WHERE nav_date = ?", (nav_date,)).fetchone()
    if not snap:
        return {"nav_date": nav_date, "contracts": [], "summary": {}}

    nav_total = float(snap["nav_total"])
    tx_spot = _resolve_tx_spot(conn, nav_date, snap)
    prev_nav_date = get_previous_nav_date(conn, nav_date)
    prev_taifex_date = get_previous_taifex_date(conn, nav_date)

    opt_rows = conn.execute(
        """
        SELECT code, name, call_put, contract_ym, taifex_contract, qty, weight
        FROM option_positions
        WHERE nav_date = ?
        ORDER BY ABS(qty) DESC
        """,
        (nav_date,),
    ).fetchall()

    prev_opt_map: dict[tuple[str, str, str], dict] = {}
    if prev_nav_date:
        for r in conn.execute(
            "SELECT code, call_put, contract_ym, qty, weight FROM option_positions WHERE nav_date = ?",
            (prev_nav_date,),
        ).fetchall():
            prev_opt_map[(r["code"], r["call_put"], r["contract_ym"])] = dict(r)

    contracts_out: list[dict] = []
    total_short_call_lots = 0.0
    total_matched_strike_weights: list[tuple[float, float, float]] = []  # (lots, strike, delta)

    for opt in opt_rows:
        qty = float(opt["qty"])
        abs_qty = abs(qty)
        if opt["call_put"] == "C" and qty < 0:
            total_short_call_lots += abs_qty

        prev = prev_opt_map.get((opt["code"], opt["call_put"], opt["contract_ym"]))
        qty_diff = (qty - prev["qty"]) if prev else None
        official_weight = float(opt["weight"])

        nominal_weight_pct: Optional[float] = None
        official_implied_delta: Optional[float] = None
        if tx_spot and nav_total > 0 and abs_qty > 0:
            notional = abs_qty * TXO_MULTIPLIER * tx_spot
            nominal_weight_pct = round(notional / nav_total * 100.0, 2)
            official_implied_delta = round((abs(official_weight) / 100.0 * nav_total) / notional, 4)

        taifex_code = opt["taifex_contract"]
        mkt_rows = conn.execute(
            """
            SELECT strike, volume, settlement, open_interest, expiry_date
            FROM taifex_options
            WHERE trade_date = ? AND contract_code = ? AND call_put = ?
            ORDER BY strike ASC
            """,
            (nav_date, taifex_code, opt["call_put"]),
        ).fetchall()

        prev_oi_map: dict[float, int] = {}
        if prev_taifex_date:
            for pr in conn.execute(
                """
                SELECT strike, open_interest
                FROM taifex_options
                WHERE trade_date = ? AND contract_code = ? AND call_put = ?
                """,
                (prev_taifex_date, taifex_code, opt["call_put"]),
            ).fetchall():
                prev_oi_map[float(pr["strike"])] = int(pr["open_interest"])

        expiry_date = next((r["expiry_date"] for r in mkt_rows if r["expiry_date"]), "")
        days_to_exp = _days_between(nav_date, expiry_date)
        T = days_to_exp / 365.0

        enriched_strikes: list[dict] = []
        total_market_oi = 0
        for r in mkt_rows:
            strike = float(r["strike"])
            oi = int(r["open_interest"])
            total_market_oi += oi
            prev_oi = prev_oi_map.get(strike)
            oi_change = (oi - prev_oi) if prev_taifex_date and prev_oi is not None else (oi if prev_taifex_date and prev_oi_map else None)
            settlement = float(r["settlement"]) if r["settlement"] is not None else None
            if tx_spot:
                iv = implied_vol_call(settlement, tx_spot, strike, T)
                _, est_delta, est_gamma = black76_call(tx_spot, strike, T, RISK_FREE_RATE, iv)
            else:
                iv, est_delta, est_gamma = DEFAULT_VOL, 0.5, 0.0

            enriched_strikes.append(
                {
                    "strike": strike,
                    "open_interest": oi,
                    "oi_change": oi_change,
                    "volume": int(r["volume"]),
                    "settlement": settlement,
                    "iv": round(iv, 4),
                    "est_delta": round(est_delta, 4),
                    "est_gamma": round(est_gamma, 6),
                    "is_candidate": False,
                }
            )

        data_insufficient = False
        insufficient_reason = ""
        if not enriched_strikes:
            data_insufficient = True
            insufficient_reason = f"期交所查無 {nav_date} 的 {taifex_code} 買權未平倉資料"
        elif total_market_oi < abs_qty:
            data_insufficient = True
            insufficient_reason = f"全市場 Call 總未平倉 ({total_market_oi:,} 口) 低於基金公布口數 ({int(abs_qty):,} 口)，資料可能尚未更新或契約代碼對應異常"

        # Identify concentrated candidate strikes calibrated against official implied Delta & OI change
        candidates: list[dict] = []
        candidate_oi_sum = 0
        residual_diff = None
        weighted_avg_strike = None
        moneyness_pct = None
        inferred_avg_delta = None

        if enriched_strikes:
            candidates, alloc_by_strike = _allocate_strikes_delta_calibrated(
                enriched_strikes,
                abs_qty=abs_qty,
                target_delta=official_implied_delta,
                qty_diff=qty_diff,
            )
            picked_strikes = {c["strike"] for c in candidates}
            for s in enriched_strikes:
                if s["strike"] in picked_strikes:
                    s["is_candidate"] = True
                    s["allocated_lots"] = round(alloc_by_strike.get(s["strike"], 0.0))

            candidate_oi_sum = sum(c["open_interest"] for c in candidates)
            residual_diff = candidate_oi_sum - int(round(abs_qty))

            alloc_lots_total = sum(alloc_by_strike.values())
            if alloc_lots_total > 0:
                alloc_strike_sum = sum(lots * c["strike"] for c in candidates for lots in [alloc_by_strike.get(c["strike"], 0.0)] if lots > 0)
                alloc_delta_sum = sum(lots * c["est_delta"] for c in candidates for lots in [alloc_by_strike.get(c["strike"], 0.0)] if lots > 0)
                # Include any remaining allocated lots across pool strikes
                strike_meta = {s["strike"]: s for s in enriched_strikes}
                alloc_strike_sum = sum(lots * strike_meta[k]["strike"] for k, lots in alloc_by_strike.items() if lots > 0)
                alloc_delta_sum = sum(lots * strike_meta[k]["est_delta"] for k, lots in alloc_by_strike.items() if lots > 0)
                for k, lots in alloc_by_strike.items():
                    if lots > 0:
                        total_matched_strike_weights.append((lots, strike_meta[k]["strike"], strike_meta[k]["est_delta"]))

                weighted_avg_strike = round(alloc_strike_sum / alloc_lots_total, 1)
                inferred_avg_delta = round(alloc_delta_sum / alloc_lots_total, 4)
                if tx_spot:
                    moneyness_pct = round((tx_spot - weighted_avg_strike) / tx_spot * 100.0, 2)

        delta_gap: Optional[float] = None
        low_confidence = data_insufficient
        confidence_reason = insufficient_reason
        if official_implied_delta is not None and inferred_avg_delta is not None:
            delta_gap = round(abs(inferred_avg_delta - official_implied_delta), 4)
            if delta_gap > DELTA_LOW_CONFIDENCE_THRESHOLD and not low_confidence:
                low_confidence = True
                confidence_reason = (
                    f"推估平均 Delta ({inferred_avg_delta:.3f}) 與官方權重反推 Delta "
                    f"({official_implied_delta:.3f}) 差距達 {delta_gap:.3f}，履約價配置可信度偏低。"
                )

        # Build chart slice centered around spot and candidate strikes (keep top-OI & near-spot readable)
        chart_strikes = _build_chart_strikes(enriched_strikes, tx_spot)

        contracts_out.append(
            {
                "official": {
                    "code": opt["code"],
                    "name": opt["name"],
                    "call_put": opt["call_put"],
                    "contract_ym": opt["contract_ym"],
                    "taifex_contract": taifex_code,
                    "expiry_date": expiry_date or None,
                    "days_to_expiry": round(days_to_exp, 1),
                    "qty": qty,
                    "abs_qty": abs_qty,
                    "qty_diff": qty_diff,
                    "official_weight": official_weight,
                    "nominal_weight_pct": nominal_weight_pct,
                    "official_implied_delta": official_implied_delta,
                },
                "inferred": {
                    "disclaimer": "此區塊為期交所全市場未平倉量 (OI) 交叉推估，非投信官方逐口履約價明細。",
                    "data_insufficient": data_insufficient,
                    "insufficient_reason": insufficient_reason,
                    "delta_gap": delta_gap,
                    "low_confidence": low_confidence,
                    "confidence_reason": confidence_reason,
                    "total_market_oi": total_market_oi,
                    "candidate_oi_sum": candidate_oi_sum,
                    "residual_diff": residual_diff,
                    "weighted_avg_strike": weighted_avg_strike,
                    "moneyness_pct": moneyness_pct,
                    "inferred_avg_delta": inferred_avg_delta,
                    "candidates": sorted(candidates, key=lambda x: x["strike"]),
                    "chart_strikes": chart_strikes,
                },
            }
        )

    # Portfolio-level summary & Short Gamma stress table
    overall_weighted_strike = None
    overall_moneyness_pct = None
    overall_inferred_delta = None
    overall_nominal_weight = None
    overall_official_implied_delta = None

    total_matched_lots = sum(x[0] for x in total_matched_strike_weights)
    if total_matched_lots > 0:
        overall_weighted_strike = round(sum(x[0] * x[1] for x in total_matched_strike_weights) / total_matched_lots, 1)
        overall_inferred_delta = round(sum(x[0] * x[2] for x in total_matched_strike_weights) / total_matched_lots, 4)
        if tx_spot:
            overall_moneyness_pct = round((tx_spot - overall_weighted_strike) / tx_spot * 100.0, 2)

    if tx_spot and nav_total > 0 and total_short_call_lots > 0:
        total_notional = total_short_call_lots * TXO_MULTIPLIER * tx_spot
        overall_nominal_weight = round(total_notional / nav_total * 100.0, 2)
        overall_official_implied_delta = round((abs(float(snap["option_weight"])) / 100.0 * nav_total) / total_notional, 4)

    overall_delta_gap: Optional[float] = None
    if overall_official_implied_delta is not None and overall_inferred_delta is not None:
        overall_delta_gap = round(abs(overall_inferred_delta - overall_official_implied_delta), 4)

    net_effective_exposure = round(float(snap["stock_weight"]) + float(snap["future_weight"]) + float(snap["option_weight"]), 2)
    stress_scenarios = _compute_short_gamma_stress(snap, contracts_out, tx_spot)
    futures_summary = _get_futures_summary(conn, nav_date, prev_nav_date, float(snap["future_weight"]))

    return {
        "nav_date": nav_date,
        "prev_nav_date": prev_nav_date,
        "tx_spot": tx_spot,
        "futures_summary": futures_summary,
        "summary": {
            "total_short_call_lots": total_short_call_lots,
            "taifex_50k_limit": int(TAIFEX_INSTITUTIONAL_CALL_LIMIT),
            "taifex_50k_limit_pct": round(total_short_call_lots / TAIFEX_INSTITUTIONAL_CALL_LIMIT * 100.0, 2),
            "official_option_weight": float(snap["option_weight"]),
            "prospectus_delta_cap_pct": PROSPECTUS_DELTA_CAP_PCT,
            "delta_cap_usage_pct": round(abs(float(snap["option_weight"])) / PROSPECTUS_DELTA_CAP_PCT * 100.0, 2),
            "nominal_coverage_pct": overall_nominal_weight,
            "official_implied_delta": overall_official_implied_delta,
            "inferred_weighted_strike": overall_weighted_strike,
            "inferred_moneyness_pct": overall_moneyness_pct,
            "inferred_avg_delta": overall_inferred_delta,
            "delta_gap": overall_delta_gap,
            "low_confidence": any(c["inferred"]["low_confidence"] for c in contracts_out),
            "net_effective_exposure_pct": net_effective_exposure,
        },
        "stress_scenarios": stress_scenarios,
        "contracts": contracts_out,
    }


def _build_chart_strikes(enriched: list[dict], tx_spot: Optional[float]) -> list[dict]:
    """Select an informative window of strikes covering candidates + near-spot activity."""
    if not enriched:
        return []
    if len(enriched) <= 36:
        return enriched

    candidate_strikes = [s["strike"] for s in enriched if s["is_candidate"]]
    center = tx_spot or (sum(candidate_strikes) / len(candidate_strikes) if candidate_strikes else enriched[len(enriched) // 2]["strike"])
    min_k = min(candidate_strikes + [center]) - 1500
    max_k = max(candidate_strikes + [center]) + 1500

    window = [s for s in enriched if (min_k <= s["strike"] <= max_k and (s["open_interest"] > 0 or s["is_candidate"])) or s["is_candidate"]]
    if len(window) > 42:
        # Keep all candidates + strikes closest to center
        cand = {s["strike"]: s for s in window if s["is_candidate"]}
        others = sorted([s for s in window if not s["is_candidate"]], key=lambda x: abs(x["strike"] - center))[: (42 - len(cand))]
        window = sorted(list(cand.values()) + others, key=lambda x: x["strike"])
    return window


def _compute_short_gamma_stress(snap: sqlite3.Row, contracts: list[dict], tx_spot: Optional[float]) -> list[dict]:
    """Simulate spot shocks (-5%, -2%, 0%, +2%, +5%) to illustrate Short Gamma exposure drift."""
    if not tx_spot or float(snap["nav_total"]) <= 0:
        return []

    nav_total = float(snap["nav_total"])
    stock_w = float(snap["stock_weight"])
    fut_w = float(snap["future_weight"])
    shocks = [-0.05, -0.02, 0.0, 0.02, 0.05]
    results: list[dict] = []

    for shock in shocks:
        f_shock = tx_spot * (1.0 + shock)
        total_opt_delta_notional = 0.0
        total_lots = 0.0
        weighted_delta_sum = 0.0

        for c in contracts:
            off = c["official"]
            inf = c["inferred"]
            abs_qty = off["abs_qty"]
            if abs_qty <= 0:
                continue
            T = max(off["days_to_expiry"], 0.5) / 365.0
            total_lots += abs_qty

            cands = inf["candidates"]
            if cands:
                rem = abs_qty
                c_delta_sum = 0.0
                c_lots = 0.0
                for cand in cands:
                    if rem <= 0:
                        break
                    take = min(float(cand.get("allocated_lots") or cand["open_interest"]), rem)
                    _, d_new, _ = black76_call(f_shock, cand["strike"], T, RISK_FREE_RATE, cand["iv"] or DEFAULT_VOL)
                    c_delta_sum += take * d_new
                    c_lots += take
                    rem -= take
                if rem > 0:
                    _, d_atm, _ = black76_call(f_shock, tx_spot, T, RISK_FREE_RATE, DEFAULT_VOL)
                    c_delta_sum += rem * d_atm
                    c_lots += rem
                avg_d = c_delta_sum / c_lots if c_lots > 0 else 0.5
            else:
                _, avg_d, _ = black76_call(f_shock, tx_spot, T, RISK_FREE_RATE, DEFAULT_VOL)

            weighted_delta_sum += abs_qty * avg_d
            total_opt_delta_notional += abs_qty * TXO_MULTIPLIER * f_shock * avg_d

        est_opt_w = -(total_opt_delta_notional / nav_total * 100.0)
        est_avg_delta = (weighted_delta_sum / total_lots) if total_lots > 0 else 0.0
        # Approximate spot-shocked equity & futures weight drift keeping NAV baseline denominator
        est_net_exp = stock_w + fut_w + est_opt_w

        results.append(
            {
                "shock_pct": round(shock * 100, 1),
                "shocked_spot": round(f_shock, 0),
                "est_call_delta": round(est_avg_delta, 4),
                "est_option_weight_pct": round(est_opt_w, 2),
                "est_net_exposure_pct": round(est_net_exp, 2),
            }
        )

    return results


def compute_trends(conn: sqlite3.Connection) -> list[dict]:
    """Return chronological daily series for overview trend charts."""
    snaps = conn.execute("SELECT * FROM daily_snapshots ORDER BY nav_date ASC").fetchall()
    fut_rows = conn.execute(
        "SELECT nav_date, SUM(qty) AS tx_lots FROM futures_positions GROUP BY nav_date"
    ).fetchall()
    opt_rows = conn.execute(
        "SELECT nav_date, SUM(ABS(qty)) AS short_call_lots FROM option_positions WHERE call_put = 'C' AND qty < 0 GROUP BY nav_date"
    ).fetchall()

    fut_map = {r["nav_date"]: float(r["tx_lots"] or 0) for r in fut_rows}
    opt_map = {r["nav_date"]: float(r["short_call_lots"] or 0) for r in opt_rows}

    series: list[dict] = []
    for s in snaps:
        d = s["nav_date"]
        short_lots = opt_map.get(d, 0.0)
        net_exp = round(float(s["stock_weight"]) + float(s["future_weight"]) + float(s["option_weight"]), 2)
        series.append(
            {
                "nav_date": d,
                "announce_date": s["announce_date"],
                "nav_total_billion": round(float(s["nav_total"]) / 1e8, 2),  # 億元
                "nav_per_unit": float(s["nav_per_unit"]),
                "stock_weight": float(s["stock_weight"]),
                "future_weight": float(s["future_weight"]),
                "option_weight": float(s["option_weight"]),
                "abs_option_weight": round(abs(float(s["option_weight"])), 2),
                "tx_long_lots": fut_map.get(d, 0.0),
                "short_call_lots": short_lots,
                "taifex_50k_limit_pct": round(short_lots / TAIFEX_INSTITUTIONAL_CALL_LIMIT * 100.0, 2),
                "net_effective_exposure_pct": net_exp,
            }
        )
    return series


def build_overview(conn: sqlite3.Connection, nav_date: str) -> dict:
    """Assemble full overview payload for the selected nav_date."""
    snap = conn.execute("SELECT * FROM daily_snapshots WHERE nav_date = ?", (nav_date,)).fetchone()
    if not snap:
        return {"error": f"No snapshot found for {nav_date}"}

    prev_date = get_previous_nav_date(conn, nav_date)
    prev_snap = (
        conn.execute("SELECT * FROM daily_snapshots WHERE nav_date = ?", (prev_date,)).fetchone()
        if prev_date
        else None
    )

    fut_info = _get_futures_summary(conn, nav_date, prev_date, float(snap["future_weight"]))
    futures = fut_info["futures"]
    tx_long_lots = fut_info["tx_long_lots"]
    tx_long_lots_diff = fut_info["tx_long_lots_diff"]

    options_analysis = compute_options_analysis(conn, nav_date)
    stock_count_row = conn.execute("SELECT COUNT(*) AS cnt FROM stock_holdings WHERE nav_date = ?", (nav_date,)).fetchone()

    nav_total = float(snap["nav_total"])
    prev_nav_total = float(prev_snap["nav_total"]) if prev_snap else None

    return {
        "nav_date": nav_date,
        "prev_nav_date": prev_date,
        "announce_date": snap["announce_date"],
        "synced_at": snap["synced_at"],
        "official": {
            "nav_total": nav_total,
            "nav_total_billion": round(nav_total / 1e8, 2),
            "nav_total_diff_billion": round((nav_total - prev_nav_total) / 1e8, 2) if prev_nav_total is not None else None,
            "nav_per_unit": float(snap["nav_per_unit"]),
            "nav_per_unit_diff": round(float(snap["nav_per_unit"]) - float(prev_snap["nav_per_unit"]), 2) if prev_snap else None,
            "units_outstanding": float(snap["units_outstanding"]),
            "units_diff": float(snap["units_diff"]),
            "stock_weight": float(snap["stock_weight"]),
            "stock_weight_diff": round(float(snap["stock_weight"]) - float(prev_snap["stock_weight"]), 2) if prev_snap else None,
            "stock_count": int(stock_count_row["cnt"]) if stock_count_row else 0,
            "future_weight": float(snap["future_weight"]),
            "tx_long_lots": tx_long_lots,
            "tx_long_lots_diff": tx_long_lots_diff,
            "futures": futures,
            "option_weight": float(snap["option_weight"]),
            "margin_amount": float(snap["margin_amount"]),
            "margin_weight": float(snap["margin_weight"]),
            "tx_spot": options_analysis["tx_spot"],
        },
        "risk_summary": options_analysis["summary"],
        "stress_scenarios": options_analysis["stress_scenarios"],
        "trends": compute_trends(conn),
    }
