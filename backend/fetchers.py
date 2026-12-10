"""Data fetchers for CTBC Investments (00406A) and TAIFEX (TXO / TX)."""

from __future__ import annotations

import csv
import io
import re
import time
from datetime import datetime
from typing import Any, Optional

import requests

CTBC_BASE = "https://www.ctbcinvestments.com.tw/API"
CTBC_HEADERS = {
    "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
    "Content-Type": "application/json",
    "Origin": "https://www.ctbcinvestments.com",
    "Referer": "https://www.ctbcinvestments.com/",
}

TAIFEX_HEADERS = {
    "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
}

WEEKDAY_CODE_MAP = {
    "TX1": "W1",
    "TX2": "W2",
    "TX4": "W4",
    "TX5": "W5",
    "TXU": "F1",
    "TXV": "F2",
    "TXW": "F3",
    "TXX": "F4",
    "TXY": "F5",
}

CN_NUM_MAP = {"一": "1", "二": "2", "三": "3", "四": "4", "五": "5"}


def parse_number(value: Any, default: float = 0.0) -> float:
    """Parse formatted numeric strings like '193,744,065,443' or '-' cleanly."""
    if value is None:
        return default
    if isinstance(value, (int, float)):
        return float(value)
    text = str(value).strip().replace(",", "")
    if not text or text in ("-", "--", "N/A", "null", "None"):
        return default
    try:
        return float(text)
    except ValueError:
        return default


def parse_optional_number(value: Any) -> Optional[float]:
    """Parse numeric value returning None when blank or '-'."""
    if value is None:
        return None
    if isinstance(value, (int, float)):
        return float(value)
    text = str(value).strip().replace(",", "")
    if not text or text in ("-", "--", "N/A", "null", "None"):
        return None
    try:
        return float(text)
    except ValueError:
        return None


def normalize_date_iso(value: str) -> str:
    """Convert 'YYYY/MM/DD' or 'YYYYMMDD' or ISO timestamp into 'YYYY-MM-DD'."""
    text = (value or "").strip()
    if not text:
        return ""
    if "T" in text:
        text = text.split("T", 1)[0]
    text = text.replace("/", "-")
    if re.fullmatch(r"\d{8}", text):
        return f"{text[:4]}-{text[4:6]}-{text[6:8]}"
    return text


def to_slash_date(iso_date: str) -> str:
    """Convert 'YYYY-MM-DD' into 'YYYY/MM/DD'."""
    return iso_date.replace("-", "/")


def map_ctbc_option_to_taifex(code: str, name: str, contract_ym: str) -> str:
    """Map CTBC option contract code/name + YYYYMM to TAIFEX ContractMonth(Week)."""
    clean_code = (code or "").strip().upper()
    clean_ym = (contract_ym or "").strip()
    clean_name = (name or "").strip()

    if not clean_ym:
        return clean_code

    if clean_code in WEEKDAY_CODE_MAP:
        return f"{clean_ym}{WEEKDAY_CODE_MAP[clean_code]}"

    if clean_code == "TXO" or "第三週週三" in clean_name:
        return clean_ym

    m_wed = re.search(r"第([一二四五])週週三", clean_name)
    if m_wed:
        return f"{clean_ym}W{CN_NUM_MAP[m_wed.group(1)]}"

    m_fri = re.search(r"第([一二三四五])週週五", clean_name)
    if m_fri:
        return f"{clean_ym}F{CN_NUM_MAP[m_fri.group(1)]}"

    if "週" not in clean_name:
        return clean_ym

    return f"{clean_ym}:{clean_code}"


class CTBCClient:
    """Client for CTBC Investments public ETF Buyback (PCF) JSON API."""

    def __init__(self, timeout: int = 20) -> None:
        self.session = requests.Session()
        self.session.headers.update(CTBC_HEADERS)
        self.timeout = timeout
        self._token: Optional[str] = None
        self._fid_cache: dict[str, str] = {}

    def _post(self, path: str, body: dict, use_token: bool = True) -> dict:
        if use_token and not self._token:
            self.refresh_token()

        for attempt in range(3):
            url = f"{CTBC_BASE}/{path}"
            if use_token and self._token:
                url = f"{url}?token={requests.utils.quote(self._token, safe='')}"
            resp = self.session.post(url, json=body, timeout=self.timeout)
            resp.raise_for_status()
            data = resp.json()
            if data.get("ResultCode") == 0:
                return data
            msg = str(data.get("ResultMsg") or "")
            if use_token and ("Token" in msg or data.get("ResultCode") == 1) and attempt < 2:
                self.refresh_token()
                time.sleep(0.3)
                continue
            return data
        return {"ResultCode": -1, "ResultMsg": "Exhausted retries"}

    def refresh_token(self) -> str:
        """Fetch a fresh anonymous session token from CTBC API."""
        resp = self.session.post(f"{CTBC_BASE}/home/AuthToken", json={}, timeout=self.timeout)
        resp.raise_for_status()
        payload = resp.json()
        token = (payload.get("Data") or {}).get("token")
        if not token:
            raise RuntimeError(f"Failed to acquire CTBC token: {payload}")
        self._token = token
        return token

    def get_etf_fid(self, etf_id: str = "00406A") -> str:
        """Resolve CTBC internal FID (e.g., E0038 for 00406A)."""
        if etf_id in self._fid_cache:
            return self._fid_cache[etf_id]
        res = self._post("etf/ETFCNOList", {})
        items = (res.get("Data") or {}).get("List") or []
        for item in items:
            if str(item.get("ETF_ID", "")).strip().upper() == etf_id.upper():
                fid = str(item["FID"]).strip()
                self._fid_cache[etf_id] = fid
                return fid
        raise RuntimeError(f"ETF {etf_id} not found in CTBC ETFCNOList")

    def fetch_buyback(self, announce_date_iso: str, etf_id: str = "00406A") -> Optional[dict]:
        """Fetch raw Buyback payload for a given announcement date ('YYYY-MM-DD'). Returns None if no disclosure."""
        fid = self.get_etf_fid(etf_id)
        res = self._post(
            "etf/Buyback",
            {"FID": fid, "StartDate": to_slash_date(announce_date_iso)},
        )
        if res.get("ResultCode") != 0:
            return None
        data = res.get("Data") or {}
        heads = data.get("Data") or []
        if not heads:
            return None
        return data

    @staticmethod
    def parse_buyback(raw: dict, synced_at_iso: str) -> dict:
        """Normalize raw CTBC Buyback JSON into DB-ready snapshot + detail lists."""
        head = (raw.get("Data") or [{}])[0]
        detail_blocks = raw.get("Detail") or []

        announce_date = normalize_date_iso(head.get("公告日", ""))
        nav_date = normalize_date_iso(head.get("淨值日期") or head.get("NAV_DATE") or "")
        if not nav_date:
            raise ValueError(f"Missing 淨值日期 in CTBC Buyback payload: {head}")

        stock_weight = 0.0
        future_weight = 0.0
        option_weight = 0.0
        margin_amount = 0.0
        margin_weight = 0.0

        stocks: list[dict] = []
        futures: list[dict] = []
        options: list[dict] = []

        for block in detail_blocks:
            b_code = str(block.get("Code", "")).strip().upper()
            rows = block.get("Data") or []
            if b_code == "STOCK":
                stock_weight = parse_number(block.get("Sum"))
                for r in rows:
                    code = str(r.get("code_", "")).strip()
                    if not code:
                        continue
                    stocks.append(
                        {
                            "nav_date": nav_date,
                            "code": code,
                            "name": str(r.get("name_", "")).strip(),
                            "qty": parse_number(r.get("qty_")),
                            "weight": parse_number(r.get("weights_")),
                            "amount": parse_number(r.get("amount_")),
                            "price": parse_number(r.get("price_")),
                        }
                    )
            elif b_code == "FUTURE":
                future_weight = parse_number(block.get("Sum"))
                for r in rows:
                    futures.append(
                        {
                            "nav_date": nav_date,
                            "code": str(r.get("code_", "")).strip(),
                            "name": str(r.get("name_", "")).strip(),
                            "contract_ym": str(r.get("ym_", "")).strip(),
                            "qty": parse_number(r.get("qty_")),
                            "weight": parse_number(r.get("weights_")),
                            "amount": parse_number(r.get("amount_")),
                            "price": parse_number(r.get("price_")),
                        }
                    )
            elif b_code == "MARGIN":
                for r in rows:
                    margin_amount += parse_number(r.get("amount_"))
                    margin_weight += parse_number(r.get("weights_"))
            elif b_code == "OPTION":
                option_weight = parse_number(block.get("Sum"))
                for r in rows:
                    opt_code = str(r.get("code_", "")).strip().upper()
                    opt_name = str(r.get("name_", "")).strip()
                    call_put = str(r.get("ename_", "")).strip().upper() or "C"
                    contract_ym = str(r.get("ym_", "")).strip()
                    taifex_contract = map_ctbc_option_to_taifex(opt_code, opt_name, contract_ym)
                    options.append(
                        {
                            "nav_date": nav_date,
                            "code": opt_code,
                            "name": opt_name,
                            "call_put": call_put,
                            "contract_ym": contract_ym,
                            "taifex_contract": taifex_contract,
                            "qty": parse_number(r.get("qty_")),
                            "weight": parse_number(r.get("weights_")),
                        }
                    )

        # Estimate front-month TX spot from futures positions if present
        tx_spot: Optional[float] = None
        tx_front_month: Optional[str] = None
        tx_rows = [f for f in futures if f["code"].upper() == "TX" and f["price"] > 0]
        if tx_rows:
            tx_rows.sort(key=lambda x: x["contract_ym"])
            tx_spot = tx_rows[0]["price"]
            tx_front_month = tx_rows[0]["contract_ym"]

        snapshot = {
            "nav_date": nav_date,
            "announce_date": announce_date or nav_date,
            "nav_total": parse_number(head.get("基金淨資產價值")),
            "nav_per_unit": parse_number(head.get("每受益權單位淨資產價值")),
            "units_outstanding": parse_number(head.get("已發行受益權單位總數")),
            "units_diff": parse_number(head.get("與前日已發行單位差異數")),
            "stock_weight": stock_weight,
            "future_weight": future_weight,
            "option_weight": option_weight,
            "margin_amount": margin_amount,
            "margin_weight": margin_weight,
            "tx_spot": tx_spot,
            "tx_front_month": tx_front_month,
            "synced_at": synced_at_iso,
        }
        return {
            "snapshot": snapshot,
            "stocks": stocks,
            "futures": futures,
            "options": options,
        }


class TAIFEXClient:
    """Client for TAIFEX official historical CSV downloads and OpenAPI latest-day fallback."""

    OPT_CSV_URL = "https://www.taifex.com.tw/cht/3/optDataDown"
    FUT_CSV_URL = "https://www.taifex.com.tw/cht/3/futDataDown"
    OPT_OPENAPI_URL = "https://openapi.taifex.com.tw/v1/DailyMarketReportOpt"
    FUT_OPENAPI_URL = "https://openapi.taifex.com.tw/v1/DailyMarketReportFut"

    def __init__(self, timeout: int = 30) -> None:
        self.session = requests.Session()
        self.session.headers.update(TAIFEX_HEADERS)
        self.timeout = timeout

    def fetch_txo_history(self, start_iso: str, end_iso: str) -> list[dict]:
        """Fetch regular-session TXO daily rows between start_iso and end_iso (inclusive)."""
        resp = self.session.post(
            self.OPT_CSV_URL,
            data={
                "down_type": "1",
                "commodity_id": "TXO",
                "queryStartDate": to_slash_date(start_iso),
                "queryEndDate": to_slash_date(end_iso),
            },
            timeout=self.timeout,
        )
        resp.raise_for_status()
        text = resp.content.decode("cp950", errors="replace")
        if "交易日期" not in text:
            return []

        rows: list[dict] = []
        reader = csv.DictReader(io.StringIO(text))
        for raw in reader:
            session_name = (raw.get("交易時段") or "").strip()
            if session_name != "一般":
                continue
            contract = (raw.get("契約") or "").strip().upper()
            if contract != "TXO":
                continue
            cp_raw = (raw.get("買賣權") or "").strip()
            call_put = "C" if cp_raw in ("買權", "Call", "C") else ("P" if cp_raw in ("賣權", "Put", "P") else "")
            if not call_put:
                continue
            trade_date = normalize_date_iso(raw.get("交易日期") or "")
            contract_code = (raw.get("到期月份(週別)") or "").strip()
            strike = parse_optional_number(raw.get("履約價"))
            if not trade_date or not contract_code or strike is None:
                continue

            rows.append(
                {
                    "trade_date": trade_date,
                    "contract_code": contract_code,
                    "strike": float(strike),
                    "call_put": call_put,
                    "volume": int(parse_number(raw.get("成交量"), 0)),
                    "settlement": parse_optional_number(raw.get("結算價")),
                    "open_interest": int(parse_number(raw.get("未沖銷契約數"), 0)),
                    "expiry_date": normalize_date_iso(raw.get("契約到期日") or ""),
                }
            )
        return rows

    def fetch_tx_history(self, start_iso: str, end_iso: str) -> list[dict]:
        """Fetch regular-session TX futures daily rows between start_iso and end_iso."""
        resp = self.session.post(
            self.FUT_CSV_URL,
            data={
                "down_type": "1",
                "commodity_id": "TX",
                "queryStartDate": to_slash_date(start_iso),
                "queryEndDate": to_slash_date(end_iso),
            },
            timeout=self.timeout,
        )
        resp.raise_for_status()
        text = resp.content.decode("cp950", errors="replace")
        if "交易日期" not in text:
            return []

        rows: list[dict] = []
        reader = csv.DictReader(io.StringIO(text))
        for raw in reader:
            session_name = (raw.get("交易時段") or "").strip()
            if session_name != "一般":
                continue
            contract = (raw.get("契約") or "").strip().upper()
            if contract != "TX":
                continue
            trade_date = normalize_date_iso(raw.get("交易日期") or "")
            contract_ym = (raw.get("到期月份(週別)") or "").strip()
            # Skip spread contracts like '202612/202701'
            if not trade_date or not contract_ym or "/" in contract_ym:
                continue
            rows.append(
                {
                    "trade_date": trade_date,
                    "contract_ym": contract_ym,
                    "close_price": parse_optional_number(raw.get("收盤價")),
                    "settlement": parse_optional_number(raw.get("結算價")),
                    "volume": int(parse_number(raw.get("成交量"), 0)),
                    "open_interest": int(parse_number(raw.get("未沖銷契約數"), 0)),
                }
            )
        return rows

    def fetch_latest_openapi(self) -> tuple[list[dict], list[dict]]:
        """Fallback: fetch latest daily TXO and TX reports from TAIFEX OpenAPI."""
        opt_rows: list[dict] = []
        fut_rows: list[dict] = []

        r_opt = self.session.get(self.OPT_OPENAPI_URL, timeout=self.timeout)
        r_opt.raise_for_status()
        for raw in r_opt.json():
            if (raw.get("TradingSession") or "").strip() != "一般":
                continue
            if (raw.get("Contract") or "").strip().upper() != "TXO":
                continue
            cp_raw = (raw.get("CallPut") or "").strip()
            call_put = "C" if cp_raw in ("買權", "Call", "C") else ("P" if cp_raw in ("賣權", "Put", "P") else "")
            strike = parse_optional_number(raw.get("StrikePrice"))
            trade_date = normalize_date_iso(raw.get("Date") or "")
            contract_code = (raw.get("ContractMonth(Week)") or "").strip()
            if not call_put or strike is None or not trade_date or not contract_code:
                continue
            opt_rows.append(
                {
                    "trade_date": trade_date,
                    "contract_code": contract_code,
                    "strike": float(strike),
                    "call_put": call_put,
                    "volume": int(parse_number(raw.get("Volume"), 0)),
                    "settlement": parse_optional_number(raw.get("SettlementPrice")),
                    "open_interest": int(parse_number(raw.get("OpenInterest"), 0)),
                    "expiry_date": "",
                }
            )

        r_fut = self.session.get(self.FUT_OPENAPI_URL, timeout=self.timeout)
        r_fut.raise_for_status()
        for raw in r_fut.json():
            if (raw.get("TradingSession") or "").strip() != "一般":
                continue
            if (raw.get("Contract") or "").strip().upper() != "TX":
                continue
            contract_ym = (raw.get("ContractMonth(Week)") or "").strip()
            trade_date = normalize_date_iso(raw.get("Date") or "")
            if not trade_date or not contract_ym or "/" in contract_ym:
                continue
            fut_rows.append(
                {
                    "trade_date": trade_date,
                    "contract_ym": contract_ym,
                    "close_price": parse_optional_number(raw.get("Last")),
                    "settlement": parse_optional_number(raw.get("SettlementPrice")),
                    "volume": int(parse_number(raw.get("Volume"), 0)),
                    "open_interest": int(parse_number(raw.get("OpenInterest"), 0)),
                }
            )

        return opt_rows, fut_rows
