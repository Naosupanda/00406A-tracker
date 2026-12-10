"""FastAPI server for the 00406A daily holdings and options tracker."""

from __future__ import annotations

import asyncio
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Optional

from fastapi import FastAPI, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

from .analytics import (
    build_overview,
    compute_options_analysis,
    compute_stock_diff,
    compute_stock_history,
)
from .db import get_connection, init_db, list_dates
from .sync import run_sync

BASE_DIR = Path(__file__).resolve().parent.parent
FRONTEND_DIST = BASE_DIR / "frontend" / "dist"

@asynccontextmanager
async def lifespan(_app: FastAPI):
    init_db()
    yield


app = FastAPI(title="00406A Daily Tracker API", version="1.0.0", lifespan=lifespan)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)

_sync_lock = asyncio.Lock()


def _resolve_date(conn, requested: Optional[str]) -> str:
    dates = list_dates(conn)
    if not dates:
        raise HTTPException(status_code=404, detail="資料庫尚無資料，請先點擊「立即同步」抓取官方資料。")
    if not requested:
        return dates[0]["nav_date"]
    if any(d["nav_date"] == requested for d in dates):
        return requested
    raise HTTPException(status_code=404, detail=f"找不到淨值日期 {requested} 的資料")


@app.get("/api/health")
def api_health() -> dict:
    return {"ok": True}


@app.get("/api/dates")
def api_dates() -> dict:
    conn = get_connection()
    try:
        dates = list_dates(conn)
        return {
            "dates": dates,
            "latest_nav_date": dates[0]["nav_date"] if dates else None,
            "last_synced_at": dates[0]["synced_at"] if dates else None,
        }
    finally:
        conn.close()


@app.get("/api/overview")
def api_overview(date: Optional[str] = Query(default=None)) -> dict:
    conn = get_connection()
    try:
        nav_date = _resolve_date(conn, date)
        return build_overview(conn, nav_date)
    finally:
        conn.close()


@app.get("/api/stocks")
def api_stocks(date: Optional[str] = Query(default=None)) -> dict:
    conn = get_connection()
    try:
        nav_date = _resolve_date(conn, date)
        return compute_stock_diff(conn, nav_date)
    finally:
        conn.close()


@app.get("/api/stocks/{code}/history")
def api_stock_history(code: str) -> dict:
    conn = get_connection()
    try:
        return compute_stock_history(conn, code.strip())
    finally:
        conn.close()


@app.get("/api/options")
def api_options(date: Optional[str] = Query(default=None)) -> dict:
    conn = get_connection()
    try:
        nav_date = _resolve_date(conn, date)
        return compute_options_analysis(conn, nav_date)
    finally:
        conn.close()


@app.post("/api/sync")
async def api_sync(days: int = Query(default=5, ge=1, le=45)) -> dict:
    if _sync_lock.locked():
        raise HTTPException(status_code=409, detail="正在同步資料中，請稍候再試")
    async with _sync_lock:
        result = await asyncio.to_thread(run_sync, days=days)
        return result


if FRONTEND_DIST.exists():
    assets_dir = FRONTEND_DIST / "assets"
    if assets_dir.exists():
        app.mount("/assets", StaticFiles(directory=str(assets_dir)), name="assets")

    @app.get("/{full_path:path}")
    def serve_spa(full_path: str):
        if full_path.startswith("api/"):
            raise HTTPException(status_code=404, detail="API endpoint not found")
        dist_root = FRONTEND_DIST.resolve()
        target = (FRONTEND_DIST / full_path).resolve()
        if full_path and target.is_relative_to(dist_root) and target.is_file():
            return FileResponse(str(target))
        return FileResponse(str(dist_root / "index.html"))
