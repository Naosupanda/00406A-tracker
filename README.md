# 00406A Tracker

CTBC Active Taiwan Income ETF (00406A) daily holdings, TX futures, short call option positions, and TAIFEX TXO open interest tracker.

## Structure

- `backend/`: Python data fetchers, sync scripts, and API server
- `frontend/`: Web dashboard UI
- `scripts/`: Helper scripts for syncing data and building UI
- `tests/`: Verification and test scripts
- `DESIGN.md`: Architecture and design notes

## Quick Start

1. Install Python dependencies:
   ```bash
   pip install -r requirements.txt
   ```
2. Install frontend dependencies:
   ```bash
   cd frontend
   npm install
   ```
3. Start the app using `start.ps1` or `start.bat` (Windows).
