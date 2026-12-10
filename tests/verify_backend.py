"""Verification suite for 00406A backend DB, analytics, and FastAPI endpoints."""

from __future__ import annotations

import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from fastapi.testclient import TestClient

from backend.analytics import build_overview, compute_options_analysis, compute_stock_diff
from backend.db import get_connection
from backend.main import app


def main() -> None:
    conn = get_connection()
    # 1. Check all option contract mappings across stored dates
    unmapped = conn.execute(
        "SELECT DISTINCT nav_date, code, name, contract_ym, taifex_contract FROM option_positions WHERE taifex_contract LIKE '%:%'"
    ).fetchall()
    assert not unmapped, f"Unmapped option contracts found: {[dict(r) for r in unmapped]}"

    # 2. Verify 2026-12-03 known official CTBC disclosure values
    ov_1203 = build_overview(conn, "2026-12-03")
    off = ov_1203["official"]
    assert round(off["nav_total"]) == 193744065443, f"Unexpected 12/03 nav_total: {off['nav_total']}"
    assert off["stock_weight"] == 83.62, f"Unexpected stock_weight: {off['stock_weight']}"
    assert off["future_weight"] == 23.64, f"Unexpected future_weight: {off['future_weight']}"
    assert off["option_weight"] == -21.06, f"Unexpected option_weight: {off['option_weight']}"

    # 3. Verify 2026-12-03 options cross-reference (TX2 = -6600, TXU = -20200, 202612W2 top strikes 40700 & 40800)
    opt_1203 = compute_options_analysis(conn, "2026-12-03")
    by_code = {c["official"]["taifex_contract"]: c for c in opt_1203["contracts"]}
    assert "202612W2" in by_code and "202612F1" in by_code, f"Missing expected contracts: {list(by_code)}"
    w2 = by_code["202612W2"]
    assert w2["official"]["qty"] == -6600.0
    cand_strikes = {c["strike"]: c["open_interest"] for c in w2["inferred"]["candidates"]}
    assert 40700.0 in cand_strikes and 40800.0 in cand_strikes, f"Expected 40700 & 40800 in 202612W2 candidates: {cand_strikes}"
    assert w2["inferred"]["residual_diff"] == 7, f"Expected +7 residual on 202612W2, got {w2['inferred']['residual_diff']}"

    # 4. Verify stock diff across consecutive dates
    dates = [r["nav_date"] for r in conn.execute("SELECT nav_date FROM daily_snapshots ORDER BY nav_date DESC").fetchall()]
    assert len(dates) >= 10, f"Expected >= 10 nav dates, got {len(dates)}"
    for d in dates:
        sd = compute_stock_diff(conn, d)
        assert sd["total_count"] > 0, f"Zero holdings on {d}"
        assert 0 < sd["top10_weight"] <= 100, f"Invalid top10_weight on {d}: {sd['top10_weight']}"
        oa = compute_options_analysis(conn, d)
        print(
            f"  {d}: NAV={ov_1203['official']['nav_total_billion'] if d=='2026-12-03' else build_overview(conn, d)['official']['nav_total_billion']}億 "
            f"stocks={sd['total_count']} contracts={len(oa['contracts'])} "
            f"short_calls={int(oa['summary']['total_short_call_lots'])}"
        )
    conn.close()

    # 5. Test FastAPI endpoints
    client = TestClient(app)
    r_dates = client.get("/api/dates")
    assert r_dates.status_code == 200
    latest = r_dates.json()["latest_nav_date"]
    assert latest

    for ep in [f"/api/overview?date={latest}", f"/api/stocks?date={latest}", f"/api/options?date={latest}", "/api/stocks/2330/history"]:
        resp = client.get(ep)
        assert resp.status_code == 200, f"Endpoint {ep} failed: {resp.status_code} {resp.text}"

    stocks_payload = client.get(f"/api/stocks?date={latest}").json()
    missing_taglines = [h["code"] for h in stocks_payload["holdings"] if not h.get("tagline")]
    assert not missing_taglines, f"Missing taglines for latest holdings: {missing_taglines}"
    tsmc_row = next((h for h in stocks_payload["holdings"] if h["code"] == "2330"), None)
    assert tsmc_row and tsmc_row["tagline"] == "全球最大先進製程、先進封裝王者", f"Unexpected 2330 tagline: {tsmc_row}"
    hist_2330 = client.get("/api/stocks/2330/history").json()
    assert hist_2330.get("tagline") == "全球最大先進製程、先進封裝王者", f"Unexpected 2330 history tagline: {hist_2330}"

    print("ALL BACKEND VERIFICATIONS PASSED! Latest date:", latest)


if __name__ == "__main__":
    main()
